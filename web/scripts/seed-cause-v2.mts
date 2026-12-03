// Cause v2 seed pack runner (Stellar TESTNET only).
//
// It runs the app's own /create pipeline (app/cause-v1-actions.ts → lib/server/causeV1Drafts.ts → the pinned
// Cause v2 contract) for each cause in scripts/seed/causes.json: save draft → signed media upload → media
// finalize (sharp → JPEG manifest) → prepare (metadata JSON + sha256 + exact `create` arguments) → confirm
// (sign, submit) → reconcile. Only the request-bound identity is replaced: the organizer is resolved once from
// the username registry and the custodial wallet row instead of a browser cookie. See scripts/seed/README.md.
//
//   Dry run (default; no writes anywhere):
//     node --experimental-strip-types scripts/seed-cause-v2.mts --organizer imam
//   Execute (writes Supabase rows/media and submits Testnet transactions as the organizer):
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --execute --organizer imam --network testnet --limit 1
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type * as ActionsModule from "../app/cause-v1-actions.ts";
import type * as CauseV2Module from "../lib/server/causeCampaignV2.ts";
import type * as DraftsModule from "../lib/server/causeV1Drafts.ts";
import type * as StellarModule from "../lib/server/stellar.ts";
import type * as CauseV2ParseModule from "../lib/cause-campaign-v2.ts";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import { causeDraftForm, causeSummaryText, usd, validateCausePack, type CausePack, type SeedCause } from "./seed/cause-pack.ts";
import { createSeedIdentity, type SeedOrganizer, type SeedSigner } from "./seed/identity.ts";
import { createMemorySupabase, type MemorySupabase } from "./seed/memory-supabase.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = resolve(here, "..");
export const PACK_PATH = resolve(here, "seed/causes.json");
export const LOG_PATH = resolve(here, "seed/seed-log.json");
export const MEDIA_BUCKET = "cause-campaign-v1-media";
export const DRAFTS_TABLE = "cause_campaign_v2_drafts";
export const DEFAULT_SITE_URL = "https://salapi.app";
export const DRY_RUN_QUOTE_USD_PER_XLM = 0.25;
export const DEFAULT_DELAY_MS = 15_000;
const MIN_DELAY_MS = 10_000; // the market quote refreshes at most every 10 s (lib/server/marketPrices.ts)
const FALLBACK_CREATE_FEE_STROOPS = 10_000_000n; // 1 XLM, used when no recent create is visible to RPC
const ACCOUNT_RESERVE_STROOPS = 20_000_000n; // base reserve and a margin for subentries
const EXECUTE_ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "WALLET_ENC_KEY"] as const;
const OPTIONAL_ENV = ["NEXT_PUBLIC_SITE_URL", "STELLAR_RPC_URL", "COINGECKO_DEMO_API_KEY"] as const;
/** A quote is usable for a create only while it is this fresh (the app itself refuses anything but "fresh"). */
const MAX_QUOTE_AGE_SECONDS = 300;
const IMAGE_TYPES: Record<string, string> = { webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };

type Actions = typeof ActionsModule;
type CauseV2 = typeof CauseV2Module;
type Drafts = typeof DraftsModule;
type Stellar = typeof StellarModule;
type CauseV2Parse = typeof CauseV2ParseModule;

export type SeedOptions = {
  mode: "dry-run" | "execute"; organizer: string | null; network: string | null; limit: number | null; only: string[] | null;
  delayMs: number; json: boolean; offline: boolean; quoteUsdPerXlm: number;
};

const HELP = `Cause v2 seed pack (Stellar Testnet only)
  --dry-run                 default: validate, build every metadata JSON/hash and create() argument, write nothing
  --organizer <username>    the Salapi @username that creates and receives every cause (required for --execute)
  --offline                 dry run without any network read (placeholder organizer wallet and chain clock)
  --quote <usd-per-xlm>     dry-run XLM/USD quote used to convert goals (default ${DRY_RUN_QUOTE_USD_PER_XLM})
  --execute                 create the causes; needs --organizer and --network testnet and the env listed below
  --network testnet         required with --execute; anything else is refused
  --limit <N>               create at most N new causes this run (already created causes are skipped, not counted)
  --only <slug,slug>        restrict the run to these pack slugs
  --delay-ms <ms>           pause between creates (default ${DEFAULT_DELAY_MS}, minimum ${MIN_DELAY_MS})
  --json                    print the full plan (including metadata JSON) as JSON
Execute reads only process env: ${EXECUTE_ENV.join(", ")} (required); ${OPTIONAL_ENV.join(", ")} (optional).
Run it as: node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --execute --organizer <username> --network testnet`;

export function parseSeedArgs(argv: string[]): SeedOptions | "help" {
  const options: SeedOptions = { mode: "dry-run", organizer: null, network: null, limit: null, only: null,
    delayMs: DEFAULT_DELAY_MS, json: false, offline: false, quoteUsdPerXlm: DRY_RUN_QUOTE_USD_PER_XLM };
  const seen = new Set<string>();
  const value = (index: number, flag: string) => {
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) throw new Error(`${flag} needs a value`);
    return next;
  };
  let quoteGiven = false;
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (seen.has(flag)) throw new Error(`Duplicate ${flag}`);
    seen.add(flag);
    if (flag === "--help" || flag === "-h") return "help";
    else if (flag === "--dry-run") options.mode = "dry-run";
    else if (flag === "--execute") options.mode = "execute";
    else if (flag === "--json") options.json = true;
    else if (flag === "--offline") options.offline = true;
    else if (flag === "--organizer") options.organizer = value(index++, flag).replace(/^@/, "").toLowerCase();
    else if (flag === "--network") options.network = value(index++, flag).toLowerCase();
    else if (flag === "--limit") options.limit = Number(value(index++, flag));
    else if (flag === "--only") options.only = value(index++, flag).split(",").map(slug => slug.trim()).filter(Boolean);
    else if (flag === "--delay-ms") options.delayMs = Number(value(index++, flag));
    else if (flag === "--quote") { options.quoteUsdPerXlm = Number(value(index++, flag)); quoteGiven = true; }
    else throw new Error(`Unknown argument ${flag}. Use --help.`);
  }
  if (seen.has("--dry-run") && seen.has("--execute")) throw new Error("Choose --dry-run or --execute, not both");
  if (options.organizer !== null && !/^[a-z0-9_]{3,32}$/.test(options.organizer)) throw new Error("--organizer must be a 3-32 character Salapi username");
  if (options.limit !== null && (!Number.isSafeInteger(options.limit) || options.limit < 1)) throw new Error("--limit must be a positive whole number");
  if (!Number.isSafeInteger(options.delayMs) || options.delayMs < MIN_DELAY_MS) throw new Error(`--delay-ms must be at least ${MIN_DELAY_MS}`);
  if (!Number.isFinite(options.quoteUsdPerXlm) || options.quoteUsdPerXlm <= 0 || options.quoteUsdPerXlm > 100) throw new Error("--quote must be a positive USD price");
  if (options.network !== null && options.network !== "testnet") throw new Error("Only --network testnet is supported. Salapi never seeds Mainnet.");
  if (options.mode === "execute") {
    if (!options.organizer) throw new Error("--execute needs --organizer <username>");
    if (options.network !== "testnet") throw new Error("--execute needs --network testnet");
    if (options.offline || quoteGiven) throw new Error("--offline and --quote are dry-run only; execute uses the live Testnet ledger and quote");
  }
  return options;
}

export function readSeedPack(path = PACK_PATH): CausePack {
  const pack = JSON.parse(readFileSync(path, "utf8")) as CausePack;
  const problems = validateCausePack(pack);
  if (problems.length) throw new Error(`The seed pack is invalid:\n  ${problems.join("\n  ")}`);
  for (const cause of pack.causes) for (const image of cause.images)
    if (!existsSync(resolve(dirname(path), image))) throw new Error(`${cause.slug}: missing image ${image}. Run scripts/seed/render-covers.mts.`);
  return pack;
}

export function selectCauses(pack: CausePack, only: string[] | null): SeedCause[] {
  if (!only) return pack.causes;
  const unknown = only.filter(slug => !pack.causes.some(cause => cause.slug === slug));
  if (unknown.length) throw new Error(`Unknown --only slug: ${unknown.join(", ")}`);
  return pack.causes.filter(cause => only.includes(cause.slug));
}

export function siteOrigin(value = process.env.NEXT_PUBLIC_SITE_URL): string {
  const url = new URL(value || DEFAULT_SITE_URL);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/"
    || /^(localhost|127\.|\[::1\])/.test(url.hostname)) throw new Error("NEXT_PUBLIC_SITE_URL must be the public https origin the catalog serves (e.g. https://salapi.app)");
  return url.origin;
}

function readImages(cause: SeedCause) {
  return cause.images.map(image => {
    const bytes = readFileSync(resolve(dirname(PACK_PATH), image));
    const type = IMAGE_TYPES[image.split(".").pop()!.toLowerCase()];
    if (!type) throw new Error(`${cause.slug}: unsupported image type ${image}`);
    return { image, bytes, type, size: bytes.byteLength };
  });
}

const fail = (step: string, result: { ok: boolean; error?: string }): never => {
  throw new Error(`${step}: ${result.ok ? "unexpected result" : result.error ?? "failed"}`);
};

// ── Runtime: the app modules with the identity (and, in a dry run, every write) replaced ─────────────────
export type SeedRuntime = {
  mode: "dry-run" | "execute";
  actions: Actions; causeV2: CauseV2; drafts: Drafts; stellar: Stellar; parse: CauseV2Parse;
  admin: { storage: { from(bucket: string): { uploadToSignedUrl(path: string, token: string, body: Buffer, options: { contentType: string; upsert: boolean }): Promise<{ error: unknown }> } } };
  memory: MemorySupabase | null;
  prepared: Array<{ source: string; contractId: string; method: string; args: xdr.ScVal[] }>;
};

export function createSeedRuntime(input: {
  mode: "dry-run" | "execute"; organizer: SeedOrganizer; signer: () => Promise<SeedSigner>;
  /** Dry run only: answer chain reads without the network. */ offlineChain?: (contractId: string, method: string) => unknown;
  quoteUsdPerXlm?: number; supabaseUrl?: string; admin?: unknown;
  /** Execute only: where the XLM/USD quote comes from when the CoinGecko key is not in this env. */
  marketPrices?: (options?: { forceRefresh?: boolean }) => Promise<unknown>;
}): SeedRuntime {
  const identity = createSeedIdentity(input.organizer, input.signer);
  const prepared: SeedRuntime["prepared"] = [];
  const overrides: Record<string, unknown> = { ...identity.overrides };
  let memory: MemorySupabase | null = null;
  if (input.mode === "dry-run") {
    memory = createMemorySupabase();
    const dryAdmin = memory;
    overrides["lib/supabase/admin"] = { createSupabaseAdmin: () => dryAdmin };
    overrides["lib/supabase/env"] = { SUPABASE_URL: input.supabaseUrl ?? "https://seed-dry-run.supabase.co", SUPABASE_ANON: "", SUPABASE_SERVICE_ROLE: "",
      supabaseConfigured: () => false, supabaseAdminConfigured: () => true };
    const quote = input.quoteUsdPerXlm ?? DRY_RUN_QUOTE_USD_PER_XLM;
    overrides["lib/server/marketPrices"] = { getMarketPrices: async () => ({ status: "fresh", source: "CoinGecko",
      assets: { xlm: { prices: { usd: quote }, updatedAt: new Date().toISOString() } } }) };
    // The real Stellar module for encoding and reads; every signing or submitting entry point refuses.
    const realStellar = createAppModuleLoader(WEB_ROOT, {}).load<Stellar>("lib/server/stellar");
    const refuse = (name: string) => () => { throw new Error(`Dry run never calls ${name}`); };
    overrides["lib/server/stellar"] = { ...realStellar,
      readContract: input.offlineChain ? async (contractId: string, method: string) => input.offlineChain!(contractId, method) : realStellar.readContract,
      async prepareContractCallAs(source: string, contractId: string, method: string, args: xdr.ScVal[] = []) {
        prepared.push({ source, contractId, method, args });
        return { transactionXdr: `dry-run:${method}`, feeStroops: "100", maxTime: String(Math.floor(Date.now() / 1000) + 120) };
      },
      prepareContractCallsAs: refuse("prepareContractCallsAs"), submitPreparedContractCallAs: refuse("submitPreparedContractCallAs"),
      submitPreparedContractCallsAs: refuse("submitPreparedContractCallsAs"), invoke: refuse("invoke"), invokeAs: refuse("invokeAs"),
      invokeSponsored: refuse("invokeSponsored"), prepareNativePaymentAs: refuse("prepareNativePaymentAs") };
  }
  if (input.mode === "execute" && input.marketPrices) overrides["lib/server/marketPrices"] = { getMarketPrices: input.marketPrices };
  const loader = createAppModuleLoader(WEB_ROOT, overrides);
  const actions = loader.load<Actions>("app/cause-v1-actions");
  const admin = (memory ?? input.admin ?? loader.load<{ createSupabaseAdmin(): unknown }>("lib/supabase/admin").createSupabaseAdmin()) as SeedRuntime["admin"];
  return { mode: input.mode, actions, causeV2: loader.load<CauseV2>("lib/server/causeCampaignV2"), drafts: loader.load<Drafts>("lib/server/causeV1Drafts"),
    stellar: loader.load<Stellar>("lib/server/stellar"), parse: loader.load<CauseV2Parse>("lib/cause-campaign-v2"), admin, memory, prepared };
}

/** Steps 1-4 of /create for one cause: draft, signed uploads, media finalize, launch prepare. */
export async function prepareCause(runtime: SeedRuntime, organizer: SeedOrganizer, cause: SeedCause,
  options: { draftId?: string | null; launchAt?: Date; onDraft?: (draftId: string) => void } = {}) {
  const form = causeDraftForm(cause, { payout: organizer.username, launchAt: options.launchAt ?? new Date() });
  const saved = await runtime.actions.causeV2SaveDraft(organizer.ownerId, options.draftId ?? null, form);
  if (!saved.ok) fail("Save draft", saved);
  const draftId = (saved as { draftId: string }).draftId;
  options.onDraft?.(draftId);
  const files = readImages(cause);
  const tickets = await runtime.actions.causeV2CreateUploadTickets(organizer.ownerId, draftId, files.map(file => ({ type: file.type, size: file.size })), [], true);
  if (!tickets.ok) fail("Upload tickets", tickets);
  const publicTickets = (tickets as { publicTickets: Array<{ path: string; token: string; type: string; size: number }> }).publicTickets;
  if (publicTickets.length !== files.length) throw new Error("Upload tickets: the ticket count changed");
  for (const [index, ticket] of publicTickets.entries()) {
    const uploaded = await runtime.admin.storage.from(MEDIA_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, files[index].bytes,
      { contentType: files[index].type, upsert: false });
    if (uploaded.error) throw new Error(`Upload ${files[index].image}: the signed upload was refused`);
  }
  const finalized = await runtime.actions.causeV2FinalizeMedia(organizer.ownerId, draftId, 0);
  if (!finalized.ok) fail("Finalize media", finalized);
  const prepared = await runtime.actions.causeV2PreparePublish(organizer.ownerId, draftId);
  if (!prepared.ok) fail("Prepare launch", prepared);
  const launch = prepared as Extract<typeof prepared, { ok: true }>;
  return { draftId, form, intentId: launch.intentId, metadataHash: launch.metadataHash, summary: launch.summary, feeStroops: launch.feeStroops,
    media: (finalized as { media: Array<{ url: string; mimeType: string; sizeBytes: number; sha256: string; cover?: boolean; width?: number; height?: number }> }).media };
}

// ── Dry-run plan ───────────────────────────────────────────────────────────────────────────────────────
const native = (value: xdr.ScVal) => scValToNative(value) as unknown;
const text = (value: unknown) => typeof value === "bigint" ? value.toString() : value;

/** Decode the exact `create` arguments into a readable, JSON-safe record. */
export function decodeCreateArgs(args: xdr.ScVal[]) {
  if (args.length !== 8) throw new Error(`create() takes 8 arguments, got ${args.length}`);
  const config = native(args[0]) as Record<string, unknown>;
  const terms = native(args[7]) as Array<Record<string, unknown>>;
  return {
    config: { creator: config.creator as string, beneficiary: config.beneficiary as string, token: config.token as string,
      organizerFeeBps: Number(config.organizer_fee_bps), fundingDeadline: text(config.funding_deadline) as string, recurring: config.recurring as boolean },
    title: native(args[1]) as string, category: native(args[2]) as string, summary: native(args[3]) as string,
    metadataUri: native(args[4]) as string, metadataHash: Buffer.from(native(args[5]) as Uint8Array).toString("hex"),
    photoCount: Number(native(args[6])),
    terms: terms.map(term => ({ amountStroops: text(term.amount) as string, dueDate: text(term.due_date) as string, title: term.title as string })),
  };
}

/** The campaign record the contract would store for these arguments, before any donation. */
export function simulatedCampaignRecord(args: xdr.ScVal[], campaignId: bigint, createdAt: bigint) {
  const config = native(args[0]) as Record<string, unknown>;
  const terms = native(args[7]) as Array<Record<string, unknown>>;
  return {
    id: campaignId, config, title: native(args[1]), category: native(args[2]), summary: native(args[3]), metadata_uri: native(args[4]),
    metadata_hash: native(args[5]), photo_count: native(args[6]), created_at: createdAt, state: ["Funding"], total: 0n, net_total: 0n,
    donor_count: 0, goal: terms.reduce((sum, term) => sum + (term.amount as bigint), 0n), escrow: 0n,
    stages: terms.map(term => ({ amount: term.amount, due_date: term.due_date, title: term.title, funded: 0n, gross_funded: 0n, vault_fee: 0n,
      salapi_fee: 0n, organizer_fee: 0n, proof_hash: null, proof_uri: "", review_deadline: 0n, ratings_count: 0, ratings_sum: 0,
      approved: false, approved_at: null, released: false })),
    current_stage: 0, funding_closed_at: null, last_release_at: null, review_deadline: 0n, proof_hash: null, proof_uri: "",
    ratings_count: 0, ratings_sum: 0, paused: false, unlisted: false, refund_started: false,
  };
}

export type CausePlan = Awaited<ReturnType<typeof planCause>>;

/** Run steps 1-4 against the in-memory store, then check the result the way the production catalog will. */
export async function planCause(runtime: SeedRuntime, organizer: SeedOrganizer, cause: SeedCause, index: number, launchAt = new Date()) {
  if (runtime.mode !== "dry-run" || !runtime.memory) throw new Error("planCause runs only in a dry run");
  const before = runtime.prepared.length;
  const launch = await prepareCause(runtime, organizer, cause, { launchAt });
  const call = runtime.prepared[before];
  if (!call || runtime.prepared.length !== before + 1 || call.method !== "create") throw new Error(`${cause.slug}: prepare did not build exactly one create() call`);
  const decoded = decodeCreateArgs(call.args);
  const row = runtime.memory.memory.rows(DRAFTS_TABLE).find(item => item.draft_id === launch.draftId)!;
  const metadataJson = String(row.metadata_json);
  // Publish the in-memory row under a simulated campaign id and read it back through the catalog's own readers.
  const simulatedId = BigInt(index + 1);
  Object.assign(row, { status: "published", campaign_id: simulatedId.toString(), transaction_hash: createHash("sha256").update(launch.draftId).digest("hex"),
    published_at: new Date().toISOString() });
  const stored = await runtime.drafts.readPublishedCatalogCause(call.contractId, launch.draftId);
  const campaign = runtime.parse.parseCauseV2Campaign(simulatedCampaignRecord(call.args, simulatedId, BigInt(Math.floor(launchAt.getTime() / 1000))));
  const projected = stored ? runtime.causeV2.projectCauseV2CatalogCause(campaign, stored, call.contractId) : null;
  return {
    index: index + 1, slug: cause.slug, title: cause.title, category: cause.category, location: cause.location, country: cause.country,
    goalUsd: usd(cause.goalCents), organizerFeeBps: cause.organizerFeeBps, recurring: cause.recurring, fundingDeadline: launch.form.fundingDeadline,
    stages: launch.form.stages, images: cause.images, draftId: launch.draftId,
    media: launch.media.map(file => ({ mimeType: file.mimeType, sizeBytes: file.sizeBytes, width: file.width, height: file.height, sha256: file.sha256, cover: file.cover === true })),
    metadataUri: decoded.metadataUri, metadataHash: launch.metadataHash, metadataBytes: Buffer.byteLength(metadataJson), metadataJson,
    onChainSummary: decoded.summary, summaryMatchesPack: decoded.summary === causeSummaryText(cause.story),
    contractId: call.contractId, source: call.source, create: decoded,
    catalogAccepted: !!projected && projected.coverSrc === launch.media.find(file => file.cover)?.url && projected.location === cause.location,
  };
}

// ── Read-only Testnet checks (dry run with --organizer, and execute preflight) ──────────────────────────
export async function assertTestnet(stellar: Stellar) {
  const network = await new rpc.Server(stellar.RPC_URL).getNetwork();
  if (network.passphrase !== Networks.TESTNET) throw new Error("The configured Stellar RPC is not Testnet. Nothing was done.");
  return network.passphrase;
}

export async function resolveRegisteredWallet(stellar: Stellar, username: string) {
  let wallet: unknown;
  try { wallet = await stellar.readContract(stellar.CONTRACTS.usernameRegistry, "resolve", [stellar.sc.str(username)]); }
  catch { throw new Error(`@${username} is not registered in the Testnet username registry.`); }
  if (typeof wallet !== "string" || !/^G[A-Z2-7]{55}$/.test(wallet)) throw new Error(`@${username} does not resolve to a wallet.`);
  const back = await stellar.readContract(stellar.CONTRACTS.usernameRegistry, "username_of", [stellar.sc.addr(wallet)]);
  if (back !== username) throw new Error(`@${username} resolves to ${wallet}, but that wallet's registered username is ${String(back)}.`);
  return wallet;
}

export async function accountBalance(wallet: string): Promise<bigint | null> {
  const response = await fetch(`https://horizon-testnet.stellar.org/accounts/${wallet}`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Horizon Testnet returned ${response.status} for the organizer account.`);
  const account = await response.json() as { balances?: Array<{ asset_type: string; balance: string }> };
  const nativeBalance = account.balances?.find(item => item.asset_type === "native")?.balance;
  if (!nativeBalance || !/^\d+(\.\d{1,7})?$/.test(nativeBalance)) throw new Error("Horizon Testnet returned no native balance.");
  const [whole, fraction = ""] = nativeBalance.split(".");
  return BigInt(whole) * 10_000_000n + BigInt(fraction.padEnd(7, "0"));
}

/** Fees actually charged for recent Cause v2 creates, read from RPC events and transactions. Best effort: an empty
 *  list means "use the fallback estimate". getHealth gives the retention window (SDK 15 cannot parse the current
 *  Testnet ledger header that getLatestLedger returns). */
export async function recentCreateFees(stellar: Stellar, contractId: string): Promise<bigint[]> {
  try {
    const server = new rpc.Server(stellar.RPC_URL);
    const health = await server.getHealth();
    const topic = xdr.ScVal.scvSymbol("created").toXDR("base64");
    const response = await server.getEvents({ startLedger: Math.max(health.oldestLedger + 10, health.latestLedger - 110_000),
      filters: [{ type: "contract", contractIds: [contractId], topics: [[topic, "*"]] }], limit: 50 });
    const fees: bigint[] = [];
    for (const hash of [...new Set(response.events.map(event => event.txHash))].slice(-5)) {
      const transaction = await server.getTransaction(hash);
      if (transaction.status === "SUCCESS") fees.push(BigInt(transaction.resultXdr.feeCharged().toString()));
    }
    return fees;
  } catch { return []; }
}

type ChainCampaign = { id: string; title: string; creator: string; metadataUri: string };
export async function scanCampaigns(stellar: Stellar, contractId: string): Promise<ChainCampaign[]> {
  const found: ChainCampaign[] = [];
  let before = 0n;
  for (let page = 0; page < 100; page++) {
    const rows = await stellar.readContract(contractId, "campaigns", [stellar.sc.u64(before), stellar.sc.u32(20)]);
    if (!Array.isArray(rows)) throw new Error("Cause v2 campaign pages could not be read.");
    for (const row of rows as Array<Record<string, unknown>>)
      found.push({ id: String(row.id), title: String(row.title), creator: String((row.config as Record<string, unknown>)?.creator), metadataUri: String(row.metadata_uri) });
    if (rows.length < 20) return found;
    const last = BigInt(String((rows.at(-1) as Record<string, unknown>).id));
    if (before !== 0n && last >= before) throw new Error("Cause v2 campaign pages did not advance.");
    before = last;
  }
  throw new Error("Cause v2 has more than 2,000 campaigns; the duplicate scan stopped.");
}

function metadataOrigins(campaigns: ChainCampaign[]) {
  return [...new Set(campaigns.flatMap(campaign => {
    try { const url = new URL(campaign.metadataUri); return url.pathname.startsWith("/api/public/cause-campaign-v2/metadata/") ? [url.origin] : []; }
    catch { return []; }
  }))];
}

export function balanceCheck(balance: bigint | null, creates: number, fees: bigint[]) {
  const perCreate = fees.length ? fees.reduce((max, fee) => fee > max ? fee : max, 0n) : FALLBACK_CREATE_FEE_STROOPS;
  const required = BigInt(creates) * perCreate * 2n + ACCOUNT_RESERVE_STROOPS;
  return { exists: balance !== null, balanceStroops: balance?.toString() ?? null, perCreateFeeStroops: perCreate.toString(),
    feeSource: fees.length ? `max of ${fees.length} recent Cause v2 create transaction(s)` : "fallback estimate (no recent create visible to RPC)",
    plannedCreates: creates, requiredStroops: required.toString(), enough: balance !== null && balance >= required };
}

const xlm = (stroops: string | bigint | null) => stroops === null ? "n/a" : `${(Number(BigInt(stroops)) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 })} XLM`;

// ── Seed log (execute) ─────────────────────────────────────────────────────────────────────────────────
export type SeedLogEntry = { slug: string; title: string; status: "draft" | "submitted" | "published" | "skipped" | "failed";
  draftId?: string; campaignId?: string; transactionHash?: string; transactionLink?: string; metadataHash?: string; note?: string; updatedAt: string };
export type SeedLog = { schemaVersion: 1; network: "testnet"; contractId: string; organizer: string; organizerWallet: string; siteOrigin: string; entries: SeedLogEntry[] };

function readLog(path: string, header: Omit<SeedLog, "entries">): SeedLog {
  if (!existsSync(path)) return { ...header, entries: [] };
  const log = JSON.parse(readFileSync(path, "utf8")) as SeedLog;
  if (log.schemaVersion !== 1 || log.network !== "testnet" || log.contractId !== header.contractId || log.organizerWallet !== header.organizerWallet)
    throw new Error(`${path} belongs to a different contract or organizer. Move it aside before seeding as @${header.organizer}.`);
  return log;
}
function writeLog(path: string, log: SeedLog) {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(log, null, 2)}\n`, { mode: 0o644 });
  renameSync(`${path}.tmp`, path);
}
function upsertEntry(log: SeedLog, entry: Omit<SeedLogEntry, "updatedAt">) {
  const next = { ...entry, updatedAt: new Date().toISOString() };
  const index = log.entries.findIndex(item => item.slug === entry.slug);
  if (index >= 0) log.entries[index] = { ...log.entries[index], ...next }; else log.entries.push(next);
}

/** What an execute run must do for one cause, given the organizer's draft rows and on-chain campaigns.
 *  Published → skip. Submitted → reconcile (never resubmit). On chain without a row → stop for a human.
 *  An unfinished seed draft is resumed; otherwise a new draft is created. */
export function classifyExisting(cause: Pick<SeedCause, "title">, rows: Array<Record<string, unknown>>, campaigns: ChainCampaign[], wallet: string):
  { kind: "published"; draftId: string; campaignId: string; transactionHash: string } | { kind: "submitted"; draftId: string }
  | { kind: "conflict"; campaignIds: string[] } | { kind: "resume"; draftId: string } | { kind: "new" } {
  const mine = rows.filter(row => (row.form_data as Record<string, unknown> | null)?.title === cause.title);
  const published = mine.find(row => row.status === "published");
  if (published) return { kind: "published", draftId: String(published.draft_id), campaignId: String(published.campaign_id), transactionHash: String(published.transaction_hash) };
  const submitted = mine.find(row => row.status === "submitted");
  if (submitted) return { kind: "submitted", draftId: String(submitted.draft_id) };
  const onChain = campaigns.filter(campaign => campaign.creator === wallet && campaign.title === cause.title);
  if (onChain.length) return { kind: "conflict", campaignIds: onChain.map(campaign => campaign.id) };
  const unfinished = mine.find(row => ["draft", "media_uploaded", "prepared", "failed"].includes(String(row.status)));
  return unfinished ? { kind: "resume", draftId: String(unfinished.draft_id) } : { kind: "new" };
}

// ── Main ───────────────────────────────────────────────────────────────────────────────────────────────
async function dryRun(options: SeedOptions, pack: CausePack) {
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const selected = selectCauses(pack, options.only);
  const username = options.organizer ?? "seed_organizer";
  const placeholder = Keypair.fromRawEd25519Seed(createHash("sha256").update("salapi-cause-seed-dry-run").digest()).publicKey();
  const readOnly = createAppModuleLoader(WEB_ROOT, {}).load<Stellar>("lib/server/stellar");
  const contractId = readOnly.CONTRACTS.causeCampaignV2;
  let wallet = placeholder, chainNote = "offline: placeholder organizer wallet and local clock";
  let organizerCheck: ReturnType<typeof balanceCheck> & { address: string } | null = null;
  let existing: ChainCampaign[] = [];
  let origins: string[] = [];
  if (!options.offline && options.organizer) {
    await assertTestnet(readOnly);
    wallet = await resolveRegisteredWallet(readOnly, username);
    const campaigns = await scanCampaigns(readOnly, contractId);
    existing = campaigns.filter(campaign => campaign.creator === wallet);
    origins = metadataOrigins(campaigns);
    const fees = await recentCreateFees(readOnly, contractId);
    const plannedCreates = selected.filter(cause => !existing.some(campaign => campaign.title === cause.title)).length;
    organizerCheck = { address: wallet, ...balanceCheck(await accountBalance(wallet), Math.min(plannedCreates, options.limit ?? plannedCreates), fees) };
    chainNote = "live Testnet reads (registry, contract, clock); writes replaced";
  }
  const organizer: SeedOrganizer = { ownerId: "00000000-0000-4000-8000-00000000d1a7", address: wallet, username };
  const now = BigInt(Math.floor(Date.now() / 1000));
  const runtime = createSeedRuntime({ mode: "dry-run", organizer, signer: async () => { throw new Error("A dry run never signs."); },
    quoteUsdPerXlm: options.quoteUsdPerXlm, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    offlineChain: options.offline || !options.organizer ? (id, method) => {
      if (method === "version") return 2;
      if (method === "token") return readOnly.CONTRACTS.tokenXlmSac;
      if (method === "clock") return now;
      if (method === "resolve") return wallet;
      if (method === "username_of") return username;
      throw new Error(`Offline dry run has no answer for ${method} on ${id}`);
    } : undefined });
  const plans: CausePlan[] = [];
  let planned = 0;
  for (const [index, cause] of selected.entries()) {
    if (existing.some(campaign => campaign.title === cause.title)) continue;
    if (options.limit !== null && planned >= options.limit) break;
    plans.push(await planCause(runtime, organizer, cause, index));
    planned++;
  }
  const skipped = selected.filter(cause => existing.some(campaign => campaign.title === cause.title)).map(cause => cause.slug);
  const writes = runtime.memory!.memory.writes().length;
  const summary = { mode: "dry-run", network: "testnet", chain: chainNote, contractId, siteOrigin: process.env.NEXT_PUBLIC_SITE_URL,
    knownMetadataOrigins: origins, organizer: { username, wallet, check: organizerCheck }, quoteUsdPerXlm: options.quoteUsdPerXlm,
    causes: plans.length, skippedAlreadyOnChain: skipped, recurring: plans.filter(plan => plan.recurring).length,
    catalogAccepted: plans.filter(plan => plan.catalogAccepted).length, inMemoryWrites: writes, networkWrites: 0 };
  if (options.json) { console.log(JSON.stringify({ summary, plans }, null, 2)); return plans.every(plan => plan.catalogAccepted); }
  for (const plan of plans) {
    const c = plan.create;
    console.log(`\n[${plan.index}] ${plan.slug} · ${plan.category} · ${plan.location}`);
    console.log(`    title    ${plan.title}`);
    console.log(`    goal     ${plan.goalUsd} → ${c.terms.reduce((sum, term) => sum + BigInt(term.amountStroops), 0n)} stroops at $${options.quoteUsdPerXlm}/XLM · fee ${plan.organizerFeeBps / 100}% · ${plan.recurring ? `recurring, ${c.terms.length} stages` : "one-time"} · funding ends ${plan.fundingDeadline}`);
    if (plan.recurring) for (const term of c.terms) console.log(`             stage "${term.title}" ${term.amountStroops} stroops, due ${new Date(Number(term.dueDate) * 1000).toISOString()}`);
    console.log(`    photos   ${c.photoCount} (cover ${plan.images[0]}) → ${plan.media.map(file => `${file.width}x${file.height} ${file.mimeType} ${file.sizeBytes} B`).join(", ")}`);
    console.log(`    metadata ${plan.metadataUri} · sha256 ${plan.metadataHash} · ${plan.metadataBytes} B`);
    console.log(`    create   creator=beneficiary=${c.config.creator} token=${c.config.token} deadline=${c.config.fundingDeadline} summary=${Buffer.byteLength(c.summary)} B`);
    console.log(`    catalog  ${plan.catalogAccepted ? "accepted by projectCauseV2CatalogCause (simulated campaign)" : "REJECTED"}`);
  }
  console.log(`\n${JSON.stringify(summary, null, 2)}`);
  if (organizerCheck) console.log(`\nOrganizer @${username}: ${organizerCheck.address} · account ${organizerCheck.exists ? "exists" : "MISSING"} on Testnet · balance ${xlm(organizerCheck.balanceStroops)} · `
    + `needs about ${xlm(organizerCheck.requiredStroops)} for ${organizerCheck.plannedCreates} creates (${xlm(organizerCheck.perCreateFeeStroops)} each, ${organizerCheck.feeSource}, x2 margin + reserve) · ${organizerCheck.enough ? "ENOUGH" : "NOT ENOUGH"}`);
  if (origins.length && !origins.includes(summary.siteOrigin!)) console.log(`\nWARNING: published causes use metadata origin ${origins.join(", ")}, not ${summary.siteOrigin}. Execute will refuse until NEXT_PUBLIC_SITE_URL matches.`);
  return plans.every(plan => plan.catalogAccepted);
}

async function execute(options: SeedOptions, pack: CausePack) {
  const missing = EXECUTE_ENV.filter(name => !process.env[name]?.trim());
  console.log(`Env: ${[...EXECUTE_ENV, ...OPTIONAL_ENV].map(name => `${name}=${process.env[name]?.trim() ? "set" : "unset"}`).join(" ")}`);
  if (missing.length) throw new Error(`Missing env: ${missing.join(", ")}. Values are read from process env only (use node --env-file=<path>).`);
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") throw new Error("NEXT_PUBLIC_LOCAL_PREVIEW=1 cannot submit Testnet transactions.");
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const selected = selectCauses(pack, options.only);
  const username = options.organizer!;
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  await assertTestnet(stellar);
  const wallet = await resolveRegisteredWallet(stellar, username);
  // The service-role client the app itself uses (lib/supabase/admin.ts); typed loosely because it is loaded at run time.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type ServiceClient = { from(table: string): any; auth: { admin: { getUserById(id: string): Promise<{ data: { user: { is_anonymous?: boolean } | null }; error: unknown }> } } };
  const admin = base.load<{ createSupabaseAdmin(): ServiceClient }>("lib/supabase/admin").createSupabaseAdmin();
  const owners = await admin.from("wallets").select("user_id,public_key").eq("public_key", wallet).limit(2);
  if (owners.error || !Array.isArray(owners.data) || owners.data.length !== 1) throw new Error(`No single custodial wallet row holds @${username}'s registered wallet ${wallet}.`);
  const ownerId = String(owners.data[0].user_id);
  const user = await admin.auth.admin.getUserById(ownerId);
  if (user.error || !user.data.user || user.data.user.is_anonymous !== false) throw new Error(`@${username}'s wallet owner is not a signed-up (non-anonymous) Salapi account.`);
  const walletCrypto = base.load<{ decryptSecret(blob: string): string }>("lib/server/walletCrypto");
  const signer = async (): Promise<SeedSigner> => {
    const row = await admin.from("wallets").select("public_key,secret_cipher").eq("user_id", ownerId).maybeSingle();
    if (row.error || row.data?.public_key !== wallet || typeof row.data?.secret_cipher !== "string") throw new Error("The organizer's custodial wallet row is unavailable.");
    const secret = walletCrypto.decryptSecret(row.data.secret_cipher);
    if (Keypair.fromSecret(secret).publicKey() !== wallet) throw new Error("The organizer's custodial key does not match the registered wallet.");
    return { publicKey: wallet, secret, demo: false };
  };
  await signer(); // fail before any write if the custody key cannot be opened; the secret is never logged
  const organizer: SeedOrganizer = { ownerId, address: wallet, username };
  // Without a local CoinGecko key, read the very quote Production serves (its /api/market-prices returns the app's own
  // getMarketPrices() result) and accept it only while it is fresh. Goals then convert exactly as a /create would now.
  const marketPrices = process.env.COINGECKO_DEMO_API_KEY?.trim() ? undefined : async (options: { forceRefresh?: boolean } = {}) => {
    const url = new URL("/api/market-prices", process.env.NEXT_PUBLIC_SITE_URL);
    if (options.forceRefresh) url.searchParams.set("refresh", "1");
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const body = await response.json() as { status?: unknown; assets?: { xlm?: { prices?: { usd?: unknown }; updatedAt?: unknown } } };
    const usd = body?.assets?.xlm?.prices?.usd, updatedAt = body?.assets?.xlm?.updatedAt;
    const age = typeof updatedAt === "number" ? Date.now() / 1000 - updatedAt : Infinity;
    if (!response.ok || body?.status !== "fresh" || typeof usd !== "number" || !(usd > 0) || age > MAX_QUOTE_AGE_SECONDS)
      return { status: "unavailable", source: "CoinGecko", reason: "seed: no fresh Production quote" };
    return body;
  };
  if (marketPrices) console.log(`Quote: ${new URL("/api/market-prices", process.env.NEXT_PUBLIC_SITE_URL)} (fresh only, ≤ ${MAX_QUOTE_AGE_SECONDS}s old)`);
  const runtime = createSeedRuntime({ mode: "execute", organizer, signer, admin, marketPrices });
  const contractId = await runtime.causeV2.verifiedCauseV2Deployment();
  const campaigns = await scanCampaigns(stellar, contractId);
  const origins = metadataOrigins(campaigns);
  if (origins.length && !origins.includes(process.env.NEXT_PUBLIC_SITE_URL!))
    throw new Error(`Published causes use metadata origin ${origins.join(", ")}; NEXT_PUBLIC_SITE_URL is ${process.env.NEXT_PUBLIC_SITE_URL}. Nothing was created.`);
  const balance = await accountBalance(wallet);
  const check = balanceCheck(balance, Math.min(selected.length, options.limit ?? selected.length), await recentCreateFees(stellar, contractId));
  console.log(`Organizer @${username} ${wallet} · balance ${xlm(check.balanceStroops)} · needs about ${xlm(check.requiredStroops)}`);
  if (!check.enough) throw new Error("The organizer wallet does not hold enough Testnet XLM for these creates. Fund it first; this script never uses Friendbot.");
  const log = readLog(LOG_PATH, { schemaVersion: 1, network: "testnet", contractId, organizer: username, organizerWallet: wallet, siteOrigin: process.env.NEXT_PUBLIC_SITE_URL! });
  const save = () => writeLog(LOG_PATH, log);
  const rows = await admin.from(DRAFTS_TABLE).select("draft_id,status,campaign_id,transaction_hash,form_data,updated_at")
    .eq("owner_id", ownerId).eq("creator_wallet", wallet).eq("contract_id", contractId).order("updated_at", { ascending: false }).limit(500);
  if (rows.error || !Array.isArray(rows.data)) throw new Error("The organizer's Cause v2 drafts could not be read.");
  let created = 0;
  for (const cause of selected) {
    const existing = classifyExisting(cause, rows.data as Array<Record<string, unknown>>, campaigns, wallet);
    if (existing.kind === "published") {
      upsertEntry(log, { slug: cause.slug, title: cause.title, status: "skipped", draftId: existing.draftId, campaignId: existing.campaignId,
        transactionHash: existing.transactionHash, note: "already published by this organizer" });
      save(); console.log(`skip  ${cause.slug}: already published as campaign ${existing.campaignId}`); continue;
    }
    if (existing.kind === "conflict") throw new Error(`${cause.slug}: a campaign with this title already exists on chain (${existing.campaignIds.join(", ")}) without a publication row. Reconcile it by hand; nothing new was created.`);
    if (options.limit !== null && created >= options.limit) { console.log(`stop  --limit ${options.limit} reached`); break; }
    if (created > 0) await new Promise(done => setTimeout(done, options.delayMs));
    const submitted = existing.kind === "submitted";
    let draftId: string | undefined = existing.kind === "submitted" || existing.kind === "resume" ? existing.draftId : undefined;
    try {
      let result: { ok: boolean; campaignId?: string; hash?: string; link?: string; error?: string; pending?: boolean };
      if (submitted) {
        console.log(`check ${cause.slug}: reconciling the launch already submitted from draft ${draftId}`);
        result = await runtime.actions.causeV2ReconcilePublish(ownerId, draftId!);
      } else {
        console.log(`seed  ${cause.slug}: ${cause.title}`);
        const launch = await prepareCause(runtime, organizer, cause, { draftId: draftId ?? null,
          onDraft: id => { draftId = id; upsertEntry(log, { slug: cause.slug, title: cause.title, status: "draft", draftId: id }); save(); } });
        upsertEntry(log, { slug: cause.slug, title: cause.title, status: "draft", draftId: launch.draftId, metadataHash: launch.metadataHash, note: launch.summary }); save();
        result = await runtime.actions.causeV2ConfirmPublish(launch.intentId);
      }
      for (let attempt = 0; !result.ok && result.pending && attempt < 6; attempt++) {
        upsertEntry(log, { slug: cause.slug, title: cause.title, status: "submitted", draftId, transactionHash: result.hash, transactionLink: result.link, note: result.error }); save();
        await new Promise(done => setTimeout(done, 5_000));
        result = await runtime.actions.causeV2ReconcilePublish(ownerId, draftId);
      }
      if (!result.ok || !result.campaignId) throw new Error(result.error ?? "The launch did not confirm.");
      const { campaign } = await runtime.causeV2.readCauseV2Campaign(result.campaignId);
      const display = await runtime.causeV2.publicCauseV2Display(campaign, contractId);
      if (!display) throw new Error(`Campaign ${result.campaignId} is on chain but did not verify as a catalog publication.`);
      upsertEntry(log, { slug: cause.slug, title: cause.title, status: "published", draftId, campaignId: result.campaignId,
        transactionHash: result.hash, transactionLink: result.link, note: `catalog-verified · /cause/v2-${result.campaignId}` }); save();
      created++;
      console.log(`done  ${cause.slug}: campaign ${result.campaignId} · ${result.link}`);
    } catch (error) {
      upsertEntry(log, { slug: cause.slug, title: cause.title, status: "failed", draftId, note: error instanceof Error ? error.message : String(error) }); save();
      throw new Error(`${cause.slug}: ${error instanceof Error ? error.message : String(error)} (stopped; see ${LOG_PATH})`);
    }
  }
  console.log(`Created ${created} cause(s). Log: ${LOG_PATH}`);
  return true;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseSeedArgs(argv);
  if (options === "help") { console.log(HELP); return true; }
  const pack = readSeedPack();
  return options.mode === "execute" ? execute(options, pack) : dryRun(options, pack);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(ok => { if (!ok) process.exitCode = 1; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
