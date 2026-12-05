// The USDC grant backfill (DESIGN.md §1.6 "Backfill", PR-15; CRITIQUE [C4] [C5] [C6]): the one-time 100 Testnet USDC
// grant, with its server-created USDC trustline, for wallets created BEFORE USDC_GRANT_SINCE. The app grants wallets
// created at or after that time itself; older wallets are reached only here, and only with the owner's go.
//
// It is not a second implementation. Every grant goes through the app's own grant path, loaded from
// lib/server/usdcGrants.ts: provisionUsdcGrant(userId, "backfill"), with the same idempotent usdc_grants row, the same
// treasury lease (shared with the referral payouts), the same envelope checks, the same treasury floors and the same
// daily cap. That path builds nothing unless USDC_GRANT_MODE=signup, so this script never sets the mode itself: the
// env file must say `signup`, as Production does once grants are on (runbook docs/operations/usdc-backfill.md).
//
//   Dry run (the default): reads only. No Friendbot, no submission, no database write.
//     node --experimental-strip-types --env-file=<file> scripts/backfill-usdc-grants.mts --project <ref>
//   Apply:
//     node --experimental-strip-types --env-file=<file> scripts/backfill-usdc-grants.mts --project <ref> \
//       --apply --owner-go <today, UTC> --treasury-production-only --limit 5
//
// --apply is refused unless --owner-go is today's UTC date, --project is the env file's Supabase project,
// --treasury-production-only is passed, USDC_GRANT_MODE is `signup`, every grant variable comes from the env file (none
// from the shell), USDC_GRANT_EPOCH is the epoch of Production's newest sign-up grant, the local clock is within 5 s of
// Horizon's ledger close time, and the treasury and the daily cap cover the planned grants. It stops at the first grant
// whose outcome is unknown or failed, at the treasury floor or the daily cap, at a busy treasury lease, at a grant this
// network still has from another epoch and at any RPC, Horizon or database error, and prints the cursor to resume from.
// Secret keys are never printed; wallet addresses are masked.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import type * as Grants from "../lib/server/usdcGrants.ts";
import type * as Treasury from "../lib/server/usdcTreasury.ts";
import type * as UsdcWallet from "../lib/server/usdcWallet.ts";
import type * as SupabaseAdmin from "../lib/supabase/admin.ts";

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** [C6] The treasury lease compares lease_until with the caller's own clock: the operator's must match Production's. */
export const MAX_CLOCK_SKEW_MS = 5_000;
const LEDGER_POLL_MS = 1_000;
const LEDGER_POLL_LIMIT = 15;
export const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 20;
const MAX_LIMIT = 10_000;
const SCAN_PAGE = 500;
const SCAN_MAX_PAGES = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PUBLIC_KEY = /^G[A-Z2-7]{55}$/;
const PROJECT_REF = /^[a-z0-9]{15,30}$/;
/** A hash no transaction has: the RPC answers NOT_FOUND, which proves it is reachable and on Testnet. */
const PROBE_HASH = "0".repeat(64);

// ── Options ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type BackfillOptions = {
  apply: boolean;
  ownerGo: string | null;
  project: string | null;
  treasuryProductionOnly: boolean;
  limit: number | null;
  batchSize: number;
  after: string | null;
  user: string | null;
  /** A file of user ids (one per line, `#` comments) that are never sent to the grant path: the owner's exclusions. */
  excludeFile: string | null;
  help: boolean;
};

export class UsageError extends Error {}

export const USAGE = `Usage: node --experimental-strip-types --env-file=<file> scripts/backfill-usdc-grants.mts --project <ref> [options]

Dry run by default: reads only (no Friendbot, no submission, no database write).

  --project <ref>               Required. The Supabase project ref of the env file (printed only as a short hash).
  --apply                       Grant for real. Also needs all of:
    --owner-go YYYY-MM-DD         the owner's go, equal to today's UTC date;
    --treasury-production-only    you checked in Vercel that the treasury and USDC_GRANT_* variables are Production only.
  --limit N                     At most N wallets go to the grant path in this run (1-${MAX_LIMIT}; default: all).
  --batch-size N                Wallets per batch (1-${MAX_BATCH_SIZE}; default ${DEFAULT_BATCH_SIZE}). Treasury headroom is read again before each.
  --after <user_id>             Resume after this wallet (the cursor a previous run printed).
  --user <user_id>              Only this wallet.
  --exclude-file <path>         User ids never to grant, one per line (# comments allowed): the owner's exclusions.
  --help                        This text.

The env file must hold Production's values, with USDC_GRANT_MODE=signup. See docs/operations/usdc-backfill.md.`;

const VALUE_FLAGS = new Set(["--owner-go", "--project", "--limit", "--batch-size", "--after", "--user", "--exclude-file"]);
const BOOLEAN_FLAGS = new Set(["--apply", "--treasury-production-only", "--help", "-h"]);

function wholeNumber(flag: string, raw: string, max: number): number {
  if (!/^[1-9]\d{0,5}$/.test(raw) || Number(raw) > max) throw new UsageError(`${flag} must be a whole number from 1 to ${max}.`);
  return Number(raw);
}

function calendarDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw;
}

export function parseBackfillArgs(argv: readonly string[]): BackfillOptions {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    const [name, inline] = token.startsWith("--") && token.includes("=") ? [token.slice(0, token.indexOf("=")), token.slice(token.indexOf("=") + 1)] : [token, undefined];
    if (VALUE_FLAGS.has(name)) {
      const value = inline ?? argv[++index];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) throw new UsageError(`${name} needs a value.`);
      if (values.has(name)) throw new UsageError(`${name} was given twice.`);
      values.set(name, value);
    } else if (BOOLEAN_FLAGS.has(name) && inline === undefined) {
      const key = name === "-h" ? "--help" : name;
      if (flags.has(key)) throw new UsageError(`${name} was given twice.`);
      flags.add(key);
    } else throw new UsageError(`Unknown argument: ${token.startsWith("-") ? name : "(a value without a flag)"}.`);
  }
  const ownerGo = values.get("--owner-go") ?? null;
  if (ownerGo !== null && !calendarDate(ownerGo)) throw new UsageError("--owner-go must be a date, YYYY-MM-DD.");
  const project = values.get("--project") ?? null;
  if (project !== null && !PROJECT_REF.test(project)) throw new UsageError("--project must be a Supabase project ref (lowercase letters and digits).");
  const after = values.get("--after")?.toLowerCase() ?? null;
  const user = values.get("--user")?.toLowerCase() ?? null;
  for (const [flag, value] of [["--after", after], ["--user", user]] as const)
    if (value !== null && !UUID.test(value)) throw new UsageError(`${flag} must be a user id (UUID).`);
  if (after && user) throw new UsageError("--after and --user cannot be used together.");
  const limitRaw = values.get("--limit");
  const batchRaw = values.get("--batch-size");
  return {
    apply: flags.has("--apply"),
    ownerGo,
    project,
    treasuryProductionOnly: flags.has("--treasury-production-only"),
    limit: limitRaw === undefined ? null : wholeNumber("--limit", limitRaw, MAX_LIMIT),
    batchSize: batchRaw === undefined ? DEFAULT_BATCH_SIZE : wholeNumber("--batch-size", batchRaw, MAX_BATCH_SIZE),
    after,
    user,
    excludeFile: values.get("--exclude-file") ?? null,
    help: flags.has("--help"),
  };
}

/** The exclusion list: one user id per line; blank lines and `#` comments are ignored. Throws on anything else. */
export function parseExcludeList(text: string): Set<string> {
  const ids = new Set<string>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.replace(/#.*$/, "").trim().toLowerCase();
    if (!line) return;
    if (!UUID.test(line)) throw new Error(`line ${index + 1} of the exclude file is not a user id`);
    ids.add(line);
  });
  return ids;
}

/** Variables that decide where and what the backfill grants. They must come from the env file, never the shell. */
const WATCHED_ENV = /^(?:USDC_GRANT_|REFERRAL_REWARD_|SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL_|WALLET_ENC_KEY$|STELLAR_RPC_URL$)/;

/**
 * `node --env-file` never replaces a variable that is already set in the shell, so a stray `export USDC_GRANT_EPOCH=2`
 * would silently win over the env file. This reads the env file(s) named in Node's own arguments with Node's own parser
 * and reports every watched variable whose value did not come from them: set in the shell and missing from the file, or
 * set in both with another value. Only names are reported, never values.
 */
export function envFileProblems(execArgv: readonly string[], env: Record<string, string | undefined>,
  readFile: (path: string) => string): string[] {
  const files: { path: string; optional: boolean }[] = [];
  for (let index = 0; index < execArgv.length; index++) {
    const match = execArgv[index].match(/^--env-file(-if-exists)?(?:=(.*))?$/);
    if (!match) continue;
    const path = match[2] ?? execArgv[++index];
    if (path) files.push({ path, optional: match[1] !== undefined });
  }
  if (!files.length) return ["The script was not started with --env-file, so every value comes from the shell (runbook §2)."];
  const fromFiles: Record<string, string> = {};
  for (const file of files) {
    let text: string;
    try { text = readFile(file.path); } catch {
      if (file.optional) continue;
      return [`The env file ${basename(file.path)} could not be read.`];
    }
    Object.assign(fromFiles, parseEnv(text));
  }
  const problems: string[] = [];
  for (const key of Object.keys(env).filter(name => WATCHED_ENV.test(name) && env[name] !== undefined).sort()) {
    if (!Object.hasOwn(fromFiles, key)) problems.push(`${key} is set in the shell, not in the env file.`);
    else if (fromFiles[key] !== env[key]) problems.push(`${key} in the shell overrides the env file (node --env-file never replaces a variable already set).`);
  }
  return problems;
}

// ── Output: masking and redaction ────────────────────────────────────────────────────────────────────────────────

/** `GABC…WXYZ`: a short prefix and suffix, enough to find the wallet on Horizon, never the whole address. */
export function maskAddress(address: string): string {
  return PUBLIC_KEY.test(address) ? `${address.slice(0, 4)}…${address.slice(-4)}` : "[address]";
}

/**
 * Every line this script prints passes through here. The given secret values (the service role key, the wallet
 * encryption key, the treasury secret, the Supabase URL and project ref) are removed wherever they appear; any Stellar
 * secret key (S…), JWT or Supabase URL is redacted, and any account address is masked.
 */
export function redactLine(line: string, secrets: readonly (string | null | undefined)[] = []): string {
  let text = line.replace(/https?:\/\/[a-z0-9-]+\.supabase\.(?:co|in)\S*/gi, "[supabase url]");
  for (const secret of secrets) {
    const value = secret?.trim();
    if (value && value.length >= 8) text = text.split(value).join("[redacted]");
  }
  return text
    .replace(/S[A-Z2-7]{55}/g, "[secret key redacted]")
    .replace(/G[A-Z2-7]{55}/g, maskAddress)
    .replace(/eyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}/g, "[token redacted]");
}

/** The project ref of `https://<ref>.supabase.co`, or null. Printed only as projectHash(ref). */
export function supabaseProjectRef(url: string | undefined): string | null {
  try {
    const parsed = new URL(url ?? "");
    const match = parsed.protocol === "https:" ? parsed.hostname.match(/^([a-z0-9]{15,30})\.supabase\.co$/) : null;
    return match ? match[1] : null;
  } catch { return null; }
}

/** `#` and the first 8 hex digits of the ref's SHA-256: `printf %s <ref> | shasum -a 256 | cut -c1-8`. */
export function projectHash(ref: string): string {
  return `#${createHash("sha256").update(ref).digest("hex").slice(0, 8)}`;
}

const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function units(value: bigint): string {
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  return `${negative ? "-" : ""}${magnitude / 10_000_000n}.${(magnitude % 10_000_000n).toString().padStart(7, "0")}`;
}

function walletKeyDecodes(raw: string | undefined): boolean {
  const value = raw?.trim();
  return !!value && Buffer.from(value, "base64").length === 32;
}

// ── The app, as loaded from Node ─────────────────────────────────────────────────────────────────────────────────

type GrantsModule = typeof Grants;
type TreasuryAdmin = Treasury.TreasuryAdmin;
export type BackfillApp = {
  env: Record<string, string | undefined>;
  /** The service-role client (lib/supabase/admin.ts). Created only once the environment checks pass. */
  admin(): TreasuryAdmin;
  grants: Pick<GrantsModule, "USDC_GRANT_UNITS" | "provisionUsdcGrant" | "usdcGrantMode" | "grantSettings" | "usdcGrantTreasuryHeadroom"
    | "authEligibility" | "grantPaidInAnotherEpoch">;
  treasury: Pick<typeof Treasury, "treasuryConfig" | "verifyTestnet" | "latestLedgerRecord" | "rpcTransactionStatus">;
  wallet: Pick<typeof UsdcWallet, "readTestnetAccount" | "testnetUsdcBalance" | "usdcLineHeadroomUnits">;
};

/**
 * The app's own server modules, evaluated from web/ with the repository's TypeScript (scripts/seed/app-modules.ts).
 * Only the request-bound Supabase client is replaced: this script has no request, and the grant path never uses it.
 */
export function loadBackfillApp(env: Record<string, string | undefined>): BackfillApp {
  const loader = createAppModuleLoader(WEB_ROOT, {
    "lib/supabase/server": { async createSupabaseServer() { throw new Error("The backfill script has no request session."); } },
  });
  const grants = loader.load<GrantsModule>("lib/server/usdcGrants");
  const treasury = loader.load<typeof Treasury>("lib/server/usdcTreasury");
  const wallet = loader.load<typeof UsdcWallet>("lib/server/usdcWallet");
  const supabase = loader.load<typeof SupabaseAdmin>("lib/supabase/admin");
  let client: TreasuryAdmin | null = null;
  return { env, grants, treasury, wallet, admin: () => (client ??= supabase.createSupabaseAdmin()) };
}

export type BackfillDeps = {
  app: BackfillApp;
  now(): number;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
  /** envFileProblems() for this process: a watched variable that did not come from the env file. */
  envProblems?: readonly string[];
  /** Reads the --exclude-file (fs by default). */
  readFile?(path: string): string;
};

// ── The run ──────────────────────────────────────────────────────────────────────────────────────────────────────

type Wallet = { userId: string; publicKey: string; createdAt: string };
type GrantRowLite = { status: string; skipReason: string | null };
type Item = {
  wallet: Wallet;
  /** settled: this epoch's row is paid, skipped or failed. blocked: never sent to the grant path. candidate: sent. */
  kind: "settled" | "blocked" | "candidate";
  reason: string;
  /** Dry run only: what the grant path is expected to do, read without writing anything. */
  prediction?: { grant: boolean; detail: string };
};

export type BackfillResult = { userId: string; status: string; hash?: string | null; skipReason?: string };
export type BackfillStop = { userId: string | null; status: string; reason: string };
export type BackfillSummary = {
  mode: "dry-run" | "apply";
  exitCode: 0 | 1;
  /** What stopped every run before a wallet was read (the environment). */
  aborted: string[];
  /** Why --apply is (or, in a dry run, would be) refused. */
  refusals: string[];
  scanned: number;
  eligible: number;
  skipped: Record<string, number>;
  planned: number;
  batches: number;
  headroom: bigint | null;
  results: BackfillResult[];
  stop: BackfillStop | null;
  cursor: string | null;
};

/** Statuses after which the run goes on: the wallet is settled, and no money moved that is not recorded. */
const CONTINUE = new Set(["paid", "skipped", "not_eligible", "no_wallet"]);
const STOP_REASONS: Record<string, string> = {
  pending: "the outcome is unknown, or another run holds this row. Its saved envelope is reconciled by hash on resume, never rebuilt",
  failed: "the grant failed five times and needs a person (see the row's last hash)",
  busy: "the treasury lease is held by another flow (a referral payout or the cron sweep)",
  treasury_unfunded: "the treasury floor was reached (USDC above the referral reserve, or XLM above the floor)",
  daily_cap: "the daily cap of grants submitted or paid in 24 h was reached",
  unavailable: "an RPC, Horizon or database error",
  treasury_unconfigured: "the treasury is not configured",
  off: "USDC_GRANT_MODE is not signup: the grant path builds nothing",
  paid_earlier_epoch: "this user was paid in another network epoch and this Testnet still has that transaction: USDC_GRANT_EPOCH was"
    + " bumped without a Testnet reset. Check the epoch with the owner before going on",
  owner_go_expired: "the UTC date changed: the owner's go was for an earlier day",
};

/** One read of Horizon's ledgers (sequence and close time), or null. */
function ledgerPoint(record: Record<string, unknown> | null): { sequence: number; closedMs: number } | null {
  if (!record || typeof record.sequence !== "number" || !Number.isSafeInteger(record.sequence) || typeof record.closed_at !== "string") return null;
  const closedMs = Date.parse(record.closed_at);
  return Number.isFinite(closedMs) ? { sequence: record.sequence, closedMs } : null;
}

export type ClockBounds = { lowMs: number; highMs: number };

/**
 * [C6] Bounds on the local clock's offset from Horizon's ledger close time (review round 1 of #221). Horizon is polled
 * once a second until a new ledger appears (at most 15 s). That ledger closed before the poll that shows it returned,
 * and was not yet visible when the poll before it was sent; its `closed_at` is whole seconds, so the true close is
 * within the second after it. So:
 *   high = (local time the new poll returned) − closed_at        ≥ offset (+ Horizon's ingest delay)
 *   low  = (local time the last old poll was sent) − (closed_at + 1 s)
 * Both must be within ±5 s. The polling gap and the rounding no longer move the window; only Horizon's ingest delay
 * (well under a second when healthy) still shifts it, toward refusing a fast clock sooner. Null when Horizon cannot be
 * read or does not advance.
 */
async function measureClockBounds(deps: BackfillDeps): Promise<ClockBounds | null> {
  let oldSent = deps.now();
  const first = ledgerPoint(await deps.app.treasury.latestLedgerRecord());
  if (!first) return null;
  for (let attempt = 0; attempt < LEDGER_POLL_LIMIT; attempt++) {
    await deps.sleep(LEDGER_POLL_MS);
    const sent = deps.now();
    const point = ledgerPoint(await deps.app.treasury.latestLedgerRecord());
    const returned = deps.now();
    if (!point) return null;
    if (point.sequence > first.sequence) return { lowMs: oldSent - (point.closedMs + 1_000), highMs: returned - point.closedMs };
    oldSent = sent;
  }
  return null;
}

function emptySummary(mode: BackfillSummary["mode"]): BackfillSummary {
  return { mode, exitCode: 1, aborted: [], refusals: [], scanned: 0, eligible: 0, skipped: {}, planned: 0, batches: 0,
    headroom: null, results: [], stop: null, cursor: null };
}

const count = (record: Record<string, number>, key: string) => { record[key] = (record[key] ?? 0) + 1; };
const formatCounts = (record: Record<string, number>) => Object.entries(record).sort(([a], [b]) => a.localeCompare(b))
  .map(([key, value]) => `${key} ${value}`).join(" · ") || "none";
const seconds = (ms: number) => `${ms >= 0 ? "+" : "-"}${(Math.abs(ms) / 1000).toFixed(1)} s`;

async function readWallet(admin: TreasuryAdmin, userId: string): Promise<Wallet | null> {
  const { data, error } = await admin.from("wallets").select("user_id,public_key,created_at").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("The wallets table could not be read.");
  const row = data as { user_id?: unknown; public_key?: unknown; created_at?: unknown } | null;
  if (!row) return null;
  if (typeof row.user_id !== "string" || typeof row.created_at !== "string") throw new Error("A wallet row is malformed.");
  return { userId: row.user_id, publicKey: typeof row.public_key === "string" ? row.public_key : "", createdAt: row.created_at };
}

/**
 * Wallets created before USDC_GRANT_SINCE, oldest first by (created_at, user_id), read by a keyset cursor: each page
 * starts at the last created_at seen, and the wallets at or before the cursor are dropped.
 */
async function scanWallets(admin: TreasuryAdmin, sinceIso: string, after: Wallet | null): Promise<Wallet[]> {
  const found: Wallet[] = [];
  let cursor = after;
  for (let page = 0; ; page++) {
    if (page >= SCAN_MAX_PAGES) throw new Error("Too many wallets to scan.");
    let query = admin.from("wallets").select("user_id,public_key,created_at").lt("created_at", sinceIso);
    if (cursor) query = query.gte("created_at", cursor.createdAt);
    const { data, error } = await query.order("created_at").order("user_id").limit(SCAN_PAGE);
    if (error || !Array.isArray(data)) throw new Error("The wallets table could not be read.");
    const rows: Wallet[] = [];
    for (const value of data as { user_id?: unknown; public_key?: unknown; created_at?: unknown }[]) {
      if (typeof value.user_id !== "string" || typeof value.created_at !== "string") throw new Error("A wallet row is malformed.");
      const wallet = { userId: value.user_id, publicKey: typeof value.public_key === "string" ? value.public_key : "", createdAt: value.created_at };
      if (cursor && wallet.createdAt === cursor.createdAt && wallet.userId <= cursor.userId) continue;
      rows.push(wallet);
    }
    if (!rows.length && data.length === SCAN_PAGE) throw new Error("More wallets share one created_at than a page holds.");
    found.push(...rows);
    if (rows.length) cursor = rows[rows.length - 1];
    if (data.length < SCAN_PAGE) return found;
  }
}

/**
 * [C7] Every grant row's epoch and status, counted per epoch, and the epoch of the newest row the app itself made (a
 * sign-up or the sweep): Production's USDC_GRANT_EPOCH, which the env file must match (review round 1 of #221).
 */
async function readEpochs(admin: TreasuryAdmin): Promise<{ counts: Map<number, Record<string, number>>; newestAppEpoch: number | null }> {
  const counts = new Map<number, Record<string, number>>();
  for (let page = 0; ; page++) {
    if (page >= SCAN_MAX_PAGES) throw new Error("Too many grant rows to scan.");
    const { data, error } = await admin.from("usdc_grants").select("user_id,network_epoch,status").order("user_id")
      .range(page * 1000, page * 1000 + 999);
    if (error || !Array.isArray(data)) throw new Error("The usdc_grants table could not be read.");
    for (const value of data as { network_epoch?: unknown; status?: unknown }[]) {
      if (typeof value.network_epoch !== "number" || typeof value.status !== "string") continue;
      const record = counts.get(value.network_epoch) ?? {};
      count(record, value.status);
      counts.set(value.network_epoch, record);
    }
    if (data.length < 1000) break;
  }
  const { data, error } = await admin.from("usdc_grants").select("network_epoch,created_at").in("origin", ["signup", "sweep"])
    .order("created_at", { ascending: false }).limit(1);
  if (error || !Array.isArray(data)) throw new Error("The usdc_grants table could not be read.");
  const newest = (data as { network_epoch?: unknown }[])[0]?.network_epoch;
  return { counts, newestAppEpoch: typeof newest === "number" ? newest : null };
}

/** This epoch's grant rows, and the users with a row still submitted in another epoch [C7]. */
async function readGrantRows(admin: TreasuryAdmin, epoch: number): Promise<{ rows: Map<string, GrantRowLite>; otherEpoch: Set<string> }> {
  const rows = new Map<string, GrantRowLite>();
  for (let page = 0; ; page++) {
    if (page >= SCAN_MAX_PAGES) throw new Error("Too many grant rows to scan.");
    const { data, error } = await admin.from("usdc_grants").select("user_id,status,skip_reason").eq("network_epoch", epoch)
      .order("user_id").range(page * 1000, page * 1000 + 999);
    if (error || !Array.isArray(data)) throw new Error("The usdc_grants table could not be read.");
    for (const value of data as { user_id?: unknown; status?: unknown; skip_reason?: unknown }[])
      if (typeof value.user_id === "string" && typeof value.status === "string")
        rows.set(value.user_id, { status: value.status, skipReason: typeof value.skip_reason === "string" ? value.skip_reason : null });
    if (data.length < 1000) break;
  }
  const { data, error } = await admin.from("usdc_grants").select("user_id").eq("status", "submitted").neq("network_epoch", epoch);
  if (error || !Array.isArray(data)) throw new Error("The usdc_grants table could not be read.");
  const otherEpoch = new Set((data as { user_id?: unknown }[]).map(value => value.user_id).filter((id): id is string => typeof id === "string"));
  return { rows, otherEpoch };
}

/** Where a wallet stands before anything is sent. Only `candidate` wallets ever reach provisionUsdcGrant. */
function classify(wallet: Wallet, row: GrantRowLite | undefined, otherEpoch: Set<string>, sinceMs: number, excluded: Set<string>): Item {
  const item = (kind: Item["kind"], reason: string): Item => ({ wallet, kind, reason });
  if (row?.status === "paid") return item("settled", "already_paid");
  if (row?.status === "skipped") return item("settled", `already_skipped:${row.skipReason ?? "unknown"}`);
  if (row?.status === "failed") return item("settled", "failed_needs_review");
  // The owner's exclusions (DESIGN Q5) are never sent to the grant path, not even to reconcile (the cron does that).
  if (excluded.has(wallet.userId)) return item("blocked", "excluded");
  if (row?.status === "submitted") return item("candidate", "reconcile");
  if (!(Date.parse(wallet.createdAt) < sinceMs)) return item("blocked", "created_since");
  if (otherEpoch.has(wallet.userId)) return item("blocked", "other_epoch_in_flight");
  if (!PUBLIC_KEY.test(wallet.publicKey)) return item("blocked", "wallet_malformed");
  return item("candidate", row ? "resume" : "new");
}

/**
 * Dry run only: what provisionUsdcGrant is expected to do with a wallet that has no settled row, from the same reads it
 * makes (Auth, then the wallet's Horizon account and USDC line) and nothing else. Apply never relies on this: there the
 * grant path itself decides.
 */
async function predict(app: BackfillApp, admin: TreasuryAdmin, item: Item, epoch: number): Promise<Item["prediction"]> {
  if (item.reason === "reconcile") return { grant: true, detail: "reconcile" };
  const eligibility = await app.grants.authEligibility(admin, item.wallet.userId);
  if (eligibility === "missing") return { grant: false, detail: "no_auth_user" };
  if (eligibility === "ineligible") return { grant: false, detail: "ineligible_user" };
  const earlier = await app.grants.grantPaidInAnotherEpoch(admin, item.wallet.userId, epoch);
  if (earlier.state === "on_network") return { grant: false, detail: `paid_in_epoch_${earlier.epoch}_apply_stops` };
  if (earlier.state === "unknown") throw new Error("Horizon could not say whether an earlier epoch's grant is still on the network.");
  const account = await app.wallet.readTestnetAccount(item.wallet.publicKey);
  const shape = item.reason === "resume" ? "resume" : "new";
  if (!account) return { grant: true, detail: `${shape}:needs_friendbot` };
  const line = app.wallet.testnetUsdcBalance(account);
  if (!line.trustline) return { grant: true, detail: `${shape}:sponsored_trustline` };
  if (!line.authorized) return { grant: false, detail: "trustline_unauthorized" };
  const room = app.wallet.usdcLineHeadroomUnits(line);
  if (room === null) return { grant: false, detail: "line_unreadable_apply_stops" };
  if (room < app.grants.USDC_GRANT_UNITS) return { grant: false, detail: "line_full" };
  return { grant: true, detail: `${shape}:payment_only` };
}

export async function runBackfill(options: BackfillOptions, deps: BackfillDeps): Promise<BackfillSummary> {
  const { app } = deps;
  const env = app.env;
  const ref = supabaseProjectRef(env.NEXT_PUBLIC_SUPABASE_URL);
  const secrets = [env.SUPABASE_SERVICE_ROLE_KEY, env.WALLET_ENC_KEY, env.REFERRAL_REWARD_TREASURY_SECRET,
    env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, ref, options.project];
  const log = (line: string) => deps.log(redactLine(line, secrets));
  const summary = emptySummary(options.apply ? "apply" : "dry-run");
  const abort = (reasons: string[]) => {
    summary.aborted = reasons;
    for (const reason of reasons) log(`ABORT  ${reason}`);
    log("Nothing was sent and nothing was written.");
    return summary;
  };
  const refuse = () => {
    for (const reason of summary.refusals) log(`REFUSED  ${reason}`);
    log("--apply refused. Nothing was sent and nothing was written.");
    return summary;
  };

  log(options.apply ? "USDC grant backfill · APPLY: grants go through the app's grant path (lib/server/usdcGrants.ts)"
    : "USDC grant backfill · dry run: no Friendbot, no submission, no database write");

  // 1. The environment, offline. Any failure stops every run before a network or database read.
  const problems: string[] = [];
  if (!options.project) problems.push("--project <ref> is required: the Supabase project ref of the env file [C6].");
  else if (!ref) problems.push("NEXT_PUBLIC_SUPABASE_URL is not an https://<ref>.supabase.co URL, so --project cannot be checked [C6].");
  else if (options.project !== ref) problems.push(`--project ${projectHash(options.project)} is not the env file's Supabase project ${projectHash(ref)} [C6].`);
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) problems.push("SUPABASE_SERVICE_ROLE_KEY is not set.");
  if (!walletKeyDecodes(env.WALLET_ENC_KEY)) problems.push("WALLET_ENC_KEY does not decode to 32 bytes.");
  const settings = app.grants.grantSettings();
  if (!settings) problems.push("A USDC_GRANT_* value is malformed (epoch 1-100, whole numbers for the cap, floor and reserve).");
  else if (!settings.sinceIso || settings.sinceMs === null) problems.push("USDC_GRANT_SINCE is not set: the backfill grants the wallets created before it.");
  const treasury = app.treasury.treasuryConfig();
  if (!treasury) problems.push("REFERRAL_REWARD_TREASURY_SECRET / _PUBLIC are missing, or the secret does not derive the public key.");
  let excluded = new Set<string>();
  if (options.excludeFile) {
    try { excluded = parseExcludeList((deps.readFile ?? (path => readFileSync(path, "utf8")))(options.excludeFile)); } catch (error) {
      problems.push(`--exclude-file ${basename(options.excludeFile)}: ${error instanceof Error && error.message.startsWith("line ") ? error.message : "could not be read"}.`);
    }
  }
  if (problems.length || !settings || !settings.sinceIso || settings.sinceMs === null || !treasury || !ref) return abort(problems);
  const sinceIso = settings.sinceIso;
  const sinceMs = settings.sinceMs;

  // 2. The apply gate, offline. --apply stops here, before any read, when one of these fails.
  const today = utcDate(deps.now());
  if (!options.ownerGo) summary.refusals.push(`--owner-go is missing: the owner's go, as today's UTC date (${today}).`);
  else if (options.ownerGo !== today) summary.refusals.push(`--owner-go ${options.ownerGo} is not today's UTC date (${today}).`);
  if (!options.treasuryProductionOnly)
    summary.refusals.push("--treasury-production-only is missing: check in Vercel that the treasury and USDC_GRANT_* variables are set for Production only [C6].");
  if (app.grants.usdcGrantMode() !== "signup")
    summary.refusals.push("USDC_GRANT_MODE is not signup (or VERCEL_ENV is not production): the grant path builds nothing. Use Production's values.");
  for (const problem of deps.envProblems ?? []) {
    summary.refusals.push(`${problem} Unset it in the shell, or run under env -i (runbook §2).`);
    if (!options.apply) log(`WARNING       ${problem}`);
  }
  if (options.apply && summary.refusals.length) return refuse();

  log(`Project       ${projectHash(ref)} · treasury ${maskAddress(treasury.publicKey)} · epoch ${settings.epoch} · wallets created before ${sinceIso}`);
  if (excluded.size) log(`Excluded      ${excluded.size} user id(s) from ${basename(options.excludeFile ?? "")}: never sent to the grant path`);
  if (sinceMs > deps.now()) log("WARNING       USDC_GRANT_SINCE is in the future: wallets created until then are left to neither path yet.");

  // 3. Network and database, read-only.
  if (!(await app.treasury.verifyTestnet())) return abort(["Horizon is unreachable or is not Stellar Testnet."]);
  if (!(await app.treasury.rpcTransactionStatus(PROBE_HASH))) return abort(["Stellar RPC is unreachable or is not Testnet (it is the second witness before any envelope is replaced, [C5])."]);
  const clock = await measureClockBounds(deps);
  if (clock === null) return abort(["Horizon's latest ledger could not be read, or it did not advance in 15 s."]);
  const offset = `between ${seconds(clock.lowMs)} and ${seconds(clock.highMs)}`;
  log(`Network       Horizon Testnet ✓ · RPC Testnet ✓ · clock ${offset} from Horizon's ledger close (both within 5 s required)`);
  if (clock.lowMs < -MAX_CLOCK_SKEW_MS || clock.highMs > MAX_CLOCK_SKEW_MS)
    summary.refusals.push(`The local clock is ${offset} from Horizon's ledger close time: both must be within 5 s [C6]. Sync the clock (NTP) and run again.`);
  if (options.apply && summary.refusals.length) return refuse();

  const admin = app.admin();
  const lock = await admin.from("referral_reward_treasury_lock").select("lock_id").eq("lock_id", 1).maybeSingle();
  if (lock.error || !lock.data) return abort(["The treasury lock row (referral_reward_treasury_lock, lock_id = 1) is missing or unreadable."]);
  let epochs: Awaited<ReturnType<typeof readEpochs>>;
  try { epochs = await readEpochs(admin); } catch { return abort(["The usdc_grants table could not be read."]); }
  for (const [epoch, statuses] of [...epochs.counts].sort(([a], [b]) => a - b))
    log(`Rows          epoch ${epoch}${epoch === settings.epoch ? " (this run)" : ""}: ${formatCounts(statuses)}`);
  if (!epochs.counts.size) log("Rows          none yet");
  // [C7] A wrong epoch in the env file would make every wallet look ungranted (review round 1 of #221).
  if (epochs.newestAppEpoch === null)
    summary.refusals.push("No sign-up grant row exists yet, so USDC_GRANT_EPOCH cannot be checked: grant one fresh test sign-up first (runbook §1).");
  else if (epochs.newestAppEpoch !== settings.epoch)
    summary.refusals.push(`USDC_GRANT_EPOCH ${settings.epoch} is not the epoch of Production's newest sign-up grant (${epochs.newestAppEpoch}) [C7].`);
  if (options.apply && summary.refusals.length) return refuse();
  const headroom = await app.grants.usdcGrantTreasuryHeadroom(admin);
  if (!headroom.ok && headroom.status !== "treasury_unfunded")
    return abort([`Treasury headroom could not be read (${headroom.status}): an RPC, Horizon or database error.`]);
  summary.headroom = headroom.ok ? headroom.grants : 0n;
  if (headroom.ok) {
    log(`Treasury      USDC ${units(headroom.usdcAvailableUnits)} available${headroom.usdcAuthorized ? "" : " (line NOT authorized)"} · XLM ${units(headroom.xlmAvailableStroops)} available · sponsoring ${headroom.numSponsoring} · fee ${headroom.feePerOperation} stroops/op`);
    log(`Headroom      ${headroom.grants} grants: USDC ${headroom.byUsdc} · XLM ${headroom.byXlm} · daily cap ${headroom.byCap} (${headroom.grantedInCapWindow} of ${headroom.dailyCap} used in 24 h)`);
  } else log("Treasury      the treasury account does not exist on Testnet: headroom 0");

  // 4. Which wallets, and where each stands. A dry run also predicts each candidate from read-only reads.
  let scan: Item[];
  try {
    let wallets: Wallet[];
    if (options.user) {
      const wallet = await readWallet(admin, options.user);
      if (!wallet) return abort(["--user has no wallet."]);
      wallets = [wallet];
    } else {
      const after = options.after ? await readWallet(admin, options.after) : null;
      if (options.after && !after) return abort(["--after names no wallet: use the cursor a previous run printed."]);
      wallets = await scanWallets(admin, sinceIso, after);
    }
    const { rows, otherEpoch } = await readGrantRows(admin, settings.epoch);
    scan = wallets.map(wallet => classify(wallet, rows.get(wallet.userId), otherEpoch, sinceMs, excluded));
    if (!options.apply) for (const item of scan) if (item.kind === "candidate") item.prediction = await predict(app, admin, item, settings.epoch);
  } catch (error) {
    return abort([`A read failed: ${error instanceof Error ? error.message : "unknown error"} (RPC, Horizon or database).`]);
  }

  summary.scanned = scan.length;
  const candidates = scan.filter(item => item.kind === "candidate");
  const eligibleDetail: Record<string, number> = {};
  for (const item of scan) {
    if (item.kind !== "candidate") count(summary.skipped, item.reason);
    else if (item.prediction && !item.prediction.grant) count(summary.skipped, item.prediction.detail);
    else count(eligibleDetail, item.prediction?.detail ?? item.reason);
  }
  summary.eligible = Object.values(eligibleDetail).reduce((total, value) => total + value, 0);
  const plannedItems = candidates.slice(0, options.limit ?? candidates.length);
  summary.planned = plannedItems.length;
  summary.batches = Math.ceil(plannedItems.length / options.batchSize);
  const skippedTotal = Object.values(summary.skipped).reduce((total, value) => total + value, 0);

  log(`Wallets       ${scan.length} scanned${options.user ? " (--user)" : options.after ? " after the cursor" : ""}`);
  log(`Eligible      ${summary.eligible}${options.apply ? " (the grant path decides each)" : " (predicted)"}: ${formatCounts(eligibleDetail)}`);
  log(`Skipped       ${skippedTotal}: ${formatCounts(summary.skipped)}`);
  for (const item of scan) {
    const reason = item.kind !== "candidate" ? item.reason : item.prediction && !item.prediction.grant ? `${item.prediction.detail} (predicted)` : null;
    if (reason) log(`  skip  ${maskAddress(item.wallet.publicKey)}  user ${item.wallet.userId}  ${reason}`);
  }
  log(`Plan          ${plannedItems.length} wallet(s) to the grant path in ${summary.batches} batch(es) of up to ${options.batchSize}`
    + `${options.limit !== null && candidates.length > plannedItems.length ? ` (--limit ${options.limit} of ${candidates.length})` : ""}`);
  if (summary.headroom < BigInt(candidates.length))
    log(`WARNING       Headroom (${summary.headroom} grants) covers fewer than the ${candidates.length} wallets left: fund the treasury before the backfill can finish.`);
  if (summary.headroom < BigInt(plannedItems.length))
    summary.refusals.push(`Treasury headroom (${summary.headroom} grants) does not cover the ${plannedItems.length} planned: fund the treasury, wait for the daily cap, or lower --limit.`);

  if (!options.apply) {
    log(summary.refusals.length ? `Apply gate    --apply would be refused: ${summary.refusals.join(" ")}` : "Apply gate    --apply would pass these checks.");
    summary.cursor = options.after;
    log(`Cursor        unchanged (a dry run processes nothing)${options.after ? `: --after ${options.after}` : ""}`);
    summary.exitCode = 0;
    return summary;
  }
  if (summary.refusals.length) return refuse();

  // 5. Apply, in batches. Each wallet goes through provisionUsdcGrant(userId, "backfill"), serially.
  const completed = new Set<Item>();
  const stopAt = (item: Item | null, status: string, reason: string) => {
    summary.stop = { userId: item?.wallet.userId ?? null, status, reason };
    log(`STOP  ${item ? `${maskAddress(item.wallet.publicKey)}  user ${item.wallet.userId}: ` : ""}${status}: ${reason}. Nothing more was sent.`);
  };
  // A wallet still waiting on another epoch's envelope [C7] is open too: the cursor never passes it (review round 1).
  const cursorNow = () => {
    if (options.user) return null;
    const open = scan.findIndex(item => (item.kind === "candidate" && !completed.has(item)) || item.reason === "other_epoch_in_flight");
    const index = open === -1 ? scan.length : open;
    return index > 0 ? scan[index - 1].wallet.userId : options.after;
  };
  const paid: Record<string, number> = {};
  let position = 0;
  batches: for (let start = 0, batch = 1; start < plannedItems.length; start += options.batchSize, batch++) {
    const items = plannedItems.slice(start, start + options.batchSize);
    if (utcDate(deps.now()) !== options.ownerGo) { stopAt(items[0], "owner_go_expired", STOP_REASONS.owner_go_expired); break; }
    const before = await app.grants.usdcGrantTreasuryHeadroom(admin);
    if (!before.ok) { stopAt(items[0], before.status, STOP_REASONS[before.status] ?? before.status); break; }
    if (before.grants < BigInt(items.length)) {
      const status = before.byCap === before.grants ? "daily_cap" : "treasury_unfunded";
      stopAt(items[0], status, `${STOP_REASONS[status]}: headroom ${before.grants} is less than this batch of ${items.length}`);
      break;
    }
    log(`Batch ${batch}/${summary.batches} · headroom ${before.grants} grants`);
    for (const item of items) {
      position++;
      const result = await app.grants.provisionUsdcGrant(item.wallet.userId, "backfill");
      summary.results.push({ userId: item.wallet.userId, status: result.status, ...(result.hash ? { hash: result.hash } : {}),
        ...(result.skipReason ? { skipReason: result.skipReason } : {}) });
      const detail = result.status === "skipped" ? `skipped (${result.skipReason ?? "unknown"})` : result.status;
      log(`  ${position}/${plannedItems.length}  ${maskAddress(item.wallet.publicKey)}  ${detail}${result.hash ? `  tx ${result.hash}` : ""}`);
      if (!CONTINUE.has(result.status)) { stopAt(item, result.status, STOP_REASONS[result.status] ?? result.status); break batches; }
      completed.add(item);
      if (result.status === "paid") count(paid, "paid");
      else count(summary.skipped, result.status === "skipped" ? result.skipReason ?? "skipped" : result.status);
    }
    const cursor = cursorNow();
    log(`Batch ${batch}/${summary.batches} done${cursor ? ` · cursor --after ${cursor}` : ""}`);
  }

  summary.cursor = cursorNow();
  const remaining = candidates.filter(item => !completed.has(item)).length;
  const waiting = scan.filter(item => item.reason === "other_epoch_in_flight").length;
  if (waiting) log(`Waiting       ${waiting} wallet(s) with another epoch's envelope in flight: the cursor stays before them`);
  log(`Result        paid ${paid.paid ?? 0} · skipped ${formatCounts(summary.skipped)} · not yet processed ${remaining}`);
  if (summary.cursor) log(`Cursor        --after ${summary.cursor}${summary.stop ? " (the stopped wallet is retried first)" : ""}`);
  else log(`Cursor        ${options.user ? "n/a (--user)" : "none: start from the beginning"}`);
  summary.exitCode = summary.stop ? 1 : 0;
  return summary;
}

// ── Command line ─────────────────────────────────────────────────────────────────────────────────────────────────

export async function main(argv: readonly string[], io: { log(line: string): void; error(line: string): void } = console): Promise<number> {
  let options: BackfillOptions;
  try { options = parseBackfillArgs(argv); } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.error(error.message);
    io.error(USAGE);
    return 2;
  }
  if (options.help) { io.log(USAGE); return 0; }
  const summary = await runBackfill(options, {
    app: loadBackfillApp(process.env),
    now: () => Date.now(),
    sleep: ms => new Promise(done => setTimeout(done, ms)),
    log: line => io.log(line),
    envProblems: envFileProblems(process.execArgv, process.env, path => readFileSync(path, "utf8")),
  });
  return summary.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, (error: unknown) => {
    const env = process.env;
    console.error(redactLine(`backfill failed: ${error instanceof Error ? error.message : "unknown error"}`,
      [env.SUPABASE_SERVICE_ROLE_KEY, env.WALLET_ENC_KEY, env.REFERRAL_REWARD_TREASURY_SECRET, env.NEXT_PUBLIC_SUPABASE_URL]));
    process.exitCode = 1;
  });
}
