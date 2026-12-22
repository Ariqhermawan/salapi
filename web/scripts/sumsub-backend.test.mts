import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import ts from "typescript";
import { StrKey } from "@stellar/stellar-sdk";
import { readRequestBodyUpTo } from "../lib/server/readRequestBodyUpTo.ts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherOwnerId = "00000000-0000-4000-8000-000000000002";
const walletAddress = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
const env = {
  SUMSUB_MODE: "sandbox",
  SUMSUB_API_BASE_URL: "https://api.sumsub.com",
  SUMSUB_APP_TOKEN: "sandbox-app-token",
  SUMSUB_SECRET_KEY: "sandbox-api-secret",
  SUMSUB_WEBHOOK_SECRET: "sandbox-hook-secret",
  SUMSUB_INDIVIDUAL_LEVEL: "individual-level",
  SUMSUB_COMPANY_LEVEL: "company-level",
};

const source = ts.transpileModule(readFileSync(new URL("../lib/server/sumsub.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadSumsub(processEnv: Record<string, string | undefined> = {}, admin: unknown = null) {
  const exports = {};
  runInNewContext(source, {
    exports,
    Buffer,
    AbortSignal,
    TextDecoder,
    process: { env: processEnv },
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHash, createHmac, timingSafeEqual };
      if (name === "@stellar/stellar-sdk") return { StrKey: { isValidEd25519PublicKey: (value: string) => StrKey.isValidEd25519PublicKey(value) } };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin() {
        if (admin) return admin;
        throw Error("Unexpected Supabase call in injected test");
      } };
      throw Error(`Unexpected Sumsub dependency: ${name}`);
    },
  });
  return exports as {
    readSumsubApiConfig(env: Record<string, string | undefined>): unknown;
    readSumsubWebhookConfig(env: Record<string, string | undefined>): unknown;
    sumsubReady(env: Record<string, string | undefined>): boolean;
    signSumsubApiRequest(secret: string, timestamp: string, method: string, uri: string, body?: string): string;
    createSumsubApiClient(config: unknown, dependencies?: { fetch?: typeof fetch; now?: () => number }): {
      createAccessToken(externalUserId: string, levelName: string): Promise<string>;
    };
    createSumsubSession(input: { ownerId: unknown; walletAddress: unknown; applicantType: unknown }, dependencies: {
      env?: Record<string, string | undefined>; fetch?: typeof fetch; now?: () => number; repository?: Repository;
    }): Promise<{ ok: boolean; accessToken?: string; error?: string }>;
    processSumsubWebhook(body: Uint8Array, headers: { get(name: string): string | null }, dependencies: {
      env?: Record<string, string | undefined>; repository?: Repository;
    }): Promise<{ kind: string }>;
    readApprovedSumsubPassForWallet(wallet: unknown): Promise<{ walletAddress: string; verifiedAt: string } | null>;
    readApprovedSumsubPassForExternalUserId(externalUserId: unknown): Promise<{ walletAddress: string; verifiedAt: string } | null>;
  };
}

type Repository = {
  reserve(input: { ownerId: string; walletAddress: string; applicantType: "individual" | "company"; externalUserId: string }): Promise<{ external_user_id: string } | null>;
  bindApplicant(input: { externalUserId: string; applicantId: string; applicantType: "individual" | "company" }): Promise<boolean>;
  readStatus(input: { ownerId: string; walletAddress: string; applicantType: "individual" | "company" }): Promise<"not_started" | "pending" | "approved" | "retry" | "rejected" | null>;
  applyEvent(input: { externalUserId: string; applicantId: string; applicantType: "individual" | "company"; status: "pending" | "approved" | "retry" | "rejected"; eventAt: string; eventKey: string }): Promise<boolean>;
};

function memoryRepository(): Repository & { bindings: Map<string, { input: { ownerId: string; walletAddress: string; applicantType: "individual" | "company"; externalUserId: string }; applicant_id: string | null; status: "not_started" | "pending" | "approved" | "retry" | "rejected"; eventAt: string | null; eventKey: string | null }> } {
  const bindings = new Map<string, { input: { ownerId: string; walletAddress: string; applicantType: "individual" | "company"; externalUserId: string }; applicant_id: string | null; status: "not_started" | "pending" | "approved" | "retry" | "rejected"; eventAt: string | null; eventKey: string | null }>();
  return {
    bindings,
    async reserve(input) {
      const key = `${input.ownerId}/${input.walletAddress}/${input.applicantType}`;
      let binding = bindings.get(key);
      if (!binding) {
        binding = { input, applicant_id: null, status: "not_started", eventAt: null, eventKey: null };
        bindings.set(key, binding);
      }
      if (binding.input.externalUserId !== input.externalUserId) return null;
      return { external_user_id: binding.input.externalUserId };
    },
    async readStatus(input) {
      const binding = bindings.get(`${input.ownerId}/${input.walletAddress}/${input.applicantType}`);
      return binding?.status ?? null;
    },
    async applyEvent(input) {
      const binding = [...bindings.values()].find(row => row.input.externalUserId === input.externalUserId);
      if (!binding || binding.input.applicantType !== input.applicantType
        || (binding.applicant_id !== null && binding.applicant_id !== input.applicantId)
        || binding.eventKey === input.eventKey) return false;
      const newer = binding.eventAt === null || input.eventAt > binding.eventAt;
      const redTieBreak = binding.eventAt === input.eventAt && input.status === "rejected" && binding.status !== "rejected";
      const retryTieBreak = binding.eventAt === input.eventAt && input.status === "retry" && ["approved", "pending"].includes(binding.status);
      const approvedTieBreak = binding.eventAt === input.eventAt && input.status === "approved" && binding.status === "pending";
      if (!newer && !redTieBreak && !retryTieBreak && !approvedTieBreak) return false;
      binding.applicant_id ??= input.applicantId;
      binding.status = input.status;
      binding.eventAt = input.eventAt;
      binding.eventKey = input.eventKey;
      return true;
    },
    async bindApplicant(input) {
      const binding = [...bindings.values()].find(row => row.input.externalUserId === input.externalUserId);
      if (!binding || binding.input.applicantType !== input.applicantType) return false;
      if (binding.applicant_id === null) binding.applicant_id = input.applicantId;
      return binding.applicant_id === input.applicantId;
    },
  };
}

test("API signing covers timestamp, uppercase method, exact URI and body", async () => {
  const api = loadSumsub();
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const client = api.createSumsubApiClient({ appToken: env.SUMSUB_APP_TOKEN, secretKey: env.SUMSUB_SECRET_KEY }, {
    now: () => 1_700_000_000_000,
    fetch: async (input, init = {}) => {
      requests.push({ url: String(input), init });
      return { ok: true, json: async () => ({ token: "short-lived-token" }) } as Response;
    },
  });
  assert.equal(await client.createAccessToken("external-user", "basic-kyc-level"), "short-lived-token");
  const request = requests[0];
  const body = JSON.stringify({ ttlInSecs: 600, userId: "external-user", levelName: "basic-kyc-level" });
  assert.equal(request.url, "https://api.sumsub.com/resources/accessTokens/sdk");
  assert.equal((request.init.headers as Record<string, string>)["X-App-Access-Ts"], "1700000000");
  const expected = createHmac("sha256", env.SUMSUB_SECRET_KEY).update(`1700000000POST/resources/accessTokens/sdk${body}`).digest("hex");
  assert.equal((request.init.headers as Record<string, string>)["X-App-Access-Sig"], expected);
  assert.equal(request.init.body, body);
  assert.equal(JSON.parse(String(request.init.body)).ttlInSecs, 600);
});

test("Sumsub is disabled when sandbox mode, host or server secrets are missing or wrong", async () => {
  const api = loadSumsub();
  for (const broken of [
    {}, { ...env, SUMSUB_MODE: "production" }, { ...env, SUMSUB_API_BASE_URL: "https://api.sumsub.com.evil.test" },
    { ...env, SUMSUB_APP_TOKEN: "" }, { ...env, SUMSUB_SECRET_KEY: "" }, { ...env, SUMSUB_COMPANY_LEVEL: "" },
  ]) {
    assert.equal(api.readSumsubApiConfig(broken), null);
  }
  for (const broken of [{}, { ...env, SUMSUB_MODE: "production" }, { ...env, SUMSUB_API_BASE_URL: "https://api.sumsub.com.evil.test" }, { ...env, SUMSUB_WEBHOOK_SECRET: "" }])
    assert.equal(api.readSumsubWebhookConfig(broken), null);
  // Create's KYC lock turns on only when a check can both start (API) and be approved (webhook).
  assert.equal(api.sumsubReady(env), true);
  for (const broken of [{}, { ...env, SUMSUB_WEBHOOK_SECRET: "" }, { ...env, SUMSUB_SECRET_KEY: "" }, { ...env, SUMSUB_MODE: "production" }])
    assert.equal(api.sumsubReady(broken), false);
  const repository = memoryRepository();
  const disabled = await api.createSumsubSession({ ownerId, walletAddress, applicantType: "individual" }, { env: {}, repository });
  assert.equal(disabled.ok, false);
  assert.equal(repository.bindings.size, 0);
});

test("applicant binding is stable for the same verified owner, wallet and type", async () => {
  const api = loadSumsub();
  const repository = memoryRepository();
  const tokenRequests: Array<{ ttlInSecs: number; userId: string; levelName: string }> = [];
  const fetch: typeof globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/resources/accessTokens/sdk") {
      tokenRequests.push(JSON.parse(String(init.body)) as typeof tokenRequests[number]);
      return { ok: true, json: async () => ({ token: `sandbox-sdk-token-${tokenRequests.length}` }) } as Response;
    }
    throw Error(`Unexpected Sumsub URL ${url}`);
  };
  const first = await api.createSumsubSession({ ownerId, walletAddress, applicantType: "individual" }, { env, fetch, repository });
  const second = await api.createSumsubSession({ ownerId, walletAddress, applicantType: "individual" }, { env, fetch, repository });
  const company = await api.createSumsubSession({ ownerId, walletAddress, applicantType: "company" }, { env, fetch, repository });
  const otherOwner = await api.createSumsubSession({ ownerId: otherOwnerId, walletAddress, applicantType: "individual" }, { env, fetch, repository });
  assert.deepEqual(JSON.parse(JSON.stringify(first)), { ok: true, accessToken: "sandbox-sdk-token-1", applicantType: "individual", expiresIn: 600 });
  assert.deepEqual(JSON.parse(JSON.stringify(second)), { ok: true, accessToken: "sandbox-sdk-token-2", applicantType: "individual", expiresIn: 600 });
  assert.deepEqual(JSON.parse(JSON.stringify(company)), { ok: true, accessToken: "sandbox-sdk-token-3", applicantType: "company", expiresIn: 600 });
  assert.deepEqual(JSON.parse(JSON.stringify(otherOwner)), { ok: true, accessToken: "sandbox-sdk-token-4", applicantType: "individual", expiresIn: 600 });
  assert.equal(tokenRequests.length, 4);
  assert.equal(tokenRequests[0].userId, tokenRequests[1].userId);
  assert.notEqual(tokenRequests[0].userId, tokenRequests[2].userId);
  assert.notEqual(tokenRequests[0].userId, tokenRequests[3].userId);
  assert.deepEqual(tokenRequests.map(({ ttlInSecs, levelName }) => ({ ttlInSecs, levelName })), [
    { ttlInSecs: 600, levelName: "individual-level" },
    { ttlInSecs: 600, levelName: "individual-level" },
    { ttlInSecs: 600, levelName: "company-level" },
    { ttlInSecs: 600, levelName: "individual-level" },
  ]);
  assert.equal(repository.bindings.size, 3);
  assert.equal([...repository.bindings.values()][0].applicant_id, null);
  assert.equal(await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" }), "not_started");
});

function webhook(payload: Record<string, unknown>, secret = env.SUMSUB_WEBHOOK_SECRET) {
  const rawBody = Buffer.from(JSON.stringify(payload));
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  const headers = { get(name: string) { return name.toLowerCase() === "x-payload-digest-alg" ? "HMAC_SHA256_HEX" : name.toLowerCase() === "x-payload-digest" ? digest : null; } };
  return { rawBody, headers, digest };
}

const event = (overrides: Record<string, unknown> = {}) => ({
  applicantId: "sumsub-applicant-1", applicantType: "individual", externalUserId: "salapi-sandbox-v1-individual-" + "a".repeat(64),
  type: "applicantReviewed", reviewStatus: "completed", reviewResult: { reviewAnswer: "GREEN" },
  sandboxMode: true, createdAtMs: "2026-11-30 10:00:00.001", ...overrides,
});

test("webhook body reader enforces the limit while streaming, even without Content-Length", async () => {
  const accepted = new Request("https://salapi.test/webhook", {
    method: "POST",
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4]));
        controller.close();
      },
    }),
    // Node requires duplex for request streaming.
    duplex: "half",
  } as RequestInit);
  const acceptedBody = await readRequestBodyUpTo(accepted, 4);
  assert.ok(acceptedBody);
  assert.deepEqual([...acceptedBody], [1, 2, 3, 4]);

  let cancelled = false;
  const oversized = new Request("https://salapi.test/webhook", {
    method: "POST",
    body: new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(5)); },
      cancel() { cancelled = true; },
    }),
    duplex: "half",
  } as RequestInit);
  assert.equal(await readRequestBodyUpTo(oversized, 4), null);
  assert.equal(cancelled, true);
});

test("webhook with invalid HMAC is rejected before any status write", async () => {
  const api = loadSumsub();
  const repository = memoryRepository();
  let writes = 0;
  const base = repository.applyEvent.bind(repository);
  repository.applyEvent = async input => { writes++; return base(input); };
  const message = webhook(event());
  const invalidHeaders = { get(name: string) { return name.toLowerCase() === "x-payload-digest-alg" ? "HMAC_SHA256_HEX" : name.toLowerCase() === "x-payload-digest" ? "00".repeat(32) : null; } };
  assert.deepEqual(JSON.parse(JSON.stringify(await api.processSumsubWebhook(message.rawBody, invalidHeaders, { env, repository }))), { kind: "invalid" });
  assert.equal(writes, 0);
});

test("webhook maps pending, GREEN and RED exactly; duplicates and stale events cannot restore older status", async () => {
  const api = loadSumsub();
  const repository = memoryRepository();
  const ownerBinding = await repository.reserve({ ownerId, walletAddress, applicantType: "individual", externalUserId: event().externalUserId as string });
  assert.ok(ownerBinding);
  const send = async (payload: Record<string, unknown>) => {
    const message = webhook(payload);
    return api.processSumsubWebhook(message.rawBody, message.headers, { env, repository });
  };

  assert.equal((await send(event({ type: "applicantPending", reviewStatus: "pending", reviewResult: undefined }))).kind, "applied");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "pending");

  const green = event({ createdAtMs: "2026-11-30 10:00:00.002" });
  assert.equal((await send(green)).kind, "applied");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "approved");
  assert.equal((await send(green)).kind, "unchanged");
  assert.equal((await send(event({ type: "applicantPending", reviewStatus: "pending", reviewResult: undefined, createdAtMs: "2026-11-30 10:00:00.002" }))).kind, "unchanged");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "approved");
  assert.equal((await send(event({ type: "applicantPending", reviewStatus: "pending", reviewResult: undefined, createdAtMs: "2026-11-30 10:00:00.001" }))).kind, "unchanged");

  assert.equal((await send(event({ createdAtMs: "2026-11-30 10:00:00.003", reviewResult: { reviewAnswer: "RED", reviewRejectType: "RETRY" } }))).kind, "applied");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "retry");
  assert.equal((await send(green)).kind, "unchanged");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "retry");

  assert.equal((await send(event({ createdAtMs: "2026-11-30 10:00:00.003", reviewResult: { reviewAnswer: "RED", reviewRejectType: "FINAL" } }))).kind, "applied");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "rejected");
  const delayedCreation = event({ type: "applicantCreated", reviewStatus: "init", createdAtMs: "2026-11-30 10:00:00.000", reviewResult: undefined });
  assert.equal((await send(delayedCreation)).kind, "applied");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "individual" })), "rejected");
  assert.equal([...repository.bindings.values()][0].applicant_id, "sumsub-applicant-1");

  const companyExternalId = "salapi-sandbox-v1-company-" + "b".repeat(64);
  await repository.reserve({ ownerId, walletAddress, applicantType: "company", externalUserId: companyExternalId });
  assert.equal(await repository.readStatus({ ownerId, walletAddress, applicantType: "company" }), "not_started");
  assert.equal((await send(event({ applicantType: "company", externalUserId: companyExternalId, applicantId: "sumsub-company-1", type: "applicantCreated", reviewStatus: "init", reviewResult: undefined }))).kind, "applied");
  assert.equal(await repository.readStatus({ ownerId, walletAddress, applicantType: "company" }), "not_started");
  assert.equal((await send(event({ applicantType: "company", externalUserId: companyExternalId, applicantId: "sumsub-company-1", type: "applicantPending", reviewStatus: "pending", reviewResult: undefined }))).kind, "applied");
  assert.equal((await repository.readStatus({ ownerId, walletAddress, applicantType: "company" })), "pending");

  assert.equal((await send(event({ createdAtMs: "bad-time" }))).kind, "invalid");
  assert.equal((await send(event({ reviewResult: { reviewAnswer: "UNKNOWN" } }))).kind, "invalid");
  assert.equal((await send(event({ sandboxMode: false }))).kind, "invalid");
  assert.equal((await send(event({ reviewResult: { reviewAnswer: "RED" } }))).kind, "invalid");
  assert.equal((await send(event({ type: "applicantCreated", sandboxMode: false }))).kind, "invalid");
});

test("a first GREEN timestamp stays eligible after a later Sumsub retry status", async () => {
  const externalUserId = "salapi-sandbox-v1-individual-" + createHash("sha256")
    .update(`${ownerId.toLowerCase()}\0${walletAddress}\0individual`).digest("hex");
  const row = { owner_id: ownerId, wallet_address: walletAddress, applicant_type: "individual",
    external_user_id: externalUserId, status: "retry",
    approved_at: "2026-11-30T10:00:00.002Z" };
  const filters = new Map<string, unknown>();
  const queryState = { notNull: new Set<string>(), not: new Map<string, unknown>(), limit: 0 };
  const query = {
    select() { return query; },
    eq(key: string, value: unknown) { filters.set(key, value); return query; },
    not(key: string, operator: string, value: unknown) { assert.equal(operator, "is"); assert.equal(value, null); queryState.notNull.add(key); return query; },
    order(key: string, options: { ascending: boolean }) { assert.equal(key, "approved_at"); assert.equal(options.ascending, true); return query; },
    neq(key: string, value: unknown) { queryState.not.set(key, value); return query; },
    limit(value: number) { queryState.limit = value; return query; },
    async maybeSingle() { queryState.limit = 1; const result = await (query as unknown as PromiseLike<{ data: unknown[] }>); return { data: result.data[0] ?? null, error: null }; },
    async then(resolve: (value: unknown) => unknown) {
      const data = [row].filter(candidate => [...filters].every(([key, value]) => candidate[key as keyof typeof row] === value)
        && [...queryState.not].every(([key, value]) => candidate[key as keyof typeof row] !== value)
        && [...queryState.notNull].every(key => candidate[key as keyof typeof row] !== null));
      return resolve({ data: data.slice(0, queryState.limit), error: null });
    },
  };
  const admin = { from(table: string) { assert.equal(table, "sumsub_applicants"); return query; } };
  const api = loadSumsub(env, admin);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.readApprovedSumsubPassForWallet(walletAddress))), {
    walletAddress, verifiedAt: row.approved_at,
  });
  // A final rejection ends the pass, for the payout check and for the webhook's own lookup.
  row.status = "rejected";
  assert.equal(await api.readApprovedSumsubPassForWallet(walletAddress), null);
  assert.equal(await api.readApprovedSumsubPassForExternalUserId(externalUserId), null);
  row.status = "approved";
  assert.equal((await api.readApprovedSumsubPassForExternalUserId(externalUserId))?.verifiedAt, row.approved_at);

  const migration = readFileSync(new URL("../supabase/migrations/20261130140000_cause_campaign_v2.sql", import.meta.url), "utf8");
  assert.match(migration, /if p_status = 'approved' then[\s\S]*approved_at = case when approved_at is null or p_event_at < approved_at then p_event_at else approved_at end/);
  assert.match(migration, /add column if not exists approved_at timestamptz/);
});
