import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { appRequire } from "./app-require.ts";
import { LOCALES } from "../lib/i18n/config.ts";
import { identityEraseAlert } from "../lib/ops-messages.ts";

type Client = { createSession(input: unknown): Promise<unknown>; readDecision(id: string): Promise<unknown>;
  listSessions(vendorData: string, since?: Date): Promise<{ sessionId: string }[]>;
  erase(input: { kind: string; vendorData: string; sessionId: string | null }): Promise<void> };
type Didit = {
  DiditError: new (status: number, body?: string) => Error & { noCredit: boolean };
  readDiditConfig(env: Record<string, string | undefined>): unknown;
  mapDiditStatus(status: unknown): string;
  diditCheckOver(status: unknown): boolean;
  diditCheckResumable(status: unknown): boolean;
  diditLanguage(locale: unknown): string | undefined;
  canonicalDiditJson(value: unknown): string;
  verifyDiditWebhook(raw: Uint8Array, headers: Headers, secret: string, now?: number): { ok: boolean; reason?: string; via?: string; event?: Record<string, unknown> };
  createDiditClient(config: unknown, deps: { fetch: typeof fetch }): Client;
};

const didit = appRequire({ globals: { process: { env: {} } } })<Didit>("@/lib/server/didit");
/** What JSON keeps of a value: a member that is undefined does not count. */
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

// Every status Didit lists (https://docs.didit.me/integration/verification-statuses), what it reads as here, and whether
// its link still goes on with it or a new check is needed.
const STATUSES: [string, status: string, link: "open" | "resume" | "over"][] = [
  ["Not Started", "not_started", "open"], ["In Progress", "not_started", "resume"], ["Awaiting User", "pending", "resume"],
  ["In Review", "pending", "open"], ["Resubmitted", "retry", "resume"], ["Approved", "approved", "open"],
  ["Declined", "rejected", "over"], ["Expired", "retry", "over"], ["Abandoned", "retry", "over"], ["Kyc Expired", "retry", "over"],
];

test("status mapping covers Didit's whole list and never turns an unknown status into approval", () => {
  for (const [name, status, link] of STATUSES) {
    assert.equal(didit.mapDiditStatus(name), status, name);
    assert.equal(didit.diditCheckResumable(name), link === "resume", name);
    assert.equal(didit.diditCheckOver(name), link === "over", name);
  }
  for (const unknown of ["APPROVED", "approved", "Something New", "", undefined, null, 1]) {
    assert.equal(didit.mapDiditStatus(unknown), "pending");
    assert.equal(didit.diditCheckOver(unknown), false, "an unknown status never throws its session away");
  }
});

// The codes among Didit's 54 that Salapi's languages can use (https://docs.didit.me/integration/supported-languages). It
// lists no Filipino, neither "tl" nor "fil", and answers 400 to a code it does not list.
const DIDIT_CODES = ["en", "id", "vi"];

test("every language of the app opens Didit in a code it accepts, and an unknown one is left out", () => {
  for (const locale of LOCALES) assert.ok(DIDIT_CODES.includes(didit.diditLanguage(locale) ?? ""), locale);
  assert.deepEqual(["en", "tl", "id", "vi"].map(didit.diditLanguage), ["en", "en", "id", "vi"]);
  for (const unknown of ["fil", "EN", "fr", "", undefined, null, 7, "constructor"]) assert.equal(didit.diditLanguage(unknown), undefined, String(unknown));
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

test("only Didit's own words for an empty balance or contract read as no credit, and its text never leaves the error", () => {
  const body = (value: object) => JSON.stringify(value);
  // https://docs.didit.me/integration/api-errors
  for (const [status, text] of [[400, body({ detail: "You don't have enough credits to perform this request. Please top up." })],
    [403, body({ code: "contract_billing_suspended" })], [402, body({ code: "insufficient_credits" })], [403, body({ code: "contract_rate_missing" })]] as const)
    assert.equal(new didit.DiditError(status, text).noCredit, true, text);
  for (const [status, text] of [[400, body({ language: ["Invalid language."] })], [403, body({ detail: "You do not have permission to perform this action." })],
    [500, "enough credits"], [429, ""]] as const) assert.equal(new didit.DiditError(status, text).noCredit, false, text);
  assert.equal(new didit.DiditError(400, body({ vendor_data: ["name@example.com"] })).message, "Didit answered 400");
});

/** A Didit client over a scripted Didit: `answer` gets the method, path and body of every call. */
function clientOver(answer: (call: string, body: Record<string, unknown>, headers: Record<string, string>) => [number, unknown]) {
  const calls: string[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const call = `${init.method ?? "GET"} ${url.replace("https://verification.didit.me", "")}`;
    calls.push(call);
    const [status, body] = answer(call, init.body ? JSON.parse(String(init.body)) : {}, init.headers as Record<string, string>);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, client: didit.createDiditClient({ environment: "live", apiKey: "live_x", kycWorkflowId: workflow, kybWorkflowId: workflow }, { fetch: fetcher }) };
}

test("the client counts a person's own sessions only, and sends the idempotency key as a header", async () => {
  const row = (session_id: string, vendor_data: string, created_at: string) => ({ session_id, vendor_data, created_at, status: "In Progress", session_kind: "business" });
  const { calls, client } = clientOver((call, _body, headers) => call.startsWith("GET") ? [200, { results: [row("a", "v1", "2026-12-24T09:00:00Z"),
    row("b", "v1", "2026-12-24T07:59:59Z"), row("c", "v10", "2026-12-24T09:00:00Z")] }] : [201, { session_id: headers["idempotency-key"], url: "u" }]);
  assert.deepEqual(plain(await client.listSessions("v1", new Date("2026-12-24T08:00:00Z"))), [{ sessionId: "a", url: "", status: "In Progress", kind: "company" }]);
  assert.equal(calls[0], "GET /v3/sessions/?session_kind=all&vendor_data=v1&limit=50&date_from=2026-12-24");
  assert.equal((await client.createSession({ kind: "individual", vendorData: "v1", idempotencyKey: "key-1" }) as { sessionId: string }).sessionId, "key-1");
});

test("erasing covers a person and a company, falls back to their sessions, and is never taken for done when Didit refuses", async () => {
  const id = (last: string) => `aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee${last}`;
  const whole = clientOver((_call, body) => [200, { deleted: (body.vendor_data_list as string[]).length }]);
  await whole.client.erase({ kind: "individual", vendorData: "v1", sessionId: id("1") });
  await whole.client.erase({ kind: "company", vendorData: "v2", sessionId: null });
  assert.deepEqual(whole.calls, ["POST /v3/users/delete/", "POST /v3/businesses/delete/"]);
  // A key that may not delete people: each session, the replaced ones too. One already gone counts as gone.
  const scoped = clientOver((call, body) => call.startsWith("POST") ? [403, {}] : call.startsWith("GET") ? [200, { results: [{ session_id: id("1"), vendor_data: "v1" },
    { session_id: id("2"), vendor_data: "v1" }] }] : body.deletion_instruction === "privacy_erasure" ? [call.includes(id("2")) ? 404 : 200, {}] : [400, {}]);
  await scoped.client.erase({ kind: "individual", vendorData: "v1", sessionId: id("3") });
  assert.deepEqual(scoped.calls.slice(2), ["1", "2", "3"].map(last => `DELETE /v3/session/${id(last)}/delete/`));
  for (const status of [409, 500, 503]) await assert.rejects(clientOver(() => [status, {}]).client.erase({ kind: "individual", vendorData: "v1", sessionId: id("1") }), String(status));
  await assert.rejects(whole.client.erase({ kind: "individual", vendorData: "", sessionId: null }), /Nothing named/);
});

// ---- diditKyc.ts: storage, starting a check, and what Didit says about it, in any order ----

type Row = { ownerId: string; walletAddress: string; applicantType: "individual" | "company"; vendorData: string; sessionId: string | null;
  sessionUrl: string | null; status: string; diditStatus: string | null; approvedAt: string | null; lastEventAt: string | null;
  environment: "sandbox" | "live"; updatedAt: string };
type Kyc = {
  canonicalDiditVendorData(owner: string, wallet: string, type: string): string;
  diditKycReady(env: Record<string, string | undefined>): boolean;
  createSupabaseDiditKycRepository(): { write(next: Row, was: Row | null, eventId: string | null): Promise<boolean>; readForOwner(id: string): Promise<Row[]> };
  createDiditKycSession(key: unknown, deps: unknown): Promise<Record<string, unknown>>;
  diditCallbackUrl(origin: string, returnPath: unknown, applicantType: string): string | null;
  readDiditKycStatus(key: unknown, deps: unknown): Promise<Record<string, unknown>>;
  readIdentityNotices(wallet: { ownerId: string; address: string }, deps: unknown): Promise<unknown[]>;
  eraseDiditRecords(rows: Row[], deps: unknown): Promise<Row[]>;
  readApprovedDiditPassForWallet(wallet: string, deps: unknown): Promise<unknown>;
  processDiditKycWebhook(raw: Uint8Array, headers: Headers, deps: unknown): Promise<string>;
};

function loadKyc(admin?: unknown, noted: string[] = [], alerts: Promise<string>[] = []): Kyc {
  return appRequire({ globals: { process: { env: {} } }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin() { if (admin) return admin; throw new Error("no database in tests"); } },
    "@/lib/server/actionErrors": { noteActionFailure: (action: string, error: Error) => { noted.push(`${action}: ${error.message}`); } },
    "@/lib/server/telegram": { alertTeam: (build: () => Promise<string>) => { alerts.push(build()); } },
    // The errors a scripted client throws have to be the ones diditKyc.ts knows.
    "@/lib/server/didit": didit,
  } })<Kyc>("@/lib/server/diditKyc");
}

const kyc = loadKyc();
const owner = "0f8fad5b-d9cb-469f-a165-70867728950e";
const wallet = `G${"A".repeat(55)}`;
const env = { DIDIT_API_KEY: "sk_test_x", DIDIT_KYC_WORKFLOW_ID: workflow, DIDIT_KYB_WORKFLOW_ID: workflow, DIDIT_WEBHOOK_SECRET: secret };
const session1 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const session2 = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
type Key = Pick<Row, "ownerId" | "walletAddress" | "applicantType">;
const individual: Key = { ownerId: owner, walletAddress: wallet, applicantType: "individual" };
const company: Key = { ...individual, applicantType: "company" };
const vendorOf = (key: Key) => kyc.canonicalDiditVendorData(key.ownerId, key.walletAddress, key.applicantType);

/** The table, with its one rule: a write lands only on the row it was made from. `meanwhile` runs between the two. */
function memoryRepository() {
  const rows = new Map<string, Row>();
  const repository = {
    rows, refused: 0, meanwhile: null as null | (() => void),
    async read(key: Key) { return rows.get(vendorOf(key)) ?? null; },
    async readByVendorData(vendorData: string) { return rows.get(vendorData) ?? null; },
    async readForOwner(ownerId: string) { return [...rows.values()].filter(row => row.ownerId === ownerId); },
    async write(next: Row, was: Row | null) {
      const run = repository.meanwhile; repository.meanwhile = null; run?.();
      if ((rows.get(next.vendorData)?.updatedAt ?? null) !== (was?.updatedAt ?? null)) { repository.refused += 1; return false; }
      assert.notEqual(next.updatedAt, was?.updatedAt, "every write is told apart from the one before it");
      rows.set(next.vendorData, plain(next));
      return true;
    },
    async readApprovedForWallet(walletAddress: string, environment: string) {
      const approved = [...rows.values()].filter(r => r.walletAddress === walletAddress && r.approvedAt && r.environment === environment)
        .sort((a, b) => Date.parse(a.approvedAt!) - Date.parse(b.approvedAt!));
      return approved[0] ? { approvedAt: approved[0].approvedAt } : null;
    },
  };
  return repository;
}

/** Didit as a script: `decisions` is what it says about each session now. As Didit does, an idempotency key answers the same
 *  request with its first session and any other with 409, and it lists a company's sessions without their link. */
function fakeClient(decisions: Record<string, string>, url = "https://verify.didit.me/session/x") {
  const keys = new Map<unknown, { body: string; index: number }>(), kinds: unknown[] = [];
  const session = (index: number) => {
    const sessionId = [session1, session2][index] ?? `cccccccc-bbbb-4ccc-8ddd-${String(index).padStart(12, "0")}`;
    return { sessionId, url, status: decisions[sessionId] ?? "Not Started" };
  };
  const client = {
    created: [] as Record<string, unknown>[], asked: 0, opened: 0, callback: undefined as string | undefined,
    async createSession(input: Record<string, unknown>) {
      client.created.push(input);
      const { idempotencyKey, ...rest } = input, body = JSON.stringify(rest), first = keys.get(idempotencyKey);
      if (first && first.body !== body) throw new didit.DiditError(409);
      const index = first?.index ?? client.opened++;
      kinds[index] = input.kind;
      if (idempotencyKey) keys.set(idempotencyKey, { body, index });
      return session(index);
    },
    async readDecision(id: string) { client.asked += 1; return { status: decisions[id], callback: client.callback, session_url: url }; },
    async listSessions() { return Array.from({ length: client.opened }, (_, index) => ({ ...session(index), ...(kinds[index] === "company" ? { url: "" } : {}), kind: kinds[index] })).reverse(); },
    async erase(): Promise<void> {},
  };
  return client;
}

function webhook(event: Record<string, unknown>, timestamp = now) {
  const body = JSON.stringify(event);
  return { raw: new TextEncoder().encode(body), headers: signed(body, "v2", timestamp) };
}

/** One check with its clock, its row and Didit behind it. `send` delivers an event that happened `at` seconds in. */
async function check(key: Key = company) {
  const repository = memoryRepository(), decisions: Record<string, string> = { [session1]: "Not Started" }, client = fakeClient(decisions);
  let clock = 0;
  const deps = { env, repository, client, now: () => new Date((now + clock) * 1000) };
  await kyc.createDiditKycSession(key, deps);
  const vendorData = vendorOf(key);
  return { repository, decisions, client, deps, vendorData,
    row: () => repository.rows.get(vendorData)!,
    tick: (to: number) => { clock = to; },
    send: (status: string, at: number, sentAt = clock, extra: Record<string, unknown> = {}) => {
      // As Didit sends it: `created_at` stays with the event, `timestamp` is this copy's.
      const { raw, headers } = webhook({ webhook_type: "status.updated", environment: "sandbox", vendor_data: vendorData, session_id: session1,
        event_id: `event-${status}-${at}`, status, created_at: now + at, timestamp: now + sentAt, ...extra }, now + sentAt);
      return kyc.processDiditKycWebhook(raw, headers, deps);
    } };
}

test("vendor data binds owner, wallet and type, and needs both workflows to be ready", () => {
  const data = kyc.canonicalDiditVendorData(owner.toUpperCase(), wallet, "individual");
  assert.match(data, /^salapi-didit-v1-individual-[a-f0-9]{64}$/);
  assert.equal(data, kyc.canonicalDiditVendorData(owner, wallet, "individual"));
  assert.notEqual(data.slice(-64), kyc.canonicalDiditVendorData(owner, wallet, "company").slice(-64));
  assert.equal(kyc.diditKycReady(env), true);
  assert.equal(kyc.diditKycReady({ ...env, DIDIT_KYB_WORKFLOW_ID: "" }), false);
  assert.equal(kyc.diditKycReady({ ...env, DIDIT_API_KEY: "sk_live_x" }), false);
});

test("a session is saved before the link is returned, and only a verify.didit.me link is accepted", async () => {
  const repository = memoryRepository();
  assert.deepEqual(plain(await kyc.createDiditKycSession(individual, { env: {}, repository })), { ok: false, error: "Didit is not configured.", code: "not_configured" });
  assert.deepEqual(plain(await kyc.readDiditKycStatus(individual, { env: {}, repository })), { ok: true, status: "not_started" }, "without keys nobody has begun a check");
  const started = await kyc.createDiditKycSession(individual, { env, repository, client: fakeClient({}) });
  assert.equal(started.ok, true);
  assert.equal([...repository.rows.values()][0].sessionId, session1);
  const bad = await kyc.createDiditKycSession(individual, { env, repository: memoryRepository(), client: fakeClient({}, "https://evil.example/x") });
  assert.equal(bad.ok, false);
  assert.equal((await kyc.createDiditKycSession({ ...individual, walletAddress: "nope" }, { env, repository, client: fakeClient({}) })).ok, false);
});

test("a second tap goes on with the open check in every state; only an ended or lost one opens another", async () => {
  for (const key of [individual, company]) for (const [name, , link] of STATUSES) {
    const h = await check(key);
    h.decisions[session1] = name;
    const again = plain(await kyc.createDiditKycSession(key, h.deps));
    if (name === "Approved") assert.equal(again.code, "approved");
    else assert.equal(again.sessionId, link === "over" ? session2 : session1, `${key.applicantType} ${name}`);
    assert.equal(h.client.opened, link === "over" ? 2 : 1, name);
    assert.equal(h.row().sessionId, link === "over" ? session2 : session1, name);
  }
  // A passed check whose session Didit has since dropped is still passed.
  const passed = await check();
  passed.tick(100); await passed.send("Approved", 100);
  passed.client.readDecision = async () => { throw new didit.DiditError(404); };
  assert.equal((await kyc.createDiditKycSession(company, passed.deps)).code, "approved");
  assert.equal(passed.row().status, "approved");
  // Didit no longer has it: a new one. Didit does not answer: the check on record is not thrown away.
  const gone = await check(), away = await check();
  gone.client.readDecision = async () => { throw new didit.DiditError(404); };
  assert.equal((await kyc.createDiditKycSession(company, gone.deps)).sessionId, session2);
  away.client.readDecision = async () => { throw new didit.DiditError(503); };
  assert.equal((await kyc.createDiditKycSession(company, away.deps)).code, "unavailable");
  assert.equal(away.row().sessionId, session1);
});

test("a company check waiting for its people reads as under way and can be continued", async () => {
  const h = await check();
  h.decisions[session1] = "Awaiting User";
  assert.deepEqual(plain(await kyc.readDiditKycStatus(company, h.deps)), { ok: true, status: "pending", canContinue: true });
  h.decisions[session1] = "In Review";
  assert.deepEqual(plain(await kyc.readDiditKycStatus(company, h.deps)), { ok: true, status: "pending" });
});

test("an unfinished check of a person takes the new way back on the same link; a finished answer needs no call", async () => {
  const h = await check(individual);
  h.decisions[session1] = "In Progress"; h.client.callback = "https://salapi.app/a";
  await kyc.createDiditKycSession(individual, { ...h.deps, callback: "https://salapi.app/a" });
  assert.equal(h.client.created.length, 1);
  // Didit hands the same session back here; even if it did not, the saved link is the one that opens.
  assert.equal((await kyc.createDiditKycSession(individual, { ...h.deps, callback: "https://salapi.app/b" })).sessionId, session1);
  assert.equal(h.client.created[1].callback, "https://salapi.app/b");
  assert.equal("idempotencyKey" in h.client.created[1], false);
  h.client.createSession = async () => { throw new didit.DiditError(500); };
  assert.equal((await kyc.createDiditKycSession(individual, { ...h.deps, callback: "https://salapi.app/c" })).sessionId, session1);
});

test("at most three new checks a day for one person and type, and a list Didit cannot give stops nobody", async () => {
  const noted: string[] = [], load = loadKyc(undefined, noted);
  const h = await check();
  const start = async () => { h.decisions[h.row().sessionId!] = "Abandoned"; return load.createDiditKycSession(company, h.deps); };
  assert.equal((await start()).ok, true);
  assert.equal((await start()).ok, true);
  const kept = h.row();
  assert.deepEqual(plain(await start()), { ok: false, error: "Too many identity checks were started today. Try again tomorrow.", code: "too_many" });
  assert.equal(h.client.opened, 3);
  assert.equal(h.row().sessionId, kept.sessionId);
  assert.deepEqual(noted, []);
  h.client.listSessions = async () => { throw new didit.DiditError(403); };
  assert.equal((await start()).ok, true);
  assert.deepEqual(noted, ["countIdentityChecks: Didit answered 403"]);
});

test("Didit out of credit is its own answer, with one message to the team and no words of Didit's", async () => {
  const noted: string[] = [], alerts: Promise<string>[] = [], load = loadKyc(undefined, noted, alerts);
  const client = fakeClient({}), repository = memoryRepository();
  const deps = { env, repository, client };
  client.createSession = async () => { throw new didit.DiditError(400, JSON.stringify({ detail: "You don't have enough credits, someone@example.com" })); };
  for (let tap = 0; tap < 2; tap++)
    assert.deepEqual(plain(await load.createDiditKycSession(individual, deps)), { ok: false, error: "Identity checks are paused right now. Try again later.", code: "no_credit" });
  assert.equal(alerts.length, 1);
  assert.match(await alerts[0], /KREDIT CEK IDENTITAS HABIS/);
  assert.deepEqual(noted, ["startIdentityCheck: Didit answered 400", "startIdentityCheck: Didit answered 400"]);
  assert.equal(repository.rows.size, 0);
  client.createSession = async () => { throw new didit.DiditError(400, JSON.stringify({ callback: ["Not allowed."] })); };
  assert.equal((await load.createDiditKycSession(individual, deps)).code, "unavailable");
  assert.equal(alerts.length, 1);
});

test("two tabs starting at once end on one check: same request, same key, and the row of whoever saved first", async () => {
  const repository = memoryRepository(), client = fakeClient({ [session1]: "Not Started", [session2]: "Not Started" });
  const deps = { env, repository, client, callback: "https://salapi.app/you/kyc-tier", language: "id" };
  const answers = await Promise.all([kyc.createDiditKycSession(company, deps), kyc.createDiditKycSession(company, deps)]);
  assert.deepEqual(answers.map(answer => answer.sessionId), [session1, session1]);
  assert.equal(repository.refused, 1);
  assert.equal(client.created[0].idempotencyKey, client.created[1].idempotencyKey);
  assert.match(String(client.created[0].idempotencyKey), /^[a-f0-9]{64}$/);

  // Asked in another language, Didit answers 409: the second tap goes on with the session the first one opened.
  const h = await check();
  h.decisions[session1] = "Expired";
  const both = await Promise.all(["en", "vi"].map(language => kyc.createDiditKycSession(company, { ...h.deps, language })));
  assert.equal(h.client.opened, 2, "one new session, not two");
  assert.deepEqual(both.map(answer => answer.sessionId), [session2, session2]);
});

test("a check Didit opened but Salapi could not save is what the next tap gets, from any screen and in any language", async () => {
  for (const key of [individual, company]) for (const listDown of [false, true]) {
    const repository = memoryRepository(), decisions: Record<string, string> = {}, client = fakeClient(decisions), noted: string[] = [];
    const { write } = repository, list = client.listSessions, load = loadKyc(undefined, noted);
    const start = (language: string, screen: string) => load.createDiditKycSession(key, { env, repository, client, language, callback: `https://salapi.app/you/kyc-tier?returnTo=${screen}` });
    const lose = () => { repository.write = async (next, was) => {
      if (next.sessionId !== was?.sessionId) throw new Error("Didit status could not be saved");
      return write(next, was);
    }; };
    lose();
    assert.equal((await start("en", "a")).code, "unavailable");
    assert.equal(repository.rows.size, 0);
    repository.write = write;
    // Also when the first look at Didit's list fails, and its 409 is what says that a session is there.
    if (listDown) client.listSessions = async () => { client.listSessions = list; throw new didit.DiditError(503); };
    const taps = await Promise.all([start("id", "b"), start("vi", "c")]);
    assert.deepEqual(taps.map(tap => tap.sessionId), [session1, session1]);
    assert.equal(client.opened, 1, "one session, however it was asked for");
    assert.equal(repository.rows.get(vendorOf(key))?.sessionId, session1);

    // Asked again just as the lost one was, three times over, or while its link can't be read: still that one session.
    const again = memoryRepository(), same = fakeClient({}), keep = again.write, read = same.readDecision;
    const tap = () => load.createDiditKycSession(key, { env, repository: again, client: same });
    again.write = async () => { throw new Error("Didit status could not be saved"); };
    for (let lost = 0; lost < 3; lost++) assert.equal((await tap()).code, "unavailable");
    again.write = keep;
    if (key === company) {
      same.readDecision = async () => { throw new didit.DiditError(503); };
      assert.equal((await tap()).code, "unavailable");
      same.readDecision = read;
    }
    assert.equal((await tap()).sessionId, session1);
    assert.equal(same.opened, 1);

    // Nor is a check of someone in the company taken for the company's own.
    const other = memoryRepository(), people = fakeClient({}), listed = people.listSessions;
    people.listSessions = async () => [...await listed(), { sessionId: session2, url: "https://verify.didit.me/session/y", status: "Not Started", kind: key === company ? "individual" : "company" }];
    assert.equal((await load.createDiditKycSession(key, { env, repository: other, client: people })).sessionId, session1);

    // One that ended before it was saved is not handed back, even to a tap that asks exactly as the lost one did.
    decisions[session1] = "Declined";
    lose();
    assert.equal((await start("en", "a")).code, "unavailable");
    decisions[session2] = "Expired";
    repository.write = write;
    assert.match(String((await start("en", "a")).sessionId), /^cccccccc-/);
    assert.equal(client.opened, 3);
  }
});

test("a late event on the ended check, just as the new one is saved, neither loses the new one nor a pass", async () => {
  for (const [late, answer] of [[{}, { sessionId: session2 }], [{ status: "approved", diditStatus: "Approved" }, { code: "unavailable", sessionId: undefined }]] as const) {
    const h = await check();
    h.decisions[session1] = "Abandoned";
    const open = h.client.createSession;
    h.client.createSession = async input => {
      const session = await open(input);
      h.repository.meanwhile = () => { h.repository.rows.set(h.vendorData, { ...h.row(), ...late, updatedAt: new Date((now + 1) * 1000).toISOString() }); };
      return session;
    };
    const started = await kyc.createDiditKycSession(company, h.deps);
    assert.deepEqual([started.sessionId, started.code], [answer.sessionId, "code" in answer ? answer.code : undefined]);
    assert.deepEqual([h.repository.refused, h.row().sessionId], [1, answer.sessionId ?? session1]);
    // A reviewer passed the old check in that instant: the next tap says so, not its dead link.
    h.decisions[session1] = "Approved";
    if ("code" in answer) assert.equal((await kyc.createDiditKycSession(company, h.deps)).code, "approved");
  }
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
  const h = await check();
  h.tick(100); await h.send("Approved", 100);
  assert.ok(h.row().approvedAt);
  h.tick(200); await h.send("Declined", 200);
  h.decisions[session1] = "Declined";
  h.tick(300);
  assert.equal((await kyc.createDiditKycSession(company, h.deps)).sessionId, session2);
  // A clean start: no result, and no pass, from the check before it.
  assert.deepEqual([h.row().status, h.row().diditStatus, h.row().approvedAt, h.row().lastEventAt], ["not_started", null, null, null]);
  h.tick(400); await h.send("In Review", 400, 400, { session_id: session2 });
  assert.equal(h.row().approvedAt, null);
  h.tick(500); await h.send("Approved", 500, 500, { session_id: session2 });
  assert.equal(h.row().approvedAt, new Date((now + 500) * 1000).toISOString());
  // Nor does a rejected row that still holds the date of a pass.
  const old = await check();
  old.repository.rows.set(old.vendorData, { ...old.row(), status: "rejected", diditStatus: "Declined", approvedAt: "2026-12-01T00:00:00.000Z" });
  old.decisions[session1] = "Declined";
  assert.equal((await kyc.createDiditKycSession(company, old.deps)).sessionId, session2);
  assert.equal(old.row().approvedAt, null);
});

test("an ID that expired keeps its earlier pass for payouts through the new check", async () => {
  const h = await check();
  h.tick(100); await h.send("Approved", 100);
  const first = h.row().approvedAt;
  h.tick(200); await h.send("Kyc Expired", 200);
  assert.equal(h.row().status, "retry");
  h.decisions[session1] = "Kyc Expired";
  assert.equal((await kyc.createDiditKycSession(company, h.deps)).sessionId, session2);
  assert.deepEqual([h.row().status, h.row().approvedAt], ["not_started", first]);
});

test("status read reconciles an open check from Didit, saved reads only the row, and confirm asks about an approval too", async () => {
  const h = await check(individual);
  const read = async (ask?: string) => plain(await kyc.readDiditKycStatus(individual, { ...h.deps, ask }));
  assert.deepEqual(await read(), { ok: true, status: "not_started" });
  h.decisions[session1] = "In Progress";
  assert.deepEqual(await read(), { ok: true, status: "not_started", canContinue: true });
  h.decisions[session1] = "Approved";
  const asked = h.client.asked;
  assert.deepEqual(await read("saved"), { ok: true, status: "not_started", canContinue: true });
  assert.equal(h.client.asked, asked, "saved never calls Didit");
  h.tick(60);
  assert.deepEqual(await read(), { ok: true, status: "approved" });
  assert.deepEqual(await read("saved"), { ok: true, status: "approved" });
  // Approved is final for a screen's read: Didit is not asked again.
  h.decisions[session1] = "Declined";
  assert.deepEqual(await read(), { ok: true, status: "approved" });
  assert.deepEqual(plain(await kyc.readApprovedDiditPassForWallet(wallet, h.deps)), { walletAddress: wallet, verifiedAt: new Date((now + 60) * 1000).toISOString() });
  assert.equal(await kyc.readApprovedDiditPassForWallet(wallet, { env: {}, repository: h.repository }), null);
  // Launching asks once more, and keeps the approval on record when Didit does not answer.
  const answer = h.client.readDecision;
  h.client.readDecision = async () => { throw new didit.DiditError(503); };
  assert.deepEqual(await read("confirm"), { ok: true, status: "approved" });
  h.client.readDecision = answer;
  assert.deepEqual(await read("confirm"), { ok: true, status: "rejected" });
  // A reviewer can still turn a decline around, and a lost webhook does not hide it.
  h.decisions[session1] = "Approved";
  assert.deepEqual(await read(), { ok: true, status: "approved" });
});

test("webhook takes signed Sandbox status changes of the current session only", async () => {
  const h = await check();
  assert.equal(await kyc.processDiditKycWebhook(new Uint8Array(), new Headers(), { ...h.deps, env: { ...env, DIDIT_WEBHOOK_SECRET: "" } }), "disabled");
  h.tick(100);
  const forged = webhook({ webhook_type: "status.updated", environment: "sandbox", vendor_data: h.vendorData, session_id: session1, status: "Approved", created_at: now + 100 }, now + 100);
  forged.headers.set("x-signature-v2", "00".repeat(32));
  assert.equal(await kyc.processDiditKycWebhook(forged.raw, forged.headers, h.deps), "invalid");
  for (const extra of [{ environment: "live" }, { webhook_type: "data.updated" }, { vendor_data: "someone-else" }, { session_id: undefined }, { session_id: session2 },
    { vendor_data: kyc.canonicalDiditVendorData(owner, wallet, "individual") }, { created_at: undefined, timestamp: undefined }, { status: 5 }])
    assert.equal(await h.send("Approved", 100, 100, extra), "ignored", JSON.stringify(extra));
  assert.equal(h.row().status, "not_started");
  assert.equal(await h.send("In Review", 100), "applied");
  h.tick(200);
  assert.equal(await h.send("Approved", 200), "applied");
  // A later request for more keeps the first approval time for payout.
  h.tick(300);
  assert.equal(await h.send("Resubmitted", 300), "applied");
  assert.deepEqual([h.row().status, h.row().approvedAt], ["retry", new Date((now + 200) * 1000).toISOString()]);
  assert.equal(h.client.asked, 0, "events that arrive in order are taken at their word");
});

test("an event is dated by created_at, in seconds, not by when this copy of it was sent", async () => {
  const h = await check();
  h.tick(100); await h.send("In Review", 100);
  h.tick(200); await h.send("Approved", 200);
  h.decisions[session1] = "Approved";
  // Didit's second try of the first event, four minutes later: its copy is new, the event is not.
  h.tick(440);
  assert.equal(await h.send("In Review", 100, 440), "unchanged");
  assert.equal(h.row().status, "approved");
  assert.equal(h.row().lastEventAt, new Date((now + 200) * 1000).toISOString());
});

test("a duplicate changes nothing", async () => {
  const h = await check();
  h.tick(100); assert.equal(await h.send("Declined", 100), "applied");
  h.decisions[session1] = "Declined";
  const before = { ...h.row(), updatedAt: "" };
  h.tick(170); assert.equal(await h.send("Declined", 100, 170), "unchanged");
  assert.deepEqual({ ...h.row(), updatedAt: "" }, before);
});

test("two events in the same second: whichever comes last, the row says what Didit says", async () => {
  for (const order of [["In Review", "Approved"], ["Approved", "In Review"]]) {
    const h = await check();
    h.decisions[session1] = "Approved";
    h.tick(100);
    for (const status of order) await h.send(status, 100);
    assert.equal(h.row().status, "approved", order.join(" then "));
  }
});

test("an older event that cannot be checked with Didit waits for its next try instead of guessing", async () => {
  const h = await check();
  h.tick(200); await h.send("Approved", 200);
  const answer = h.client.readDecision;
  h.client.readDecision = async () => { throw new didit.DiditError(503); };
  assert.equal(await h.send("Declined", 100), "unavailable");
  assert.equal(h.row().status, "approved");
  h.client.readDecision = answer; h.decisions[session1] = "Approved";
  assert.equal(await h.send("Declined", 100), "unchanged");
});

test("whatever order Didit's events arrive in, with repeats and a replaced session among them, the row ends on the last one", async () => {
  // A person's real course: opened, sent in, a reviewer asks again, sent in again, approved, then turned down.
  const story: [string, number][] = [["In Progress", 100], ["In Review", 160], ["Resubmitted", 400], ["In Progress", 460], ["In Review", 460], ["Approved", 700], ["Declined", 702]];
  let seed = 7;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  for (let run = 0; run < 300; run++) {
    const last = 1 + Math.floor(random() * story.length), told = story.slice(0, last);
    const deliveries = [...told, ...told.filter(() => random() < 0.4)].map(event => ({ event, order: random() })).sort((a, b) => a.order - b.order);
    const h = await check();
    // Everything has happened by now, and Didit's own answer is the last of it.
    h.decisions[session1] = told[last - 1][0]; h.decisions[session2] = "Approved";
    for (const [index, { event: [status, at] }] of deliveries.entries()) {
      h.tick(1_000 + index);
      if (random() < 0.3) assert.equal(await h.send("Approved", 1_000 + index, undefined, { session_id: session2 }), "ignored");
      assert.notEqual(await h.send(status, at), "unavailable");
      // A read of the screen in between never sets it back.
      if (random() < 0.2) await kyc.readDiditKycStatus(company, h.deps);
    }
    assert.equal(h.row().diditStatus, told[last - 1][0], `run ${run}: ${deliveries.map(item => item.event.join("@")).join(", ")}`);
    assert.equal(h.row().status, didit.mapDiditStatus(told[last - 1][0]));
  }
});

test("events sent as they happen, one of them late, end on the last one too", async () => {
  const story: [string, number][] = [["In Progress", 100], ["In Review", 200], ["Approved", 300], ["Declined", 420], ["Approved", 600]];
  for (let late = 0; late < story.length; late++) for (const delay of [1, 90, 250, 900]) {
    const h = await check();
    const arrivals = story.map(([status, at], index) => ({ status, at, arrives: at + 1 + (index === late ? delay : 0) })).sort((a, b) => a.arrives - b.arrives);
    for (const { status, at, arrives } of arrivals) {
      h.tick(arrives);
      h.decisions[session1] = story.findLast(event => event[1] <= arrives)![0];
      await h.send(status, at);
    }
    assert.deepEqual([h.row().diditStatus, h.row().status], ["Approved", "approved"], `${story[late][0]} ${delay}s late`);
  }
});

test("a write refused because the row moved is made again from the new row, or not at all", async () => {
  const h = await check();
  const elsewhere = (change: Partial<Row>) => () => { h.repository.rows.set(h.vendorData, { ...h.row(), ...change, updatedAt: new Date((now + 150) * 1000).toISOString() }); };
  // Another webhook saved Approved between this one's read and its write: Didit is asked, and says Approved.
  h.decisions[session1] = "Approved"; h.tick(150);
  h.repository.meanwhile = elsewhere({ status: "approved", diditStatus: "Approved", approvedAt: new Date((now + 150) * 1000).toISOString() });
  assert.equal(await h.send("In Review", 148), "unchanged");
  assert.deepEqual([h.repository.refused, h.row().status], [1, "approved"]);
  // The session was replaced meanwhile: the event no longer has a row to move.
  h.repository.meanwhile = elsewhere({ sessionId: session2, status: "not_started", diditStatus: null });
  h.tick(400);
  assert.equal(await h.send("Declined", 400), "ignored");
  assert.deepEqual([h.row().sessionId, h.row().status], [session2, "not_started"]);
  // Refused every time: Didit is told to come back, and nothing is written.
  const busy = await check();
  busy.repository.write = async () => false;
  busy.tick(100);
  assert.equal(await busy.send("Approved", 100), "unavailable");
  assert.equal(busy.row().status, "not_started");
});

test("the table is written only over the row that was read", async () => {
  const asked: unknown[][] = [];
  let answer: { data?: unknown; error: { code: string } | null } = { data: [{ vendor_data: "v" }], error: null };
  const query: Record<string, unknown> = { then: (done: (value: unknown) => void) => done(answer) };
  for (const name of ["update", "insert", "eq", "select"]) query[name] = (...args: unknown[]) => { asked.push([name, ...args]); return query; };
  const { createSupabaseDiditKycRepository } = loadKyc({ from: () => query });
  const repository = createSupabaseDiditKycRepository();
  const h = await check();
  const was = { ...h.row(), updatedAt: "2026-12-24T01:02:03.123456+00:00" }, next = { ...was, status: "approved", updatedAt: "2026-12-24T01:03:00.000Z" };
  assert.equal(await repository.write(next, was, "e1"), true);
  assert.deepEqual(asked.filter(([name]) => name === "eq"), [["eq", "vendor_data", h.vendorData], ["eq", "updated_at", was.updatedAt]], "the exact stored time, microseconds included");
  answer = { data: [], error: null };
  assert.equal(await repository.write(next, was, "e1"), false, "no row matched: someone else wrote first");
  answer = { error: { code: "23505" } };
  assert.equal(await repository.write(next, null, null), false, "a first row someone else already made");
  await assert.rejects(repository.write(next, was, "e1"), /could not be saved/);
  answer = { error: { code: "PGRST205" } };
  assert.deepEqual(plain(await repository.readForOwner(owner)), [], "no table: no check was ever saved here");
  answer = { error: { code: "57014" } };
  await assert.rejects(repository.readForOwner(owner), /unavailable/);
});

test("a Sandbox pass never counts in live mode, and the live check starts over", async () => {
  const h = await check(individual);
  h.decisions[session1] = "Approved";
  assert.deepEqual(plain(await kyc.readDiditKycStatus(individual, h.deps)), { ok: true, status: "approved" });

  const liveEnv = { NEXT_PUBLIC_DIDIT_ENVIRONMENT: "live", DIDIT_LIVE_API_KEY: "live_x", DIDIT_LIVE_KYC_WORKFLOW_ID: workflow,
    DIDIT_LIVE_KYB_WORKFLOW_ID: workflow, DIDIT_LIVE_WEBHOOK_SECRET: secret };
  const liveClient = fakeClient(h.decisions);
  liveClient.createSession = async () => ({ sessionId: session2, url: "https://verify.didit.me/session/y", status: "Not Started" });
  const live = { ...h, deps: { ...h.deps, env: liveEnv, client: liveClient } };
  assert.equal(kyc.diditKycReady(liveEnv), true);
  assert.deepEqual(plain(await kyc.readDiditKycStatus(individual, live.deps)), { ok: true, status: "not_started" });
  assert.equal(await kyc.readApprovedDiditPassForWallet(wallet, live.deps), null);
  assert.deepEqual(plain(await kyc.readIdentityNotices({ ownerId: owner, address: wallet }, live.deps)), []);

  await kyc.createDiditKycSession(individual, live.deps);
  assert.deepEqual([h.row().approvedAt, h.row().environment, h.row().status], [null, "live", "not_started"]);
  // A Sandbox event cannot move the live check; a live one can.
  h.tick(100);
  const send = (environment: string, status: string) => {
    const { raw, headers } = webhook({ webhook_type: "status.updated", environment, vendor_data: h.vendorData, session_id: session2, status, created_at: now + 100 }, now + 100);
    return kyc.processDiditKycWebhook(raw, headers, live.deps);
  };
  assert.equal(await send("sandbox", "Approved"), "ignored");
  assert.equal(await send("live", "Declined"), "applied");
  assert.equal(h.row().status, "rejected");
  assert.equal(await kyc.readApprovedDiditPassForWallet(wallet, h.deps), null);
});

test("Notifications get a result of this wallet's check, dated when it came, and nothing for one that is unfinished", async () => {
  const at = new Date((now + 100) * 1000).toISOString();
  const results: Record<string, string> = { Approved: "approved", Declined: "rejected", Resubmitted: "retry", "Kyc Expired": "retry" };
  for (const [name] of STATUSES) {
    const h = await check();
    h.tick(100); await h.send(name, 100);
    const mine = () => kyc.readIdentityNotices({ ownerId: owner, address: wallet }, h.deps);
    const expected = results[name] ? [{ kind: "identity", result: results[name], type: "company", at }] : [];
    assert.deepEqual(plain(await mine()), expected, name);
    // Read again later, or repeated by Didit: the same notice, so it is not told twice.
    h.decisions[session1] = name; h.tick(400); await h.send(name, 100, 400); await kyc.readDiditKycStatus(company, h.deps);
    assert.deepEqual(plain(await mine()), expected, `${name}, again`);
    assert.deepEqual(plain(await kyc.readIdentityNotices({ ownerId: owner, address: "GOTHER" }, h.deps)), []);
    assert.deepEqual(plain(await kyc.readIdentityNotices({ ownerId: owner, address: wallet }, { ...h.deps, env: {} })), []);
  }
});

test("an account's checks are erased at Didit with up to three tries, and what is left is named by Didit's ids alone", async () => {
  const person = (await check(individual)).row(), firm = (await check()).row();
  const erase = (client: unknown, waits: number[] = [], given: unknown = env) => kyc.eraseDiditRecords([person, firm], { env: given, client, wait: async (ms: number) => { waits.push(ms); } });
  const asked: unknown[] = [];
  assert.deepEqual(plain(await erase({ erase: async (input: unknown) => { asked.push(plain(input)); } })), []);
  assert.deepEqual(asked, [{ kind: "individual", vendorData: person.vendorData, sessionId: session1 }, { kind: "company", vendorData: firm.vendorData, sessionId: session1 }]);
  let tries = 0;
  const waits: number[] = [];
  assert.deepEqual(plain(await erase({ erase: async () => { tries += 1; if (tries < 3) throw new didit.DiditError(503); } }, waits)), []);
  assert.deepEqual([tries, waits], [4, [2000, 4000]]);
  const left = await erase({ erase: async () => { throw new didit.DiditError(503); } });
  assert.equal(left.length, 2);
  assert.equal((await erase(undefined, [], {})).length, 2, "no key for that environment: never taken for done");
  const message = identityEraseAlert(left, new Date(now * 1000));
  assert.ok(message.includes(session1));
  assert.ok(!message.includes(owner) && !message.includes(wallet));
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

// ---- The routes ----

function routes(answer: Record<string, unknown>) {
  const asked: unknown[][] = [];
  const load = appRequire({ stubs: {
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId: owner, address: wallet }) },
    "@/lib/server/circlesSignup": { resolveCirclesSignupIdentity: async () => ({ status: "verified", ownerId: owner }) },
    "@/lib/server/diditKyc": { diditCallbackUrl: () => "https://salapi.app/you/kyc-tier?didit=return",
      createDiditKycSession: async (...args: unknown[]) => { asked.push(args); return answer; }, readDiditKycStatus: async (...args: unknown[]) => { asked.push(args); return answer; } },
  } });
  return { asked, session: load<{ POST(request: Request): Promise<Response> }>("@/app/api/verification/didit/session/route"),
    status: load<{ GET(request: Request): Promise<Response> }>("@/app/api/verification/didit/status/route") };
}

test("the start route sends Didit a language it knows and passes a refusal's code on", async () => {
  const post = (body: unknown) => new Request("https://salapi.app/api/verification/didit/session", { method: "POST", body: JSON.stringify(body) });
  for (const [code, status] of [["not_configured", 503], ["too_many", 429], ["no_credit", 409], ["unavailable", 409], ["approved", 409]] as const) {
    const h = routes({ ok: false, error: "fixed", code });
    const response = await h.session.POST(post({ applicantType: "individual", language: "tl" }));
    assert.deepEqual([response.status, await response.json()], [status, { ok: false, error: "fixed", code }]);
    assert.equal((h.asked[0][1] as { language: string }).language, "en", "Didit has no Filipino");
  }
  const h = routes({ ok: true });
  await h.session.POST(post({ applicantType: "individual", language: "xx" }));
  assert.equal((h.asked[0][1] as { language?: string }).language, undefined, "a language Didit may refuse never stops the check");
  for (const bad of [{ applicantType: "robot" }, null, []]) assert.equal((await h.session.POST(post(bad))).status, 400);
  assert.equal((await h.session.POST(post({ applicantType: "individual", language: "x".repeat(5_000) }))).status, 413);
  assert.equal(h.asked.length, 1);
});

test("the status route asks Didit, and with saved=1 only Salapi's own row", async () => {
  const h = routes({ ok: true, status: "pending", canContinue: true });
  const get = (query: string) => h.status.GET(new Request(`https://salapi.app/api/verification/didit/status?${query}`));
  assert.deepEqual(await (await get("applicantType=individual")).json(), { ok: true, status: "pending", canContinue: true });
  await get("applicantType=company&saved=1"); await get("type=company&saved=1"); await get("applicantType=company&saved=0");
  assert.deepEqual(plain(h.asked.map(([key, ask]) => [(key as Key).applicantType, ask])),
    [["individual", {}], ["company", { ask: "saved" }], ["company", { ask: "saved" }], ["company", {}]]);
  assert.equal((await get("applicantType=robot")).status, 400);
});

test("a request body is read up to its limit while it streams, even without Content-Length", async () => {
  const { readRequestBodyUpTo } = appRequire()<{ readRequestBodyUpTo(request: Request, limit: number): Promise<Uint8Array | null> }>("@/lib/server/readRequestBodyUpTo");
  const request = (source: UnderlyingDefaultSource<Uint8Array>) =>
    new Request("https://salapi.test/webhook", { method: "POST", body: new ReadableStream<Uint8Array>(source), duplex: "half" } as RequestInit);
  const accepted = await readRequestBodyUpTo(request({ start(controller) {
    controller.enqueue(new Uint8Array([1, 2])); controller.enqueue(new Uint8Array([3, 4])); controller.close();
  } }), 4);
  assert.deepEqual([...accepted!], [1, 2, 3, 4]);
  let cancelled = false;
  assert.equal(await readRequestBodyUpTo(request({ pull(controller) { controller.enqueue(new Uint8Array(5)); }, cancel() { cancelled = true; } }), 4), null);
  assert.equal(cancelled, true);
});
