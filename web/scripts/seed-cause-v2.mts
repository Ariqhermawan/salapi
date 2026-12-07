// Cause v2 seed pack runner (Stellar TESTNET only).
//
// It runs the app's own /create pipeline (app/cause-v1-actions.ts → lib/server/causeV1Drafts.ts → the pinned
// Cause v2 contract) for each cause in scripts/seed/causes.json: save draft → signed media upload → media
// finalize (sharp → JPEG manifest) → prepare (metadata JSON + sha256 + exact `create` arguments) → confirm
// (sign, submit) → reconcile. Only the request-bound identity is replaced: the organizer is resolved once from
// the username registry and the custodial wallet row instead of a browser cookie. See scripts/seed/README.md.
//
//   Dry run (default; no writes anywhere):
//     node --experimental-strip-types scripts/seed-cause-v2.mts --organizers meizasalsabila,primelendrow,carlovaldez,imam,marioraffael --fresh
//   Execute (writes Supabase rows/media and submits Testnet transactions as each organizer):
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --execute --organizers <a,b,c> --fresh --network testnet
//   Unlist a logged run's campaigns (default: the first run; the app's Settings manage path, signed by that organizer):
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --unlist-old [--from-run <runId>] --organizer imam [--execute --network testnet]
//   USDC (DESIGN.md PR-16): the 12 photo causes on the USDC deployment (route prefix v3), each by its fixed organizer:
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --deployment v3 [--execute --network testnet]
//   New v3 copies at 0 of causes already published on v3 (the earlier run's log stays as it is):
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --deployment v3 --only <slug,slug> --fresh [--execute --network testnet]
//   Hide (or, with --relist-v3, show again) v3 campaigns a USDC seed run published, each signed by its organizer:
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --unlist-v3 v3-1,v3-12 [--execute --network testnet]
//   A story listed only on Cause v2 (USDC_COVER_ORGANIZERS, drawn covers), on its own run:
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --deployment v3 --only surabaya-river-cleanup [--execute --network testnet]
//   After the flip has been stable for 72 h (or sooner, with --owner-waived-72h), hide the XLM copies v2-42..66 (--relist-xlm-copies is the rollback):
//     node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --unlist-xlm-copies [--execute --network testnet --flipped-at <ISO> [--owner-waived-72h]]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type * as ActionsModule from "../app/cause-v1-actions.ts";
import type * as ManageModule from "../app/cause-v2-actions.ts";
import type * as CauseV2Module from "../lib/server/causeCampaignV2.ts";
import type * as DraftsModule from "../lib/server/causeV1Drafts.ts";
import type * as StellarModule from "../lib/server/stellar.ts";
import type * as CauseV2ParseModule from "../lib/cause-campaign-v2.ts";
import type * as DeploymentsModule from "../lib/server/causeDeployments.ts";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import { SEED_PHOTO_MAX_BYTES, causeDraftForm, causeImageFiles, causeSummaryText, usd, validateCausePack, type CausePack, type SeedCause } from "./seed/cause-pack.ts";
import { createSeedIdentity, type SeedOrganizer, type SeedSigner } from "./seed/identity.ts";
import { createMemorySupabase, type MemorySupabase } from "./seed/memory-supabase.ts";
import { FIRST_RUN_ID, RUN_ID_PATTERN, USDC_COVER_ORGANIZERS, XLM_COPIES, XLM_COPIES_STABLE_MS, assertLoggedRun, assertLogWallets, assertStableSinceFlip, assignOrganizers, assignUsdcOrganizers, emptyLog,
  ensureRun, finishedInRun, freshRunId, migrateLog, planUnlist, planXlmCopies, repeatedCategories, runDraftIds, upsertEntry, upsertUnlist, usdcGoalUnits,
  usdcRunId, v3CopiesFromLog, type Assignment, type ChainState, type SeedLog } from "./seed/plan.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = resolve(here, "..");
export const PACK_PATH = resolve(here, "seed/causes.json");
export const LOG_PATH = resolve(here, "seed/seed-log.json");
/** The USDC deployment's own log: a seed log belongs to one contract. Its runs are named usdc-<hash>. */
export const USDC_LOG_PATH = resolve(here, "seed/seed-log-usdc.json");
/** The USDC deployment's issuer (Circle Testnet USDC), for the trustline preflight. */
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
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
type Manage = typeof ManageModule;
type CauseV2 = typeof CauseV2Module;
type Drafts = typeof DraftsModule;
type Stellar = typeof StellarModule;
type CauseV2Parse = typeof CauseV2ParseModule;

export type SeedOptions = {
  mode: "dry-run" | "execute";
  /** Set only by --organizer (kept for the single-organizer commands). */ organizer: string | null;
  /** Every organizer of this run, from --organizers or --organizer, in listed order. */ organizers: string[] | null;
  network: string | null; limit: number | null; only: string[] | null;
  delayMs: number; json: boolean; offline: boolean; quoteUsdPerXlm: number;
  fresh: boolean; runId: string | null; friendbotIfNeeded: boolean; unlistOld: boolean;
  /** --unlist-old reads its campaign ids from this logged run (--from-run; default FIRST_RUN_ID). */ fromRunId: string;
  /** --deployment: v2 (Cause v2, XLM; default) or v3 (the USDC deployment, the 12 photo causes, fixed organizers). */
  deployment: "v2" | "v3";
  /** --unlist-xlm-copies (true) or --relist-xlm-copies (false) on XLM_COPIES; null when neither. */ xlmCopies: boolean | null;
  /** --flipped-at: when Production switched to `default`; --unlist-xlm-copies --execute needs 72 h since. */ flippedAt: string | null;
  /** --owner-waived-72h: the owner chose to unlist before the 72 h (the fresh start, 2026-12-07); --flipped-at is still required. */
  waiveStableWait: boolean;
  /** --unlist-v3 (unlisted true) / --relist-v3 (false): v3 campaign ids a USDC seed run published; null when neither. */
  v3Visibility: { unlisted: boolean; ids: string[] } | null;
};

const HELP = `Cause v2 seed pack (Stellar Testnet only)
  --dry-run                 default: validate, build every metadata JSON/hash and create() argument, write nothing
  --organizers <a,b,c>      the Salapi @usernames that create the pack, in this order: ceil(n/k) causes each, the last
                            one gets the remainder, categories mixed; each cause pays out to its organizer
  --organizer <username>    one organizer for the whole pack (same as --organizers <username>)
  --fresh                   a new run: causes published by an earlier run are created again (the old campaigns stay
                            until --unlist-old); rerunning the same --fresh command resumes, never duplicates
  --run-id <id>             with --fresh: name the run instead of deriving it from the organizer list
  --unlist-old              set_unlisted(id, true) on every campaign one logged run (default: the first) created for
                            --organizer, through the app's Settings path (prepare → confirm), signed by that organizer
  --from-run <runId>        with --unlist-old: the logged run whose campaigns are unlisted (default ${FIRST_RUN_ID}); a run id
                            the seed log does not hold is refused
  --deployment v3           the USDC deployment (route prefix v3): the 12 causes with photos, each by its fixed organizer
                            (the simulation account of its v2-55..66 copy); exact USDC goals, no quote; log seed-log-usdc.json.
                            A cause in USDC_COVER_ORGANIZERS (drawn covers) joins only when --only names it.
                            Without --fresh a cause its organizer already published on v3 is skipped; with --fresh
                            (and --only) it is created again at 0 as run usdc-fresh-<hash> (or --run-id).
  --unlist-v3 <v3-1,v3-12>  set_unlisted(id, true) on these v3 campaigns, each signed by the organizer the USDC seed
                            log recorded for it, through the app's Settings path; an id the log does not hold is refused
  --relist-v3 <ids>         the rollback: set_unlisted(id, false) on the same ids
                            The run sets SALAPI_USDC_ROLLOUT=preview with the organizers' user ids in this process only.
  --unlist-xlm-copies       set_unlisted(id, true) on the XLM seed copies v2-42..66, each signed by its organizer through
                            the app's Settings path. Execute needs --flipped-at at least 72 h ago.
  --owner-waived-72h        with --unlist-xlm-copies: the owner waived the 72 h wait; --flipped-at is still required and logged
  --relist-xlm-copies       the rollback: set_unlisted(id, false) on the same list
  --flipped-at <ISO time>   when Production's SALAPI_USDC_ROLLOUT became default
  --friendbot-if-needed     execute: fund an organizer through Testnet Friendbot when its balance is short
  --offline                 dry run without any network read (placeholder organizer wallets and chain clock)
  --quote <usd-per-xlm>     dry-run XLM/USD quote used to convert goals (default ${DRY_RUN_QUOTE_USD_PER_XLM})
  --execute                 write: needs organizers, --network testnet and the env listed below
  --network testnet         required with --execute; anything else is refused
  --limit <N>               create (or unlist) at most N this run (already finished ones are skipped, not counted)
  --only <slug,slug>        restrict the run to these pack slugs
  --delay-ms <ms>           pause between transactions (default ${DEFAULT_DELAY_MS}, minimum ${MIN_DELAY_MS})
  --json                    print the full plan (including metadata JSON) as JSON
Execute reads only process env: ${EXECUTE_ENV.join(", ")} (required); ${OPTIONAL_ENV.join(", ")} (optional).
A dry run with the required env set also checks each organizer's custodial wallet row (read only).
Run it as: node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --execute --organizers <a,b> --fresh --network testnet`;

const USERNAME = /^[a-z0-9_]{3,32}$/;
const username = (value: string) => value.trim().replace(/^@/, "").toLowerCase();

export function parseSeedArgs(argv: string[]): SeedOptions | "help" {
  const options: SeedOptions = { mode: "dry-run", organizer: null, organizers: null, network: null, limit: null, only: null,
    delayMs: DEFAULT_DELAY_MS, json: false, offline: false, quoteUsdPerXlm: DRY_RUN_QUOTE_USD_PER_XLM,
    fresh: false, runId: null, friendbotIfNeeded: false, unlistOld: false, fromRunId: FIRST_RUN_ID, deployment: "v2", xlmCopies: null, flippedAt: null, waiveStableWait: false, v3Visibility: null };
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
    else if (flag === "--fresh") options.fresh = true;
    else if (flag === "--friendbot-if-needed") options.friendbotIfNeeded = true;
    else if (flag === "--unlist-old") options.unlistOld = true;
    else if (flag === "--unlist-xlm-copies") options.xlmCopies = true;
    else if (flag === "--relist-xlm-copies") options.xlmCopies = false;
    else if (flag === "--flipped-at") options.flippedAt = value(index++, flag).trim();
    else if (flag === "--owner-waived-72h") options.waiveStableWait = true;
    else if (flag === "--unlist-v3" || flag === "--relist-v3") {
      const ids = value(index++, flag).split(",").map(id => id.trim().toLowerCase().replace(/^v3-/, "")).filter(Boolean);
      if (!ids.length || ids.some(id => !/^[1-9]\d{0,9}$/.test(id))) throw new Error(`${flag} needs v3 campaign ids, e.g. v3-1,v3-12`);
      if (new Set(ids).size !== ids.length) throw new Error(`${flag} lists an id twice`);
      options.v3Visibility = { unlisted: flag === "--unlist-v3", ids };
    }
    else if (flag === "--deployment") {
      const key = value(index++, flag).trim().toLowerCase();
      if (key !== "v2" && key !== "v3") throw new Error("--deployment must be v2 (XLM) or v3 (USDC)");
      options.deployment = key;
    }
    else if (flag === "--run-id") options.runId = value(index++, flag).trim().toLowerCase();
    else if (flag === "--from-run") options.fromRunId = value(index++, flag).trim().toLowerCase();
    else if (flag === "--organizer") options.organizer = username(value(index++, flag));
    else if (flag === "--organizers") options.organizers = value(index++, flag).split(",").map(username).filter(Boolean);
    else if (flag === "--network") options.network = value(index++, flag).toLowerCase();
    else if (flag === "--limit") options.limit = Number(value(index++, flag));
    else if (flag === "--only") options.only = value(index++, flag).split(",").map(slug => slug.trim()).filter(Boolean);
    else if (flag === "--delay-ms") options.delayMs = Number(value(index++, flag));
    else if (flag === "--quote") { options.quoteUsdPerXlm = Number(value(index++, flag)); quoteGiven = true; }
    else throw new Error(`Unknown argument ${flag}. Use --help.`);
  }
  if (seen.has("--dry-run") && seen.has("--execute")) throw new Error("Choose --dry-run or --execute, not both");
  if (seen.has("--organizer") && seen.has("--organizers")) throw new Error("Use --organizer or --organizers, not both");
  if (options.organizer !== null) {
    if (!USERNAME.test(options.organizer)) throw new Error("--organizer must be a 3-32 character Salapi username");
    options.organizers = [options.organizer];
  }
  if (options.organizers !== null) {
    if (!options.organizers.length) throw new Error("--organizers needs at least one username");
    const bad = options.organizers.filter(name => !USERNAME.test(name));
    if (bad.length) throw new Error(`--organizers: ${bad.join(", ")} is not a 3-32 character Salapi username`);
    if (new Set(options.organizers).size !== options.organizers.length) throw new Error("--organizers lists a username twice");
  }
  if (options.limit !== null && (!Number.isSafeInteger(options.limit) || options.limit < 1)) throw new Error("--limit must be a positive whole number");
  if (!Number.isSafeInteger(options.delayMs) || options.delayMs < MIN_DELAY_MS) throw new Error(`--delay-ms must be at least ${MIN_DELAY_MS}`);
  if (!Number.isFinite(options.quoteUsdPerXlm) || options.quoteUsdPerXlm <= 0 || options.quoteUsdPerXlm > 100) throw new Error("--quote must be a positive USD price");
  if (options.network !== null && options.network !== "testnet") throw new Error("Only --network testnet is supported. Salapi never seeds Mainnet.");
  if (options.runId !== null && !options.fresh) throw new Error("--run-id needs --fresh");
  if (options.fresh && options.organizers) freshRunId(options.organizers, options.runId, []); // validates --run-id
  if (seen.has("--from-run")) {
    if (!options.unlistOld) throw new Error("--from-run needs --unlist-old");
    if (!RUN_ID_PATTERN.test(options.fromRunId)) throw new Error("--from-run must be a logged run id (2-48 lowercase letters, digits or dashes)");
  }
  if (options.unlistOld) {
    if (options.organizers?.length !== 1) throw new Error("--unlist-old needs exactly one --organizer <username>");
    if (options.fresh || options.only || options.offline || options.friendbotIfNeeded || quoteGiven)
      throw new Error("--unlist-old takes only --organizer, --from-run, --limit, --delay-ms, --json, --execute and --network");
  }
  if (seen.has("--unlist-xlm-copies") && seen.has("--relist-xlm-copies")) throw new Error("Choose --unlist-xlm-copies or --relist-xlm-copies, not both");
  if (options.flippedAt !== null && options.xlmCopies !== true) throw new Error("--flipped-at needs --unlist-xlm-copies");
  if (options.waiveStableWait && options.xlmCopies !== true) throw new Error("--owner-waived-72h needs --unlist-xlm-copies");
  if (seen.has("--unlist-v3") && seen.has("--relist-v3")) throw new Error("Choose --unlist-v3 or --relist-v3, not both");
  if (options.v3Visibility) {
    const allowed = new Set(["--unlist-v3", "--relist-v3", "--limit", "--delay-ms", "--json", "--execute", "--dry-run", "--network"]);
    const extra = [...seen].filter(flag => !allowed.has(flag));
    if (extra.length) throw new Error(`--${options.v3Visibility.unlisted ? "unlist" : "relist"}-v3 takes only --limit, --delay-ms, --json, --execute and --network (not ${extra.join(", ")})`);
    if (options.mode === "execute" && options.network !== "testnet") throw new Error("--execute needs --network testnet");
    return options;
  }
  if (options.xlmCopies !== null) {
    const allowed = new Set(["--unlist-xlm-copies", "--relist-xlm-copies", "--flipped-at", "--owner-waived-72h", "--limit", "--delay-ms", "--json", "--execute", "--dry-run", "--network"]);
    const extra = [...seen].filter(flag => !allowed.has(flag));
    if (extra.length) throw new Error(`--${options.xlmCopies ? "unlist" : "relist"}-xlm-copies takes only --flipped-at, --limit, --delay-ms, --json, --execute and --network (not ${extra.join(", ")})`);
    if (options.mode === "execute" && options.network !== "testnet") throw new Error("--execute needs --network testnet");
    return options;
  }
  if (options.deployment === "v3") {
    if (options.organizers || options.unlistOld || quoteGiven)
      throw new Error("--deployment v3 assigns each photo cause to its fixed organizer and names its own usdc- run; "
        + "it takes no --organizer(s), --unlist-old or --quote");
    // A fresh copy is always a deliberate pick: --fresh without --only would copy all 12 again.
    if (options.fresh && !options.only) throw new Error("--deployment v3 --fresh needs --only <slug,slug> (the causes to copy again at 0)");
    if (options.runId !== null) freshRunId([], options.runId); // validates --run-id
    if (options.mode === "execute" && options.network !== "testnet") throw new Error("--execute needs --network testnet");
    if (options.mode === "execute" && options.offline) throw new Error("--offline is dry-run only");
    return options;
  }
  if (options.mode === "execute") {
    if (!options.organizers) throw new Error("--execute needs --organizer <username> or --organizers <a,b,c>");
    if (options.network !== "testnet") throw new Error("--execute needs --network testnet");
    if (options.offline || quoteGiven) throw new Error("--offline and --quote are dry-run only; execute uses the live Testnet ledger and quote");
  }
  return options;
}

export function readSeedPack(path = PACK_PATH): CausePack {
  const pack = JSON.parse(readFileSync(path, "utf8")) as CausePack;
  const problems = validateCausePack(pack);
  if (problems.length) throw new Error(`The seed pack is invalid:\n  ${problems.join("\n  ")}`);
  for (const cause of pack.causes) for (const image of [...cause.images, ...cause.photos?.map(photo => photo.file) ?? []])
    if (!existsSync(resolve(dirname(path), image))) throw new Error(`${cause.slug}: missing image ${image}.`);
  return pack;
}

export function selectCauses(pack: CausePack, only: string[] | null): SeedCause[] {
  if (!only) return pack.causes;
  const unknown = only.filter(slug => !pack.causes.some(cause => cause.slug === slug));
  if (unknown.length) throw new Error(`Unknown --only slug: ${unknown.join(", ")}`);
  return pack.causes.filter(cause => only.includes(cause.slug));
}

/** The v3 run's causes: the selected causes (--only) that have photos, and the USDC_COVER_ORGANIZERS causes that --only
 *  names, each with its fixed organizer, in pack order. Without --only the run stays the 12 photo causes. */
export function assignUsdcCauses(pack: CausePack, only: string[] | null): Assignment[] {
  const selected = new Set(selectCauses(pack, only).map(cause => cause.slug));
  const covers = Object.fromEntries(Object.entries(USDC_COVER_ORGANIZERS).filter(([slug]) => only?.includes(slug)));
  const chosen = assignUsdcOrganizers(pack.causes, undefined, covers).filter(item => selected.has(item.slug));
  if (!chosen.length) throw new Error("--deployment v3 seeds only causes with photos; --only selected none");
  return chosen;
}

/** The distinct organizers of a run, in first-assignment order. */
export const runOrganizers = (assignments: readonly Assignment[]) => [...new Set(assignments.map(item => item.organizer))];

/**
 * --deployment v3 runs the app as in `preview` for exactly these accounts, in this process only, so the app's own
 * create path (currentCauseDeployment) picks the USDC deployment for them. Public lists stay unchanged: the
 * Production switch is never touched. In `default` every account already creates on v3, so nothing changes.
 */
export function enterUsdcPreview(ownerIds: readonly string[], env: Record<string, string | undefined> = process.env) {
  if (env.SALAPI_USDC_ROLLOUT?.trim() === "default") return "default" as const;
  const owners = new Set((env.SALAPI_USDC_ROLLOUT_OWNERS ?? "").split(",").map(value => value.trim()).filter(Boolean));
  for (const id of ownerIds) owners.add(id);
  env.SALAPI_USDC_ROLLOUT = "preview";
  env.SALAPI_USDC_ROLLOUT_OWNERS = [...owners].join(",");
  return "preview" as const;
}

/** The run's causes and their organizers: assigned over the selected causes only (--only), in pack order. */
export function assignCauses(pack: CausePack, organizers: string[], only: string[] | null): Assignment[] {
  const selected = selectCauses(pack, only);
  const indexOf = new Map(pack.causes.map((cause, index) => [cause.slug, index]));
  return assignOrganizers(selected, organizers).map(item => ({ ...item, packIndex: indexOf.get(item.slug)! }));
}

export function siteOrigin(value = process.env.NEXT_PUBLIC_SITE_URL): string {
  const url = new URL(value || DEFAULT_SITE_URL);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/"
    || /^(localhost|127\.|\[::1\])/.test(url.hostname)) throw new Error("NEXT_PUBLIC_SITE_URL must be the public https origin the catalog serves (e.g. https://salapi.app)");
  return url.origin;
}

function readImages(cause: SeedCause) {
  return causeImageFiles(cause).map(image => {
    const bytes = readFileSync(resolve(dirname(PACK_PATH), image));
    const type = IMAGE_TYPES[image.split(".").pop()!.toLowerCase()];
    if (!type) throw new Error(`${cause.slug}: unsupported image type ${image}`);
    if (image.startsWith("photos/") && bytes.byteLength > SEED_PHOTO_MAX_BYTES) throw new Error(`${cause.slug}: ${image} is larger than 400 KB`);
    return { image, bytes, type, size: bytes.byteLength };
  });
}

const fail = (step: string, result: { ok: boolean; error?: string }): never => {
  throw new Error(`${step}: ${result.ok ? "unexpected result" : result.error ?? "failed"}`);
};

// ── Runtime: the app modules with the identity (and, in a dry run, every write) replaced ─────────────────
type Deployments = typeof DeploymentsModule;
type Deployment = ReturnType<Deployments["requireCauseDeployment"]>;

export type SeedRuntime = {
  mode: "dry-run" | "execute";
  /** The pinned deployment this runtime creates on (lib/server/causeDeployments.ts); never chosen by env. */
  deployment: Deployment;
  actions: Actions; causeV2: CauseV2; drafts: Drafts; stellar: Stellar; parse: CauseV2Parse;
  /** app/cause-v2-actions (the Settings manage path), loaded on first use. */ manage: () => Manage;
  admin: { storage: { from(bucket: string): { uploadToSignedUrl(path: string, token: string, body: Buffer, options: { contentType: string; upsert: boolean }): Promise<{ error: unknown }> } } };
  memory: MemorySupabase | null;
  prepared: Array<{ source: string; contractId: string; method: string; args: xdr.ScVal[] }>;
};

export function createSeedRuntime(input: {
  mode: "dry-run" | "execute"; organizer: SeedOrganizer; signer: () => Promise<SeedSigner>;
  /** v2 (Cause v2, XLM; default) or v3 (USDC). v3 needs this organizer in the process's USDC preview (enterUsdcPreview). */
  deployment?: "v2" | "v3";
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
  const deployment = loader.load<Deployments>("lib/server/causeDeployments").requireCauseDeployment(input.deployment ?? "v2");
  return { mode: input.mode, deployment, actions, causeV2: loader.load<CauseV2>("lib/server/causeCampaignV2"), drafts: loader.load<Drafts>("lib/server/causeV1Drafts"),
    stellar: loader.load<Stellar>("lib/server/stellar"), parse: loader.load<CauseV2Parse>("lib/cause-campaign-v2"),
    manage: () => loader.load<Manage>("app/cause-v2-actions"), admin, memory, prepared };
}

/** Steps 1-4 of /create for one cause: draft, signed uploads, media finalize, launch prepare. */
export async function prepareCause(runtime: SeedRuntime, organizer: SeedOrganizer, cause: SeedCause,
  options: { draftId?: string | null; launchAt?: Date; onDraft?: (draftId: string) => void } = {}) {
  const form = causeDraftForm(cause, { payout: organizer.username, launchAt: options.launchAt ?? new Date() });
  // Every step names the deployment's contract, as /create does; the app refuses one this account does not create on.
  const contractId = runtime.deployment.contractId;
  if (!contractId) throw new Error(`Cause ${runtime.deployment.key} is not configured.`);
  const saved = await runtime.actions.causeV2SaveDraft(organizer.ownerId, options.draftId ?? null, form, contractId);
  if (!saved.ok) fail("Save draft", saved);
  const draftId = (saved as { draftId: string }).draftId;
  options.onDraft?.(draftId);
  const files = readImages(cause);
  const tickets = await runtime.actions.causeV2CreateUploadTickets(organizer.ownerId, draftId, files.map(file => ({ type: file.type, size: file.size })), [], true, contractId);
  if (!tickets.ok) fail("Upload tickets", tickets);
  const publicTickets = (tickets as { publicTickets: Array<{ path: string; token: string; type: string; size: number }> }).publicTickets;
  if (publicTickets.length !== files.length) throw new Error("Upload tickets: the ticket count changed");
  for (const [index, ticket] of publicTickets.entries()) {
    const uploaded = await runtime.admin.storage.from(MEDIA_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, files[index].bytes,
      { contentType: files[index].type, upsert: false });
    if (uploaded.error) throw new Error(`Upload ${files[index].image}: the signed upload was refused`);
  }
  const finalized = await runtime.actions.causeV2FinalizeMedia(organizer.ownerId, draftId, 0, contractId);
  if (!finalized.ok) fail("Finalize media", finalized);
  const prepared = await runtime.actions.causeV2PreparePublish(organizer.ownerId, draftId, contractId);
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
  const goalUnits = decoded.terms.reduce((sum, term) => sum + BigInt(term.amountStroops), 0n);
  return {
    index: index + 1, slug: cause.slug, title: cause.title, category: cause.category, location: cause.location, country: cause.country,
    asset: runtime.deployment.asset, goalUnits: goalUnits.toString(),
    /** USDC: the on-chain goal is the USD goal exactly (cents x 100,000). XLM goals depend on the quote. */
    goalExact: runtime.deployment.asset === "USDC" ? goalUnits === usdcGoalUnits(cause.goalCents) : null,
    tokenMatches: decoded.config.token === runtime.deployment.tokenSac,
    metadataNamespace: runtime.deployment.apiNamespace,
    goalUsd: usd(cause.goalCents), organizerFeeBps: cause.organizerFeeBps, recurring: cause.recurring, fundingDeadline: launch.form.fundingDeadline,
    stages: launch.form.stages, images: causeImageFiles(cause), imageSource: cause.photos?.length ? "photos" as const : "covers" as const,
    uploads: readImages(cause).map(file => ({ file: file.image, type: file.type, sizeBytes: file.size })), alts: cause.photos?.map(photo => photo.alt) ?? [],
    draftId: launch.draftId,
    media: launch.media.map(file => ({ mimeType: file.mimeType, sizeBytes: file.sizeBytes, width: file.width, height: file.height, sha256: file.sha256, cover: file.cover === true })),
    metadataUri: decoded.metadataUri, metadataHash: launch.metadataHash, metadataBytes: Buffer.byteLength(metadataJson), metadataJson,
    onChainSummary: decoded.summary, summaryMatchesPack: decoded.summary === causeSummaryText(cause.story),
    contractId: call.contractId, source: call.source, create: decoded,
    catalogAccepted: !!projected && projected.coverSrc === launch.media.find(file => file.cover)?.url && projected.location === cause.location
      && decoded.metadataUri.includes(`/api/public/${runtime.deployment.apiNamespace}/metadata/`),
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

/** The organizer's Circle Testnet USDC trustline, from Horizon. A missing one blocks only a later release (payout),
 *  never creating or donating, so the preflight reports it and does not refuse (DESIGN PR-16). */
export async function usdcTrustline(wallet: string): Promise<"authorized" | "not authorized" | "missing" | "no account"> {
  const response = await fetch(`https://horizon-testnet.stellar.org/accounts/${wallet}`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (response.status === 404) return "no account";
  if (!response.ok) throw new Error(`Horizon Testnet returned ${response.status} for the organizer account.`);
  const account = await response.json() as { balances?: Array<{ asset_code?: string; asset_issuer?: string; is_authorized?: boolean }> };
  const line = account.balances?.find(item => item.asset_code === "USDC" && item.asset_issuer === USDC_ISSUER);
  return !line ? "missing" : line.is_authorized === false ? "not authorized" : "authorized";
}

/** [C14] What the catalog shows for the organizer: their own uploaded photo, their Google photo, or initials. The
 *  app's own rule (lib/account-photo.ts accountPhotoSource) on the auth user; read only. Never a generated image. */
export function organizerPhotoState(source: { kind: string }): "custom photo" | "Google photo" | "initials" {
  return source.kind === "custom" ? "custom photo" : source.kind === "google" ? "Google photo" : "initials";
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
      if (transaction.status === "SUCCESS") fees.push(BigInt(transaction.resultXdr.feeCharged.toString())); // SDK 17: a bigint field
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

function metadataOrigins(campaigns: ChainCampaign[], namespace = "cause-campaign-v2") {
  return [...new Set(campaigns.flatMap(campaign => {
    try { const url = new URL(campaign.metadataUri); return url.pathname.startsWith(`/api/public/${namespace}/metadata/`) ? [url.origin] : []; }
    catch { return []; }
  }))];
}

/** Metadata origins already published. v3 starts empty, so Cause v2's published origins (same site) count too. */
async function knownOrigins(stellar: Stellar, target: Deployment, campaigns: ChainCampaign[]) {
  const own = metadataOrigins(campaigns, target.apiNamespace);
  if (target.key === "v2") return own;
  return [...new Set([...own, ...metadataOrigins(await scanCampaigns(stellar, stellar.CONTRACTS.causeCampaignV2))])];
}

/** Recent create fees on this contract; while it has none (v3 before its first cause), Cause v2's (same WASM). */
async function createFeeSample(stellar: Stellar, contractId: string) {
  const fees = await recentCreateFees(stellar, contractId);
  return fees.length || contractId === stellar.CONTRACTS.causeCampaignV2 ? fees : recentCreateFees(stellar, stellar.CONTRACTS.causeCampaignV2);
}

export function balanceCheck(balance: bigint | null, creates: number, fees: bigint[]) {
  const perCreate = fees.length ? fees.reduce((max, fee) => fee > max ? fee : max, 0n) : FALLBACK_CREATE_FEE_STROOPS;
  const required = BigInt(creates) * perCreate * 2n + ACCOUNT_RESERVE_STROOPS;
  return { exists: balance !== null, balanceStroops: balance?.toString() ?? null, perCreateFeeStroops: perCreate.toString(),
    feeSource: fees.length ? `max of ${fees.length} recent Cause v2 create transaction(s)` : "fallback estimate (no recent create visible to RPC)",
    plannedCreates: creates, requiredStroops: required.toString(), enough: balance !== null && balance >= required };
}

const xlm = (stroops: string | bigint | null) => stroops === null ? "n/a" : `${(Number(BigInt(stroops)) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 })} XLM`;

// ── Seed log ───────────────────────────────────────────────────────────────────────────────────────────
export type { SeedLog, SeedLogEntry } from "./seed/plan.ts";

function readLog(path: string, contractId: string, origin: string): SeedLog {
  return existsSync(path) ? migrateLog(JSON.parse(readFileSync(path, "utf8")), contractId) : emptyLog(contractId, origin);
}
function writeLog(path: string, log: SeedLog) {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(log, null, 2)}\n`, { mode: 0o644 });
  renameSync(`${path}.tmp`, path);
}

/** What an execute run must do for one cause, given the organizer's draft rows and on-chain campaigns.
 *  Published → skip. Submitted → reconcile (never resubmit). On chain without a publication row → stop for a human.
 *  An unfinished seed draft is resumed; otherwise a new draft is created.
 *  With `runDrafts` (a --fresh run) only the draft rows this run logged count for skip, reconcile and resume, so a
 *  cause an earlier run published is created again; a same-title campaign is a conflict only when no publication
 *  row of any run explains it. */
export function classifyExisting(cause: Pick<SeedCause, "title">, rows: Array<Record<string, unknown>>, campaigns: ChainCampaign[], wallet: string,
  runDrafts: ReadonlySet<string> | null = null):
  { kind: "published"; draftId: string; campaignId: string; transactionHash: string } | { kind: "submitted"; draftId: string }
  | { kind: "conflict"; campaignIds: string[] } | { kind: "resume"; draftId: string } | { kind: "new" } {
  const titled = rows.filter(row => (row.form_data as Record<string, unknown> | null)?.title === cause.title);
  const mine = runDrafts ? titled.filter(row => runDrafts.has(String(row.draft_id))) : titled;
  const published = mine.find(row => row.status === "published");
  if (published) return { kind: "published", draftId: String(published.draft_id), campaignId: String(published.campaign_id), transactionHash: String(published.transaction_hash) };
  const submitted = mine.find(row => row.status === "submitted");
  if (submitted) return { kind: "submitted", draftId: String(submitted.draft_id) };
  const explained = new Set(titled.filter(row => row.status === "published" && row.campaign_id != null).map(row => String(row.campaign_id)));
  const onChain = campaigns.filter(campaign => campaign.creator === wallet && campaign.title === cause.title && !explained.has(campaign.id));
  if (onChain.length) return { kind: "conflict", campaignIds: onChain.map(campaign => campaign.id) };
  const unfinished = mine.find(row => ["draft", "media_uploaded", "prepared", "failed"].includes(String(row.status)));
  return unfinished ? { kind: "resume", draftId: String(unfinished.draft_id) } : { kind: "new" };
}

// ── Organizers ─────────────────────────────────────────────────────────────────────────────────────────
// The service-role client the app itself uses (lib/supabase/admin.ts); typed loosely because it is loaded at run time.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ServiceClient = { from(table: string): any; auth: { admin: { getUserById(id: string): Promise<{ data: { user: { id: string; is_anonymous?: boolean } | null }; error: unknown }> } } };
type Custody = { admin: ServiceClient; decryptSecret(blob: string): string; photoSource(user: unknown): { kind: string } };
export type ResolvedOrganizer = SeedOrganizer & { custody: "verified" | "not checked"; signer: (() => Promise<SeedSigner>) | null;
  /** [C14] With custody: what the catalog shows for this organizer. */ photo: ReturnType<typeof organizerPhotoState> | null };

const DRY_OWNER_ID = "00000000-0000-4000-8000-00000000d1a7";
const placeholderWallet = (name: string) => Keypair.fromRawEd25519Seed(createHash("sha256").update(`salapi-cause-seed-dry-run:${name}`).digest()).publicKey();
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function loadCustody(loader: ReturnType<typeof createAppModuleLoader>): Custody {
  const admin = loader.load<{ createSupabaseAdmin(): ServiceClient }>("lib/supabase/admin").createSupabaseAdmin();
  const walletCrypto = loader.load<{ decryptSecret(blob: string): string }>("lib/server/walletCrypto");
  const photos = loader.load<{ accountPhotoSource(user: unknown): { kind: string } }>("lib/account-photo");
  return { admin, decryptSecret: blob => walletCrypto.decryptSecret(blob), photoSource: user => photos.accountPhotoSource(user) };
}

/** Username registry → wallet; with custody: exactly one `public.wallets` row → non-anonymous auth user → the
 *  custodial key decrypts to that wallet. Reads only. The secret never leaves the signer closure. */
export async function resolveOrganizer(stellar: Stellar, name: string, custody: Custody | null): Promise<ResolvedOrganizer> {
  const wallet = await resolveRegisteredWallet(stellar, name);
  if (!custody) return { ownerId: DRY_OWNER_ID, address: wallet, username: name, custody: "not checked", signer: null, photo: null };
  const owners = await custody.admin.from("wallets").select("user_id,public_key").eq("public_key", wallet).limit(2);
  if (owners.error || !Array.isArray(owners.data) || owners.data.length !== 1) throw new Error(`No single custodial wallet row holds @${name}'s registered wallet ${wallet}.`);
  const ownerId = String(owners.data[0].user_id);
  const user = await custody.admin.auth.admin.getUserById(ownerId);
  if (user.error || !user.data.user || user.data.user.is_anonymous !== false) throw new Error(`@${name}'s wallet owner is not a signed-up (non-anonymous) Salapi account.`);
  const signer = async (): Promise<SeedSigner> => {
    const row = await custody.admin.from("wallets").select("public_key,secret_cipher").eq("user_id", ownerId).maybeSingle();
    if (row.error || row.data?.public_key !== wallet || typeof row.data?.secret_cipher !== "string") throw new Error(`@${name}'s custodial wallet row is unavailable.`);
    let secret: string;
    try { secret = custody.decryptSecret(row.data.secret_cipher); if (Keypair.fromSecret(secret).publicKey() !== wallet) throw new Error("mismatch"); }
    catch { throw new Error(`@${name}'s custodial key does not open to the registered wallet.`); }
    return { publicKey: wallet, secret, demo: false };
  };
  await signer(); // fail before any write if the custody key cannot be opened; the secret is never logged
  return { ownerId, address: wallet, username: name, custody: "verified", signer, photo: organizerPhotoState(custody.photoSource(user.data.user)) };
}

/** Testnet Friendbot. Only used by execute with --friendbot-if-needed, after the RPC proved it is Testnet. */
async function friendbot(wallet: string) {
  const response = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(wallet)}`, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  return response.ok;
}

type OrganizerReport = { username: string; resolved: boolean; error: string | null; wallet: string | null; custody: string;
  assigned: number; skipped: string[]; check: ReturnType<typeof balanceCheck> | null;
  /** v3 only: the USDC trustline (needed later for a release, not to create). */ trustline?: string;
  /** [C14] custom photo, Google photo or initials; null without the service-role env. */ photo?: string | null };

function printAssignment(assignments: Assignment[], status: (item: Assignment) => string, runLabel: string) {
  console.log(`\nAssignment (${runLabel}):`);
  console.log(`  ${"#".padStart(2)}  ${"slug".padEnd(28)} ${"category".padEnd(17)} ${"organizer".padEnd(15)} plan`);
  for (const item of assignments)
    console.log(`  ${String(item.packIndex + 1).padStart(2)}  ${item.slug.padEnd(28)} ${item.category.padEnd(17)} @${item.organizer.padEnd(14)} ${status(item)}`);
  const repeats = repeatedCategories(assignments);
  console.log(repeats.length ? `  WARNING: repeated categories ${repeats.map(item => `@${item.organizer}/${item.category}`).join(", ")}` : "  No organizer holds both causes of a category.");
}

function printOrganizer(report: OrganizerReport, friendbotFlag: boolean) {
  if (!report.resolved) { console.log(`  @${report.username}: ${report.error ? `NOT RESOLVED: ${report.error}` : "not checked (offline)"}`); return; }
  const check = report.check!;
  console.log(`  @${report.username}: ${report.wallet} · custody ${report.custody}`
    + ` · photo ${report.photo ?? "not checked (service-role env unset)"}${report.trustline ? ` · USDC trustline ${report.trustline}` : ""}`);
  console.log(`      account ${check.exists ? "exists" : "MISSING"} on Testnet · balance ${xlm(check.balanceStroops)} · ${check.plannedCreates} of ${report.assigned} assigned to create`
    + `${report.skipped.length ? ` (${report.skipped.length} skipped)` : ""} · needs about ${xlm(check.requiredStroops)} (${xlm(check.perCreateFeeStroops)} each, x2 + reserve) · `
    + `${check.enough ? "ENOUGH" : `NOT ENOUGH${friendbotFlag ? " (execute would ask Friendbot)" : " (fund it, or pass --friendbot-if-needed to execute)"}`}`);
}

// ── Main ───────────────────────────────────────────────────────────────────────────────────────────────
async function dryRun(options: SeedOptions, pack: CausePack) {
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const usdc = options.deployment === "v3";
  const chosen = usdc ? assignUsdcCauses(pack, options.only) : assignCauses(pack, options.organizers ?? ["seed_organizer"], options.only);
  const organizers = usdc ? runOrganizers(chosen) : options.organizers ?? ["seed_organizer"];
  // v3 without --fresh: a cause its organizer already published on v3 is skipped, whatever run published it.
  const fresh = options.fresh;
  const runId = usdc ? usdcRunId(chosen, options.fresh, options.runId) : options.fresh ? freshRunId(organizers, options.runId, chosen.map(item => item.slug)) : FIRST_RUN_ID;
  const logPath = usdc ? USDC_LOG_PATH : LOG_PATH;
  const base = createAppModuleLoader(WEB_ROOT, {});
  const readOnly = base.load<Stellar>("lib/server/stellar");
  const target = base.load<Deployments>("lib/server/causeDeployments").requireCauseDeployment(options.deployment);
  const contractId = target.contractId;
  if (!contractId) throw new Error(`Cause ${target.key} is not configured.`);
  const online = !options.offline && (usdc || !!options.organizers);
  let campaigns: ChainCampaign[] = [], origins: string[] = [], fees: bigint[] = [];
  let log = emptyLog(contractId, process.env.NEXT_PUBLIC_SITE_URL!);
  let custody: Custody | null = null;
  const envSet = EXECUTE_ENV.every(name => process.env[name]?.trim()) && process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1";
  if (online) {
    await assertTestnet(readOnly);
    campaigns = await scanCampaigns(readOnly, contractId);
    origins = await knownOrigins(readOnly, target, campaigns);
    fees = await createFeeSample(readOnly, contractId);
    if (existsSync(logPath)) log = migrateLog(JSON.parse(readFileSync(logPath, "utf8")), contractId);
    if (envSet) custody = loadCustody(base);
  }
  const resolved = new Map<string, ResolvedOrganizer>();
  const reports = new Map<string, OrganizerReport>();
  for (const name of organizers) {
    const report: OrganizerReport = { username: name, resolved: false, error: null, wallet: null, assigned: chosen.filter(item => item.organizer === name).length,
      custody: custody ? "not checked" : "not checked (service-role / WALLET_ENC_KEY env unset)", skipped: [], check: null };
    if (online) {
      try {
        const organizer = await resolveOrganizer(readOnly, name, custody);
        resolved.set(name, organizer);
        Object.assign(report, { resolved: true, wallet: organizer.address, photo: organizer.photo,
          custody: organizer.custody === "verified" ? "verified (one wallet row, non-anonymous user, key opens to the wallet)" : report.custody });
        if (usdc) report.trustline = await usdcTrustline(organizer.address);
      } catch (error) { report.error = message(error); }
    }
    reports.set(name, report);
  }
  // Skip rule: a --fresh run skips only what this run already published (seed log); otherwise any same-title campaign
  // this organizer has on chain.
  const skipReason = (item: Assignment): string | null => {
    const organizer = resolved.get(item.organizer);
    if (!organizer) return null;
    if (fresh) return finishedInRun(log, runId, item.organizer).has(item.slug) ? `already published in run ${runId}` : null;
    const live = campaigns.find(campaign => campaign.creator === organizer.address && campaign.title === item.title);
    return live ? `already live as ${target.key}-${live.id}` : null;
  };
  const skipped = new Map(chosen.flatMap(item => { const reason = skipReason(item); return reason ? [[item.slug, reason] as const] : []; }));
  const toCreate = chosen.filter(item => !skipped.has(item.slug)).slice(0, options.limit ?? chosen.length);
  for (const report of reports.values()) {
    report.skipped = chosen.filter(item => item.organizer === report.username && skipped.has(item.slug)).map(item => item.slug);
    const organizer = resolved.get(report.username);
    if (organizer) report.check = balanceCheck(await accountBalance(organizer.address), toCreate.filter(item => item.organizer === report.username).length, fees);
  }
  // v3: the app creates on the USDC deployment only for accounts in its preview (this process's env, never Production's).
  const phase = usdc ? enterUsdcPreview([...new Set(organizers.map(name => resolved.get(name)?.ownerId ?? DRY_OWNER_ID))]) : null;
  // Each organizer gets its own runtime (identity) over its own in-memory store.
  const now = BigInt(Math.floor(Date.now() / 1000));
  const runtimes = new Map<string, { runtime: SeedRuntime; organizer: SeedOrganizer }>();
  const runtimeFor = (name: string) => {
    const cached = runtimes.get(name);
    if (cached) return cached;
    const live = resolved.get(name);
    const organizer: SeedOrganizer = live ? { ownerId: live.ownerId, address: live.address, username: name }
      : { ownerId: DRY_OWNER_ID, address: placeholderWallet(name), username: name };
    const runtime = createSeedRuntime({ mode: "dry-run", organizer, signer: async () => { throw new Error("A dry run never signs."); },
      deployment: options.deployment, quoteUsdPerXlm: options.quoteUsdPerXlm, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
      offlineChain: live ? undefined : (id, method) => {
        if (method === "version") return 2;
        if (method === "token") return target.tokenSac;
        if (method === "clock") return now;
        if (method === "resolve") return organizer.address;
        if (method === "username_of") return name;
        throw new Error(`Offline dry run has no answer for ${method} on ${id}`);
      } });
    const entry = { runtime, organizer };
    runtimes.set(name, entry);
    return entry;
  };
  const plans: Array<CausePlan & { organizer: string; organizerWallet: string; placeholderWallet: boolean }> = [];
  for (const item of toCreate) {
    const { runtime, organizer } = runtimeFor(item.organizer);
    const cause = pack.causes[item.packIndex];
    plans.push({ ...await planCause(runtime, organizer, cause, item.packIndex), organizer: item.organizer, organizerWallet: organizer.address,
      placeholderWallet: !resolved.has(item.organizer) });
  }
  const writes = [...runtimes.values()].reduce((sum, entry) => sum + entry.runtime.memory!.memory.writes().length, 0);
  const createSet = new Set(toCreate.map(item => item.slug));
  const status = (item: Assignment) => skipped.has(item.slug) ? `skip: ${skipped.get(item.slug)}` : createSet.has(item.slug) ? "create" : "not this run (--limit/--only)";
  const runLabel = usdc ? `USDC run ${runId} on ${target.key}: fixed organizers, one cause each${fresh ? "; --fresh: causes already on v3 are created again at 0" : ""}` : options.fresh
    ? `--fresh run ${runId}: earlier runs' campaigns are created again` : `run ${FIRST_RUN_ID} rules: same-title live campaigns are skipped`;
  const summary = { mode: "dry-run", network: "testnet", chain: online ? "live Testnet reads (registry, contract, clock, Horizon); writes replaced" : "offline: placeholder organizer wallets and local clock",
    deployment: target.key, asset: target.asset, usdcRolloutInThisProcess: phase,
    contractId, siteOrigin: process.env.NEXT_PUBLIC_SITE_URL, knownMetadataOrigins: origins, runId, fresh,
    organizers: [...reports.values()], assignment: chosen.map(item => ({ slug: item.slug, category: item.category, organizer: item.organizer, plan: status(item) })),
    quoteUsdPerXlm: usdc ? null : options.quoteUsdPerXlm, causes: plans.length,
    goalsExact: usdc ? plans.filter(plan => plan.goalExact).length : null, tokenMatches: plans.filter(plan => plan.tokenMatches).length, recurring: plans.filter(plan => plan.recurring).length,
    withGeminiPhotos: plans.filter(plan => plan.imageSource === "photos").length, photosUploaded: plans.reduce((sum, plan) => sum + plan.uploads.length, 0),
    catalogAccepted: plans.filter(plan => plan.catalogAccepted).length, inMemoryWrites: writes, networkWrites: 0 };
  const organizersReady = !online || [...reports.values()].every(report => report.resolved && (report.check?.enough ?? false));
  const ok = plans.every(plan => plan.catalogAccepted && plan.tokenMatches && plan.goalExact !== false) && organizersReady;
  if (options.json) { console.log(JSON.stringify({ summary, plans }, (_, value) => typeof value === "bigint" ? value.toString() : value, 2)); return ok; }
  for (const plan of plans) {
    const c = plan.create;
    console.log(`\n[${plan.index}] ${plan.slug} · ${plan.category} · ${plan.location} · @${plan.organizer}${plan.placeholderWallet ? " (placeholder wallet)" : ""}`);
    console.log(`    title    ${plan.title}`);
    console.log(`    goal     ${plan.goalUsd} → ${usdc ? `${plan.goalUnits} USDC units (${plan.goalExact ? "exact" : "NOT EXACT"})` : `${plan.goalUnits} stroops at $${options.quoteUsdPerXlm}/XLM`} · fee ${plan.organizerFeeBps / 100}% · ${plan.recurring ? `recurring, ${c.terms.length} stages` : "one-time"} · funding ends ${plan.fundingDeadline}`);
    if (plan.recurring) for (const term of c.terms) console.log(`             stage "${term.title}" ${term.amountStroops} ${usdc ? "units" : "stroops"}, due ${new Date(Number(term.dueDate) * 1000).toISOString()}`);
    console.log(`    photos   ${c.photoCount} ${plan.imageSource === "photos" ? `Gemini photos with alt (${plan.alts.length})` : "drawn covers"} · upload ${plan.uploads.map(file => `${file.file} ${file.type} ${file.sizeBytes} B`).join(", ")}`);
    console.log(`             app finalize → ${plan.media.map(file => `${file.width}x${file.height} ${file.mimeType} ${file.sizeBytes} B`).join(", ")}`);
    console.log(`    metadata ${plan.metadataUri} · sha256 ${plan.metadataHash} · ${plan.metadataBytes} B`);
    console.log(`    create   creator=beneficiary=${c.config.creator} token=${c.config.token} deadline=${c.config.fundingDeadline} summary=${Buffer.byteLength(c.summary)} B`);
    console.log(`    catalog  ${plan.catalogAccepted ? "accepted by projectCauseV2CatalogCause (simulated campaign)" : "REJECTED"}`);
  }
  console.log(`\n${JSON.stringify({ ...summary, organizers: undefined, assignment: undefined }, null, 2)}`);
  printAssignment(chosen, status, runLabel);
  console.log("\nOrganizers:");
  for (const report of reports.values()) printOrganizer(report, options.friendbotIfNeeded);
  if (origins.length && !origins.includes(summary.siteOrigin!)) console.log(`\nWARNING: published causes use metadata origin ${origins.join(", ")}, not ${summary.siteOrigin}. Execute will refuse until NEXT_PUBLIC_SITE_URL matches.`);
  if (online && !organizersReady) console.log("\nBLOCKED: at least one organizer is not resolved or not funded (see above). Execute refuses until every organizer passes.");
  return ok;
}

async function execute(options: SeedOptions, pack: CausePack) {
  const missing = EXECUTE_ENV.filter(name => !process.env[name]?.trim());
  console.log(`Env: ${[...EXECUTE_ENV, ...OPTIONAL_ENV].map(name => `${name}=${process.env[name]?.trim() ? "set" : "unset"}`).join(" ")}`);
  if (missing.length) throw new Error(`Missing env: ${missing.join(", ")}. Values are read from process env only (use node --env-file=<path>).`);
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") throw new Error("NEXT_PUBLIC_LOCAL_PREVIEW=1 cannot submit Testnet transactions.");
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const usdc = options.deployment === "v3";
  const chosen = usdc ? assignUsdcCauses(pack, options.only) : assignCauses(pack, options.organizers!, options.only);
  const organizers = usdc ? runOrganizers(chosen) : options.organizers!;
  // v3 without --fresh: a cause its organizer already published on v3 is skipped, whatever run published it.
  const fresh = options.fresh;
  const runId = usdc ? usdcRunId(chosen, options.fresh, options.runId) : options.fresh ? freshRunId(organizers, options.runId, chosen.map(item => item.slug)) : FIRST_RUN_ID;
  const logPath = usdc ? USDC_LOG_PATH : LOG_PATH;
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  await assertTestnet(stellar);
  const custody = loadCustody(base);
  // Every organizer is resolved and its custody key opened before anything is written.
  const resolved = new Map<string, ResolvedOrganizer>();
  const failures: string[] = [];
  for (const name of organizers) {
    try { resolved.set(name, await resolveOrganizer(stellar, name, custody)); }
    catch (error) { failures.push(`@${name}: ${message(error)}`); }
  }
  if (failures.length) throw new Error(`Organizer checks failed; nothing was written:\n  ${failures.join("\n  ")}`);
  // v3: the app's create path picks the USDC deployment only for accounts in its preview; set in this process only.
  if (usdc) console.log(`USDC rollout in this process: ${enterUsdcPreview([...resolved.values()].map(organizer => organizer.ownerId))} for ${organizers.length} organizer(s)`);
  // Without a local CoinGecko key, read the very quote Production serves (its /api/market-prices returns the app's own
  // getMarketPrices() result) and accept it only while it is fresh. Goals then convert exactly as a /create would now.
  const marketPrices = usdc || process.env.COINGECKO_DEMO_API_KEY?.trim() ? undefined : async (options: { forceRefresh?: boolean } = {}) => {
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
  const runtimes = new Map(organizers.map(name => {
    const organizer = resolved.get(name)!;
    return [name, createSeedRuntime({ mode: "execute", organizer, signer: organizer.signer!, admin: custody.admin, marketPrices,
      deployment: options.deployment })] as const;
  }));
  const first = runtimes.get(organizers[0])!;
  // The app's own read-back of the pinned deployment (version, token, attestation key) before anything is written.
  const contractId = await first.causeV2.verifiedCauseDeployment(first.deployment);
  const campaigns = await scanCampaigns(stellar, contractId);
  const origins = await knownOrigins(stellar, first.deployment, campaigns);
  if (origins.length && !origins.includes(process.env.NEXT_PUBLIC_SITE_URL!))
    throw new Error(`Published causes use metadata origin ${origins.join(", ")}; NEXT_PUBLIC_SITE_URL is ${process.env.NEXT_PUBLIC_SITE_URL}. Nothing was created.`);
  const log = readLog(logPath, contractId, process.env.NEXT_PUBLIC_SITE_URL!);
  assertLogWallets(log, new Map(organizers.map(name => [name, resolved.get(name)!.address])));
  const save = () => writeLog(logPath, log);
  const rows = new Map<string, Array<Record<string, unknown>>>();
  for (const name of organizers) {
    const organizer = resolved.get(name)!;
    const result = await custody.admin.from(DRAFTS_TABLE).select("draft_id,status,campaign_id,transaction_hash,form_data,updated_at")
      .eq("owner_id", organizer.ownerId).eq("creator_wallet", organizer.address).eq("contract_id", contractId).order("updated_at", { ascending: false }).limit(500);
    if (result.error || !Array.isArray(result.data)) throw new Error(`@${name}'s ${first.deployment.key} drafts could not be read.`);
    rows.set(name, result.data as Array<Record<string, unknown>>);
  }
  const work = chosen.map(item => {
    const organizer = resolved.get(item.organizer)!;
    return { item, organizer, existing: classifyExisting(pack.causes[item.packIndex], rows.get(item.organizer)!, campaigns, organizer.address,
      fresh ? runDraftIds(log, runId, item.organizer) : null) };
  });
  const conflicts = work.filter(entry => entry.existing.kind === "conflict");
  if (conflicts.length) throw new Error(`Same-title campaigns exist on chain without a publication row (${conflicts.map(entry =>
    `${entry.item.slug} @${entry.item.organizer}: ${(entry.existing as { campaignIds: string[] }).campaignIds.join(", ")}`).join("; ")}). Reconcile them by hand; nothing was created.`);
  const pending = work.filter(entry => entry.existing.kind !== "published").slice(0, options.limit ?? work.length);
  const fees = await createFeeSample(stellar, contractId);
  const short: string[] = [];
  for (const name of organizers) {
    const wallet = resolved.get(name)!.address;
    const creates = pending.filter(entry => entry.item.organizer === name).length;
    let check = balanceCheck(await accountBalance(wallet), creates, fees);
    if (!check.enough && creates > 0 && options.friendbotIfNeeded) {
      console.log(`fund  @${name} ${wallet}: balance ${xlm(check.balanceStroops)} < ${xlm(check.requiredStroops)}; asking Testnet Friendbot`);
      const funded = await friendbot(wallet).catch(() => false);
      check = balanceCheck(await accountBalance(wallet), creates, fees);
      if (!funded) console.log(`      Friendbot refused (it only funds accounts that do not exist yet)`);
    }
    const photo = resolved.get(name)!.photo, trustline = usdc ? ` · USDC trustline ${await usdcTrustline(wallet)}` : "";
    console.log(`Organizer @${name} ${wallet} · custody verified · photo ${photo}${trustline} · ${creates} to create · balance ${xlm(check.balanceStroops)}`
      + ` · needs about ${xlm(check.requiredStroops)} · ${creates === 0 || check.enough ? "ok" : "NOT ENOUGH"}`);
    if (creates > 0 && !check.enough) short.push(`@${name} (${wallet}) holds ${xlm(check.balanceStroops)}, needs about ${xlm(check.requiredStroops)}`);
  }
  if (short.length) throw new Error(`Not enough Testnet XLM; nothing was created:\n  ${short.join("\n  ")}\nFund these wallets${options.friendbotIfNeeded ? "" : " (or rerun with --friendbot-if-needed)"}.`);
  console.log(`Run ${runId} on ${first.deployment.key} (${first.deployment.asset})${options.fresh ? " (--fresh: earlier runs' campaigns are created again)" : ""}`);
  ensureRun(log, runId, organizers);
  save();
  let created = 0;
  for (const { item, organizer, existing } of work) {
    const cause = pack.causes[item.packIndex];
    const runtime = runtimes.get(item.organizer)!;
    const who = { runId, organizer: item.organizer, organizerWallet: organizer.address, slug: cause.slug, title: cause.title };
    if (existing.kind === "published") {
      upsertEntry(log, { ...who, status: "skipped", draftId: existing.draftId, campaignId: existing.campaignId,
        transactionHash: existing.transactionHash, note: `already published by @${item.organizer}${fresh ? ` in run ${runId}` : ""}` });
      save(); console.log(`skip  ${cause.slug} @${item.organizer}: already published as campaign ${existing.campaignId}`); continue;
    }
    if (options.limit !== null && created >= options.limit) { console.log(`stop  --limit ${options.limit} reached`); break; }
    if (created > 0) await new Promise(done => setTimeout(done, options.delayMs));
    const submitted = existing.kind === "submitted";
    let draftId: string | undefined = existing.kind === "submitted" || existing.kind === "resume" ? existing.draftId : undefined;
    try {
      let result: { ok: boolean; campaignId?: string; hash?: string; link?: string; error?: string; pending?: boolean };
      if (submitted) {
        console.log(`check ${cause.slug} @${item.organizer}: reconciling the launch already submitted from draft ${draftId}`);
        result = await runtime.actions.causeV2ReconcilePublish(organizer.ownerId, draftId!);
      } else {
        console.log(`seed  ${cause.slug} @${item.organizer}: ${cause.title}`);
        const launch = await prepareCause(runtime, organizer, cause, { draftId: draftId ?? null,
          onDraft: id => { draftId = id; upsertEntry(log, { ...who, status: "draft", draftId: id }); save(); } });
        upsertEntry(log, { ...who, status: "draft", draftId: launch.draftId, metadataHash: launch.metadataHash, note: launch.summary }); save();
        result = await runtime.actions.causeV2ConfirmPublish(launch.intentId);
      }
      for (let attempt = 0; !result.ok && result.pending && attempt < 6; attempt++) {
        upsertEntry(log, { ...who, status: "submitted", draftId, transactionHash: result.hash, transactionLink: result.link, note: result.error }); save();
        await new Promise(done => setTimeout(done, 5_000));
        result = await runtime.actions.causeV2ReconcilePublish(organizer.ownerId, draftId);
      }
      if (!result.ok || !result.campaignId) throw new Error(result.error ?? "The launch did not confirm.");
      const { campaign } = await runtime.causeV2.readCauseV2Campaign(runtime.deployment, result.campaignId);
      const display = await runtime.causeV2.publicCauseV2Display(campaign, contractId);
      if (!display) throw new Error(`Campaign ${result.campaignId} is on chain but did not verify as a catalog publication.`);
      if (usdc && campaign.goal !== usdcGoalUnits(cause.goalCents).toString())
        throw new Error(`Campaign ${result.campaignId} has goal ${campaign.goal} units, not the exact ${usdcGoalUnits(cause.goalCents)}.`);
      upsertEntry(log, { ...who, status: "published", draftId, campaignId: result.campaignId,
        transactionHash: result.hash, transactionLink: result.link, note: `catalog-verified · /cause/${runtime.deployment.key}-${result.campaignId}` }); save();
      created++;
      console.log(`done  ${cause.slug} @${item.organizer}: campaign ${result.campaignId} · ${result.link}`);
    } catch (error) {
      upsertEntry(log, { ...who, status: "failed", draftId, note: message(error) }); save();
      throw new Error(`${cause.slug} @${item.organizer}: ${message(error)} (stopped; see ${logPath})`);
    }
  }
  console.log(`Created ${created} cause(s) in run ${runId}. Log: ${logPath}`);
  return true;
}

/** --unlist-old: set_unlisted(id, true) on one logged run's campaigns (--from-run, default the first run) through the
 *  app's Settings manage path. */
async function unlistOld(options: SeedOptions) {
  const name = options.organizers![0];
  const fromRunId = options.fromRunId;
  const executing = options.mode === "execute";
  const envSet = EXECUTE_ENV.every(env => process.env[env]?.trim()) && process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1";
  if (executing) {
    console.log(`Env: ${[...EXECUTE_ENV, "NEXT_PUBLIC_SITE_URL", "STELLAR_RPC_URL"].map(env => `${env}=${process.env[env]?.trim() ? "set" : "unset"}`).join(" ")}`);
    if (!envSet) throw new Error(`Missing env: ${EXECUTE_ENV.join(", ")} are required (NEXT_PUBLIC_LOCAL_PREVIEW must not be 1).`);
  }
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  if (!existsSync(LOG_PATH)) throw new Error(`${LOG_PATH} is missing: the ${fromRunId} run's campaign ids come from it.`);
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  await assertTestnet(stellar);
  const custody = envSet ? loadCustody(base) : null;
  const organizer = await resolveOrganizer(stellar, name, custody);
  const runtime = executing
    ? createSeedRuntime({ mode: "execute", organizer, signer: organizer.signer!, admin: custody!.admin })
    : createSeedRuntime({ mode: "dry-run", organizer, signer: async () => { throw new Error("A dry run never signs."); },
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined });
  const contractId = await runtime.causeV2.verifiedCauseDeployment(runtime.deployment);
  const log = readLog(LOG_PATH, contractId, process.env.NEXT_PUBLIC_SITE_URL!);
  assertLoggedRun(log, fromRunId);
  assertLogWallets(log, new Map([[name, organizer.address]]));
  const ids = [...new Set(log.entries.filter(entry => entry.runId === fromRunId && entry.organizer === name && entry.campaignId).map(entry => entry.campaignId!))];
  const chain = new Map<string, ChainState | null>();
  for (const id of ids) {
    try { const { campaign } = await runtime.causeV2.readCauseV2Campaign(runtime.deployment, id); chain.set(id, { creator: campaign.config.creator, unlisted: campaign.unlisted, state: campaign.state }); }
    catch { chain.set(id, null); }
  }
  const plan = planUnlist(log, name, organizer.address, chain, fromRunId);
  const todo = plan.filter(row => row.action === "unlist").slice(0, options.limit ?? plan.length);
  console.log(`Unlist the ${fromRunId} run's campaigns of @${name} ${organizer.address} · custody ${organizer.custody}`);
  for (const row of plan) console.log(`  v2-${row.campaignId.padEnd(3)} ${row.slug.padEnd(28)} ${row.action === "unlist" ? (todo.includes(row) ? "UNLIST" : "unlist (after --limit)") : "skip  "} ${row.reason}`);
  console.log(`  ${todo.length} to unlist, ${plan.filter(row => row.action === "skip").length} skipped`);
  if (!executing) {
    // The app's own prepare step runs for each one (ownership and state checks, exact contract call); nothing is signed.
    let ok = true;
    for (const row of todo) {
      const before = runtime.prepared.length;
      const prepared = await runtime.manage().causeV2PrepareManageAction(`v2-${row.campaignId}`, "unlist", true);
      const call = runtime.prepared[before];
      const args = call?.args.map(native);
      const exact = prepared.ok && call?.method === "set_unlisted" && call.source === organizer.address && call.contractId === contractId
        && args?.length === 2 && args[0] === BigInt(row.campaignId) && args[1] === true;
      if (!exact) ok = false;
      console.log(`  dry   v2-${row.campaignId}: ${exact ? `prepare ok → ${call!.method}(${row.campaignId}, true) as ${call!.source}` : `REFUSED: ${prepared.ok ? "unexpected call" : prepared.error}`}`);
    }
    if (options.json) console.log(JSON.stringify({ mode: "dry-run", fromRunId, organizer: name, wallet: organizer.address, plan }, null, 2));
    return ok && plan.every(row => row.action === "unlist" || row.reason === "already unlisted");
  }
  const save = () => writeLog(LOG_PATH, log);
  const entryFor = (campaignId: string) => plan.find(row => row.campaignId === campaignId)!;
  for (const row of plan.filter(item => item.action === "skip" && item.reason === "already unlisted"))
    upsertUnlist(log, { campaignId: row.campaignId, organizer: name, organizerWallet: organizer.address, fromRunId, slug: row.slug, title: row.title, status: "already-unlisted" });
  save();
  const manage = runtime.manage();
  let done = 0;
  for (const row of todo) {
    if (done > 0) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    const who = { campaignId: row.campaignId, organizer: name, organizerWallet: organizer.address, fromRunId, slug: row.slug, title: entryFor(row.campaignId).title };
    try {
      const prepared = await manage.causeV2PrepareManageAction(`v2-${row.campaignId}`, "unlist", true);
      if (!prepared.ok) throw new Error(prepared.error);
      let result: { ok: boolean; hash?: string; link?: string; error?: string; pending?: boolean } = await manage.causeV2ConfirmManageAction(prepared.intentId, "unlist");
      for (let attempt = 0; !result.ok && result.pending && result.hash && attempt < 6; attempt++) {
        upsertUnlist(log, { ...who, status: "submitted", transactionHash: result.hash, transactionLink: result.link, note: result.error }); save();
        await new Promise(resolve => setTimeout(resolve, 5_000));
        result = await manage.causeV2CheckManageAction(result.hash);
      }
      if (!result.ok) throw new Error(result.error ?? "The unlist did not confirm.");
      upsertUnlist(log, { ...who, status: "unlisted", transactionHash: result.hash, transactionLink: result.link }); save();
      done++;
      console.log(`done  v2-${row.campaignId} ${row.slug}: unlisted · ${result.link}`);
    } catch (error) {
      upsertUnlist(log, { ...who, status: "failed", note: message(error) }); save();
      throw new Error(`v2-${row.campaignId}: ${message(error)} (stopped; see ${LOG_PATH})`);
    }
  }
  console.log(`Unlisted ${done} campaign(s). Log: ${LOG_PATH}`);
  return true;
}

export const XLM_COPIES_LOG_PATH = resolve(here, "seed/xlm-copies-log.json");
/** --unlist-v3 / --relist-v3 results (git-ignored, like the other logs). */
export const V3_VISIBILITY_LOG_PATH = resolve(here, "seed/v3-visibility-log.json");
type CopiesLog = { network: "testnet"; contractId: string; actions: Array<{ campaignId: string; organizer: string; wallet: string; unlisted: boolean;
  status: "submitted" | "done" | "failed"; transactionHash?: string; transactionLink?: string; note?: string; flippedAt?: string | null; stableWaitWaived?: boolean; updatedAt: string }> };

/** --unlist-xlm-copies / --relist-xlm-copies: set_unlisted on XLM_COPIES (v2-42..66), each through the app's Settings
 *  manage path and signed by the account that created it. Unlist after the flip has been stable for 72 h; relist is
 *  the rollback, so a rollback never leaves the catalog without the photo causes. */
async function xlmCopies(options: SeedOptions) {
  return changeVisibility(options, { key: "v2", copies: XLM_COPIES, unlisted: options.xlmCopies!, logPath: XLM_COPIES_LOG_PATH,
    afterFlip: options.xlmCopies! });
}

/** --unlist-v3 / --relist-v3: the same Settings path on v3 campaigns a USDC seed run published (organizer from its log). */
async function v3Visibility(options: SeedOptions) {
  if (!existsSync(USDC_LOG_PATH)) throw new Error(`${USDC_LOG_PATH} is missing: each campaign's organizer comes from it. Nothing was done.`);
  const log = JSON.parse(readFileSync(USDC_LOG_PATH, "utf8")) as SeedLog;
  const copies = v3CopiesFromLog(log, options.v3Visibility!.ids);
  return changeVisibility(options, { key: "v3", copies, unlisted: options.v3Visibility!.unlisted, logPath: V3_VISIBILITY_LOG_PATH,
    afterFlip: false, logContractId: log.contractId });
}

/** set_unlisted on a fixed list of one deployment's seed campaigns, each through the app's Settings manage path
 *  (prepare → confirm), signed by the organizer after checking the on-chain creator. A dry run runs prepare only. */
async function changeVisibility(options: SeedOptions, spec: { key: "v2" | "v3"; copies: ReadonlyArray<{ campaignId: string; organizer: string }>;
  unlisted: boolean; logPath: string; /** the 72 h rule after the flip (XLM copies only) */ afterFlip: boolean; logContractId?: string }) {
  const { key, copies, unlisted, logPath } = spec;
  const verb = unlisted ? "unlist" : "relist";
  const executing = options.mode === "execute";
  const envSet = EXECUTE_ENV.every(env => process.env[env]?.trim()) && process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1";
  if (executing) {
    console.log(`Env: ${[...EXECUTE_ENV, "NEXT_PUBLIC_SITE_URL", "STELLAR_RPC_URL"].map(env => `${env}=${process.env[env]?.trim() ? "set" : "unset"}`).join(" ")}`);
    if (!envSet) throw new Error(`Missing env: ${EXECUTE_ENV.join(", ")} are required (NEXT_PUBLIC_LOCAL_PREVIEW must not be 1).`);
    if (spec.afterFlip) assertStableSinceFlip(options.flippedAt, new Date(), options.waiveStableWait ? 0 : XLM_COPIES_STABLE_MS);
  }
  process.env.NEXT_PUBLIC_SITE_URL = siteOrigin();
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  await assertTestnet(stellar);
  const custody = envSet ? loadCustody(base) : null;
  const names = [...new Set(copies.map(copy => copy.organizer))];
  const resolved = new Map<string, ResolvedOrganizer>();
  const failures: string[] = [];
  for (const name of names) {
    try { resolved.set(name, await resolveOrganizer(stellar, name, custody)); }
    catch (error) { failures.push(`@${name}: ${message(error)}`); }
  }
  if (executing && failures.length) throw new Error(`Organizer checks failed; nothing was changed:\n  ${failures.join("\n  ")}`);
  // v3: the app manages USDC causes for accounts in its preview; set in this process only, as the v3 seed does.
  if (key === "v3") enterUsdcPreview([...resolved.values()].map(organizer => organizer.ownerId));
  const runtimeFor = new Map<string, SeedRuntime>();
  for (const [name, organizer] of resolved) runtimeFor.set(name, executing
    ? createSeedRuntime({ mode: "execute", organizer, signer: organizer.signer!, admin: custody!.admin, deployment: key })
    : createSeedRuntime({ mode: "dry-run", organizer, signer: async () => { throw new Error("A dry run never signs."); },
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined, deployment: key }));
  const reader = runtimeFor.values().next().value as SeedRuntime | undefined;
  if (!reader) throw new Error(`No organizer of the ${key} campaigns resolved:\n  ${failures.join("\n  ")}`);
  const contractId = await reader.causeV2.verifiedCauseDeployment(reader.deployment);
  if (spec.logContractId && spec.logContractId !== contractId) throw new Error(`The USDC seed log belongs to ${spec.logContractId}, not ${contractId}. Nothing was done.`);
  const chain = new Map<string, ChainState | null>();
  for (const { campaignId } of copies) {
    try {
      const { campaign } = await reader.causeV2.readCauseV2Campaign(reader.deployment, campaignId);
      chain.set(campaignId, { creator: campaign.config.creator, unlisted: campaign.unlisted, state: campaign.state });
    } catch { chain.set(campaignId, null); }
  }
  const wallets = new Map([...resolved].map(([name, organizer]) => [name, organizer.address]));
  const plan = planXlmCopies(copies, wallets, chain, unlisted);
  const todo = plan.filter(row => row.action === "change").slice(0, options.limit ?? plan.length);
  console.log(`${unlisted ? "Unlist" : "Relist"} ${key === "v2" ? "the XLM seed copies" : "these v3 seed campaigns"} on ${contractId}`);
  for (const failure of failures) console.log(`  NOT RESOLVED ${failure}`);
  for (const row of plan) console.log(`  ${key}-${row.campaignId} @${row.organizer.padEnd(16)} ${row.action === "change" ? (todo.includes(row) ? verb.toUpperCase() : `${verb} (after --limit)`) : "skip  "} ${row.reason}`);
  console.log(`  ${todo.length} to ${verb}, ${plan.filter(row => row.action === "skip").length} skipped`);
  if (!executing) {
    // The app's own prepare step for each (ownership and state checks, exact contract call); nothing is signed.
    let ok = failures.length === 0;
    for (const row of todo) {
      const runtime = runtimeFor.get(row.organizer)!;
      const before = runtime.prepared.length;
      const prepared = await runtime.manage().causeV2PrepareManageAction(`${key}-${row.campaignId}`, "unlist", unlisted);
      const call = runtime.prepared[before];
      const args = call?.args.map(native);
      const exact = prepared.ok && call?.method === "set_unlisted" && call.source === wallets.get(row.organizer) && call.contractId === contractId
        && args?.length === 2 && args[0] === BigInt(row.campaignId) && args[1] === unlisted;
      if (!exact) ok = false;
      console.log(`  dry   ${key}-${row.campaignId}: ${exact ? `prepare ok → set_unlisted(${row.campaignId}, ${unlisted}) as ${call!.source}` : `REFUSED: ${prepared.ok ? "unexpected call" : prepared.error}`}`);
    }
    if (options.json) console.log(JSON.stringify({ mode: "dry-run", action: verb, deployment: key, contractId, plan }, null, 2));
    return ok && plan.every(row => row.action === "change" || row.reason === (unlisted ? "already unlisted" : "already listed"));
  }
  const log: CopiesLog = existsSync(logPath) ? JSON.parse(readFileSync(logPath, "utf8")) : { network: "testnet", contractId, actions: [] };
  if (log.network !== "testnet" || log.contractId !== contractId) throw new Error(`${logPath} belongs to another contract. Nothing was changed.`);
  const record = (entry: Omit<CopiesLog["actions"][number], "updatedAt">) => {
    log.actions.push({ ...entry, updatedAt: new Date().toISOString() });
    writeFileSync(`${logPath}.tmp`, `${JSON.stringify(log, null, 2)}\n`, { mode: 0o644 });
    renameSync(`${logPath}.tmp`, logPath);
  };
  let done = 0;
  for (const row of todo) {
    if (done > 0) await new Promise(next => setTimeout(next, options.delayMs));
    const manage = runtimeFor.get(row.organizer)!.manage();
    const who = { campaignId: row.campaignId, organizer: row.organizer, wallet: wallets.get(row.organizer)!, unlisted, flippedAt: options.flippedAt,
      ...(options.waiveStableWait ? { stableWaitWaived: true } : {}) };
    try {
      const prepared = await manage.causeV2PrepareManageAction(`${key}-${row.campaignId}`, "unlist", unlisted);
      if (!prepared.ok) throw new Error(prepared.error);
      let result: { ok: boolean; hash?: string; link?: string; error?: string; pending?: boolean } = await manage.causeV2ConfirmManageAction(prepared.intentId, "unlist");
      for (let attempt = 0; !result.ok && result.pending && result.hash && attempt < 6; attempt++) {
        record({ ...who, status: "submitted", transactionHash: result.hash, transactionLink: result.link, note: result.error });
        await new Promise(next => setTimeout(next, 5_000));
        result = await manage.causeV2CheckManageAction(result.hash);
      }
      if (!result.ok) throw new Error(result.error ?? `The ${verb} did not confirm.`);
      record({ ...who, status: "done", transactionHash: result.hash, transactionLink: result.link });
      done++;
      console.log(`done  ${key}-${row.campaignId} @${row.organizer}: ${verb}ed · ${result.link}`);
    } catch (error) {
      record({ ...who, status: "failed", note: message(error) });
      throw new Error(`${key}-${row.campaignId}: ${message(error)} (stopped; see ${logPath})`);
    }
  }
  console.log(`${unlisted ? "Unlisted" : "Relisted"} ${done} campaign(s). Log: ${logPath}`);
  return true;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseSeedArgs(argv);
  if (options === "help") { console.log(HELP); return true; }
  if (options.xlmCopies !== null) return xlmCopies(options);
  if (options.v3Visibility) return v3Visibility(options);
  if (options.unlistOld) return unlistOld(options);
  const pack = readSeedPack();
  return options.mode === "execute" ? execute(options, pack) : dryRun(options, pack);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(ok => { if (!ok) process.exitCode = 1; }, error => { console.error(message(error)); process.exitCode = 1; });
}
