import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export type SumsubApplicantType = "individual" | "company";
export type SumsubStatus = "not_started" | "pending" | "approved" | "retry" | "rejected";

const API_HOST = "https://api.sumsub.com";
const ACCESS_TOKEN_TTL_SECONDS = 600;
const WEBHOOK_BODY_LIMIT = 64 * 1024;
const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUBLIC_WALLET = /^G[A-Z2-7]{55}$/;

type Env = Record<string, string | undefined>;
type ApiConfig = { appToken: string; secretKey: string; individualLevel: string; companyLevel: string };
type WebhookConfig = { secret: string };
type StoredBinding = { external_user_id: string };
type BindingInput = { ownerId: string; walletAddress: string; applicantType: SumsubApplicantType; externalUserId: string };
type EventInput = { externalUserId: string; applicantId: string; applicantType: SumsubApplicantType; status: Exclude<SumsubStatus, "not_started">; eventAt: string; eventKey: string };
type ApplicantInput = { externalUserId: string; applicantId: string; applicantType: SumsubApplicantType };

export type SumsubRepository = {
  reserve(input: BindingInput): Promise<StoredBinding | null>;
  bindApplicant(input: ApplicantInput): Promise<boolean>;
  readStatus(input: Omit<BindingInput, "externalUserId">): Promise<SumsubStatus | null>;
  applyEvent(input: EventInput): Promise<boolean>;
};

function configuredValue(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value === value.trim();
}

export function readSumsubApiConfig(env: Env = process.env): ApiConfig | null {
  const appToken = env.SUMSUB_APP_TOKEN;
  const secretKey = env.SUMSUB_SECRET_KEY;
  const individualLevel = env.SUMSUB_INDIVIDUAL_LEVEL;
  const companyLevel = env.SUMSUB_COMPANY_LEVEL;
  if (env.SUMSUB_MODE !== "sandbox" || env.SUMSUB_API_BASE_URL !== API_HOST
    || !configuredValue(appToken) || !configuredValue(secretKey)
    || !configuredValue(individualLevel) || !configuredValue(companyLevel) || individualLevel === companyLevel) return null;
  return { appToken, secretKey, individualLevel, companyLevel };
}

/**
 * True once an organizer can both start a check (API) and have it approved (webhook). Create's step 2 locks Continue,
 * and the launch is refused, only then (owner decision 13 Dec 2026): until Sumsub is connected, Create stays open.
 */
export function sumsubReady(env: Env = process.env): boolean {
  return readSumsubApiConfig(env) !== null && readSumsubWebhookConfig(env) !== null;
}

export function readSumsubWebhookConfig(env: Env = process.env): WebhookConfig | null {
  const secret = env.SUMSUB_WEBHOOK_SECRET;
  if (env.SUMSUB_MODE !== "sandbox" || env.SUMSUB_API_BASE_URL !== API_HOST || !configuredValue(secret)) return null;
  return { secret };
}

export function canonicalSumsubExternalUserId(ownerId: string, walletAddress: string, applicantType: SumsubApplicantType): string {
  const identity = `${ownerId.toLowerCase()}\0${walletAddress}\0${applicantType}`;
  return `salapi-sandbox-v1-${applicantType}-${createHash("sha256").update(identity).digest("hex")}`;
}

export function signSumsubApiRequest(secretKey: string, timestamp: string, method: string, uri: string, body = ""): string {
  return createHmac("sha256", secretKey).update(`${timestamp}${method.toUpperCase()}${uri}${body}`).digest("hex");
}

export function verifySumsubWebhookSignature(rawBody: Uint8Array, algorithm: string | null, digest: string | null, secret: string): boolean {
  const hashes: Record<string, string> = {
    HMAC_SHA1_HEX: "sha1",
    HMAC_SHA256_HEX: "sha256",
    HMAC_SHA512_HEX: "sha512",
  };
  const hash = algorithm ? hashes[algorithm] : undefined;
  if (!hash || !digest || !/^[a-f0-9]+$/i.test(digest)) return false;
  const expected = createHmac(hash, secret).update(rawBody).digest();
  const supplied = Buffer.from(digest, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function eventTimestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{1,3})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, millisecond] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), Number(millisecond.padEnd(3, "0"))));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)
    || date.getUTCHours() !== Number(hour) || date.getUTCMinutes() !== Number(minute) || date.getUTCSeconds() !== Number(second)) return null;
  return date.toISOString();
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

type ApiClient = { createAccessToken(externalUserId: string, levelName: string): Promise<string> };

export function createSumsubApiClient(config: ApiConfig, dependencies: { fetch?: typeof fetch; now?: () => number } = {}): ApiClient {
  const fetcher = dependencies.fetch ?? fetch;
  const now = dependencies.now ?? Date.now;

  async function request(path: string, payload: unknown): Promise<unknown> {
    const method = "POST" as const;
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(now() / 1000).toString();
    const signature = signSumsubApiRequest(config.secretKey, timestamp, method, path, body);
    const response = await fetcher(`${API_HOST}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-App-Token": config.appToken,
        "X-App-Access-Sig": signature,
        "X-App-Access-Ts": timestamp,
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Sumsub API request failed");
    try { return await response.json(); }
    catch { throw new Error("Invalid Sumsub API response"); }
  }

  return {
    async createAccessToken(externalUserId, levelName) {
      const response = await request("/resources/accessTokens/sdk", {
        ttlInSecs: ACCESS_TOKEN_TTL_SECONDS, userId: externalUserId, levelName,
      });
      if (!record(response) || typeof response.token !== "string" || response.token.length === 0 || response.token.length > 1024)
        throw new Error("Invalid Sumsub access token response");
      return response.token;
    },
  };
}

const supabaseRepository: SumsubRepository = {
  async reserve(input) {
    const admin = createSupabaseAdmin();
    const { data: reserved, error: reserveError } = await admin.rpc("sumsub_reserve_applicant_binding", {
      p_owner_id: input.ownerId,
      p_wallet_address: input.walletAddress,
      p_applicant_type: input.applicantType,
      p_external_user_id: input.externalUserId,
    });
    if (reserveError || reserved !== true) return null;
    const { data, error } = await admin.from("sumsub_applicants").select("external_user_id")
      .eq("owner_id", input.ownerId).eq("wallet_address", input.walletAddress).eq("applicant_type", input.applicantType).maybeSingle();
    if (error || !record(data) || data.external_user_id !== input.externalUserId) return null;
    return { external_user_id: data.external_user_id };
  },
  async bindApplicant(input) {
    const { data, error } = await createSupabaseAdmin().rpc("sumsub_bind_webhook_applicant", {
      p_external_user_id: input.externalUserId,
      p_applicant_id: input.applicantId,
      p_applicant_type: input.applicantType,
    });
    return !error && data === true;
  },
  async readStatus(input) {
    const { data, error } = await createSupabaseAdmin().from("sumsub_applicants").select("status")
      .eq("owner_id", input.ownerId).eq("wallet_address", input.walletAddress).eq("applicant_type", input.applicantType).maybeSingle();
    if (error) throw new Error("Sumsub status unavailable");
    if (data === null) return null;
    return record(data) && ["not_started", "pending", "approved", "retry", "rejected"].includes(String(data.status)) ? data.status as SumsubStatus : null;
  },
  async applyEvent(input) {
    const { data, error } = await createSupabaseAdmin().rpc("sumsub_apply_review_event", {
      p_external_user_id: input.externalUserId,
      p_applicant_id: input.applicantId,
      p_applicant_type: input.applicantType,
      p_status: input.status,
      p_event_at: input.eventAt,
      p_event_key: input.eventKey,
    });
    if (error) throw new Error("Sumsub event persistence failed");
    return data === true;
  },
};

function validBinding(input: { ownerId: unknown; walletAddress: unknown; applicantType: unknown }): input is { ownerId: string; walletAddress: string; applicantType: SumsubApplicantType } {
  return typeof input.ownerId === "string" && OWNER_ID.test(input.ownerId)
    && typeof input.walletAddress === "string" && PUBLIC_WALLET.test(input.walletAddress)
    && StrKey.isValidEd25519PublicKey(input.walletAddress)
    && (input.applicantType === "individual" || input.applicantType === "company");
}

export async function createSumsubSession(
  input: { ownerId: unknown; walletAddress: unknown; applicantType: unknown },
  dependencies: { env?: Env; fetch?: typeof fetch; now?: () => number; repository?: SumsubRepository } = {},
): Promise<{ ok: true; accessToken: string; applicantType: SumsubApplicantType; expiresIn: number } | { ok: false; error: string }> {
  if (!validBinding(input)) return { ok: false, error: "A verified account and canonical wallet are required." };
  const config = readSumsubApiConfig(dependencies.env);
  if (!config) return { ok: false, error: "Sumsub Sandbox is not configured." };
  const repository = dependencies.repository ?? supabaseRepository;
  const applicantType = input.applicantType;
  const levelName = applicantType === "individual" ? config.individualLevel : config.companyLevel;
  const externalUserId = canonicalSumsubExternalUserId(input.ownerId, input.walletAddress, applicantType);
  try {
    const bindingInput = { ownerId: input.ownerId, walletAddress: input.walletAddress, applicantType, externalUserId };
    const binding = await repository.reserve(bindingInput);
    if (!binding || binding.external_user_id !== externalUserId) return { ok: false, error: "The private verification binding could not be confirmed." };
    // The external user ID binds the token; the applicant ID arrives from SDK webhooks.
    const api = createSumsubApiClient(config, dependencies);
    const accessToken = await api.createAccessToken(externalUserId, levelName);
    return { ok: true, accessToken, applicantType, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
  } catch {
    return { ok: false, error: "Sumsub Sandbox is temporarily unavailable." };
  }
}

export async function readSumsubStatus(
  input: { ownerId: unknown; walletAddress: unknown; applicantType: unknown },
  repository: SumsubRepository = supabaseRepository,
): Promise<{ ok: true; status: SumsubStatus } | { ok: false; error: string }> {
  if (!validBinding(input)) return { ok: false, error: "A verified account and canonical wallet are required." };
  try {
    const status = await repository.readStatus(input);
    return { ok: true, status: status ?? "not_started" };
  } catch {
    return { ok: false, error: "Verification status is unavailable." };
  }
}

/** Private lookup used by Cause v2; only the exact canonical wallet binding can qualify. */
export async function readApprovedSumsubPassForWallet(walletAddress: unknown) {
  if (process.env.SUMSUB_MODE !== "sandbox" || process.env.SUMSUB_API_BASE_URL !== API_HOST) return null;
  if (typeof walletAddress !== "string" || !StrKey.isValidEd25519PublicKey(walletAddress)) return null;
  const { data, error } = await createSupabaseAdmin().from("sumsub_applicants")
    .select("owner_id,wallet_address,applicant_type,external_user_id,approved_at")
    .eq("wallet_address", walletAddress).not("approved_at", "is", null).neq("status", "rejected")
    .order("approved_at", { ascending: true }).limit(2);
  if (error || !Array.isArray(data)) throw new Error("Sumsub approval binding is unavailable.");
  const matches = data.filter((row) => record(row)
    && typeof row.owner_id === "string" && OWNER_ID.test(row.owner_id)
    && row.wallet_address === walletAddress
    && (row.applicant_type === "individual" || row.applicant_type === "company")
    && row.external_user_id === canonicalSumsubExternalUserId(row.owner_id, walletAddress, row.applicant_type)
    && typeof row.approved_at === "string" && Number.isFinite(Date.parse(row.approved_at)));
  if (!matches.length) return null;
  const first = matches.reduce((current, row) => Date.parse(String(row.approved_at)) < Date.parse(String(current.approved_at)) ? row : current);
  return { walletAddress, verifiedAt: first.approved_at as string };
}

/** Webhook-only lookup after a signed GREEN event has been persisted. */
export async function readApprovedSumsubPassForExternalUserId(externalUserId: unknown) {
  if (process.env.SUMSUB_MODE !== "sandbox" || process.env.SUMSUB_API_BASE_URL !== API_HOST) return null;
  if (typeof externalUserId !== "string" || !/^salapi-sandbox-v1-(?:individual|company)-[a-f0-9]{64}$/.test(externalUserId)) return null;
  const { data, error } = await createSupabaseAdmin().from("sumsub_applicants")
    .select("owner_id,wallet_address,applicant_type,external_user_id,approved_at")
    .eq("external_user_id", externalUserId).not("approved_at", "is", null).neq("status", "rejected").maybeSingle();
  if (error) throw new Error("Sumsub approval binding is unavailable.");
  if (!record(data) || typeof data.owner_id !== "string" || !OWNER_ID.test(data.owner_id)
    || typeof data.wallet_address !== "string" || !StrKey.isValidEd25519PublicKey(data.wallet_address)
    || (data.applicant_type !== "individual" && data.applicant_type !== "company")
    || data.external_user_id !== canonicalSumsubExternalUserId(data.owner_id, data.wallet_address, data.applicant_type)
    || typeof data.approved_at !== "string" || !Number.isFinite(Date.parse(data.approved_at))) return null;
  return { walletAddress: data.wallet_address, verifiedAt: data.approved_at };
}

export async function processSumsubWebhook(
  rawBody: Uint8Array,
  headers: { get(name: string): string | null },
  dependencies: { env?: Env; repository?: SumsubRepository } = {},
): Promise<{ kind: "disabled" | "invalid" | "ignored" | "unchanged" | "applied" | "unavailable" }> {
  const config = readSumsubWebhookConfig(dependencies.env);
  if (!config) return { kind: "disabled" };
  if (rawBody.length === 0 || rawBody.length > WEBHOOK_BODY_LIMIT
    || !verifySumsubWebhookSignature(rawBody, headers.get("x-payload-digest-alg"), headers.get("x-payload-digest"), config.secret)) return { kind: "invalid" };
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)); }
  catch { return { kind: "invalid" }; }
  if (!record(payload) || payload.sandboxMode !== true || typeof payload.type !== "string") return { kind: "invalid" };
  if (payload.type !== "applicantCreated" && payload.type !== "applicantPending" && payload.type !== "applicantReviewed") return { kind: "ignored" };
  if (typeof payload.applicantId !== "string" || !payload.applicantId || typeof payload.externalUserId !== "string" || !payload.externalUserId
    || payload.applicantId.length > 128 || payload.externalUserId.length > 512
    || (payload.applicantType !== "individual" && payload.applicantType !== "company")
    || !new RegExp(`^salapi-sandbox-v1-${payload.applicantType}-[a-f0-9]{64}$`).test(payload.externalUserId)) return { kind: "invalid" };
  const createdAt = eventTimestamp(payload.createdAtMs);
  if (!createdAt) return { kind: "invalid" };
  if (payload.type === "applicantCreated") {
    if (payload.reviewStatus !== "init") return { kind: "invalid" };
    try {
      const bound = await (dependencies.repository ?? supabaseRepository).bindApplicant({
        externalUserId: payload.externalUserId, applicantId: payload.applicantId, applicantType: payload.applicantType,
      });
      return { kind: bound ? "applied" : "unchanged" };
    } catch {
      return { kind: "unavailable" };
    }
  }
  let status: EventInput["status"];
  if (payload.type === "applicantPending" && payload.reviewStatus === "pending") status = "pending";
  else if (payload.type === "applicantReviewed" && payload.reviewStatus === "completed" && record(payload.reviewResult)
    && payload.reviewResult.reviewAnswer === "GREEN") status = "approved";
  else if (payload.type === "applicantReviewed" && payload.reviewStatus === "completed" && record(payload.reviewResult)
    && payload.reviewResult.reviewAnswer === "RED" && payload.reviewResult.reviewRejectType === "RETRY") status = "retry";
  else if (payload.type === "applicantReviewed" && payload.reviewStatus === "completed" && record(payload.reviewResult)
    && payload.reviewResult.reviewAnswer === "RED" && payload.reviewResult.reviewRejectType === "FINAL") status = "rejected";
  else return { kind: "invalid" };
  const eventKey = createHash("sha256").update(rawBody).digest("hex");
  try {
    const applied = await (dependencies.repository ?? supabaseRepository).applyEvent({
      applicantType: payload.applicantType,
      externalUserId: payload.externalUserId, applicantId: payload.applicantId, status, eventAt: createdAt, eventKey,
    });
    return { kind: applied ? "applied" : "unchanged" };
  } catch {
    return { kind: "unavailable" };
  }
}
