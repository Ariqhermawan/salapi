import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

// Didit KYC/KYB client (Sandbox by default, live only behind NEXT_PUBLIC_DIDIT_ENVIRONMENT=live). Mirrors the Sumsub flow: the server creates a session, the browser runs
// Didit's hosted flow, and a signed webhook reports the result. Storage lives in `diditKyc.ts`.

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
 * Didit session status → the five states Salapi's KYC screens already understand (same set as Sumsub).
 * Unknown strings stay "pending" so a new Didit status never reads as approval.
 */
export function mapDiditStatus(status: unknown): DiditMappedStatus {
  switch (status) {
    // Still in Didit's flow (or asked to do more there): the screen keeps the flow open instead of showing a result.
    case "Not Started":
    case "In Progress":
    case "Awaiting User": return "not_started";
    case "Approved": return "approved";
    case "Declined": return "rejected";
    case "Resubmitted":
    case "Expired":
    case "Kyc Expired":
    case "Abandoned": return "retry";
    default: return "pending"; // In Review, anything new
  }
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

export function createDiditClient(config: DiditConfig, dependencies: { fetch?: typeof fetch } = {}) {
  const fetcher = dependencies.fetch ?? fetch;
  async function call(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    const response = await fetcher(`${API_HOST}${path}`, {
      ...init,
      headers: { "x-api-key": config.apiKey, "content-type": "application/json", accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Didit ${response.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as Record<string, unknown>;
  }
  return {
    async createSession(input: { kind: DiditKind; vendorData: string; callback?: string; scenario?: DiditSandboxScenario; language?: string }): Promise<DiditSession> {
      const workflowId = input.kind === "company" ? config.kybWorkflowId : config.kycWorkflowId;
      if (!workflowId) throw new Error("Didit KYB workflow is not configured");
      const body: Record<string, unknown> = { workflow_id: workflowId, vendor_data: input.vendorData };
      // `both`: the desktop that showed the QR also returns, not only the phone that finished (Didit's default is flaky there).
      if (input.callback) { body.callback = input.callback; body.callback_method = "both"; }
      // A test scenario is a Sandbox feature: never sent with a live key.
      if (input.scenario && config.environment === "sandbox") body.sandbox_scenario = input.scenario;
      if (input.language) body.language = input.language;
      const data = await call("/v3/session/", { method: "POST", body: JSON.stringify(body) });
      if (typeof data.session_id !== "string" || typeof data.url !== "string") throw new Error("Didit session response is missing session_id or url");
      return { sessionId: data.session_id, url: data.url, status: String(data.status ?? "") };
    },
    async readDecision(sessionId: string): Promise<Record<string, unknown>> {
      if (!UUID.test(sessionId)) throw new Error("Invalid Didit session id");
      return call(`/v3/session/${sessionId}/decision/`);
    },
  };
}
