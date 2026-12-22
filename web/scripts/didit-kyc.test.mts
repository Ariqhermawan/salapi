import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import ts from "typescript";

const source = ts.transpileModule(readFileSync(new URL("../lib/server/didit.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

type Didit = {
  readDiditConfig(env: Record<string, string | undefined>): unknown;
  mapDiditStatus(status: unknown): string;
  canonicalDiditJson(value: unknown): string;
  verifyDiditWebhook(raw: Uint8Array, headers: Headers, secret: string, now?: number): { ok: boolean; reason?: string; via?: string; event?: Record<string, unknown> };
  createDiditClient(config: unknown, deps: { fetch: typeof fetch }): { createSession(input: unknown): Promise<unknown>; readDecision(id: string): Promise<unknown> };
};

function load(): Didit {
  const exports = {};
  runInNewContext(source, {
    exports, Buffer, TextDecoder, AbortSignal,
    process: { env: {} },
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHmac, timingSafeEqual };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return exports as Didit;
}

const didit = load();
// Objects built inside the VM have another realm's prototypes; compare plain copies.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const secret = "whsec_test";
const now = 1_800_000_000;
const workflow = "11111111-2222-4333-8444-555555555555";

function signed(body: string, mode: "v2" | "raw", timestamp = now) {
  const headers = new Headers({ "x-timestamp": String(timestamp) });
  if (mode === "v2") headers.set("x-signature-v2", createHmac("sha256", secret).update(didit.canonicalDiditJson(JSON.parse(body))).digest("hex"));
  else headers.set("x-signature", createHmac("sha256", secret).update(body).digest("hex"));
  return headers;
}

test("config accepts only sandbox keys and UUID workflows", () => {
  assert.equal(didit.readDiditConfig({ DIDIT_API_KEY: "sk_live_x", DIDIT_KYC_WORKFLOW_ID: workflow }), null);
  assert.equal(didit.readDiditConfig({ DIDIT_API_KEY: "sk_test_x", DIDIT_KYC_WORKFLOW_ID: "nope" }), null);
  const config = didit.readDiditConfig({ DIDIT_API_KEY: "sk_test_x", DIDIT_KYC_WORKFLOW_ID: workflow, DIDIT_KYB_WORKFLOW_ID: "" }) as { kybWorkflowId: unknown; environment: unknown };
  assert.equal(config.kybWorkflowId, null);
  assert.equal(config.environment, "sandbox");
  // Live keys are read only in live mode, and only from DIDIT_LIVE_*.
  assert.equal(didit.readDiditConfig({ DIDIT_LIVE_API_KEY: "live_x", DIDIT_LIVE_KYC_WORKFLOW_ID: workflow }), null);
});

test("live mode reads only DIDIT_LIVE_* and refuses a Sandbox key", () => {
  const live = { NEXT_PUBLIC_DIDIT_ENVIRONMENT: "live" };
  assert.equal(didit.readDiditConfig({ ...live, DIDIT_API_KEY: "sk_test_x", DIDIT_KYC_WORKFLOW_ID: workflow }), null);
  assert.equal(didit.readDiditConfig({ ...live, DIDIT_LIVE_API_KEY: "sk_test_x", DIDIT_LIVE_KYC_WORKFLOW_ID: workflow }), null);
  const config = plain(didit.readDiditConfig({ ...live, DIDIT_LIVE_API_KEY: "live_x", DIDIT_LIVE_KYC_WORKFLOW_ID: workflow }));
  assert.deepEqual(config, { environment: "live", apiKey: "live_x", kycWorkflowId: workflow, kybWorkflowId: null });
  assert.equal(didit.readDiditConfig({ NEXT_PUBLIC_DIDIT_ENVIRONMENT: "LIVE", DIDIT_LIVE_API_KEY: "live_x", DIDIT_LIVE_KYC_WORKFLOW_ID: workflow }), null);
});

test("status mapping never turns an unknown status into approval", () => {
  assert.equal(didit.mapDiditStatus("Approved"), "approved");
  assert.equal(didit.mapDiditStatus("APPROVED"), "pending");
  assert.equal(didit.mapDiditStatus("Declined"), "rejected");
  assert.equal(didit.mapDiditStatus("Resubmitted"), "retry");
  assert.equal(didit.mapDiditStatus("Kyc Expired"), "retry");
  assert.equal(didit.mapDiditStatus("In Review"), "pending");
  assert.equal(didit.mapDiditStatus("Not Started"), "not_started");
  // Still inside Didit's flow: the screen must keep the frame open, not show "under review".
  assert.equal(didit.mapDiditStatus("In Progress"), "not_started");
  assert.equal(didit.mapDiditStatus("Awaiting User"), "not_started");
  assert.equal(didit.mapDiditStatus(undefined), "pending");
});

test("canonical JSON sorts keys recursively and keeps non-ASCII", () => {
  assert.equal(didit.canonicalDiditJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: "é" } }), '{"a":{"c":"é","d":[{"y":2,"z":1}]},"b":1}');
});

test("webhook accepts V2 and raw signatures, rejects tampering and stale timestamps", () => {
  const body = '{"status":"Approved","session_id":"s1","event_id":"e1","decision":{"b":2,"a":1}}';
  const raw = new TextEncoder().encode(body);
  assert.equal(didit.verifyDiditWebhook(raw, signed(body, "v2"), secret, now).via, "v2");
  assert.equal(didit.verifyDiditWebhook(raw, signed(body, "raw"), secret, now).via, "raw");
  const tampered = new TextEncoder().encode(body.replace("Approved", "Declined"));
  assert.deepEqual(plain(didit.verifyDiditWebhook(tampered, signed(body, "v2"), secret, now)), { ok: false, reason: "signature" });
  assert.deepEqual(plain(didit.verifyDiditWebhook(raw, signed(body, "v2", now - 301), secret, now)), { ok: false, reason: "stale" });
  assert.deepEqual(plain(didit.verifyDiditWebhook(raw, signed(body, "v2"), "other", now)), { ok: false, reason: "signature" });
  assert.deepEqual(plain(didit.verifyDiditWebhook(new TextEncoder().encode("[]"), signed("[]", "raw"), secret, now)), { ok: false, reason: "json" });
});

test("client sends the sandbox key, workflow and scenario", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ session_id: "abc", url: "https://verify.didit.me/session/x", status: "Not Started" }), { status: 201 });
  }) as unknown as typeof fetch;
  const client = didit.createDiditClient({ environment: "sandbox", apiKey: "sk_test_x", kycWorkflowId: workflow, kybWorkflowId: null }, { fetch: fakeFetch });
  const session = await client.createSession({ kind: "individual", vendorData: "v1", scenario: "approve" });
  assert.deepEqual(plain(session), { sessionId: "abc", url: "https://verify.didit.me/session/x", status: "Not Started" });
  assert.equal(calls[0].url, "https://verification.didit.me/v3/session/");
  assert.equal((calls[0].init.headers as Record<string, string>)["x-api-key"], "sk_test_x");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { workflow_id: workflow, vendor_data: "v1", sandbox_scenario: "approve" });
  await assert.rejects(client.createSession({ kind: "company", vendorData: "v2" }), /KYB workflow/);
  await assert.rejects(client.readDecision("../../x"), /Invalid/);
  // A test scenario is never sent with a live key.
  const live = didit.createDiditClient({ environment: "live", apiKey: "live_x", kycWorkflowId: workflow, kybWorkflowId: null }, { fetch: fakeFetch });
  await live.createSession({ kind: "individual", vendorData: "v1", scenario: "approve" });
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), { workflow_id: workflow, vendor_data: "v1" });
});

// ---- diditKyc.ts: storage, reconcile and webhook rules (in-memory repository using the shared transition) ----

const kycSource = ts.transpileModule(readFileSync(new URL("../lib/server/diditKyc.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

type Row = { ownerId: string; walletAddress: string; applicantType: "individual" | "company"; vendorData: string; sessionId: string | null;
  sessionUrl: string | null; status: string; diditStatus: string | null; approvedAt: string | null; lastEventAt: string | null;
  environment: "sandbox" | "live" };
type Kyc = {
  canonicalDiditVendorData(owner: string, wallet: string, type: string): string;
  diditKycReady(env: Record<string, string | undefined>): boolean;
  diditKycTransition(current: Row, update: unknown): Partial<Row> | null;
  createDiditKycSession(key: unknown, deps: unknown): Promise<Record<string, unknown>>;
  diditCallbackUrl(origin: string, returnPath: unknown, applicantType: string): string | null;
  readDiditKycStatus(key: unknown, deps: unknown): Promise<Record<string, unknown>>;
  readApprovedDiditPassForWallet(wallet: string, deps: unknown): Promise<unknown>;
  processDiditKycWebhook(raw: Uint8Array, headers: Headers, deps: unknown): Promise<string>;
};

function loadKyc(admin?: unknown): Kyc {
  const exports = {};
  runInNewContext(kycSource, {
    exports, Date, URL, process: { env: {} },
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHash };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin() { if (admin) return admin; throw new Error("no database in tests"); } };
      if (name === "@/lib/server/didit") return didit;
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return exports as Kyc;
}

const kyc = loadKyc();
const owner = "0f8fad5b-d9cb-469f-a165-70867728950e";
const wallet = `G${"A".repeat(55)}`;
const env = { DIDIT_API_KEY: "sk_test_x", DIDIT_KYC_WORKFLOW_ID: workflow, DIDIT_KYB_WORKFLOW_ID: workflow, DIDIT_WEBHOOK_SECRET: secret };
const session1 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const session2 = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function memoryRepository() {
  const rows = new Map<string, Row>();
  return {
    rows,
    async read(key: Row) { return [...rows.values()].find(r => r.ownerId === key.ownerId && r.walletAddress === key.walletAddress && r.applicantType === key.applicantType) ?? null; },
    async readByVendorData(vendorData: string) { return rows.get(vendorData) ?? null; },
    async saveSession(input: Pick<Row, "ownerId" | "walletAddress" | "applicantType" | "vendorData" | "sessionId" | "sessionUrl" | "environment">) {
      const current = rows.get(input.vendorData);
      const fresh = { status: "not_started", diditStatus: null, approvedAt: null, lastEventAt: null };
      // Same rule as the Supabase repository: a row from the other environment starts over.
      const kept = current && current.environment === input.environment ? current : fresh;
      rows.set(input.vendorData, { ...fresh, ...kept, ...input } as Row);
    },
    async apply(vendorData: string, update: Record<string, unknown>) {
      const current = rows.get(vendorData);
      const next = current && kyc.diditKycTransition(current, update);
      if (!next) return false;
      rows.set(vendorData, { ...current, ...plain(next) });
      return true;
    },
    async readApprovedForWallet(walletAddress: string, environment: string) {
      const approved = [...rows.values()].filter(r => r.walletAddress === walletAddress && r.approvedAt && r.environment === environment)
        .sort((a, b) => Date.parse(a.approvedAt!) - Date.parse(b.approvedAt!));
      return approved[0] ? { approvedAt: approved[0].approvedAt } : null;
    },
  };
}

function fakeClient(decisions: Record<string, string>, url = "https://verify.didit.me/session/x") {
  let next = 0;
  return {
    async createSession() { return { sessionId: [session1, session2][next++], url, status: "Not Started" }; },
    async readDecision(id: string) { return { status: decisions[id] }; },
  };
}

function webhook(event: Record<string, unknown>, timestamp = now) {
  const body = JSON.stringify(event);
  return { raw: new TextEncoder().encode(body), headers: signed(body, "v2", timestamp) };
}

test("vendor data binds owner, wallet and type, and needs both workflows to be ready", () => {
  const individual = kyc.canonicalDiditVendorData(owner.toUpperCase(), wallet, "individual");
  assert.match(individual, /^salapi-didit-v1-individual-[a-f0-9]{64}$/);
  assert.equal(individual, kyc.canonicalDiditVendorData(owner, wallet, "individual"));
  assert.notEqual(individual.slice(-64), kyc.canonicalDiditVendorData(owner, wallet, "company").slice(-64));
  assert.equal(kyc.diditKycReady(env), true);
  assert.equal(kyc.diditKycReady({ ...env, DIDIT_KYB_WORKFLOW_ID: "" }), false);
  assert.equal(kyc.diditKycReady({ ...env, DIDIT_API_KEY: "sk_live_x" }), false);
});

test("a session is saved before the link is returned, and only a verify.didit.me link is accepted", async () => {
  const repository = memoryRepository();
  const key = { ownerId: owner, walletAddress: wallet, applicantType: "individual" };
  assert.deepEqual(plain(await kyc.createDiditKycSession(key, { env: {}, repository })), { ok: false, error: "Didit is not configured." });
  const started = await kyc.createDiditKycSession(key, { env, repository, client: fakeClient({}) });
  assert.equal(started.ok, true);
  assert.equal([...repository.rows.values()][0].sessionId, session1);
  const bad = await kyc.createDiditKycSession(key, { env, repository: memoryRepository(), client: fakeClient({}, "https://evil.example/x") });
  assert.equal(bad.ok, false);
  assert.equal((await kyc.createDiditKycSession({ ...key, walletAddress: "nope" }, { env, repository, client: fakeClient({}) })).ok, false);
});

test("a pass ends with a final rejection and stays through a request for more; the oldest live pass is used", async () => {
  const other = "1f8fad5b-d9cb-469f-a165-70867728950e";
  const row = (ownerId: string, status: string, approvedAt: string) => ({ owner_id: ownerId, wallet_address: wallet, applicant_type: "individual",
    vendor_data: kyc.canonicalDiditVendorData(ownerId, wallet, "individual"), status, approved_at: approvedAt, environment: "sandbox" });
  const passWith = async (rows: ReturnType<typeof row>[]) => {
    let kept = rows;
    const query = { select: () => query, eq: () => query, not: () => query, or: () => query, order: () => query,
      neq: (key: "status", value: string) => { kept = kept.filter(item => item[key] !== value); return query; },
      limit: async (count: number) => ({ data: kept.slice(0, count), error: null }) };
    return plain(await loadKyc({ from: () => query }).readApprovedDiditPassForWallet(wallet, { env, client: fakeClient({}) }));
  };
  const first = "2026-12-01T00:00:00.000Z", second = "2026-12-02T00:00:00.000Z";
  assert.equal(await passWith([row(owner, "rejected", first)]), null);
  for (const status of ["approved", "retry", "pending"])
    assert.deepEqual(await passWith([row(owner, status, first)]), { walletAddress: wallet, verifiedAt: first }, status);
  assert.deepEqual(await passWith([row(owner, "rejected", first), row(other, "approved", second)]), { walletAddress: wallet, verifiedAt: second });
});

test("a check started after a final rejection does not bring the earlier pass back; its own approval counts from then", async () => {
  const repository = memoryRepository();
  const key = { ownerId: owner, walletAddress: wallet, applicantType: "individual" as const };
  const vendorData = kyc.canonicalDiditVendorData(owner, wallet, "individual");
  const session = (sessionId: string) => repository.saveSession({ ...key, vendorData, sessionId, sessionUrl: "https://verify.didit.me/x", environment: "sandbox" });
  const event = (sessionId: string, status: string, diditStatus: string, day: number) => repository.apply(vendorData, { sessionId, status, diditStatus,
    eventAt: `2026-12-0${day}T00:00:00.000Z`, eventId: `e${day}`, environment: "sandbox" });
  await session("s1");
  await event("s1", "approved", "Approved", 1);
  await event("s1", "rejected", "Declined", 2);
  await session("s2");
  await event("s2", "pending", "In Progress", 3);
  assert.equal(repository.rows.get(vendorData)?.approvedAt, null);
  await event("s2", "approved", "Approved", 4);
  assert.equal(repository.rows.get(vendorData)?.approvedAt, "2026-12-04T00:00:00.000Z");
});

test("status read reconciles an open check from Didit and keeps the first approval", async () => {
  const repository = memoryRepository();
  const key = { ownerId: owner, walletAddress: wallet, applicantType: "individual" };
  const decisions: Record<string, string> = { [session1]: "In Progress" };
  const client = fakeClient(decisions);
  let clock = Date.parse("2026-12-17T01:00:00Z");
  const deps = { env, repository, client, now: () => new Date(clock) };
  assert.deepEqual(plain(await kyc.readDiditKycStatus(key, deps)), { ok: true, status: "not_started" });
  await kyc.createDiditKycSession(key, deps);
  assert.deepEqual(plain(await kyc.readDiditKycStatus(key, deps)), { ok: true, status: "not_started" });
  decisions[session1] = "Approved";
  assert.deepEqual(plain(await kyc.readDiditKycStatus(key, deps)), { ok: true, status: "approved" });
  // Approved is final for the status read: Didit is not asked again.
  decisions[session1] = "Declined";
  clock += 60_000;
  assert.deepEqual(plain(await kyc.readDiditKycStatus(key, deps)), { ok: true, status: "approved" });
  // An approved check is not reopened as a new (billed) Didit session.
  assert.deepEqual(plain(await kyc.createDiditKycSession(key, deps)), { ok: false, error: "Your identity check is already approved." });
  assert.equal(repository.rows.get(kyc.canonicalDiditVendorData(owner, wallet, key.applicantType))?.sessionId, session1);
  assert.deepEqual(plain(await kyc.readApprovedDiditPassForWallet(wallet, deps)),
    { walletAddress: wallet, verifiedAt: "2026-12-17T01:00:00.000Z" });
  assert.equal(await kyc.readApprovedDiditPassForWallet(wallet, { env: {}, repository }), null);
});

test("webhook applies signed Sandbox status changes in order and ignores everything else", async () => {
  const repository = memoryRepository();
  const key = { ownerId: owner, walletAddress: wallet, applicantType: "company" };
  const deps = { env, repository, client: fakeClient({}), now: () => new Date(now * 1000) };
  await kyc.createDiditKycSession(key, deps);
  const vendorData = kyc.canonicalDiditVendorData(owner, wallet, "company");
  const base = { webhook_type: "status.updated", environment: "sandbox", vendor_data: vendorData, session_id: session1 };
  const send = (event: Record<string, unknown>, timestamp?: number) => {
    const { raw, headers } = webhook(event, timestamp);
    return kyc.processDiditKycWebhook(raw, headers, deps);
  };

  assert.equal(await kyc.processDiditKycWebhook(new Uint8Array(), new Headers(), { ...deps, env: { ...env, DIDIT_WEBHOOK_SECRET: "" } }), "disabled");
  const forged = webhook({ ...base, status: "Approved", created_at: now });
  forged.headers.set("x-signature-v2", "00".repeat(32));
  assert.equal(await kyc.processDiditKycWebhook(forged.raw, forged.headers, deps), "invalid");
  assert.equal(await send({ ...base, environment: "live", status: "Approved", timestamp: now }), "ignored");
  assert.equal(await send({ ...base, webhook_type: "data.updated", status: "Approved", timestamp: now }), "ignored");
  assert.equal(await send({ ...base, vendor_data: "someone-else", status: "Approved", timestamp: now }), "ignored");

  assert.equal(await send({ ...base, status: "In Review", timestamp: now }), "applied");
  assert.equal(await send({ ...base, status: "In Review", timestamp: now }), "unchanged");
  // Older than the stored event, or from a replaced session: never moves the check.
  assert.equal(await send({ ...base, status: "Declined", timestamp: now - 60 }), "unchanged");
  assert.equal(await send({ ...base, session_id: session2, status: "Declined", timestamp: now + 1 }), "unchanged");
  assert.equal(await send({ ...base, status: "Approved", timestamp: now + 2 }), "applied");
  assert.equal(repository.rows.get(vendorData)?.status, "approved");
  // A later retry keeps the first approval time for payout.
  assert.equal(await send({ ...base, status: "Resubmitted", timestamp: now + 3 }), "applied");
  assert.equal(repository.rows.get(vendorData)?.status, "retry");
  assert.equal(repository.rows.get(vendorData)?.approvedAt, new Date((now + 2) * 1000).toISOString());
});

test("a Sandbox pass never counts in live mode, and the live check starts over", async () => {
  const repository = memoryRepository();
  const key = { ownerId: owner, walletAddress: wallet, applicantType: "individual" };
  const decisions: Record<string, string> = { [session1]: "Approved" };
  const sandboxDeps = { env, repository, client: fakeClient(decisions), now: () => new Date(now * 1000) };
  await kyc.createDiditKycSession(key, sandboxDeps);
  assert.deepEqual(plain(await kyc.readDiditKycStatus(key, sandboxDeps)), { ok: true, status: "approved" });

  const liveEnv = { NEXT_PUBLIC_DIDIT_ENVIRONMENT: "live", DIDIT_LIVE_API_KEY: "live_x", DIDIT_LIVE_KYC_WORKFLOW_ID: workflow,
    DIDIT_LIVE_KYB_WORKFLOW_ID: workflow, DIDIT_LIVE_WEBHOOK_SECRET: secret };
  const liveClient = fakeClient(decisions);
  liveClient.createSession = async () => ({ sessionId: session2, url: "https://verify.didit.me/session/y", status: "Not Started" });
  const liveDeps = { env: liveEnv, repository, client: liveClient, now: () => new Date(now * 1000) };
  assert.equal(kyc.diditKycReady(liveEnv), true);
  assert.deepEqual(plain(await kyc.readDiditKycStatus(key, liveDeps)), { ok: true, status: "not_started" });
  assert.equal(await kyc.readApprovedDiditPassForWallet(wallet, liveDeps), null);

  await kyc.createDiditKycSession(key, liveDeps);
  const vendorData = kyc.canonicalDiditVendorData(owner, wallet, "individual");
  assert.equal(repository.rows.get(vendorData)?.approvedAt, null);
  assert.equal(repository.rows.get(vendorData)?.environment, "live");
  // A Sandbox event cannot move the live check; a live one can.
  const base = { webhook_type: "status.updated", vendor_data: vendorData, session_id: session2, timestamp: now };
  const send = (event: Record<string, unknown>) => {
    const { raw, headers } = webhook(event);
    return kyc.processDiditKycWebhook(raw, headers, liveDeps);
  };
  assert.equal(await send({ ...base, environment: "sandbox", status: "Approved" }), "ignored");
  assert.equal(await send({ ...base, environment: "live", status: "Declined" }), "applied");
  assert.equal(repository.rows.get(vendorData)?.status, "rejected");
  assert.equal(await kyc.readApprovedDiditPassForWallet(wallet, sandboxDeps), null);
});

test("Didit returns to Verify identity on this origin only, and the callback reaches Didit", async () => {
  const origin = "http://localhost:3000";
  assert.equal(kyc.diditCallbackUrl(origin, "/you/kyc-tier", "individual"),
    "http://localhost:3000/you/kyc-tier?didit=return&applicantType=individual");
  // The returnTo of the screen survives; markers of an earlier return are replaced, not stacked.
  assert.equal(kyc.diditCallbackUrl(origin, "/you/kyc-tier?returnTo=%2Fcreate&didit=return&status=Approved", "company"),
    "http://localhost:3000/you/kyc-tier?returnTo=%2Fcreate&didit=return&applicantType=company");
  assert.equal(kyc.diditCallbackUrl(origin, undefined, "individual"),
    "http://localhost:3000/you/kyc-tier?didit=return&applicantType=individual");
  for (const bad of ["https://evil.example/you/kyc-tier", "//evil.example/you/kyc-tier", "/\\evil.example", "/you", "/you/kyc-tier/../../x", "x"])
    assert.equal(kyc.diditCallbackUrl(origin, bad, "individual"), null, bad);
  assert.equal(kyc.diditCallbackUrl("javascript:alert(1)", "/you/kyc-tier", "individual"), null);

  const bodies: Record<string, unknown>[] = [];
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ session_id: "abc", url: "https://verify.didit.me/session/x" }), { status: 201 });
  }) as unknown as typeof fetch;
  const client = didit.createDiditClient({ environment: "live", apiKey: "sk_live_x", kycWorkflowId: workflow, kybWorkflowId: null }, { fetch: fakeFetch });
  const callback = kyc.diditCallbackUrl(origin, "/you/kyc-tier", "individual")!;
  await client.createSession({ kind: "individual", vendorData: "v1", callback });
  assert.equal(bodies[0].callback, callback);
  assert.equal(bodies[0].callback_method, "both");
  await client.createSession({ kind: "individual", vendorData: "v1" });
  assert.equal("callback_method" in bodies[1], false);
});
