import "server-only";

import { createHash } from "node:crypto";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import {
  createDiditClient, mapDiditStatus, readDiditConfig, readDiditWebhookSecret, verifyDiditWebhook,
  type DiditConfig, type DiditEnvironment, type DiditKind, type DiditMappedStatus,
} from "@/lib/server/didit";

/**
 * Didit KYC (individual) and KYB (company) for Cause organizers, the Didit counterpart of `lib/server/sumsub.ts`.
 * Sandbox unless `NEXT_PUBLIC_DIDIT_ENVIRONMENT=live` (`readDiditConfig`). A row belongs to the environment that wrote it:
 * a Sandbox pass never reads as a live one, and switching environment starts the check again. The session row is
 * written before the browser opens Didit; the webhook and the status read both move it forward, and the status read
 * also asks Didit for the decision while a check is open, because Didit retries a webhook only twice.
 */
export type DiditKycStatus = DiditMappedStatus;
export type DiditKycKey = { ownerId: string; walletAddress: string; applicantType: DiditKind };
export type DiditKycRow = DiditKycKey & {
  vendorData: string; sessionId: string | null; sessionUrl: string | null; status: DiditKycStatus;
  diditStatus: string | null; approvedAt: string | null; lastEventAt: string | null; environment: DiditEnvironment;
};
export type DiditKycUpdate = { status: DiditKycStatus; diditStatus: string; environment: DiditEnvironment; eventAt: string; eventId: string; authoritative: boolean; sessionId?: string };

export type DiditKycRepository = {
  read(key: DiditKycKey): Promise<DiditKycRow | null>;
  readByVendorData(vendorData: string): Promise<DiditKycRow | null>;
  /** Saves the session; a row from the other environment is reset so its result does not carry over. */
  saveSession(key: DiditKycKey & { vendorData: string; sessionId: string; sessionUrl: string; environment: DiditEnvironment }): Promise<void>;
  /** Applies a status if it is newer than the stored one (or authoritative, i.e. read from the decision API). */
  apply(vendorData: string, update: DiditKycUpdate): Promise<boolean>;
  readApprovedForWallet(walletAddress: string, environment: DiditEnvironment): Promise<{ approvedAt: string } | null>;
};

type Env = Record<string, string | undefined>;
type Client = ReturnType<typeof createDiditClient>;
type Dependencies = { env?: Env; repository?: DiditKycRepository; client?: Client; now?: () => Date };

const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUBLIC_WALLET = /^G[A-Z2-7]{55}$/;
const VENDOR_DATA = /^salapi-didit-v1-(individual|company)-[a-f0-9]{64}$/;
const SESSION_URL = /^https:\/\/verify\.didit\.me\//;
const OPEN: DiditKycStatus[] = ["not_started", "pending", "retry"];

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
  environment: string | null;
};
const COLUMNS = "owner_id, wallet_address, applicant_type, vendor_data, session_id, session_url, status, didit_status, approved_at, last_event_at, environment";

function fromDb(row: DbRow | null): DiditKycRow | null {
  if (!row) return null;
  return {
    ownerId: row.owner_id, walletAddress: row.wallet_address, applicantType: row.applicant_type, vendorData: row.vendor_data,
    sessionId: row.session_id, sessionUrl: row.session_url, status: row.status, diditStatus: row.didit_status,
    approvedAt: row.approved_at, lastEventAt: row.last_event_at,
    // Rows from before the environment was recorded were all Sandbox.
    environment: row.environment === "live" ? "live" : "sandbox",
  };
}

/** The row after an update, or null when the update must not move it. Shared by every repository. */
export function diditKycTransition(current: DiditKycRow, update: DiditKycUpdate):
  Pick<DiditKycRow, "status" | "diditStatus" | "approvedAt" | "lastEventAt"> | null {
  // An event from the other environment, or from an older session (before a retry opened a new one), never moves it.
  if (update.environment !== current.environment) return null;
  if (update.sessionId && current.sessionId && update.sessionId !== current.sessionId) return null;
  if (!update.authoritative && current.lastEventAt && Date.parse(current.lastEventAt) > Date.parse(update.eventAt)) return null;
  if (current.status === update.status && current.diditStatus === update.diditStatus) return null;
  // The first approval is kept while a later review asks for more (payout checks the earliest pass). A final rejection
  // ends it, also for a check started after it.
  const earlier = [current.status, update.status].includes("rejected") ? null : current.approvedAt;
  const approvedAt = earlier ?? (update.status === "approved" ? update.eventAt : null);
  return { status: update.status, diditStatus: update.diditStatus, approvedAt, lastEventAt: update.eventAt };
}

export function createSupabaseDiditKycRepository(): DiditKycRepository {
  const table = () => createSupabaseAdmin().from("didit_kyc_sessions");
  return {
    async read(key) {
      const { data, error } = await table().select(COLUMNS).eq("owner_id", key.ownerId)
        .eq("wallet_address", key.walletAddress).eq("applicant_type", key.applicantType).maybeSingle();
      if (error) throw new Error("Didit status unavailable");
      return fromDb(data as DbRow | null);
    },
    async readByVendorData(vendorData) {
      const { data, error } = await table().select(COLUMNS).eq("vendor_data", vendorData).maybeSingle();
      if (error) throw new Error("Didit status unavailable");
      return fromDb(data as DbRow | null);
    },
    async saveSession(input) {
      const current = await this.read(input);
      const reset = !current || current.environment !== input.environment ? {
        status: "not_started", didit_status: null, approved_at: null, last_event_at: null, last_event_id: null,
      } : {};
      const { error } = await table().upsert({
        owner_id: input.ownerId, wallet_address: input.walletAddress, applicant_type: input.applicantType,
        vendor_data: input.vendorData, session_id: input.sessionId, session_url: input.sessionUrl, environment: input.environment,
        ...reset, updated_at: new Date().toISOString(),
      }, { onConflict: "owner_id,wallet_address,applicant_type" });
      if (error) throw new Error("Didit session could not be saved");
    },
    async apply(vendorData, update) {
      const current = await this.readByVendorData(vendorData);
      const next = current && diditKycTransition(current, update);
      if (!next) return false;
      const { error } = await table().update({
        status: next.status, didit_status: next.diditStatus, environment: update.environment, approved_at: next.approvedAt,
        last_event_at: next.lastEventAt, last_event_id: update.eventId, updated_at: new Date().toISOString(),
      }).eq("vendor_data", vendorData);
      if (error) throw new Error("Didit status could not be saved");
      return true;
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

export async function createDiditKycSession(key: DiditKycKey, input: Dependencies & { language?: string; callback?: string } = {}):
  Promise<{ ok: true; url: string; sessionId: string; applicantType: DiditKind } | { ok: false; error: string }> {
  const { config, repository, client } = deps(input);
  if (!config || !client) return { ok: false, error: "Didit is not configured." };
  if (!validKey(key)) return { ok: false, error: "Your account could not be matched to a wallet." };
  try {
    // A passed check is not reopened: a new Didit session would be billed and would replace the approved one's link.
    const current = await repository.read(key);
    if (current && current.environment === config.environment && current.status === "approved") {
      return { ok: false, error: "Your identity check is already approved." };
    }
    const vendorData = canonicalDiditVendorData(key.ownerId, key.walletAddress, key.applicantType);
    const session = await client.createSession({ kind: key.applicantType, vendorData, language: input.language, callback: input.callback });
    if (!SESSION_URL.test(session.url)) return { ok: false, error: "Didit returned an unexpected session link." };
    await repository.saveSession({ ...key, vendorData, sessionId: session.sessionId, sessionUrl: session.url, environment: config.environment });
    return { ok: true, url: session.url, sessionId: session.sessionId, applicantType: key.applicantType };
  } catch {
    return { ok: false, error: "Didit is unavailable right now." };
  }
}

/** The stored status; while a check is open, Didit's decision is read and applied first (the webhook may be late). */
export async function readDiditKycStatus(key: DiditKycKey, input: Dependencies = {}):
  Promise<{ ok: true; status: DiditKycStatus } | { ok: false; error: string }> {
  const { config, repository, client, now } = deps(input);
  if (!config || !client) return { ok: false, error: "Didit is not configured." };
  if (!validKey(key)) return { ok: false, error: "Your account could not be matched to a wallet." };
  try {
    const row = await repository.read(key);
    // A check from the other environment does not count here: the user starts it again.
    if (!row || row.environment !== config.environment) return { ok: true, status: "not_started" };
    if (row.sessionId && OPEN.includes(row.status)) {
      const decision = await client.readDecision(row.sessionId).catch(() => null);
      if (decision && typeof decision.status === "string") {
        const status = mapDiditStatus(decision.status);
        await repository.apply(row.vendorData, {
          status, diditStatus: decision.status, environment: config.environment, eventAt: now().toISOString(),
          eventId: `decision:${row.sessionId}:${decision.status}`, authoritative: true,
        });
        return { ok: true, status };
      }
    }
    return { ok: true, status: row.status };
  } catch {
    return { ok: false, error: "Didit status unavailable." };
  }
}

export async function readApprovedDiditPassForWallet(walletAddress: string, input: Dependencies = {}):
  Promise<{ walletAddress: string; verifiedAt: string } | null> {
  const { config, repository } = deps(input);
  if (!config || !PUBLIC_WALLET.test(walletAddress)) return null;
  const approved = await repository.readApprovedForWallet(walletAddress, config.environment);
  return approved ? { walletAddress, verifiedAt: new Date(approved.approvedAt).toISOString() } : null;
}

function eventTime(event: Record<string, unknown>): string | null {
  if (typeof event.created_at === "string" && Number.isFinite(Date.parse(event.created_at))) return new Date(event.created_at).toISOString();
  const seconds = Number(event.timestamp);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

export type DiditWebhookResult = "disabled" | "invalid" | "ignored" | "unchanged" | "applied" | "unavailable";

export async function processDiditKycWebhook(rawBody: Uint8Array, headers: Headers, input: Dependencies = {}): Promise<DiditWebhookResult> {
  const env = input.env ?? process.env;
  const secret = readDiditWebhookSecret(env);
  const { config, repository } = deps(input);
  if (!secret || !config) return "disabled";
  const verified = verifyDiditWebhook(rawBody, headers, secret, Math.floor((input.now?.() ?? new Date()).getTime() / 1000));
  if (!verified.ok) return "invalid";
  const event = verified.event;
  // Each environment accepts only its own events (a Sandbox key never accepts a live one), and only status changes.
  if (event.environment !== config.environment || event.webhook_type !== "status.updated") return "ignored";
  const vendorData = typeof event.vendor_data === "string" ? event.vendor_data : "";
  const at = eventTime(event);
  if (!VENDOR_DATA.test(vendorData) || typeof event.status !== "string" || !at) return "ignored";
  try {
    const applied = await repository.apply(vendorData, {
      status: mapDiditStatus(event.status), diditStatus: event.status, environment: config.environment, eventAt: at,
      eventId: typeof event.event_id === "string" ? event.event_id : `${vendorData}:${event.status}:${at}`, authoritative: false,
      sessionId: typeof event.session_id === "string" ? event.session_id : undefined,
    });
    return applied ? "applied" : "unchanged";
  } catch {
    return "unavailable";
  }
}
