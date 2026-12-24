import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { isLocale, type Locale } from "@/lib/i18n/config";

// Didit KYC/KYB client (Sandbox by default, live only behind NEXT_PUBLIC_DIDIT_ENVIRONMENT=live): the server creates a
// session, the browser runs Didit's hosted flow, and a signed webhook reports the result. Storage lives in `diditKyc.ts`.

export type DiditKind = "individual" | "company";
export type DiditMappedStatus = "not_started" | "pending" | "approved" | "retry" | "rejected";

const API_HOST = "https://verification.didit.me";
const WEBHOOK_TOLERANCE_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DIDIT_SANDBOX_SCENARIOS = ["approve", "decline_document_expired", "review_aml_possible_match"] as const;
export type DiditSandboxScenario = (typeof DIDIT_SANDBOX_SCENARIOS)[number];

type Env = Record<string, string | undefined>;
export type DiditEnvironment = "sandbox" | "live";
export type DiditConfig = { environment: DiditEnvironment; apiKey: string; kycWorkflowId: string; kybWorkflowId: string | null };
export type DiditSession = { sessionId: string; url: string; status: string };

function configured(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value === value.trim();
}

/**
 * Sandbox unless `NEXT_PUBLIC_DIDIT_ENVIRONMENT=live`. Each environment reads its own keys, so a Sandbox key is never used
 * live and a live (billed) key is never read in Sandbox: Sandbox takes `DIDIT_*` with a `sk_test_` key, live takes
 * `DIDIT_LIVE_*` and refuses a `sk_test_` key.
 */
export function diditEnvironment(env: Env = process.env): DiditEnvironment {
  return env.NEXT_PUBLIC_DIDIT_ENVIRONMENT === "live" ? "live" : "sandbox";
}

export function readDiditConfig(env: Env = process.env): DiditConfig | null {
  const environment = diditEnvironment(env);
  const prefix = environment === "live" ? "DIDIT_LIVE_" : "DIDIT_";
  const apiKey = env[`${prefix}API_KEY`];
  const kycWorkflowId = env[`${prefix}KYC_WORKFLOW_ID`];
  const kybWorkflowId = env[`${prefix}KYB_WORKFLOW_ID`];
  if (!configured(apiKey) || apiKey.startsWith("sk_test_") !== (environment === "sandbox")) return null;
  if (!configured(kycWorkflowId) || !UUID.test(kycWorkflowId)) return null;
  return { environment, apiKey, kycWorkflowId, kybWorkflowId: configured(kybWorkflowId) && UUID.test(kybWorkflowId) ? kybWorkflowId : null };
}

export function readDiditWebhookSecret(env: Env = process.env): string | null {
  const secret = env[diditEnvironment(env) === "live" ? "DIDIT_LIVE_WEBHOOK_SECRET" : "DIDIT_WEBHOOK_SECRET"];
  return configured(secret) ? secret : null;
}

/**
 * Didit session status → the five states Salapi's KYC screens understand. The full list, exact strings:
 * https://docs.didit.me/integration/verification-statuses. Unknown strings stay "pending" so a new Didit status never
 * reads as approval.
 */
export function mapDiditStatus(status: unknown): DiditMappedStatus {
  switch (status) {
    // The person has not opened Didit yet, or is still inside it: there is no result to show.
    case "Not Started":
    case "In Progress": return "not_started";
    case "Approved": return "approved";
    case "Declined": return "rejected";
    case "Resubmitted": // a reviewer asked for some steps again, on the same link
    case "Expired": // the link was never opened in time
    case "Kyc Expired": // approved once, and that ID has passed its own expiry date
    case "Abandoned": return "retry";
    default: return "pending"; // In Review; Awaiting User (a company whose other people still do theirs); anything new
  }
}

/** Didit's own check is over: only then does another try need a new session. Every other status goes on with the link it has. */
export const diditCheckOver = (status: unknown) => status === "Declined" || status === "Expired" || status === "Abandoned" || status === "Kyc Expired";
/** Begun and not finished: the person can go on where they stopped, on the same link. */
export const diditCheckResumable = (status: unknown) => status === "In Progress" || status === "Awaiting User" || status === "Resubmitted";

// Didit refuses a session in a language it does not list (https://docs.didit.me/integration/supported-languages), and it has
// no Filipino: those screens open in English.
const DIDIT_LANGUAGE: Record<Locale, string> = { en: "en", id: "id", vi: "vi", tl: "en" };
/** The language Didit's page opens in. Undefined for anything unknown: Didit then follows the browser, or English. */
export function diditLanguage(locale: unknown): string | undefined {
  return typeof locale === "string" && isLocale(locale) ? DIDIT_LANGUAGE[locale] : undefined;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort()
      .map((key) => [key, sortValue((value as Record<string, unknown>)[key])]));
  }
  return value;
}

/** Didit's X-Signature-V2 input: keys sorted recursively, compact separators, non-ASCII kept as is. */
export function canonicalDiditJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function hmacHex(secret: string, data: string | Uint8Array): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

function sameHex(expected: Buffer, supplied: string | null): boolean {
  if (!supplied || !/^[a-f0-9]+$/i.test(supplied) || supplied.length !== expected.length * 2) return false;
  return timingSafeEqual(expected, Buffer.from(supplied, "hex"));
}

/**
 * Verifies a Didit webhook. Order follows Didit's docs: X-Signature-V2 over canonical JSON, then X-Signature over
 * the raw bytes. The simple signature is not accepted because it does not cover the decision. Rejects stale
 * timestamps (±300 s). During a secret rotation Didit also sends `-Previous` headers; they are not accepted.
 */
export function verifyDiditWebhook(rawBody: Uint8Array, headers: Headers, secret: string, nowSeconds = Math.floor(Date.now() / 1000)):
  { ok: true; event: Record<string, unknown>; via: "v2" | "raw" } | { ok: false; reason: string } {
  const timestamp = Number(headers.get("x-timestamp"));
  if (!Number.isInteger(timestamp) || Math.abs(nowSeconds - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: "stale" };
  let event: unknown;
  try { event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)); }
  catch { return { ok: false, reason: "json" }; }
  if (!event || typeof event !== "object" || Array.isArray(event)) return { ok: false, reason: "json" };
  const v2 = sameHex(hmacHex(secret, canonicalDiditJson(event)), headers.get("x-signature-v2"));
  const raw = v2 || sameHex(hmacHex(secret, rawBody), headers.get("x-signature"));
  if (!v2 && !raw) return { ok: false, reason: "signature" };
  return { ok: true, event: event as Record<string, unknown>, via: v2 ? "v2" : "raw" };
}

/** Didit said no. The message carries the status alone: Didit's own text can quote what was sent. */
export class DiditError extends Error {
  readonly status: number;
  /** The balance or the contract does not cover the check (https://docs.didit.me/integration/api-errors). */
  readonly noCredit: boolean;
  constructor(status: number, body = "") {
    super(`Didit answered ${status}`);
    this.status = status;
    this.noCredit = [400, 402, 403].includes(status)
      && /enough credits|"(?:insufficient_credits|contract_billing_suspended|contract_rate_missing)"/i.test(body);
  }
}

export function createDiditClient(config: DiditConfig, dependencies: { fetch?: typeof fetch } = {}) {
  const fetcher = dependencies.fetch ?? fetch;
  async function call(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Record<string, unknown>> {
    const { timeoutMs = 15_000, headers, ...rest } = init;
    const response = await fetcher(`${API_HOST}${path}`, {
      ...rest,
      headers: { "x-api-key": config.apiKey, "content-type": "application/json", accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) throw new DiditError(response.status, text);
    return (text ? JSON.parse(text) : {}) as Record<string, unknown>;
  }
  /** The sessions Didit opened for this `vendor_data`, newest first, also those Salapi has since replaced or never saved.
   *  `url` is empty for a company: Didit lists those without their link, and only the decision has it. */
  async function listSessions(vendorData: string, since?: Date): Promise<(DiditSession & { kind: DiditKind })[]> {
    const query = new URLSearchParams({ session_kind: "all", vendor_data: vendorData, limit: "50", ...(since ? { date_from: since.toISOString().slice(0, 10) } : {}) });
    const { results } = await call(`/v3/sessions/?${query}`, { timeoutMs: 8_000 });
    if (!Array.isArray(results)) throw new Error("Didit session list is unreadable");
    return results.filter(row => row?.vendor_data === vendorData && (!since || Date.parse(row.created_at) >= since.getTime()))
      .map(row => ({ sessionId: String(row.session_id), url: String(row.session_url ?? ""), status: String(row.status), kind: row.session_kind === "business" ? "company" : "individual" }));
  }
  return {
    /** `idempotencyKey`: the same one with the same body answers with the first session for 24 hours, so a second tap or a
     *  retry after a lost answer never opens (or bills) another. */
    async createSession(input: { kind: DiditKind; vendorData: string; callback?: string; scenario?: DiditSandboxScenario; language?: string; idempotencyKey?: string }): Promise<DiditSession> {
      const workflowId = input.kind === "company" ? config.kybWorkflowId : config.kycWorkflowId;
      if (!workflowId) throw new Error("Didit KYB workflow is not configured");
      const body: Record<string, unknown> = { workflow_id: workflowId, vendor_data: input.vendorData };
      // `both`: the desktop that showed the QR also returns, not only the phone that finished (Didit's default is flaky there).
      if (input.callback) { body.callback = input.callback; body.callback_method = "both"; }
      // A test scenario is a Sandbox feature: never sent with a live key.
      if (input.scenario && config.environment === "sandbox") body.sandbox_scenario = input.scenario;
      if (input.language) body.language = input.language;
      const data = await call("/v3/session/", { method: "POST", body: JSON.stringify(body),
        ...(input.idempotencyKey ? { headers: { "idempotency-key": input.idempotencyKey } } : {}) });
      if (typeof data.session_id !== "string" || typeof data.url !== "string") throw new Error("Didit session response is missing session_id or url");
      return { sessionId: data.session_id, url: data.url, status: String(data.status ?? "") };
    },
    async readDecision(sessionId: string, timeoutMs = 8_000): Promise<Record<string, unknown>> {
      if (!UUID.test(sessionId)) throw new Error("Invalid Didit session id");
      return call(`/v3/session/${sessionId}/decision/`, { timeoutMs });
    },
    listSessions,
    /**
     * Erases what Didit holds under this `vendor_data`: every session, photo and face template. A key without rights over
     * people and companies erases the sessions one by one instead. Throws unless Didit confirmed; asking again is safe.
     */
    async erase(input: { kind: DiditKind; vendorData: string; sessionId: string | null }): Promise<void> {
      if (!input.vendorData) throw new Error("Nothing named to erase");
      try {
        const done = await call(input.kind === "company" ? "/v3/businesses/delete/" : "/v3/users/delete/",
          { method: "POST", body: JSON.stringify({ vendor_data_list: [input.vendorData] }) });
        if (Number(done.deleted) > 0) return;
      } catch (error) {
        if (!(error instanceof DiditError) || error.status !== 403) throw error;
      }
      const sessions = new Set((await listSessions(input.vendorData)).map(session => session.sessionId));
      if (input.sessionId) sessions.add(input.sessionId);
      for (const id of sessions) {
        if (!UUID.test(id)) throw new Error("Invalid Didit session id");
        try { await call(`/v3/session/${id}/delete/`, { method: "DELETE", body: JSON.stringify({ deletion_instruction: "privacy_erasure" }) }); }
        catch (error) { if (!(error instanceof DiditError) || error.status !== 404) throw error; } // 404: already gone
      }
    },
  };
}
