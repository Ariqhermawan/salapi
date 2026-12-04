// Organizer history runner (Stellar TESTNET only).
//
// Gives each of the six seed organizers one finished one-time cause, made only through the app's own actions and
// signed by the synthetic simulation account that acts (scripts/seed/history-plan.json):
//   create (organizer, the /create pipeline) → donations (other simulation accounts, raters first, the closer last)
//   → proof with its Gemini image (organizer) → 3 ratings, each with its written comment (donors) → release_testnet
//   (organizer) → follows (simulation accounts, through the app's follow action).
// Everything is decided from the chain (and the app's own rows for comments and follows): a crash, a reboot or a later
// session resumes where the ledger stands. The schedule is anchored on chain times (created_at, funding close, proof,
// approval, release) so the run is spread over days the way a small real cause would be (CRITIQUE C5), and the 12 live
// causes v2-42..v2-53 are refused for every action. See scripts/seed/README.md ("Organizer history").
//
//   Dry run (default; reads only, writes nothing anywhere):
//     NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-history.mts
//   Offline dry run (no network at all):
//     node --experimental-strip-types scripts/seed-cause-history.mts --offline
//   Execute what is due now (one runner at a time; a lock file guards it):
//     NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-history.mts --execute --network testnet [--watch]
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import { causeDraftForm, causeSummaryText, usd as usdText, type CausePack, type SeedCause } from "./seed/cause-pack.ts";
import { createSwitchableSeedIdentity, type SeedActor, type SwitchableSeedIdentity } from "./seed/identity.ts";
import { readOnlySupabase } from "./seed/read-only-supabase.ts";
import * as H from "./seed/history.ts";
import type * as StellarModule from "../lib/server/stellar.ts";
import type * as RolloutModule from "../lib/server/usdcRollout.ts";
import { DEFAULT_DELAY_MS, DRAFTS_TABLE, EXECUTE_ENV, MIN_DELAY_MS, OPTIONAL_ENV, WEB_ROOT, accountBalance, assertTestnet, classifyExisting,
  createSeedRuntime, loadCustody, metadataOrigins, planCause, prepareCause, productionMarketPrices, readCauseV2, readSeedPack, resolveAccount,
  scanCampaigns, siteOrigin, verifiedCauseV2ContractId, writeLog, type ChainCampaign, type Custody, type ResolvedOrganizer,
  type SeedRuntime, type ServiceClient } from "./seed-cause-v2.mts";

type Stellar = typeof StellarModule;
type Rollout = typeof RolloutModule;

const here = dirname(fileURLToPath(import.meta.url));
export const SEED_DIR = resolve(here, "seed");
export const PLAN_PATH = resolve(SEED_DIR, "history-plan.json");
export const HISTORY_LOG_PATH = resolve(SEED_DIR, "history-log.json");
export const LOCK_PATH = resolve(SEED_DIR, "history-run.lock");
const OPS_TABLE = "cause_campaign_v2_operations";
const PROOF_TABLE = "cause_campaign_v2_proofs";
const REVIEWS_TABLE = "cause_v2_reviews";
const FOLLOWS_TABLE = "organizer_follows";
const DRY_OWNER_ID = "00000000-0000-4000-8000-00000000d1a7";
const STUCK_PENDING_MS = 30 * 60 * 1000;
const PENDING_POLLS = 6;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);
/** "1,203.4 XLM": one decimal is enough to read a plan. */
const xlm1 = (stroops: bigint | string) => `${(Number(BigInt(stroops)) / 1e7).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} XLM`;
const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── Arguments ──────────────────────────────────────────────────────────────────────────────────────────
const PHASES: Record<string, H.StepKind[]> = { create: ["create"], fund: ["donate"], proof: ["proof"], rate: ["rate", "comment"], release: ["release"], follow: ["follow"] };

export type HistoryOptions = {
  mode: "dry-run" | "execute"; network: string | null; offline: boolean; json: boolean;
  watch: boolean; maxHours: number; phases: H.StepKind[] | null; wave: string | null; only: string[] | null;
  limit: number | null; delayMs: number; startAt: number | null; compressed: boolean; clearStaleLock: boolean;
  skip: Set<string>; quote: number | null;
};

const HELP = `Organizer history runner (Stellar Testnet only; plan: scripts/seed/history-plan.json)
  --dry-run              default: read only. Resolves every account (custody, synthetic), balances, the quote, the live
                         causes' state and the images; runs the app's draft validator and prepare steps in memory; prints
                         the plan per cause and per day. Writes nothing, signs nothing.
  --offline              dry run without any network read (placeholder wallets, --quote, local clock)
  --quote <usd-per-xlm>  offline dry run only: the XLM/USD quote for the projection (default 0.11)
  --start <ISO time>     dry run only: project the schedule from this time (default: now)
  --compressed           dry run only: ignore the pacing in the projection (refused with --execute)
  --execute              run the steps that are due now, then stop (needs --network testnet and the env below)
  --network testnet      required with --execute
  --watch                execute: keep running and sleep until the next step is due (stops after --max-hours)
  --max-hours <h>        with --watch (default 10)
  --phase <p,p>          only these phases: create, fund, proof, rate, release, follow
  --wave <id>            only this wave (canary, A)
  --only <slug,slug>     only these causes
  --limit <N>            at most N steps this session
  --delay-ms <ms>        pause between steps (default ${DEFAULT_DELAY_MS}, minimum ${MIN_DELAY_MS})
  --skip <step,step>     skip these non-rater donations (e.g. bentre-rainwater-jars:donate:marcodelacruz)
  --clear-stale-lock     remove a lock left by a runner that is no longer running
  --json                 dry run: print the projection as JSON
Execute reads only process env: ${EXECUTE_ENV.join(", ")} (required); ${OPTIONAL_ENV.join(", ")} (optional).`;

export function parseHistoryArgs(argv: string[]): HistoryOptions | "help" {
  const options: HistoryOptions = { mode: "dry-run", network: null, offline: false, json: false, watch: false, maxHours: 10, phases: null,
    wave: null, only: null, limit: null, delayMs: DEFAULT_DELAY_MS, startAt: null, compressed: false, clearStaleLock: false, skip: new Set(), quote: null };
  const seen = new Set<string>();
  const value = (index: number, flag: string) => {
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) throw new Error(`${flag} needs a value`);
    return next;
  };
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (seen.has(flag)) throw new Error(`Duplicate ${flag}`);
    seen.add(flag);
    if (flag === "--help" || flag === "-h") return "help";
    else if (flag === "--dry-run") options.mode = "dry-run";
    else if (flag === "--execute") options.mode = "execute";
    else if (flag === "--offline") options.offline = true;
    else if (flag === "--json") options.json = true;
    else if (flag === "--watch") options.watch = true;
    else if (flag === "--compressed") options.compressed = true;
    else if (flag === "--clear-stale-lock") options.clearStaleLock = true;
    else if (flag === "--network") options.network = value(index++, flag).toLowerCase();
    else if (flag === "--max-hours") options.maxHours = Number(value(index++, flag));
    else if (flag === "--wave") options.wave = value(index++, flag);
    else if (flag === "--only") options.only = value(index++, flag).split(",").map(slug => slug.trim()).filter(Boolean);
    else if (flag === "--limit") options.limit = Number(value(index++, flag));
    else if (flag === "--delay-ms") options.delayMs = Number(value(index++, flag));
    else if (flag === "--quote") options.quote = Number(value(index++, flag));
    else if (flag === "--skip") for (const id of value(index++, flag).split(",").map(item => item.trim()).filter(Boolean)) options.skip.add(id);
    else if (flag === "--start") {
      const parsed = Date.parse(value(index++, flag));
      if (!Number.isFinite(parsed)) throw new Error("--start must be an ISO date and time");
      options.startAt = Math.floor(parsed / 1000);
    } else if (flag === "--phase") {
      const names = value(index++, flag).split(",").map(item => item.trim()).filter(Boolean);
      const bad = names.filter(name => !PHASES[name]);
      if (!names.length || bad.length) throw new Error(`--phase takes ${Object.keys(PHASES).join(", ")}`);
      options.phases = names.flatMap(name => PHASES[name]);
    } else throw new Error(`Unknown argument ${flag}. Use --help.`);
  }
  if (seen.has("--dry-run") && seen.has("--execute")) throw new Error("Choose --dry-run or --execute, not both");
  if (options.network !== null && options.network !== "testnet") throw new Error("Only --network testnet is supported. Salapi never seeds Mainnet.");
  if (!Number.isSafeInteger(options.delayMs) || options.delayMs < MIN_DELAY_MS) throw new Error(`--delay-ms must be at least ${MIN_DELAY_MS}`);
  if (options.limit !== null && (!Number.isSafeInteger(options.limit) || options.limit < 1)) throw new Error("--limit must be a positive whole number");
  if (!(options.maxHours > 0 && options.maxHours <= 24)) throw new Error("--max-hours must be between 0 and 24");
  if (options.quote !== null && !(options.quote > 0 && options.quote < 100)) throw new Error("--quote must be a positive USD price");
  for (const id of options.skip) if (!/^[a-z0-9-]+:donate:[a-z0-9_]{3,32}$/.test(id)) throw new Error(`--skip takes donation step ids (slug:donate:username), not ${id}`);
  if (options.mode === "execute") {
    if (options.network !== "testnet") throw new Error("--execute needs --network testnet");
    if (options.compressed) throw new Error("--compressed ignores the pacing; it is for offline dry runs only and is refused with --execute");
    if (options.offline || options.quote !== null || options.startAt !== null || options.json)
      throw new Error("--offline, --quote, --start and --json are dry-run only; execute uses the live ledger, quote and clock");
  } else {
    if (options.watch || seen.has("--max-hours") || options.clearStaleLock) throw new Error("--watch, --max-hours and --clear-stale-lock are for --execute");
    if (options.quote !== null && !options.offline) throw new Error("--quote is for --offline; an online dry run uses the Production quote");
  }
  return options;
}

// ── Plan, causes and images ────────────────────────────────────────────────────────────────────────────
export function readHistoryPlan(pack: CausePack, path = PLAN_PATH): H.HistoryPlan {
  const plan = JSON.parse(readFileSync(path, "utf8")) as H.HistoryPlan;
  const problems = H.validateHistoryPlan(plan, pack);
  if (problems.length) throw new Error(`The history plan is invalid:\n  ${problems.join("\n  ")}`);
  return plan;
}

const require = createRequire(resolve(WEB_ROOT, "package.json"));
type Sharp = (input: Buffer) => { metadata(): Promise<{ width?: number; height?: number; format?: string }>; jpeg(options: { quality: number; mozjpeg?: boolean }): { toBuffer(): Promise<Buffer> } };
const sharp = () => require("sharp") as Sharp;

export async function imageFacts(file: string, seedDir = SEED_DIR): Promise<H.ImageFacts> {
  const path = resolve(seedDir, file);
  if (!path.startsWith(`${seedDir}/`) || !existsSync(path)) return { exists: false };
  const bytes = readFileSync(path);
  try {
    const meta = await sharp()(bytes).metadata();
    return { exists: true, bytes, width: meta.width, height: meta.height, format: meta.format };
  } catch { return { exists: true, bytes }; }
}

/** slug → problems with its three photos and its proof image (never falls back to drawn covers). */
export async function imageReport(plan: H.HistoryPlan, seedDir = SEED_DIR) {
  const report: Record<string, { photos: string[]; proof: string[]; ready: number }> = {};
  for (const cause of plan.causes) {
    const photos: string[] = [];
    let ready = 0;
    for (const photo of cause.photos) {
      const problems = H.imageProblems(photo.file, await imageFacts(photo.file, seedDir));
      if (problems.length) photos.push(...problems); else ready++;
    }
    report[cause.slug] = { photos, proof: H.imageProblems(cause.proof.image, await imageFacts(cause.proof.image, seedDir)), ready };
  }
  return report;
}

// ── History log (an audit trail; resume never depends on it) ──────────────────────────────────────────
type HistoryLogStep = { id: string; at: string; actor: string; status: "done" | "submitted" | "failed" | "skipped" | "deferred";
  hash?: string; link?: string; usd?: string; note?: string };
type HistoryLog = { schemaVersion: 1; network: "testnet"; contractId: string; siteOrigin: string;
  causes: Record<string, { organizer: string; draftId?: string; campaignId?: string; createHash?: string }>; steps: HistoryLogStep[] };

function readHistoryLog(contractId: string, origin: string): HistoryLog {
  if (!existsSync(HISTORY_LOG_PATH)) return { schemaVersion: 1, network: "testnet", contractId, siteOrigin: origin, causes: {}, steps: [] };
  const log = JSON.parse(readFileSync(HISTORY_LOG_PATH, "utf8")) as HistoryLog;
  if (log.schemaVersion !== 1 || log.network !== "testnet" || log.contractId !== contractId || !Array.isArray(log.steps))
    throw new Error(`${HISTORY_LOG_PATH} belongs to another network or contract. Move it aside before running.`);
  return log;
}

// ── Context: accounts, runtime and reads ───────────────────────────────────────────────────────────────
type Context = {
  plan: H.HistoryPlan; pack: CausePack; mode: "dry-run" | "execute";
  runtime: SeedRuntime; identity: SwitchableSeedIdentity; stellar: Stellar; contractId: string;
  accounts: Map<string, ResolvedOrganizer>;
  /** Service-role reads (read-only proxy in a dry run); null when no Supabase env is set. */
  admin: ServiceClient | null;
  seedCauses: Map<string, SeedCause>;
  campaigns: ChainCampaign[];
};

function actor(ctx: Context, username: string): SeedActor {
  const account = ctx.accounts.get(username);
  if (!account) throw new Error(`@${username} was not resolved.`);
  const signer = account.signer ?? (async () => { throw new Error("A dry run never signs."); });
  return { ownerId: account.ownerId, address: account.address, username, signer };
}

const placeholderWallet = (name: string) => Keypair.fromRawEd25519Seed(createHash("sha256").update(`salapi-cause-seed-dry-run:${name}`).digest()).publicKey();

/** Find a history cause on chain: the organizer's own publication row for its title (or, without Supabase, a campaign by
 *  the organizer's wallet with that title). Never matches another creator's same-title campaign. */
async function locateCause(ctx: Context, cause: H.HistoryCause) {
  const organizer = ctx.accounts.get(cause.organizer)!;
  const seed = ctx.seedCauses.get(cause.slug)!;
  if (ctx.admin && organizer.ownerId !== DRY_OWNER_ID) {
    const rows = await ctx.admin.from(DRAFTS_TABLE).select("draft_id,status,campaign_id,transaction_hash,form_data,updated_at")
      .eq("owner_id", organizer.ownerId).eq("creator_wallet", organizer.address).eq("contract_id", ctx.contractId)
      .order("updated_at", { ascending: false }).limit(500);
    if (rows.error || !Array.isArray(rows.data)) throw new Error(`@${cause.organizer}'s Cause v2 drafts could not be read.`);
    return classifyExisting(seed, rows.data as Array<Record<string, unknown>>, ctx.campaigns, organizer.address, null);
  }
  const found = ctx.campaigns.find(item => item.creator === organizer.address && item.title === seed.title);
  return found ? { kind: "published" as const, draftId: "", campaignId: found.id, transactionHash: "" } : { kind: "new" as const };
}

function causeNames(ctx: Context, cause: H.HistoryCause): string[] {
  const region = H.causeRegion(ctx.seedCauses.get(cause.slug)!);
  return [...new Set([...cause.donors.map(donor => donor.username), cause.closer.username,
    ...ctx.plan.fallbackClosers[region].filter(name => name !== cause.organizer)])];
}

/** One history cause as the chain (and the app's comment rows) see it. */
async function readCauseState(ctx: Context, cause: H.HistoryCause, campaignId: string, previous?: H.CauseChainState): Promise<H.CauseChainState> {
  const state = H.emptyChainState();
  state.campaignId = campaignId;
  if (H.isLiveCampaign(campaignId)) return state; // buildSteps blocks every step; nothing else is read
  const { campaign } = await readCauseV2(ctx.runtime, campaignId);
  const organizer = ctx.accounts.get(cause.organizer)!;
  if (campaign.config.creator !== organizer.address || campaign.title !== ctx.seedCauses.get(cause.slug)!.title)
    throw new Error(`v2-${campaignId} is not @${cause.organizer}'s "${campaign.title}"; refusing to treat it as ${cause.slug}.`);
  const stage = campaign.stages[0];
  state.createdAt = Number(campaign.createdAt);
  state.fundingClosedAt = campaign.fundingClosedAt === null ? null : Number(campaign.fundingClosedAt);
  state.proofAt = stage?.proofHash ? Number(stage.reviewDeadline) - H.REVIEW_WINDOW : null;
  state.approvedAt = stage?.approvedAt ? Number(stage.approvedAt) : null;
  state.releasedAt = stage?.released ? Number(campaign.lastReleaseAt ?? campaign.createdAt) : null;
  state.goalStroops = BigInt(campaign.goal);
  state.netTotalStroops = BigInt(campaign.netTotal);
  for (const name of causeNames(ctx, cause)) {
    const known = previous?.contributions[name] ?? 0n;
    // A gift never goes back to 0 (history causes are never refunded); after the close was read once, nobody else gives.
    if (known > 0n || (state.fundingClosedAt !== null && previous?.fundingClosedAt != null)) { state.contributions[name] = known; continue; }
    const account = ctx.accounts.get(name);
    if (!account) continue;
    const paid = await ctx.stellar.readContract(ctx.contractId, "contribution", [ctx.stellar.sc.u64(BigInt(campaignId)), ctx.stellar.sc.addr(account.address)]) as { amount?: unknown } | null;
    state.contributions[name] = typeof paid?.amount === "bigint" ? paid.amount : 0n;
  }
  if (state.proofAt !== null) for (const rater of cause.raters) {
    if (previous?.ratings[rater.username]) { state.ratings[rater.username] = true; continue; }
    const rating = await ctx.stellar.readContract(ctx.contractId, "rating", [ctx.stellar.sc.u64(BigInt(campaignId)), ctx.stellar.sc.u32(0),
      ctx.stellar.sc.addr(ctx.accounts.get(rater.username)!.address)]);
    state.ratings[rater.username] = rating !== null && rating !== undefined;
  }
  const rated = cause.raters.filter(rater => state.ratings[rater.username]);
  if (rated.length) {
    if (!ctx.admin) for (const rater of rated) state.comments[rater.username] = null;
    else {
      const rows = await ctx.admin.from(REVIEWS_TABLE).select("rater_wallet").eq("contract_id", ctx.contractId).eq("campaign_id", campaignId).eq("stage_index", 0);
      const wallets = new Set(!rows.error && Array.isArray(rows.data) ? (rows.data as Array<{ rater_wallet: string }>).map(row => row.rater_wallet) : []);
      for (const rater of rated) state.comments[rater.username] = rows.error ? null : wallets.has(ctx.accounts.get(rater.username)!.address);
    }
  }
  return state;
}

/** follower>organizer → following, read from the app's follow table (service role; counts and pairs of plan accounts only). */
async function readFollowState(ctx: Context): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  if (!ctx.admin) return out;
  const followers = [...new Set(ctx.plan.follows.map(follow => follow.follower))].map(name => ctx.accounts.get(name)).filter(Boolean) as ResolvedOrganizer[];
  const organizers = H.SEED_ORGANIZERS.map(name => ctx.accounts.get(name)).filter(Boolean) as ResolvedOrganizer[];
  const rows = await ctx.admin.from(FOLLOWS_TABLE).select("follower_id,organizer_wallet")
    .in("follower_id", followers.map(item => item.ownerId)).in("organizer_wallet", organizers.map(item => item.address));
  if (rows.error || !Array.isArray(rows.data)) throw new Error("Organizer follows could not be read.");
  const byOwner = new Map(followers.map(item => [item.ownerId, item.username]));
  const byWallet = new Map(organizers.map(item => [item.address, item.username]));
  for (const row of rows.data as Array<{ follower_id: string; organizer_wallet: string }>) {
    const follower = byOwner.get(row.follower_id), organizer = byWallet.get(row.organizer_wallet);
    if (follower && organizer) out[`${follower}>${organizer}`] = true;
  }
  return out;
}

class StateCache {
  chain: Record<string, H.CauseChainState> = {};
  follows: Record<string, boolean> = {};
  pendingCreate = new Map<string, string>();
  conflicts = new Map<string, string[]>();
  private ctx: Context;
  constructor(ctx: Context) { this.ctx = ctx; }
  historyIds() { return new Set(Object.values(this.chain).map(state => state.campaignId).filter((id): id is string => !!id)); }
  async refreshCause(cause: H.HistoryCause) {
    const located = await locateCause(this.ctx, cause);
    this.pendingCreate.delete(cause.slug); this.conflicts.delete(cause.slug);
    if (located.kind === "published") this.chain[cause.slug] = await readCauseState(this.ctx, cause, located.campaignId, this.chain[cause.slug]);
    else {
      this.chain[cause.slug] = H.emptyChainState();
      if (located.kind === "submitted") this.pendingCreate.set(cause.slug, located.draftId);
      if (located.kind === "conflict") this.conflicts.set(cause.slug, located.campaignIds);
    }
  }
  async refreshAll() {
    for (const cause of this.ctx.plan.causes) await this.refreshCause(cause);
    this.follows = await readFollowState(this.ctx);
  }
  givenInHistory(username: string) {
    return Object.values(this.chain).reduce((sum, state) => sum + (state.contributions[username] ?? 0n), 0n);
  }
}

// ── Step execution (execute only) ──────────────────────────────────────────────────────────────────────
type Outcome = { status: "done" | "deferred" | "skipped"; hash?: string; link?: string; usd?: string; note?: string };
type ActionResult = { ok: boolean; pending?: boolean; hash?: string; link?: string; error?: string };

/** Poll a submitted action's hash through the app's own reconcile (causeV2CheckOperation, as the actor). Never resubmits. */
async function settle(ctx: Context, who: SeedActor, first: ActionResult): Promise<ActionResult> {
  let result = first;
  for (let attempt = 0; !result.ok && result.pending && result.hash && attempt < PENDING_POLLS; attempt++) {
    await sleep(5_000);
    const hash = result.hash;
    result = await ctx.identity.withActor(who, async () => ctx.runtime.manage().causeV2CheckOperation(hash)) as ActionResult;
    result.hash ??= hash;
  }
  return result;
}

/** Reconcile the actor's own submitting/pending operations on history causes before its next step. */
async function reconcileActor(ctx: Context, cache: StateCache, who: SeedActor): Promise<"clear" | "pending"> {
  if (!ctx.admin) return "clear";
  const ids = [...cache.historyIds()];
  if (!ids.length) return "clear";
  const rows = await ctx.admin.from(OPS_TABLE).select("transaction_hash,status,created_at,campaign_id,action")
    .eq("owner_id", who.ownerId).eq("wallet_address", who.address).eq("contract_id", ctx.contractId).in("campaign_id", ids).in("status", ["submitting", "pending"]);
  if (rows.error || !Array.isArray(rows.data)) throw new Error(`@${who.username}'s pending operations could not be read.`);
  let pending = false;
  for (const row of rows.data as Array<{ transaction_hash: string; created_at: string; campaign_id: string; action: string }>) {
    H.refuseLiveCampaign(row.campaign_id, "read-write");
    const result = await ctx.identity.withActor(who, async () => ctx.runtime.manage().causeV2CheckOperation(row.transaction_hash)) as ActionResult;
    if (!result.ok && result.pending) {
      pending = true;
      const age = Date.now() - Date.parse(row.created_at);
      console.log(`      @${who.username} ${row.action} on v2-${row.campaign_id} is still pending (${Math.round(age / 60_000)} min)`
        + `${age > STUCK_PENDING_MS ? "; STUCK: needs a human (the app refuses a new gift to this cause while it is pending)" : ""}`);
    } else console.log(`      reconciled @${who.username} ${row.action} on v2-${row.campaign_id}: ${result.ok ? "confirmed" : result.error}`);
  }
  return pending ? "pending" : "clear";
}

async function execCreate(ctx: Context, cache: StateCache, cause: H.HistoryCause, log: HistoryLog, save: () => void): Promise<Outcome> {
  const organizer = actor(ctx, cause.organizer);
  const seed = ctx.seedCauses.get(cause.slug)!;
  const images = (await imageReport({ ...ctx.plan, causes: [cause] }))[cause.slug];
  if (images.photos.length || images.proof.length)
    throw new Error(`${cause.slug}: images not ready (${[...images.photos, ...images.proof].join("; ")}); no code-drawn art is ever used.`);
  const located = await locateCause(ctx, cause);
  if (located.kind === "published") return { status: "done", note: `already v2-${located.campaignId}` };
  if (located.kind === "conflict") throw new Error(`${cause.slug}: same-title campaigns by @${cause.organizer} without a publication row (${located.campaignIds.join(", ")}). Reconcile by hand.`);
  const entry = log.causes[cause.slug] ??= { organizer: cause.organizer };
  const result = await ctx.identity.withActor(organizer, async () => {
    if (located.kind === "submitted") return ctx.runtime.actions.causeV2ReconcilePublish(organizer.ownerId, located.draftId);
    const launch = await prepareCause(ctx.runtime, organizer, seed, { draftId: located.kind === "resume" ? located.draftId : null,
      onDraft: id => { entry.draftId = id; save(); } });
    let confirmed = await ctx.runtime.actions.causeV2ConfirmPublish(launch.intentId) as ActionResult & { campaignId?: string };
    for (let attempt = 0; !confirmed.ok && confirmed.pending && attempt < PENDING_POLLS; attempt++) {
      await sleep(5_000);
      confirmed = await ctx.runtime.actions.causeV2ReconcilePublish(organizer.ownerId, launch.draftId) as ActionResult & { campaignId?: string };
    }
    return confirmed;
  }) as ActionResult & { campaignId?: string };
  if (!result.ok || !result.campaignId) {
    if (result.pending) return { status: "deferred", hash: result.hash, note: "launch submitted; reconciling next round" };
    throw new Error(`${cause.slug}: ${result.error ?? "the launch did not confirm"}`);
  }
  H.refuseLiveCampaign(result.campaignId, "create-check");
  const { campaign } = await readCauseV2(ctx.runtime, result.campaignId);
  if (!await ctx.runtime.causeV2.publicCauseV2Display(campaign, ctx.contractId))
    throw new Error(`v2-${result.campaignId} is on chain but did not verify as a catalog publication.`);
  Object.assign(entry, { campaignId: result.campaignId, createHash: result.hash }); save();
  return { status: "done", hash: result.hash, link: result.link, note: `v2-${result.campaignId} · catalog-verified` };
}

async function execDonate(ctx: Context, cache: StateCache, step: H.HistoryStep, quote: () => Promise<number>): Promise<Outcome> {
  const cause = ctx.plan.causes.find(item => item.slug === step.slug)!;
  const state = cache.chain[cause.slug];
  const campaignId = state.campaignId!;
  H.refuseLiveCampaign(campaignId, "donate");
  const pack = ctx.seedCauses.get(cause.slug)!;
  const donation = step.donation!;
  // The planned closer first; then fallback closers, those who have not given to this cause yet first.
  const fallbacks = ctx.plan.fallbackClosers[H.causeRegion(pack)].filter(name => name !== cause.organizer && name !== cause.closer.username)
    .map((name, index) => ({ name, index, gave: (state.contributions[name] ?? 0n) > 0n }))
    .sort((a, b) => Number(a.gave) - Number(b.gave) || a.index - b.index).map(item => item.name);
  const candidates = donation.role === "closer" ? [cause.closer.username, ...fallbacks] : [donation.username];
  let lastNote = "";
  for (const name of candidates) {
    const who = actor(ctx, name);
    if (await reconcileActor(ctx, cache, who) === "pending") { lastNote = `@${name} has a pending operation`; continue; }
    const { campaign } = await readCauseV2(ctx.runtime, campaignId);
    if (campaign.state !== "Funding") return donation.role === "closer" ? { status: "done", note: "funding already closed" }
      : { status: "skipped", note: "not needed: funding already closed" };
    const remaining = BigInt(campaign.goal) - BigInt(campaign.netTotal);
    const price = await quote();
    const balance = await accountBalance(who.address);
    if (balance === null) { lastNote = `@${name} has no Testnet account`; continue; }
    const given = cache.givenInHistory(name);
    let usd = donation.role === "closer" ? H.closerUsd({ remainingNetStroops: remaining, organizerFeeBps: campaign.config.organizerFeeBps, quoteUsdPerXlm: price }) : donation.usd;
    let refusal = H.giftAllowed({ plan: ctx.plan, username: name, balanceStroops: balance, givenInHistoryStroops: given, giftStroops: H.stroopsForUsd(usd, price), feeStroops: 10_000_000n });
    let partial = false;
    if (refusal && donation.role === "closer") {
      // Give what the caps allow (at least $5) and let the next fallback closer finish the close.
      const minKeep = BigInt(Math.round(ctx.plan.caps.minKeepXlm * 1e7));
      const cap = H.SEED_ORGANIZERS.includes(name as typeof H.SEED_ORGANIZERS[number]) ? ctx.plan.caps.organizerMaxShare : ctx.plan.caps.maxShareOfBalance;
      const room = [balance - minKeep - 20_000_000n, BigInt(Math.floor(Number(balance + given) * cap)) - given].reduce((a, b) => a < b ? a : b);
      const cents = Math.floor(Number(room) / 1e7 * price * 100) - 100;
      if (cents >= 500) { usd = H.centsText(cents); partial = true; refusal = null; }
    }
    if (refusal) { lastNote = refusal; if (donation.role !== "closer") return { status: "deferred", note: refusal }; continue; }
    const outcome = await ctx.identity.withActor(who, async () => {
      const manage = ctx.runtime.manage();
      for (let attempt = 0; attempt < 4; attempt++) {
        const prepared = await manage.causeV2PrepareDonation(campaignId, usd);
        if (!prepared.ok) return { status: "deferred" as const, note: `prepare refused: ${"error" in prepared ? prepared.error : "unknown"}` };
        const net = BigInt(prepared.netStroops);
        const check = H.giftAllowed({ plan: ctx.plan, username: name, balanceStroops: balance, givenInHistoryStroops: given,
          giftStroops: BigInt(prepared.amountStroops), feeStroops: BigInt(prepared.feeStroops) });
        if (check && !partial) { await manage.causeV2CancelDonation(prepared.intentId); return { status: "deferred" as const, note: check }; }
        if (donation.role === "closer" && !partial && !H.closesFunding(net, remaining)) {
          // The prepare fetched its own quote and came out short. Retire this review and prepare again with one more margin.
          await manage.causeV2CancelDonation(prepared.intentId);
          usd = H.centsText(H.usdCents(usd) + H.closerMargin(H.usdCents(usd) / 100) * 100);
          continue;
        }
        const show = donation.role === "closer" && name !== cause.closer.username ? true : donation.show;
        const confirmed = await manage.causeV2ConfirmDonation(prepared.intentId, show) as ActionResult;
        return { status: "sent" as const, result: confirmed, usd, closes: H.closesFunding(net, remaining) };
      }
      return { status: "deferred" as const, note: "the closer stayed short after 4 prepares" };
    });
    if (outcome.status !== "sent") { lastNote = outcome.note; if (donation.role !== "closer") return { status: "deferred", note: outcome.note }; continue; }
    const result = await settle(ctx, who, outcome.result);
    if (!result.ok) {
      if (result.pending) return { status: "deferred", hash: result.hash, link: result.link, usd: outcome.usd, note: "submitted; still pending" };
      throw new Error(`${step.id} as @${name}: ${result.error ?? "the donation failed"}`);
    }
    const note = `${name !== donation.username ? `fallback closer @${name}; ` : ""}${partial ? "partial close (caps); " : ""}${outcome.closes ? "closes funding" : ""}`;
    return { status: "done", hash: result.hash, link: result.link, usd: outcome.usd, note: note || undefined };
  }
  return { status: "deferred", note: lastNote || "no closer could give" };
}

async function proofEncodings(bytes: Buffer) {
  const list: Array<{ bytes: Buffer; sha256: string; label: string }> = [{ bytes, sha256: H.sha256(bytes), label: "original" }];
  for (const quality of [92, 89, 86]) {
    const encoded = await sharp()(bytes).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (encoded.byteLength <= 400 * 1024) list.push({ bytes: encoded, sha256: H.sha256(encoded), label: `re-encoded q${quality}` });
  }
  return list;
}

async function execProof(ctx: Context, cache: StateCache, cause: H.HistoryCause): Promise<Outcome> {
  const campaignId = cache.chain[cause.slug].campaignId!;
  H.refuseForeignCampaign(campaignId, cache.historyIds(), "proof");
  const facts = await imageFacts(cause.proof.image);
  const problems = H.imageProblems(cause.proof.image, facts);
  if (problems.length) throw new Error(`${cause.slug}: ${problems.join("; ")}`);
  const organizer = actor(ctx, cause.organizer);
  if (await reconcileActor(ctx, cache, organizer) === "pending") return { status: "deferred", note: "a proof submission is still pending" };
  const used = new Set<string>();
  if (ctx.admin) {
    const rows = await ctx.admin.from(PROOF_TABLE).select("metadata_json").eq("contract_id", ctx.contractId).eq("campaign_id", campaignId).eq("stage_index", 0);
    if (rows.error || !Array.isArray(rows.data)) throw new Error("Earlier proof rows could not be read.");
    for (const row of rows.data as Array<{ metadata_json: string }>) {
      try { const image = (JSON.parse(row.metadata_json) as { image?: { sha256?: string } }).image; if (image?.sha256) used.add(image.sha256); } catch { /* unreadable row */ }
    }
  }
  const encoding = H.nextProofEncoding(await proofEncodings(Buffer.from(facts.bytes!)), used);
  if (!encoding) throw new Error(`${cause.slug}: every encoding of the proof image was used by an earlier attempt; export a new one.`);
  const note = H.proofNote(ctx.plan, cause);
  const result = await ctx.identity.withActor(organizer, async () => {
    const manage = ctx.runtime.manage();
    const file = new File([new Uint8Array(encoding.bytes)], `${cause.slug}-proof.jpg`, { type: "image/jpeg" });
    const prepared = await manage.causeV2PrepareProof(campaignId, note, file);
    if (!prepared.ok) throw new Error(`proof prepare refused: ${"error" in prepared ? prepared.error : "unknown"}`);
    return await manage.causeV2ConfirmProof(prepared.intentId) as ActionResult;
  });
  const settled = await settle(ctx, organizer, result);
  if (!settled.ok) {
    if (settled.pending) return { status: "deferred", hash: settled.hash, note: "proof submitted; still pending" };
    throw new Error(`${cause.slug} proof: ${settled.error ?? "failed"}`);
  }
  return { status: "done", hash: settled.hash, link: settled.link, note: `image ${encoding.label} sha256 ${encoding.sha256.slice(0, 12)}…` };
}

async function saveComment(ctx: Context, who: SeedActor, hash: string, comment: string): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const saved = await ctx.identity.withActor(who, async () => ctx.runtime.review().causeV2SaveReview(hash, comment));
    if (saved.ok || saved.code === "exists") return saved.ok ? "comment saved" : "comment already saved";
    if (saved.code !== "pending" && saved.code !== "unavailable") return `comment NOT saved (${saved.code}: ${saved.error})`;
    await sleep(5_000);
  }
  return "comment not saved yet (retried next round, within 24 h)";
}

async function execRate(ctx: Context, cache: StateCache, cause: H.HistoryCause, rater: H.HistoryRater): Promise<Outcome> {
  const campaignId = cache.chain[cause.slug].campaignId!;
  H.refuseForeignCampaign(campaignId, cache.historyIds(), "rate");
  const who = actor(ctx, rater.username);
  if (await reconcileActor(ctx, cache, who) === "pending") return { status: "deferred", note: "a rating is still pending" };
  const result = await ctx.identity.withActor(who, async () => {
    const manage = ctx.runtime.manage();
    const prepared = await manage.causeV2PrepareRating(campaignId, rater.stars);
    if (!prepared.ok) throw new Error(`rating prepare refused: ${"error" in prepared ? prepared.error : "unknown"}`);
    return await manage.causeV2ConfirmRating(prepared.intentId) as ActionResult;
  });
  const settled = await settle(ctx, who, result);
  if (!settled.ok) {
    if (settled.pending) return { status: "deferred", hash: settled.hash, note: "rating submitted; still pending" };
    throw new Error(`${cause.slug} rating by @${rater.username}: ${settled.error ?? "failed"}`);
  }
  const comment = await saveComment(ctx, who, settled.hash!, rater.comment);
  return { status: "done", hash: settled.hash, link: settled.link, note: `${rater.stars}★ · ${comment}` };
}

async function execComment(ctx: Context, cache: StateCache, cause: H.HistoryCause, rater: H.HistoryRater): Promise<Outcome> {
  const campaignId = cache.chain[cause.slug].campaignId!;
  H.refuseForeignCampaign(campaignId, cache.historyIds(), "review");
  const who = actor(ctx, rater.username);
  if (await reconcileActor(ctx, cache, who) === "pending") return { status: "deferred", note: "the rating is still pending" };
  const opening = await ctx.identity.withActor(who, async () => ctx.runtime.review().causeV2ReadReviewOpening(ctx.contractId, campaignId));
  if (!opening.ok) return { status: "deferred", note: "the comment opening could not be read" };
  if (!opening.opening) return { status: "skipped", note: "no comment opening (more than 24 h after the rating, or already written)" };
  return { status: "done", note: await saveComment(ctx, who, opening.opening.transactionHash, rater.comment) };
}

async function execRelease(ctx: Context, cache: StateCache, cause: H.HistoryCause): Promise<Outcome> {
  const campaignId = cache.chain[cause.slug].campaignId!;
  H.refuseForeignCampaign(campaignId, cache.historyIds(), "release");
  const organizer = actor(ctx, cause.organizer);
  if (await reconcileActor(ctx, cache, organizer) === "pending") return { status: "deferred", note: "a claim is still pending" };
  const result = await ctx.identity.withActor(organizer, async () => {
    const manage = ctx.runtime.manage();
    const prepared = await manage.causeV2PrepareRelease(campaignId, true);
    if (!prepared.ok) throw new Error(`release prepare refused: ${"error" in prepared ? prepared.error : "unknown"}`);
    if (prepared.kycMode !== "testnet_waiver") throw new Error("release prepared without the Testnet waiver; refusing (history uses release_testnet only)");
    return await manage.causeV2ConfirmRelease(prepared.intentId) as ActionResult;
  });
  const settled = await settle(ctx, organizer, result);
  if (!settled.ok) {
    if (settled.pending) return { status: "deferred", hash: settled.hash, note: "claim submitted; still pending" };
    throw new Error(`${cause.slug} release: ${settled.error ?? "failed"}`);
  }
  return { status: "done", hash: settled.hash, link: settled.link, note: "release_testnet → Released" };
}

async function execFollow(ctx: Context, follow: H.HistoryFollow): Promise<Outcome> {
  const who = actor(ctx, follow.follower);
  const organizer = ctx.accounts.get(follow.organizer)!;
  const result = await ctx.identity.withActor(who, async () => ctx.runtime.follow().setOrganizerFollowing(organizer.address, true));
  if (result.ok) return { status: "done", note: `@${follow.organizer} now has ${result.followers} follower(s)` };
  if (result.code === "rate_limited" || result.code === "unavailable") return { status: "deferred", note: result.error };
  throw new Error(`follow @${follow.follower} → @${follow.organizer}: ${result.error}`);
}

// ── Connect (dry run and execute) ──────────────────────────────────────────────────────────────────────
async function resolveAll(stellar: Stellar, names: string[], custody: Custody | null, execute: boolean) {
  const accounts = new Map<string, ResolvedOrganizer>();
  const failures: string[] = [];
  for (const name of names) {
    try { accounts.set(name, await resolveAccount(stellar, name, custody, { requireSynthetic: !!custody })); }
    catch (error) { failures.push(`@${name}: ${message(error)}`); }
  }
  if (failures.length && execute) throw new Error(`Account checks failed; nothing was written:\n  ${failures.join("\n  ")}`);
  return { accounts, failures };
}

function filterSteps(steps: H.HistoryStep[], options: HistoryOptions) {
  return steps.filter(step => (!options.phases || options.phases.includes(step.kind)) && (!options.wave || step.wave === options.wave)
    && (!options.only || options.only.includes(step.slug)));
}

// ── Execute ────────────────────────────────────────────────────────────────────────────────────────────
async function execute(options: HistoryOptions, pack: CausePack, plan: H.HistoryPlan) {
  const missing = EXECUTE_ENV.filter(name => !process.env[name]?.trim());
  console.log(`Env: ${[...EXECUTE_ENV, ...OPTIONAL_ENV].map(name => `${name}=${process.env[name]?.trim() ? "set" : "unset"}`).join(" ")}`);
  if (missing.length) throw new Error(`Missing env: ${missing.join(", ")}. Values are read from process env only (use node --env-file=<path>).`);
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") throw new Error("NEXT_PUBLIC_LOCAL_PREVIEW=1 cannot submit Testnet transactions.");
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const release = H.acquireLock(LOCK_PATH, { pid: process.pid, mode: "execute", clearStale: options.clearStaleLock,
    isAlive: pid => { try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; } } });
  const onSignal = () => { release(); console.log("\nStopped. The ledger keeps every finished step; rerun to resume."); process.exit(130); };
  process.once("SIGINT", onSignal); process.once("SIGTERM", onSignal);
  try {
    const base = createAppModuleLoader(WEB_ROOT, {});
    const stellar = base.load<Stellar>("lib/server/stellar");
    await assertTestnet(stellar);
    const rollout = base.load<Rollout>("lib/server/usdcRollout");
    if (rollout.usdcRolloutPhase() !== "off") throw new Error(`SALAPI_USDC_ROLLOUT resolves to "${rollout.usdcRolloutPhase()}"; the XLM history runs only while the rollout is off.`);
    const custody = loadCustody(base);
    const { accounts } = await resolveAll(stellar, H.planAccounts(plan), custody, true);
    console.log(`Accounts: ${accounts.size} resolved · every one synthetic (app_metadata.synthetic) · custody verified`);
    const identity = createSwitchableSeedIdentity();
    const marketPrices = process.env.COINGECKO_DEMO_API_KEY?.trim() ? undefined : productionMarketPrices(process.env.NEXT_PUBLIC_SITE_URL!);
    const runtime = createSeedRuntime({ mode: "execute", identity, admin: custody.admin, marketPrices });
    const contractId = await verifiedCauseV2ContractId(runtime);
    if (!runtime.causeV2.causeV2TestnetKycWaiverEnabled(runtime.deployments.requireCauseDeployment("v2")))
      throw new Error("The Testnet KYC waiver is disabled (CAUSE_V2_TESTNET_KYC_WAIVER); release_testnet would be refused.");
    const campaigns = await scanCampaigns(stellar, contractId);
    const origins = metadataOrigins(campaigns);
    if (origins.length && !origins.includes(process.env.NEXT_PUBLIC_SITE_URL!))
      throw new Error(`Published causes use metadata origin ${origins.join(", ")}; NEXT_PUBLIC_SITE_URL is ${process.env.NEXT_PUBLIC_SITE_URL}.`);
    const seedCauses = new Map(plan.causes.map(cause => [cause.slug, H.historySeedCause(pack, cause)]));
    const ctx: Context = { plan, pack, mode: "execute", runtime, identity, stellar, contractId, accounts, admin: custody.admin, seedCauses, campaigns };
    const log = readHistoryLog(contractId, process.env.NEXT_PUBLIC_SITE_URL!);
    const save = () => writeLog(HISTORY_LOG_PATH, log);
    const record = (step: H.HistoryStep, outcome: Outcome | { status: "failed"; note: string }) => {
      log.steps.push({ id: step.id, at: new Date().toISOString(), actor: step.actor, status: outcome.status,
        ...("hash" in outcome && outcome.hash ? { hash: outcome.hash } : {}), ...("link" in outcome && outcome.link ? { link: outcome.link } : {}),
        ...("usd" in outcome && outcome.usd ? { usd: outcome.usd } : {}), ...(outcome.note ? { note: outcome.note } : {}) });
      save();
    };
    const quote = async () => {
      const prices = await (marketPrices ?? base.load<{ getMarketPrices(options?: { forceRefresh?: boolean }): Promise<unknown> }>("lib/server/marketPrices").getMarketPrices)({ forceRefresh: false }) as
        { status?: string; assets?: { xlm?: { prices?: { usd?: number } } } };
      const usd = prices?.assets?.xlm?.prices?.usd;
      if (prices?.status !== "fresh" || typeof usd !== "number" || !(usd > 0)) throw new Error("No fresh XLM/USD quote; try again in a minute.");
      return usd;
    };
    const cache = new StateCache(ctx);
    const stopAt = Date.now() + options.maxHours * 3_600_000;
    const deferred = new Set<string>();
    let executed = 0;
    let refreshAll = true;
    for (;;) {
      if (refreshAll) {
        await cache.refreshAll();
        for (const [slug, ids] of cache.conflicts) console.log(`BLOCKED ${slug}: same-title campaigns by its organizer without a publication row (${ids.join(", ")})`);
        refreshAll = false;
      }
      const images = await imageReport(plan);
      const steps = H.buildSteps({ plan, chain: cache.chain, follows: cache.follows, now: nowSeconds(), imageProblems: images, skip: options.skip });
      for (const warning of H.deadlineWarnings(steps, nowSeconds())) console.log(`WARNING ${warning}`);
      const due = filterSteps(H.dueSteps(steps), options).filter(step => !deferred.has(step.id) && !cache.conflicts.has(step.slug));
      if (options.limit !== null && executed >= options.limit) { console.log(`\nStopped after --limit ${options.limit} step(s).`); break; }
      if (!due.length) {
        const waiting = filterSteps(steps, options).filter(step => step.status === "waiting" && step.reason === "scheduled" && step.notBefore !== null)
          .sort((a, b) => a.notBefore! - b.notBefore!);
        const next = waiting[0];
        const done = steps.filter(step => step.status === "done").length;
        console.log(`\n${done}/${steps.length} steps done.${next ? ` Next: ${next.id} at ${H.localTime(next.notBefore!, plan.schedule.timeZone)} (${plan.schedule.timeZone}).` : ""}`);
        if (!options.watch || !next || next.notBefore! * 1000 > stopAt) break;
        const wait = Math.min(next.notBefore! * 1000 - Date.now(), 15 * 60_000);
        console.log(`Waiting ${Math.ceil(Math.max(wait, 0) / 60_000)} min…`);
        await sleep(Math.max(wait, 1_000));
        deferred.clear();
        refreshAll = true; // anyone may have given to a public cause meanwhile
        continue;
      }
      // One step at a time: a close, a proof or an approval changes what is due next.
      const step = due[0];
      if (executed > 0) await sleep(options.delayMs);
      const cause = plan.causes.find(item => item.slug === step.slug)!;
      console.log(`\n${new Date().toISOString()}  ${step.kind.padEnd(7)} ${step.id} as @${step.actor}`);
      let outcome: Outcome;
      try {
        if (step.kind === "create") outcome = await execCreate(ctx, cache, cause, log, save);
        else if (step.kind === "donate") outcome = await execDonate(ctx, cache, step, quote);
        else if (step.kind === "proof") outcome = await execProof(ctx, cache, cause);
        else if (step.kind === "rate") outcome = await execRate(ctx, cache, cause, step.rater!);
        else if (step.kind === "comment") outcome = await execComment(ctx, cache, cause, step.rater!);
        else if (step.kind === "release") outcome = await execRelease(ctx, cache, cause);
        else outcome = await execFollow(ctx, step.follow!);
      } catch (error) {
        record(step, { status: "failed", note: message(error) });
        throw new Error(`${step.id}: ${message(error)} (stopped; the ledger keeps every finished step, rerun to resume; log ${HISTORY_LOG_PATH})`);
      }
      record(step, outcome);
      executed++;
      console.log(`        ${outcome.status}${outcome.usd ? ` $${outcome.usd}` : ""}${outcome.note ? ` · ${outcome.note}` : ""}${outcome.link ? ` · ${outcome.link}` : ""}`);
      if (outcome.status !== "done") deferred.add(step.id);
      if (step.kind === "follow") cache.follows = await readFollowState(ctx);
      else await cache.refreshCause(cause);
    }
    return true;
  } finally {
    release();
    process.off("SIGINT", onSignal); process.off("SIGTERM", onSignal);
  }
}

// ── Dry run ────────────────────────────────────────────────────────────────────────────────────────────
type DryReport = { blockers: string[]; notes: string[] };

async function dryRun(options: HistoryOptions, pack: CausePack, plan: H.HistoryPlan) {
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const report: DryReport = { blockers: [], notes: [] };
  const tz = plan.schedule.timeZone;
  const seedCauses = new Map(plan.causes.map(cause => [cause.slug, H.historySeedCause(pack, cause)]));
  const images = await imageReport(plan);
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  const contractId = stellar.CONTRACTS.causeCampaignV2;
  const envSet = EXECUTE_ENV.every(name => process.env[name]?.trim()) && process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1";
  const online = !options.offline;
  let quote = options.quote ?? 0.11, quoteNote = `fixture ${quote} (offline)`;
  let accounts = new Map<string, ResolvedOrganizer>();
  let failures: string[] = [];
  let admin: ServiceClient | null = null;
  let campaigns: ChainCampaign[] = [];
  const balances = new Map<string, bigint | null>();
  const header: string[] = [];
  if (online) {
    header.push(`Network: ${await assertTestnet(stellar)}`);
    const rollout = base.load<Rollout>("lib/server/usdcRollout");
    header.push(`USDC rollout (this env): ${rollout.usdcRolloutPhase()}${rollout.usdcRolloutPhase() === "off" ? "" : " — execute refuses until it is off"}`);
    if (rollout.usdcRolloutPhase() !== "off") report.blockers.push("SALAPI_USDC_ROLLOUT is not off in this env");
    const prices = await productionMarketPrices(process.env.NEXT_PUBLIC_SITE_URL!)() as { status?: string; assets?: { xlm?: { prices?: { usd?: number }; updatedAt?: number } } };
    if (prices.status !== "fresh" || typeof prices.assets?.xlm?.prices?.usd !== "number") report.blockers.push("no fresh Production XLM/USD quote");
    else { quote = prices.assets.xlm.prices.usd; quoteNote = `$${quote.toFixed(4)}/XLM, Production /api/market-prices, ${Math.round(Date.now() / 1000 - (prices.assets.xlm.updatedAt ?? 0))} s old`; }
    const custody = envSet ? loadCustody(base, readOnlySupabase) : null;
    admin = custody?.admin ?? null;
    if (!custody) report.notes.push("custody, synthetic flag, follows and comments not checked (service-role / WALLET_ENC_KEY env unset)");
    ({ accounts, failures } = await resolveAll(stellar, H.planAccounts(plan), custody, false));
    for (const failure of failures) report.blockers.push(failure);
    for (const [name, account] of accounts) balances.set(name, await accountBalance(account.address));
    // An account that did not resolve is a blocker; a placeholder keeps the rest of the report readable.
    for (const name of H.planAccounts(plan)) if (!accounts.has(name))
      accounts.set(name, { ownerId: DRY_OWNER_ID, address: placeholderWallet(name), username: name, custody: "not checked", signer: null, synthetic: null });
    campaigns = await scanCampaigns(stellar, contractId);
  } else {
    for (const name of H.planAccounts(plan)) accounts.set(name, { ownerId: DRY_OWNER_ID, address: placeholderWallet(name), username: name, custody: "not checked", signer: null, synthetic: null });
  }
  const identity = createSwitchableSeedIdentity();
  const now = BigInt(nowSeconds());
  const runtime = createSeedRuntime({ mode: "dry-run", identity, quoteUsdPerXlm: quote, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    offlineChain: online ? undefined : (_id, method) => ({ version: 2, token: stellar.CONTRACTS.tokenXlmSac, clock: now, payout_attestation_key: new Uint8Array(32).fill(1) } as Record<string, unknown>)[method] });
  const ctx: Context = { plan, pack, mode: "dry-run", runtime, identity, stellar, contractId, accounts, admin, seedCauses, campaigns };
  if (online) {
    const verified = await verifiedCauseV2ContractId(runtime);
    header.push(`Cause v2 (XLM) ${verified}: verified on chain (version 2, XLM SAC, attestor key)`);
    const waiver = runtime.causeV2.causeV2TestnetKycWaiverEnabled(runtime.deployments.requireCauseDeployment("v2"));
    header.push(`Testnet KYC waiver for release_testnet: ${waiver ? "enabled" : "DISABLED"}`);
    if (!waiver) report.blockers.push("the Testnet KYC waiver is disabled; release_testnet would be refused");
  }
  // Chain state: the history causes (resume) and the 12 live causes (read only, to show they are untouched).
  const cache = new StateCache(ctx);
  const live: string[] = [];
  if (online) {
    await cache.refreshAll();
    for (let id = Number(H.LIVE_CAMPAIGNS.from); id <= Number(H.LIVE_CAMPAIGNS.to); id++) {
      try {
        const { campaign } = await readCauseV2(runtime, String(id));
        live.push(`v2-${id} ${campaign.state} net ${xlm1(campaign.netTotal)} donors ${campaign.donorCount}`);
      } catch (error) { live.push(`v2-${id} unreadable (${message(error)})`); }
    }
  }
  // The app's own steps in memory: the draft validator (and the full create simulation when the photos exist).
  const appChecks = new Map<string, string[]>();
  for (const [index, cause] of plan.causes.entries()) {
    const lines: string[] = [];
    const organizer = actor(ctx, cause.organizer);
    const seed = seedCauses.get(cause.slug)!;
    try {
      const saved = await identity.withActor(organizer, async () => runtime.actions.causeV2SaveDraft(organizer.ownerId, null,
        causeDraftForm(seed, { payout: cause.organizer, launchAt: new Date() })));
      lines.push(saved.ok ? "draft form accepted by the app's draft validator (in memory)" : `draft REFUSED: ${"error" in saved ? saved.error : ""}`);
      if (!saved.ok) report.blockers.push(`${cause.slug}: the app refuses the draft`);
    } catch (error) { lines.push(`draft check failed: ${message(error)}`); report.blockers.push(`${cause.slug}: draft check failed`); }
    if (!images[cause.slug].photos.length) {
      try {
        const planned = await identity.withActor(organizer, async () => planCause(runtime, organizer, seed, 100 + index));
        lines.push(`create simulated: ${planned.create.photoCount} photos, metadata sha256 ${planned.metadataHash.slice(0, 12)}…, catalog ${planned.catalogAccepted ? "accepted" : "REJECTED"}`);
      } catch (error) { lines.push(`create simulation failed: ${message(error)}`); }
    } else lines.push(`create simulation skipped: ${images[cause.slug].ready}/3 photos ready`);
    lines.push(`on-chain summary ${causeSummaryText(seed.story) === causeSummaryText(pack.causes.find(item => item.slug === cause.slug)!.story) ? "same as the pack" : "changed by the narrator edit"} (${Buffer.byteLength(causeSummaryText(seed.story))} B)`);
    appChecks.set(cause.slug, lines);
  }
  // Comments: the app's own save path, in memory, as each rater (proves identity and the comment rules; nothing is stored).
  const commentChecks: string[] = [];
  const memory = runtime.memory!;
  for (const cause of plan.causes) for (const rater of cause.raters) {
    const who = actor(ctx, rater.username);
    const hash = H.sha256(`dry-run:${cause.slug}:${rater.username}`);
    memory.memory.rows(OPS_TABLE).push({ owner_id: who.ownerId, wallet_address: who.address, contract_id: contractId, campaign_id: "900001", action: "rate",
      status: "confirmed", transaction_hash: hash, payload: { kind: "cause_v2_rate", donor: who.address, campaignId: "900001", stageIndex: 0, stars: rater.stars },
      confirmed_at: new Date().toISOString() });
    const saved = await identity.withActor(who, async () => runtime.review().causeV2SaveReview(hash, rater.comment));
    const row = memory.memory.rows(REVIEWS_TABLE).find(item => item.transaction_hash === hash);
    const ok = saved.ok && row?.owner_id === who.ownerId && row?.rater_wallet === who.address;
    if (!ok) report.blockers.push(`${cause.slug}: @${rater.username}'s comment is refused by the app (${saved.ok ? "wrong owner" : saved.code})`);
    commentChecks.push(`${ok ? "ok" : "REFUSED"} @${rater.username}`);
  }
  // Follow: the app's follow action, in memory, as one follower (the database function call it would make).
  memory.memory.onRpc("set_organizer_follow", args => ({ ok: true, following: args.p_follow, followers: 1 }));
  const sample = plan.follows[0];
  const followWho = actor(ctx, sample.follower);
  const followed = await identity.withActor(followWho, async () => runtime.follow().setOrganizerFollowing(accounts.get(sample.organizer)!.address, true));
  const call = memory.memory.rpcCalls().at(-1);
  const followCheck = followed.ok && call?.args.p_follower === followWho.ownerId && call?.args.p_organizer === accounts.get(sample.organizer)!.address
    ? `setOrganizerFollowing as @${sample.follower} → set_organizer_follow(p_follower = @${sample.follower}'s account, p_organizer = @${sample.organizer}'s wallet, true) (in memory)`
    : `follow capture FAILED (${followed.ok ? "wrong arguments" : followed.code})`;
  if (!followCheck.startsWith("setOrganizerFollowing")) report.blockers.push("the follow action did not run as the follower");
  // Donate: the app's prepare as a planned donor on a non-live, non-history campaign; the exact call is captured, never sent.
  let captureLine = "skipped (offline)";
  if (online && plan.dryRunCapture) {
    const capture = plan.dryRunCapture;
    try {
      H.refuseLiveCampaign(capture.campaignId, "capture");
      const { campaign } = await readCauseV2(runtime, capture.campaignId);
      if (campaign.state !== "Funding") captureLine = `skipped: v2-${capture.campaignId} is ${campaign.state}`;
      else {
        const who = actor(ctx, capture.donor);
        const before = runtime.prepared.length;
        const prepared = await identity.withActor(who, async () => runtime.manage().causeV2PrepareDonation(capture.campaignId, capture.usd));
        const captured = runtime.prepared[before];
        captureLine = prepared.ok && captured?.method === "donate" && captured.source === who.address
          ? `causeV2PrepareDonation("${capture.campaignId}", "${capture.usd}") as @${capture.donor} → donate(${capture.campaignId}, ${who.address.slice(0, 6)}…, ${prepared.amountStroops} stroops) source ${who.address.slice(0, 6)}…, net ${prepared.netStroops} (captured; nothing signed or sent)`
          : `capture FAILED: ${prepared.ok ? "unexpected call" : prepared.error}`;
        if (!captureLine.startsWith("causeV2PrepareDonation")) report.blockers.push("the donate prepare did not run as the donor");
      }
    } catch (error) { captureLine = `capture failed: ${message(error)}`; }
  }
  // Guard self-check: every action kind on every live id is refused.
  const kinds: H.HistoryAction[] = ["donate", "capture", "end", "update_goal", "proof", "rate", "review", "release", "unlist"];
  let refusals = 0;
  for (let id = Number(H.LIVE_CAMPAIGNS.from); id <= Number(H.LIVE_CAMPAIGNS.to); id++) for (const kind of kinds) {
    try { H.refuseLiveCampaign(String(id), kind); } catch { refusals++; }
  }
  // Projection: the scheduler run against a simulated chain from --start (or now), at this quote.
  const startAt = options.startAt ?? Math.ceil(nowSeconds() / 600) * 600;
  const projection = H.projectRun({ plan, pack, quoteUsdPerXlm: quote, startAt, compressed: options.compressed });
  const spend = H.projectedSpend(projection, quote);
  const spendRows = online ? H.spendCheck(plan, spend, balances) : [];
  for (const row of spendRows) if (row.problem) report.blockers.push(`@${row.username}: ${row.problem}`);
  for (const [slug, image] of Object.entries(images)) {
    const missing = [...(image.photos.length ? [`${3 - image.ready} of 3 photos`] : []), ...(image.proof.length ? ["the proof image"] : [])];
    if (missing.length) report.blockers.push(`${slug}: ${missing.join(" and ")} missing or invalid; the cause does not start without all four`);
  }
  const currentSteps = H.buildSteps({ plan, chain: cache.chain, follows: cache.follows, now: nowSeconds(), imageProblems: images, skip: options.skip });

  if (options.json) {
    console.log(JSON.stringify({ quote, startAt, accounts: [...accounts.values()].map(item => ({ username: item.username, wallet: item.address, custody: item.custody, synthetic: item.synthetic })),
      images, steps: currentSteps, projection, spend: spendRows, blockers: report.blockers }, (_, value) => typeof value === "bigint" ? value.toString() : value, 2));
    return report.blockers.length === 0;
  }

  console.log(`Organizer history dry run · Stellar TESTNET · ${online ? "live reads, nothing written, nothing signed" : "offline"}`);
  for (const line of header) console.log(`  ${line}`);
  console.log(`  Quote: ${quoteNote}`);
  const synthetic = [...accounts.values()].filter(item => item.synthetic === true).length;
  const verified = [...accounts.values()].filter(item => item.custody === "verified").length;
  console.log(`  Accounts acted as: ${H.planAccounts(plan).length} · resolved ${accounts.size} · synthetic ${synthetic} · custody verified ${verified} · balances read ${[...balances.values()].filter(value => value !== null).length}`);
  if (live.length) { console.log("  Live causes (never touched; read only):"); for (let i = 0; i < live.length; i += 3) console.log(`    ${live.slice(i, i + 3).join(" · ")}`); }
  console.log(`  Guard: ${refusals}/${12 * kinds.length} live-cause actions refused (${kinds.join(", ")} on v2-42..v2-53)`);

  for (const [index, cause] of plan.causes.entries()) {
    const seed = seedCauses.get(cause.slug)!;
    const state = cache.chain[cause.slug] ?? H.emptyChainState();
    const gross = H.grossUsdNeeded(seed.goalCents, seed.organizerFeeBps);
    const goal = H.stroopsForUsd(H.centsText(seed.goalCents), quote);
    console.log(`\n[${index + 1}] ${cause.slug} · @${cause.organizer} (${accounts.get(cause.organizer)?.address ?? "?"}) · wave ${cause.wave}`);
    console.log(`    ${seed.title} · ${seed.category} · ${seed.location}`);
    console.log(`    goal ${usdText(seed.goalCents)} net → about ${xlm1(goal)} at create · organizer fee ${seed.organizerFeeBps / 100}% · gross needed ≈ ${money(gross)} · funding ${seed.fundingDays} days (closes early at goal)`);
    if (cause.edits) console.log(`    narrator edit: ${cause.edits.story?.map(edit => `"${edit.replace}"`).join(" ")}${cause.edits.about ? ` · about: "${cause.edits.about}"` : ""}`);
    for (const line of appChecks.get(cause.slug)!) console.log(`    ${line}`);
    const image = images[cause.slug];
    console.log(`    photos ${image.ready}/3 ready${image.photos.length ? ` (${image.photos.join("; ")})` : ""} · proof image ${image.proof.length ? image.proof.join("; ") : "ready"}`);
    console.log(`    on chain: ${state.campaignId ? `v2-${state.campaignId}` : cache.pendingCreate.has(cause.slug) ? "launch submitted (reconcile)" : "not created yet"}`);
    console.log("    donations, in the order they are sent:");
    const projected = new Map(projection.filter(step => step.slug === cause.slug && step.kind === "donate").map(step => [step.actor, step]));
    for (const [n, donation] of H.donationOrder(cause).entries()) {
      const step = projected.get(donation.username);
      const usd = step?.usd ?? donation.usd;
      const rater = cause.raters.find(item => item.username === donation.username);
      console.log(`      ${String(n + 1).padStart(2)} @${donation.username.padEnd(17)} ${(donation.role === "closer" ? `≈ $${usd}` : `$${usd}`).padEnd(10)} ≈ ${xlm1(H.stroopsForUsd(usd, quote)).padEnd(13)} `
        + `${donation.show ? "shows @username" : "Anonymous"}${rater ? ` · rates ${rater.stars}★` : ""}${donation.role === "closer" ? " · the remaining net + a 1% margin, computed at signing" : ""}`);
    }
    console.log("    ratings, each with its written comment (saved right after the rating is confirmed):");
    for (const rater of cause.raters) {
      const donor = cause.donors.find(item => item.username === rater.username)!;
      console.log(`      ${rater.stars}★ @${rater.username} (review shows ${donor.show ? `@${rater.username}` : "Anonymous"}): "${rater.comment}"`);
    }
    const note = H.proofNote(plan, cause);
    console.log(`    proof note (${note.length} chars): "${note}"`);
    const follows = plan.follows.filter(follow => follow.organizer === cause.organizer);
    console.log(`    followers of @${cause.organizer}: ${follows.length} (${(["rater", "donor", "fan"] as const).map(kind => `${follows.filter(f => f.kind === kind).length} ${kind}s`).join(", ")}): ${follows.map(f => f.follower).join(", ")}`);
  }

  console.log(`\nSchedule (projected from ${H.localTime(startAt, tz)} ${tz}; every time is anchored on a chain time; active hours ${plan.schedule.activeHours.from}:00-${plan.schedule.activeHours.to}:00):`);
  const day0 = H.localTime(projection[0]?.at ?? startAt, tz).slice(0, 10);
  const dayIndex = (seconds: number) => Math.round((Date.parse(`${H.localTime(seconds, tz).slice(0, 10)}T00:00:00Z`) - Date.parse(`${day0}T00:00:00Z`)) / 86_400_000);
  let currentDay = -1;
  const byDay = new Map<number, H.ProjectedStep[]>();
  for (const step of projection) { const d = dayIndex(step.at); byDay.set(d, [...byDay.get(d) ?? [], step]); }
  for (const step of projection) {
    const d = dayIndex(step.at);
    if (d !== currentDay) {
      currentDay = d;
      const list = byDay.get(d)!;
      const count = (kind: H.StepKind) => list.filter(item => item.kind === kind).length;
      console.log(`  D${d} ${H.localTime(step.at, tz).slice(0, 10)}: ${["create", "donate", "proof", "rate", "release", "follow"].map(kind => `${count(kind as H.StepKind)} ${kind}`).filter(text => !text.startsWith("0 ")).join(", ")}`);
    }
    const what = step.kind === "donate" ? `$${step.usd}${step.donation!.role === "closer" ? " (closer)" : ""}${step.donation!.role === "rater" ? " (rater)" : ""}`
      : step.kind === "rate" ? `${step.rater!.stars}★ + comment` : step.kind === "follow" ? `→ @${step.follow!.organizer} (${step.follow!.kind})` : step.kind === "release" ? "release_testnet" : "";
    console.log(`    ${H.localTime(step.at, tz).slice(11)} ${step.kind.padEnd(7)} ${step.slug.padEnd(26)} @${step.actor.padEnd(17)} ${what}`);
  }

  if (spendRows.length) {
    const totalPlanned = [...spend.values()].reduce((a, b) => a + b, 0n);
    const pool = [...balances.values()].reduce<bigint>((a, b) => a + (b ?? 0n), 0n);
    console.log(`\nSpend per account at $${quote.toFixed(4)}/XLM (caps ${plan.caps.maxShareOfBalance * 100}%, organizers ${plan.caps.organizerMaxShare * 100}%, keep ≥ ${plan.caps.minKeepXlm} XLM; network fees extra, < 1 XLM each):`);
    for (const row of spendRows) console.log(`  @${row.username.padEnd(17)} ${xlm1(row.plannedStroops).padStart(13)} of ${xlm1(row.balanceStroops).padStart(14)} = ${(row.share * 100).toFixed(1).padStart(5)}% · keeps ${xlm1(row.leftStroops)}${row.organizer ? " · organizer" : ""}${row.problem ? ` · PROBLEM ${row.problem}` : ""}`);
    console.log(`  Total ${xlm1(totalPlanned)} (${(Number(totalPlanned) / Number(pool) * 100).toFixed(1)}% of the ${xlm1(pool)} these ${balances.size} accounts hold) · ${spend.size} accounts give`);
  }
  const kindsCount = (kind: H.StepKind) => projection.filter(step => step.kind === kind).length;
  console.log(`\nActions: ${kindsCount("create")} creates, ${kindsCount("donate")} donations, ${kindsCount("proof")} proofs, ${kindsCount("rate")} ratings (+ ${kindsCount("rate")} comments), ${kindsCount("release")} releases (release_testnet), ${kindsCount("follow")} follows = ${projection.length} steps; ${projection.length - kindsCount("follow")} Testnet transactions`);
  console.log(`Comments through the app's save path (in memory): ${commentChecks.join(", ")}`);
  console.log(`Follow (in memory): ${followCheck}`);
  console.log(`Donate capture: ${captureLine}`);
  const done = currentSteps.filter(step => step.status === "done").length;
  console.log(`Current state: ${done}/${currentSteps.length} steps done on chain; due now: ${H.dueSteps(currentSteps).map(step => step.id).join(", ") || "none"}; blocked: ${currentSteps.filter(step => step.status === "blocked").length}`);
  for (const note of report.notes) console.log(`NOTE ${note}`);
  if (report.blockers.length) { console.log(`\nBLOCKING execute (${report.blockers.length}):`); for (const line of report.blockers) console.log(`  - ${line}`); }
  else console.log("\nNothing blocks execute.");
  return report.blockers.length === 0;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseHistoryArgs(argv);
  if (options === "help") { console.log(HELP); return true; }
  const pack = readSeedPack();
  const plan = readHistoryPlan(pack);
  return options.mode === "execute" ? execute(options, pack, plan) : dryRun(options, pack, plan);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(ok => { if (!ok) process.exitCode = 1; }, error => { console.error(message(error)); process.exitCode = 1; });
}
