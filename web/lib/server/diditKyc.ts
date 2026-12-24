import "server-only";

import { createHash } from "node:crypto";
import type { CauseNotice } from "@/lib/inbox";
import { identityCreditAlert } from "@/lib/ops-messages";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { noteActionFailure } from "@/lib/server/actionErrors";
import {
  createDiditClient, diditCheckOver, diditCheckResumable, DiditError, mapDiditStatus, readDiditConfig, readDiditWebhookSecret, verifyDiditWebhook,
  type DiditConfig, type DiditEnvironment, type DiditKind, type DiditMappedStatus, type DiditSession,
} from "@/lib/server/didit";
import { alertTeam } from "@/lib/server/telegram";

/**
 * Didit KYC (individual) and KYB (company) for Cause organizers. Sandbox unless `NEXT_PUBLIC_DIDIT_ENVIRONMENT=live`
 * (`readDiditConfig`). A row belongs to the environment that wrote it: a Sandbox pass never reads as a live one, and
 * switching environment starts the check again. One row per person, wallet and type, holding one session: it is written
 * before the browser opens Didit, and the webhook and the status read both move it forward (`take`).
 */
export type DiditKycStatus = DiditMappedStatus;
export type DiditKycKey = { ownerId: string; walletAddress: string; applicantType: DiditKind };
export type DiditKycRow = DiditKycKey & {
  vendorData: string; sessionId: string | null; sessionUrl: string | null; status: DiditKycStatus;
  diditStatus: string | null; approvedAt: string | null;
  /** When `diditStatus` began. */
  lastEventAt: string | null;
  environment: DiditEnvironment;
  /** The last write, which is also the last time this row was known to match Didit. */
  updatedAt: string;
};

export type DiditKycRepository = {
  read(key: DiditKycKey): Promise<DiditKycRow | null>;
  readByVendorData(vendorData: string): Promise<DiditKycRow | null>;
  readForOwner(ownerId: string): Promise<DiditKycRow[]>;
  /** Writes `next` only while the row is still `was` (null: only while there is none). False: someone else wrote first. */
  write(next: DiditKycRow, was: DiditKycRow | null, eventId: string | null): Promise<boolean>;
  readApprovedForWallet(walletAddress: string, environment: DiditEnvironment): Promise<{ approvedAt: string } | null>;
};

type Env = Record<string, string | undefined>;
type Client = ReturnType<typeof createDiditClient>;
type Dependencies = { env?: Env; repository?: DiditKycRepository; client?: Client; now?: () => Date };

const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUBLIC_WALLET = /^G[A-Z2-7]{55}$/;
const VENDOR_DATA = /^salapi-didit-v1-(individual|company)-[a-f0-9]{64}$/;
const SESSION_URL = /^https:\/\/verify\.didit\.me\//;
/** Didit's clock counts whole seconds and is not Salapi's: an event this close to the last write may be older than it. */
const CLOCK_MARGIN_MS = 5_000;
/** New Didit sessions for one person and type in 24 hours. Each finished one is billed; going on with an open one is not counted. */
const DAILY_SESSIONS = 3;
/** Didit waits 5 seconds for a webhook's answer (https://docs.didit.me/integration/webhooks). */
const WEBHOOK_ASK_MS = 3_000;

/** Both workflows are needed, since Create asks for either an individual or a company check. */
export function readDiditKycConfig(env: Env = process.env): (DiditConfig & { kybWorkflowId: string }) | null {
  const config = readDiditConfig(env);
  return config && config.kybWorkflowId ? { ...config, kybWorkflowId: config.kybWorkflowId } : null;
}

/** True once a check can be started and read back. The webhook is optional: the status read reconciles without it. */
export function diditKycReady(env: Env = process.env): boolean {
  return readDiditKycConfig(env) !== null;
}

export function canonicalDiditVendorData(ownerId: string, walletAddress: string, applicantType: DiditKind): string {
  const identity = `${ownerId.toLowerCase()}\0${walletAddress}\0${applicantType}`;
  return `salapi-didit-v1-${applicantType}-${createHash("sha256").update(identity).digest("hex")}`;
}

function validKey(key: DiditKycKey): boolean {
  return OWNER_ID.test(key.ownerId) && PUBLIC_WALLET.test(key.walletAddress) && (key.applicantType === "individual" || key.applicantType === "company");
}

type DbRow = {
  owner_id: string; wallet_address: string; applicant_type: DiditKind; vendor_data: string; session_id: string | null;
  session_url: string | null; status: DiditKycStatus; didit_status: string | null; approved_at: string | null; last_event_at: string | null;
  environment: string | null; updated_at: string;
};
const COLUMNS = "owner_id, wallet_address, applicant_type, vendor_data, session_id, session_url, status, didit_status, approved_at, last_event_at, environment, updated_at";

function fromDb(row: DbRow): DiditKycRow {
  return {
    ownerId: row.owner_id, walletAddress: row.wallet_address, applicantType: row.applicant_type, vendorData: row.vendor_data,
    sessionId: row.session_id, sessionUrl: row.session_url, status: row.status, diditStatus: row.didit_status,
    approvedAt: row.approved_at, lastEventAt: row.last_event_at,
    // Rows from before the environment was recorded were all Sandbox.
    environment: row.environment === "live" ? "live" : "sandbox", updatedAt: row.updated_at,
  };
}

/** Later than the row's last write even within one millisecond, so `write` can always tell the two apart. */
const stamp = (now: Date, after = "") => new Date(Math.max(now.getTime(), (Date.parse(after) || 0) + 1)).toISOString();

/** The row once Didit's status is known to be `diditStatus`, since `at`. */
export function diditKycTransition(current: DiditKycRow, diditStatus: string, at: string): DiditKycRow {
  const status = mapDiditStatus(diditStatus);
  if (current.diditStatus === diditStatus && current.status === status) return current;
  // The first approval is kept while a later review asks for more (payout checks the earliest pass). A final rejection
  // ends it, also for a check started after it.
  const earlier = [current.status, status].includes("rejected") ? null : current.approvedAt;
  return { ...current, status, diditStatus, approvedAt: earlier ?? (status === "approved" ? at : null), lastEventAt: at };
}

export function createSupabaseDiditKycRepository(): DiditKycRepository {
  const table = () => createSupabaseAdmin().from("didit_kyc_sessions");
  return {
    async read(key) {
      const { data, error } = await table().select(COLUMNS).eq("owner_id", key.ownerId)
        .eq("wallet_address", key.walletAddress).eq("applicant_type", key.applicantType).maybeSingle();
      if (error) throw new Error("Didit status unavailable");
      return data ? fromDb(data as DbRow) : null;
    },
    async readByVendorData(vendorData) {
      const { data, error } = await table().select(COLUMNS).eq("vendor_data", vendorData).maybeSingle();
      if (error) throw new Error("Didit status unavailable");
      return data ? fromDb(data as DbRow) : null;
    },
    async readForOwner(ownerId) {
      const { data, error } = await table().select(COLUMNS).eq("owner_id", ownerId);
      if (error && NO_TABLE.has(error.code)) return []; // no check was ever saved here
      if (error || !Array.isArray(data)) throw new Error("Didit status unavailable");
      return (data as DbRow[]).map(fromDb);
    },
    async write(next, was, eventId) {
      const row = {
        owner_id: next.ownerId, wallet_address: next.walletAddress, applicant_type: next.applicantType, vendor_data: next.vendorData,
        session_id: next.sessionId, session_url: next.sessionUrl, status: next.status, didit_status: next.diditStatus,
        approved_at: next.approvedAt, last_event_at: next.lastEventAt, last_event_id: eventId, environment: next.environment, updated_at: next.updatedAt,
      };
      if (!was) {
        const { error } = await table().insert(row);
        if (error && error.code !== "23505") throw new Error("Didit status could not be saved");
        return !error;
      }
      const { data, error } = await table().update(row).eq("vendor_data", was.vendorData).eq("updated_at", was.updatedAt).select("vendor_data");
      if (error || !Array.isArray(data)) throw new Error("Didit status could not be saved");
      return data.length > 0;
    },
    async readApprovedForWallet(walletAddress, environment) {
      const query = table().select("approved_at, vendor_data, owner_id, applicant_type")
        .eq("wallet_address", walletAddress).not("approved_at", "is", null).neq("status", "rejected");
      const { data, error } = await (environment === "live" ? query.eq("environment", "live") : query.or("environment.is.null,environment.eq.sandbox"))
        .order("approved_at", { ascending: true }).limit(5);
      if (error) throw new Error("Didit approval unavailable");
      const rows = (data ?? []) as { approved_at: string; vendor_data: string; owner_id: string; applicant_type: DiditKind }[];
      const valid = rows.find(row => row.vendor_data === canonicalDiditVendorData(row.owner_id, walletAddress, row.applicant_type));
      return valid ? { approvedAt: valid.approved_at } : null;
    },
  };
}

function deps(input: Dependencies) {
  const env = input.env ?? process.env;
  const config = readDiditKycConfig(env);
  return {
    config,
    repository: input.repository ?? createSupabaseDiditKycRepository(),
    client: input.client ?? (config ? createDiditClient(config) : null),
    now: input.now ?? (() => new Date()),
  };
}

/**
 * Where Didit sends the browser back once its hosted flow ends. Only the Verify identity screen of this origin is
 * accepted (its `returnTo` query kept), so a request cannot turn the callback into an open redirect.
 */
export function diditCallbackUrl(origin: string, returnPath: unknown, applicantType: DiditKind): string | null {
  let base: URL;
  try { base = new URL(origin); } catch { return null; }
  if ((base.protocol !== "https:" && base.protocol !== "http:") || base.origin !== origin) return null;
  const path = typeof returnPath === "string" && returnPath.length <= 512 ? returnPath : "/you/kyc-tier";
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  let target: URL;
  try { target = new URL(path, base); } catch { return null; }
  if (target.origin !== base.origin || target.pathname !== "/you/kyc-tier") return null;
  for (const name of ["didit", "applicantType", "verificationSessionId", "status"]) target.searchParams.delete(name);
  target.hash = "";
  target.searchParams.set("didit", "return");
  target.searchParams.set("applicantType", applicantType);
  return target.toString();
}

type Ready = { config: DiditConfig; repository: DiditKycRepository; client: Client; now: () => Date };
type DiditNews = { diditStatus: string; at: string; eventId: string; callback?: unknown };

/** What Didit says about this session now. Throws when it does not say. */
async function ask({ client, now }: Ready, sessionId: string, timeoutMs?: number): Promise<DiditNews> {
  const decision = await client.readDecision(sessionId, timeoutMs);
  if (typeof decision.status !== "string") throw new Error("Didit decision is unreadable");
  return { diditStatus: decision.status, at: now().toISOString(), eventId: `decision:${sessionId}:${decision.status}`, callback: decision.callback };
}

/**
 * Moves a row to what Didit says about its session, whatever order that arrives in. Didit promises no order for webhooks
 * and repeats them, so an event is taken at its word only when it happened after the row was last known to be right; any
 * other, and every status read, asks Didit. The row is written only if nobody wrote it meanwhile, else all of it runs
 * again on the row they left. Null when this session is not the row's (replaced, deleted, or of the other environment).
 */
async function take(ready: Ready, vendorData: string, sessionId: string, event?: DiditNews, timeoutMs?: number):
  Promise<{ row: DiditKycRow; changed: boolean; callback?: unknown } | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await ready.repository.readByVendorData(vendorData);
    if (!row || row.environment !== ready.config.environment || row.sessionId !== sessionId) return null;
    const news = event && Date.parse(event.at) > Date.parse(row.updatedAt) + CLOCK_MARGIN_MS ? event : await ask(ready, sessionId, timeoutMs);
    const next = { ...diditKycTransition(row, news.diditStatus, news.at), updatedAt: stamp(ready.now(), row.updatedAt) };
    if (await ready.repository.write(next, row, news.eventId)) return { row: next, changed: next.diditStatus !== row.diditStatus, callback: news.callback };
  }
  throw new Error("Didit status could not be saved");
}

const CREDIT_ALERT_EVERY_MS = 30 * 60_000;
// ponytail: per server instance, like the outage alert (lib/server/actionErrors.ts).
let creditAlertAt = 0;

/** Why a check could not be started, for the screen to word: `error` is fixed English and never shown as it is. */
export type DiditStartCode = "not_configured" | "approved" | "too_many" | "no_credit" | "unavailable";
const REFUSED: Record<DiditStartCode, string> = {
  not_configured: "Didit is not configured.",
  approved: "Your identity check is already approved.",
  too_many: "Too many identity checks were started today. Try again tomorrow.",
  no_credit: "Identity checks are paused right now. Try again later.",
  unavailable: "Didit is unavailable right now.",
};
const refuse = (code: DiditStartCode) => ({ ok: false as const, error: REFUSED[code], code });
/** What a check that could not start is called in the app's error log. The admin panel counts these (lib/server/adminIdentity.ts). */
export const START_CHECK = "startIdentityCheck";

/**
 * The link to a person's check. The one that is open is handed back, however often it is asked for; only a check that is
 * over (declined, expired, abandoned) or gone at Didit starts another, at most `DAILY_SESSIONS` a day.
 */
export async function createDiditKycSession(key: DiditKycKey, input: Dependencies & { language?: string; callback?: string } = {}):
  Promise<{ ok: true; url: string; sessionId: string; applicantType: DiditKind } | { ok: false; error: string; code?: DiditStartCode }> {
  const { config, repository, client, now } = deps(input);
  if (!config || !client) return refuse("not_configured");
  if (!validKey(key)) return { ok: false, error: "Your account could not be matched to a wallet." };
  const ready: Ready = { config, repository, client, now };
  const { applicantType } = key;
  const vendorData = canonicalDiditVendorData(key.ownerId, key.walletAddress, applicantType);
  const open = { kind: applicantType, vendorData, language: input.language, callback: input.callback };
  const usable = (row: DiditKycRow | null) => row?.environment === config.environment && row.sessionId && row.sessionUrl
    ? { ok: true as const, url: row.sessionUrl, sessionId: row.sessionId, applicantType } : null;
  try {
    let current = await repository.read(key);
    const stored = usable(current);
    if (stored) {
      const asked = await take(ready, vendorData, stored.sessionId)
        .catch(error => { if (error instanceof DiditError && error.status === 404) return null; throw error; });
      // Also when Didit has since dropped the session of a passed check (it keeps them for a set time only).
      if ((asked?.row ?? current)?.status === "approved") return refuse("approved");
      if (asked && !diditCheckOver(asked.row.diditStatus)) {
        // A person's unfinished check takes a new way back to Salapi when it is asked for again, on the same link (a
        // company's keeps its first): best effort, as the link works either way.
        if (applicantType === "individual" && input.callback && asked.callback !== input.callback && asked.row.diditStatus !== "In Review")
          await client.createSession(open).catch(() => null);
        return stored;
      }
      current = await repository.read(key);
      const other = usable(current);
      if (other && other.sessionId !== stored.sessionId) return other; // started in another tab meanwhile
    }
    const day = new Date(now().getTime() - 24 * 3_600_000);
    const previous = current?.sessionId ?? null;
    const replaceable = (row: DiditKycRow | null) => (row?.sessionId ?? null) === previous && !(row?.environment === config.environment && row.status === "approved");
    // Of this type only: a company's check can hold checks of its people, which are not it.
    const list = async () => (await client.listSessions(vendorData, day)).filter(item => item.kind === applicantType);
    // Open at Didit but not on record here, as when saving it failed: the check to go on with, since another would be paid for too.
    // Without its link nothing starts: the tap fails and the next one asks again.
    const unsaved = async (sessions: DiditSession[]): Promise<DiditSession | undefined> => {
      const found = sessions.find(item => item.sessionId !== previous && !diditCheckOver(item.status));
      if (!found) return undefined;
      const url = found.url || String((await client.readDecision(found.sessionId)).session_url);
      if (!SESSION_URL.test(url)) throw new Error("Didit has an open check without a usable link");
      return { ...found, url };
    };
    // A list Didit cannot give stops nobody: it is a cost guard, and the team sees that it did not run.
    const started = await list().catch(error => { noteActionFailure("countIdentityChecks", error); return []; });
    let session = await unsaved(started);
    if (!session) {
      if (started.length >= DAILY_SESSIONS) return refuse("too_many");
      // One key for whatever follows the last check Didit has, in any language: taps, tabs and retries together open one session
      // at most, so they cannot outrun the day's limit.
      const idempotencyKey = createHash("sha256").update([vendorData, previous, started[0]?.sessionId ?? previous].join("\0")).digest("hex");
      // Didit answers 409 to a tap that asks differently (another language or way back), or while the first is running: what
      // that first one opened is this tap's check too.
      session = await client.createSession({ ...open, idempotencyKey }).catch(async error => {
        if (!(error instanceof DiditError && error.status === 409)) throw error;
        return unsaved(await list().catch(() => []));
      });
      if (session && !SESSION_URL.test(session.url)) throw new Error("Didit returned an unexpected session link");
    }
    // Written again when only the ended check moved meanwhile (a late event), never over a pass or another new check.
    for (let attempt = 0; session && attempt < 3 && replaceable(current); attempt++) {
      const saved = await repository.write({
        ...key, vendorData, sessionId: session.sessionId, sessionUrl: session.url, environment: config.environment, status: "not_started", diditStatus: null, lastEventAt: null,
        // An earlier pass stays through a new check, unless a rejection ended it.
        approvedAt: current?.environment === config.environment && current.status !== "rejected" ? current.approvedAt : null,
        updatedAt: stamp(now(), current?.updatedAt),
      }, current, null);
      if (saved) return { ok: true, url: session.url, sessionId: session.sessionId, applicantType };
      current = await repository.read(key);
    }
    // Another tab saved one first: that is the check to go on with. With none saved, the next tap gets this same session.
    const other = usable(await repository.read(key));
    return other && other.sessionId !== previous ? other : refuse("unavailable");
  } catch (error) {
    noteActionFailure(START_CHECK, error);
    if (!(error instanceof DiditError && error.noCredit)) return refuse("unavailable");
    if (Date.now() - creditAlertAt > CREDIT_ALERT_EVERY_MS) {
      creditAlertAt = Date.now();
      alertTeam(async () => identityCreditAlert(new Date()));
    }
    return refuse("no_credit");
  }
}

/**
 * The status of a check. Didit is asked first unless it was already approved, as a webhook may be late or lost; `saved`
 * reads Salapi's own row and waits for nothing else, and `confirm` asks even about an approval. When Didit does not
 * answer, the stored status stands. `canContinue`: begun and not finished, so the same link goes on with it.
 */
export async function readDiditKycStatus(key: DiditKycKey, input: Dependencies & { ask?: "saved" | "confirm" } = {}):
  Promise<{ ok: true; status: DiditKycStatus; canContinue?: true } | { ok: false; error: string }> {
  const { config, repository, client, now } = deps(input);
  // Not connected here (local, CI): nobody has started a check, and starting one says so (`not_configured`).
  if (!config || !client) return { ok: true, status: "not_started" };
  if (!validKey(key)) return { ok: false, error: "Your account could not be matched to a wallet." };
  try {
    let row = await repository.read(key);
    // A check from the other environment does not count here: the user starts it again.
    if (!row || row.environment !== config.environment) return { ok: true, status: "not_started" };
    if (row.sessionId && input.ask !== "saved" && (row.status !== "approved" || input.ask === "confirm"))
      row = (await take({ config, repository, client, now }, row.vendorData, row.sessionId).catch(() => null))?.row ?? row;
    return { ok: true, status: row.status, ...(diditCheckResumable(row.diditStatus) ? { canContinue: true as const } : {}) };
  } catch {
    return { ok: false, error: "Didit status unavailable." };
  }
}

/** The results of this person's checks, for Notifications: passed, asked for more, or not passed. An unfinished or unopened
 *  check is no result. Read from the row, so starting another check takes the old result away. */
export async function readIdentityNotices(wallet: { ownerId: string; address: string }, input: Dependencies = {}): Promise<CauseNotice[]> {
  const { config, repository } = deps(input);
  if (!config) return [];
  return (await repository.readForOwner(wallet.ownerId)).flatMap((row): CauseNotice[] => {
    if (row.walletAddress !== wallet.address || row.environment !== config.environment || !row.lastEventAt) return [];
    const result = row.status === "approved" || row.status === "rejected" ? row.status
      : row.diditStatus === "Resubmitted" || row.diditStatus === "Kyc Expired" ? "retry" : null;
    return result ? [{ kind: "identity", result, type: row.applicantType, at: new Date(row.lastEventAt).toISOString() }] : [];
  });
}

/** What Didit holds about an account, read before the account goes: these rows go with it. */
export const readDiditRecords = (ownerId: string): Promise<DiditKycRow[]> => createSupabaseDiditKycRepository().readForOwner(ownerId);

/** Asks Didit to erase those records, three times at most. Returns the ones Didit did not confirm, each with its own ids. */
export async function eraseDiditRecords(rows: readonly DiditKycRow[], input: Dependencies & { wait?: (ms: number) => Promise<unknown> } = {}): Promise<DiditKycRow[]> {
  const left: DiditKycRow[] = [];
  for (const row of rows) {
    // Each environment has its own key: a Sandbox check is erased with the Sandbox one.
    const config = readDiditConfig({ ...(input.env ?? process.env), NEXT_PUBLIC_DIDIT_ENVIRONMENT: row.environment });
    const client = input.client ?? (config ? createDiditClient(config) : null);
    let erased = false;
    for (let attempt = 0; client && attempt < 3 && !erased; attempt++) {
      if (attempt) await (input.wait ?? (ms => new Promise(done => setTimeout(done, ms))))(attempt * 2_000);
      erased = await client.erase({ kind: row.applicantType, vendorData: row.vendorData, sessionId: row.sessionId }).then(() => true, () => false);
    }
    if (!erased) left.push(row);
  }
  return left;
}

export async function readApprovedDiditPassForWallet(walletAddress: string, input: Dependencies = {}):
  Promise<{ walletAddress: string; verifiedAt: string } | null> {
  const { config, repository } = deps(input);
  if (!config || !PUBLIC_WALLET.test(walletAddress)) return null;
  const approved = await repository.readApprovedForWallet(walletAddress, config.environment);
  return approved ? { walletAddress, verifiedAt: new Date(approved.approvedAt).toISOString() } : null;
}

/** When the event happened: `created_at`, whole seconds, the same in every repeat. `timestamp` is when this copy was sent. */
function eventTime(event: Record<string, unknown>): string | null {
  for (const value of [event.created_at, event.timestamp]) {
    const ms = typeof value === "string" && !/^\d+$/.test(value) ? Date.parse(value) : Number(value ?? NaN) * 1000;
    if (ms > 0 && ms < 8.64e15) return new Date(ms).toISOString();
  }
  return null;
}

export type DiditWebhookResult = "disabled" | "invalid" | "ignored" | "unchanged" | "applied" | "unavailable";

export async function processDiditKycWebhook(rawBody: Uint8Array, headers: Headers, input: Dependencies = {}): Promise<DiditWebhookResult> {
  const env = input.env ?? process.env;
  const secret = readDiditWebhookSecret(env);
  const { config, repository, client, now } = deps(input);
  if (!secret || !config || !client) return "disabled";
  const verified = verifyDiditWebhook(rawBody, headers, secret, Math.floor(now().getTime() / 1000));
  if (!verified.ok) return "invalid";
  const event = verified.event;
  // Each environment accepts only its own events (a Sandbox key never accepts a live one), and only status changes.
  if (event.environment !== config.environment || event.webhook_type !== "status.updated") return "ignored";
  const vendorData = typeof event.vendor_data === "string" ? event.vendor_data : "";
  const sessionId = typeof event.session_id === "string" ? event.session_id : "";
  const at = eventTime(event);
  if (!VENDOR_DATA.test(vendorData) || !sessionId || typeof event.status !== "string" || !at) return "ignored";
  try {
    const taken = await take({ config, repository, client, now }, vendorData, sessionId, {
      diditStatus: event.status, at, eventId: typeof event.event_id === "string" ? event.event_id : `${vendorData}:${event.status}:${at}`,
    }, WEBHOOK_ASK_MS);
    return !taken ? "ignored" : taken.changed ? "applied" : "unchanged";
  } catch {
    return "unavailable";
  }
}
