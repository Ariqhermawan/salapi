// Perf round 3: each slow server call makes fewer round trips. One getUser per request (never shared between requests
// or sessions), the vault feed as a GET beside the pool, the vault's deployment check kept for reads only, the inbox
// reading its own donations instead of waiting for Activity, and photo URLs reused per owner-verified path.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import { FIRST_WITHDRAWAL_NOTE } from "../lib/cause-v5-withdrawal.ts";
import { causeNoticeEntryId, causeNoticeRow, type CauseNotice } from "../lib/inbox.ts";
import * as photo from "../lib/account-photo.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const load = <T,>(path: string, stubs: Record<string, unknown>) => appRequire({ stubs, globals: { process: { env: {} } } })<T>(path);
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const ownerA = "11111111-1111-4111-8111-111111111111", ownerB = "22222222-2222-4222-8222-222222222222";

/** lib/supabase/server.ts with a fake request: `cookies()` answers the current request's store, as Next does. */
function supabaseServer() {
  const reads: { cookies: string; jwt?: string }[] = [];
  let request: { getAll(): { name: string; value: string }[]; set(): void } | null = null;
  const answers = new Map<string, { data: { user: { id: string } | null }; error: unknown }>();
  const mod = load<{ createSupabaseServer(): Promise<{ auth: { getUser(jwt?: string): Promise<{ data: { user: { id: string } | null }; error: unknown }> } }> }>(
    "../lib/supabase/server.ts", {
      "next/headers": { cookies: async () => request },
      "@/lib/supabase/env": { SUPABASE_URL: "https://project.supabase.invalid", SUPABASE_ANON: "anon" },
      "@supabase/ssr": { createServerClient(_url: string, _key: string, options: { cookies: { getAll(): { name: string; value: string }[] } }) {
        return { auth: { async getUser(jwt?: string) {
          const cookies = options.cookies.getAll().map(cookie => `${cookie.name}=${cookie.value}`).join(";");
          reads.push({ cookies, ...(jwt ? { jwt } : {}) });
          await flush();
          return answers.get(cookies) ?? { data: { user: null }, error: { name: "AuthSessionMissingError" } };
        } } };
      } },
    });
  const newRequest = (session: string, extra: { name: string; value: string }[] = []) => {
    const jar = [{ name: "sb-project-auth-token", value: session }, ...extra];
    request = { getAll: () => jar.map(cookie => ({ ...cookie })), set() {} };
    return { jar, store: request };
  };
  return { mod, reads, answers, newRequest, useRequest(store: typeof request) { request = store; } };
}

test("one request calls Supabase getUser ONCE, however many helpers ask, and shares one client", async () => {
  const h = supabaseServer();
  h.answers.set("sb-project-auth-token=session-a;theme=light", { data: { user: { id: ownerA } }, error: null });
  h.newRequest("session-a", [{ name: "theme", value: "light" }]);
  // You's helpers (handle, wallet, three cause histories, saved causes) all ask at once, then one asks again later.
  const clients = await Promise.all(Array.from({ length: 7 }, () => h.mod.createSupabaseServer()));
  assert.ok(clients.every(client => client === clients[0]), "one client per request");
  const users = await Promise.all(clients.map(client => client.auth.getUser()));
  assert.deepEqual(users.map(user => user.data.user?.id), Array(7).fill(ownerA));
  assert.equal((await (await h.mod.createSupabaseServer()).auth.getUser()).data.user?.id, ownerA);
  assert.equal(h.reads.length, 1, "seven helpers plus a later one: one Auth round trip");
});

test("getUser is never shared between requests, sessions or users, and a failed read is never kept", async () => {
  const h = supabaseServer();
  h.answers.set("sb-project-auth-token=session-a", { data: { user: { id: ownerA } }, error: null });
  h.answers.set("sb-project-auth-token=session-b", { data: { user: { id: ownerB } }, error: null });
  const first = h.newRequest("session-a");
  const a = await h.mod.createSupabaseServer();
  assert.equal((await a.auth.getUser()).data.user?.id, ownerA);
  // Another request (another cookie store), for another user: its own client and its own Auth read.
  h.newRequest("session-b");
  const b = await h.mod.createSupabaseServer();
  assert.notEqual(a, b);
  assert.equal((await b.auth.getUser()).data.user?.id, ownerB);
  // The same user's next request reads Auth again: nothing outlives a request.
  h.newRequest("session-a");
  assert.equal((await (await h.mod.createSupabaseServer()).auth.getUser()).data.user?.id, ownerA);
  assert.equal(h.reads.length, 3);
  // Within one request, a session that changes (sign-in, sign-out, refresh) is read again.
  h.useRequest(first.store);
  first.jar[0].value = "session-b";
  assert.equal((await a.auth.getUser()).data.user?.id, ownerB);
  assert.equal(h.reads.length, 4);
  // An errored read (an unknown session) is not shared: the next caller asks Auth again.
  first.jar[0].value = "unknown";
  assert.ok((await a.auth.getUser()).error);
  assert.ok((await a.auth.getUser()).error);
  assert.equal(h.reads.length, 6);
  // An explicit token is always its own read.
  await a.auth.getUser("explicit-jwt"); await a.auth.getUser("explicit-jwt");
  assert.equal(h.reads.filter(read => read.jwt).length, 2);
});

test("the Supabase server client keys its request scope on the request's cookie store, never a module-wide value", () => {
  const server = source("../lib/supabase/server.ts");
  assert.match(server, /const requestClients = new WeakMap<object, ServerClient>\(\);/);
  assert.match(server, /const existing = requestClients\.get\(cookieStore\);/);
  assert.match(server, /if \(last && last\.key === key\) return last\.read;/);
  assert.match(server, /entry\.read\.then\(\(result: UserRead\) => \{ if \(result\.error\) forget\(\); \}, forget\);/);
});

test("the vault's deployment check is kept for its reads (one version + config read), never for its writes", async () => {
  const reads: string[] = [];
  const signers = ["GAAA", "GBBB", "GCCC"].map(prefix => prefix + "A".repeat(52));
  const strKey = { isValidEd25519PublicKey: (value: string) => signers.includes(value) };
  const pool = load<{ disasterV4DeploymentRead(vault: unknown): Promise<{ id: string }>; disasterV4Deployment(vault: unknown): Promise<{ id: string }> }>(
    "../lib/server/disasterV4Pool.ts", {
      "@stellar/stellar-sdk": { StrKey: strKey },
      "@/lib/server/stellar": { async readContract(id: string, method: string) {
        reads.push(`${id}:${method}`);
        return method === "version" ? 4 : { signers, token: "SAC", cap_bps: 2000, timelock_ledgers: 20 };
      } },
    });
  const vault = { key: "legacy-v4", contractId: "CVAULT", tokenSac: "SAC", asset: "XLM", causeKey: "v2" };
  await Promise.all([pool.disasterV4DeploymentRead(vault), pool.disasterV4DeploymentRead(vault)]);
  await pool.disasterV4DeploymentRead(vault);
  assert.deepEqual(reads.sort(), ["CVAULT:config", "CVAULT:version"], "pool, feed and partner reads share one check");
  await pool.disasterV4Deployment(vault); await pool.disasterV4Deployment(vault);
  assert.equal(reads.length, 6, "the write path reads the chain every time");
  // Another pinned vault is its own entry.
  await pool.disasterV4DeploymentRead({ ...vault, key: "usdc-v4", contractId: "CUSDC" });
  assert.equal(reads.filter(read => read.startsWith("CUSDC")).length, 2);
  const actions = source("../app/disaster-v4-actions.ts");
  for (const read of ["disasterV4State", "disasterV4Proposals", "disasterV4PartnerAssignment"])
    assert.match(actions, new RegExp(`export async function ${read}\\([\\s\\S]*?await readDeployment\\(vaultKey\\)`), read);
  for (const write of ["disasterV4Contribute", "disasterV4ContributionReceipt", "disasterV4ProposeAssignment", "disasterV4ProposeRelease",
    "disasterV4Control", "disasterV4Approve", "disasterV4Execute", "disasterV4AcceptPartner"]) {
    const start = actions.indexOf(`export async function ${write}(`);
    assert.ok(start >= 0, write);
    const next = actions.indexOf("export async function", start + 10);
    assert.doesNotMatch(actions.slice(start, next < 0 ? undefined : next), /readDeployment\(/, `${write} keeps the fresh check`);
  }
});

test("the vault feed is a public GET: one vault key, the edge keeps only a good answer", async () => {
  const asked: unknown[] = [], sinces: unknown[] = [];
  let answer: Record<string, unknown> = { ok: true, events: [], counts: { contributions: 0, payouts: 0 }, complete: true, windowDays: 7 };
  const route = load<{ GET(request: Request): Promise<Response> }>("../app/api/public/disaster-vault/events/route.ts", {
    "@/lib/server/disasterV4Events": { async readDisasterV4Events(key: unknown, since: unknown) { asked.push(key); sinces.push(since); return answer; } },
    "@/lib/server/vaultShown": { vaultShown: async () => true },
  });
  for (const query of ["", "?vault=", "?vault=CVAULT", "?vault=legacy-v4&vault=usdc-v4", "?vault=legacy-v4&viewer=me",
    "?vault=legacy-v4&at=soon", "?vault=legacy-v4&at=12345678901234", "?vault=legacy-v4&at=1&at=2"])
    assert.equal((await route.GET(new Request(`https://salapi.invalid/api/public/disaster-vault/events${query}`))).status, 400, query);
  assert.deepEqual(asked, []);
  const ok = await route.GET(new Request("https://salapi.invalid/api/public/disaster-vault/events?vault=legacy-v4"));
  assert.equal(ok.status, 200); assert.deepEqual(asked, ["legacy-v4"]);
  // The read after a confirmed gift: its own edge entry (`at=<ms>`), and never a scan from before it (since).
  assert.equal((await route.GET(new Request("https://salapi.invalid/api/public/disaster-vault/events?vault=legacy-v4&at=1765890000000"))).status, 200);
  assert.deepEqual(sinces, [0, 1765890000000]);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.equal(ok.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20");
  answer = { ok: false, error: "The Vault's latest activity could not be loaded. Try again in a moment." };
  const failed = await route.GET(new Request("https://salapi.invalid/api/public/disaster-vault/events?vault=usdc-v4"));
  assert.equal(failed.status, 503); assert.equal(failed.headers.get("Vercel-CDN-Cache-Control"), null);
  // The shared reader names no viewer: no session, no per-user vault choice [C8].
  const reader = source("../lib/server/disasterV4Events.ts");
  assert.doesNotMatch(reader, /userWallet|currentWalletPublicKey|getUser|viewerVaultKey|currentVaultKey|usdcForUser/);
});

type InboxCauses = { owned?: Record<string, unknown[]>; donated?: Record<string, unknown>; contribution?: unknown;
  v5?: () => Promise<{ refunds: { campaignId: string; title: string; payoutUnits: string; openedAt: bigint }[]; complete: boolean }>; wallet?: () => Promise<{ ownerId: string; address: string }>;
  /** Where this account's new causes go, and what Cause v5 has to say to it. */ current?: { key: string; wasm: number; asset: string }; news?: Partial<Record<"own" | "given", unknown>>; identity?: () => Promise<unknown[]> };
function inbox(options: { page?: Promise<unknown> } & InboxCauses = {}) {
  const started: string[] = [];
  const page = options.page ?? Promise.resolve({ ok: true, items: [] });
  const mod = load<{ readInboxLatest(): Promise<{ ownerId: string; at: number } | null>; readInboxCauseNotices(ids?: unknown): Promise<{ ok: boolean; complete: boolean; notices?: unknown[] }> }>("../app/inbox-actions.ts", {
    // The fixtures are already in their parsed shape, here and in the donated ids below.
    "@/lib/cause-campaign-v2": { parseCauseV2OwnedCampaignPage: (page: unknown) => ({ causes: page, nextBefore: null }) },
    "@/lib/server/causeV5Refunds": { openRefunds: options.v5 ?? (async () => ({ refunds: [], complete: true })) },
    "@/lib/server/causeV5Gifts": { givenCauses: async () => ({ causes: [], complete: true }) },
    "@/lib/server/causeV5News": { ownCauseNotices: async () => options.news?.own ?? { notices: [], complete: true }, givenCauseNotices: async () => options.news?.given ?? { notices: [], complete: true } },
    "@/lib/server/diditKyc": { readIdentityNotices: options.identity ?? (async () => []) },
    "@/lib/server/causeCampaignV2": {
      async verifiedCauseDeployment(deployment: { key: string }) { started.push(`deployment:${deployment.key}`); return `C-${deployment.key}`; },
      async readCauseV2Campaign(deployment: { key: string }, id: string) { started.push(`campaign:${id}`);
        return { campaign: await options.donated?.[`${deployment.key}-${id}`] ?? { state: "Funding", stages: [], currentStage: 0, id } }; },
    },
    "@/lib/server/causeDeployments": { causeDeployment: (key: string) => ({ key, contractId: `C-${key}`, wasm: 2, asset: key === "v2" ? "XLM" : "USDC" }),
      currentCauseDeployment: () => options.current ?? { key: "v4", wasm: 2, asset: "USDC" }, pinnedCauseDeployments: () => [{ key: "v1", wasm: 1, asset: "XLM" },
        { key: "v2", wasm: 2, asset: "XLM" }, { key: "v3", wasm: 2, asset: "USDC" }, { key: "v4", wasm: 2, asset: "USDC" }, { key: "v5", wasm: 5, asset: "USDC" }] },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: options.wallet ?? (async () => ({ ownerId: ownerA, address: "GWALLET" })) },
    "@/lib/server/stellar": { async readContract(id: string, method: string) { started.push(`read:${method}`);
      return method === "campaigns" ? options.owned?.[id] ?? [] : method === "contribution" ? options.contribution ?? null : null; }, sc: { u64: (v: unknown) => v, u32: (v: unknown) => v, addr: (v: unknown) => v } },
    "@/lib/server/walletActivity": { readWalletActivityPage(address: string, cursor: unknown, opts: unknown) {
      started.push(`page:${address}:${String(cursor)}:${JSON.stringify(opts)}`); return page;
    } },
    "@/lib/inbox": { donatedCauseV2Ids: (items: { id: string }[]) => items.map(item => item.id) },
  });
  return { mod, started };
}

test("the Home bell's read answers the newest payment or identity result, with no chain read of causes", async () => {
  const page = Promise.resolve({ ok: true, items: [{ createdAt: "2026-12-24T08:00:00Z" }, { createdAt: "2026-12-23T08:00:00Z" }] });
  const result = { kind: "identity", id: "k", at: "2026-12-25T01:00:00Z" };
  const h = inbox({ page, identity: async () => [result] });
  assert.deepEqual({ ...await h.mod.readInboxLatest() }, { ownerId: ownerA, at: Date.parse(result.at) });
  assert.deepEqual(h.started, ["page:GWALLET:null:{\"fees\":false}"]);
  // One of the two that cannot be read does not hide the other; nothing at all, and nobody signed in, say nothing.
  assert.equal((await inbox({ page, identity: async () => { throw new Error("no answer"); } }).mod.readInboxLatest())?.at, Date.parse("2026-12-24T08:00:00Z"));
  assert.equal(await inbox().mod.readInboxLatest(), null);
  assert.equal(await inbox({ wallet: async () => { throw new Error("guest"); } }).mod.readInboxLatest(), null);
});

test("the inbox reads the account's donations itself, without fee receipts, beside its own-causes read", async () => {
  const page = deferred<unknown>();
  const h = inbox({ page: page.promise });
  const result = h.mod.readInboxCauseNotices();
  await flush();
  assert.ok(h.started.includes("page:GWALLET:null:{\"fees\":false}"), "one Horizon page, no fee-bump reads");
  assert.ok(h.started.includes("deployment:v4") && h.started.includes("deployment:v3"), "the own-causes reads start before the donations are known");
  assert.ok(!h.started.includes("deployment:v2"), "an XLM archive is not read for this account's own causes");
  assert.ok(!h.started.includes("deployment:v5"), "Cause v5's own causes are not read here: its records are not Cause v2's");
  page.resolve({ ok: true, items: [{ id: "v2-5" }, { id: "v3-7" }] });
  assert.equal((await result).ok, true);
  assert.ok(h.started.includes("campaign:5") && h.started.includes("campaign:7"), "each donated cause is checked on chain");
  // An older page that still sends its ids is answered from them, with no page read.
  const legacy = inbox();
  await legacy.mod.readInboxCauseNotices(["v2-9"]);
  assert.ok(!legacy.started.some(step => step.startsWith("page:")));
  assert.ok(legacy.started.includes("campaign:9"));
});

test("the inbox tells an organizer when proof is due and a donor when their gift can come back", async () => {
  const DAY = 86_400, closed = 1_790_000_000;
  const cause = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Cause ${id}`, state: "AwaitingProof", escrow: "300", currentStage: 0, unlisted: false,
    createdAt: String(closed - 30 * DAY), fundingClosedAt: String(closed), lastReleaseAt: null, reviewDeadline: "0", config: { fundingDeadline: String(closed + DAY), recurring: false },
    stages: [{ proofHash: null, reviewDeadline: "0", approvedAt: null, dueDate: "0" }], ...extra });
  const h = inbox({ owned: { "C-v3": [cause("6")], "C-v4": [cause("1", { state: "Released", escrow: "0" })] },
    donated: { "v3-7": cause("7", { state: "Refundable", currentStage: 1, lastReleaseAt: String(closed + 5 * DAY),
      stages: [{ proofHash: "a", dueDate: "0" }, { proofHash: null, dueDate: String(closed + 9 * DAY), reviewDeadline: "0", approvedAt: null }] }), "v2-5": cause("5", { state: "Refundable" }) },
    contribution: { refunded: false, gross_stages: [4_000_000n, 6_000_000n] } });
  const result = await h.mod.readInboxCauseNotices(["v3-7", "v2-5"]);
  const notices = JSON.parse(JSON.stringify(result.notices)) as Exclude<CauseNotice, { kind: "identity" }>[];
  assert.deepEqual(notices.map(({ kind, deployment, campaignId }) => `${kind} ${deployment}-${campaignId}`), ["proof v3-6", "live v4-1", "refund v3-7", "refund v2-5"]);
  const [proof, , refund, xlm] = notices;
  assert.equal(proof.kind === "proof" && proof.due, String(closed + 7 * DAY)); assert.equal(Date.parse(proof.at) / 1000, closed);
  // Stage 1 was already paid: only the unpaid stage comes back. No proof for stage 2, so refunds opened 7 days after its date.
  assert.equal(refund.kind === "refund" && refund.amountUnits, "6000000"); assert.equal(Date.parse(refund.at) / 1000, closed + 16 * DAY);
  assert.equal(xlm.kind === "refund" && xlm.amountUnits, null, "an XLM gift is never written as dollars");
  assert.deepEqual([causeNoticeRow(proof, "en").href, causeNoticeRow(refund, "en").href], ["/manage/v3-6/proof", "/manage/v3-7/refund"]);
  assert.match(causeNoticeRow(refund, "en").title, /^Refund open: you can take back \$0\.60$/);
  for (const locale of ["tl", "id", "vi"]) for (const notice of [proof, refund, xlm]) assert.notEqual(causeNoticeRow(notice, locale).title, causeNoticeRow(notice, "en").title, locale);
  // A gift already taken back, or fully paid out, yields nothing.
  const none = inbox({ donated: { "v3-7": cause("7", { state: "Refundable" }) }, contribution: { refunded: true, gross_stages: [1n] } });
  assert.deepEqual([...(await none.mod.readInboxCauseNotices(["v3-7"])).notices!], []);
});

test("the result of an identity check is a notice of its own, and one that could not be read is never no result", async () => {
  const at = "2026-12-24T10:00:00.000Z", result = { kind: "identity", result: "approved", type: "individual", at } as const;
  const told = await inbox({ identity: async () => [result] }).mod.readInboxCauseNotices();
  assert.deepEqual([JSON.parse(JSON.stringify(told.notices)), told.complete], [[result], true]);
  // A second check of the other type, or another result of the same one, is another entry.
  const ids = [result, { ...result, type: "company" as const }, { ...result, result: "retry" as const }, { ...result, at: "2026-12-25T10:00:00.000Z" }].map(causeNoticeEntryId);
  assert.equal(new Set(ids).size, 4);
  const unread = await inbox({ identity: async () => { throw new Error("database down"); } }).mod.readInboxCauseNotices();
  assert.deepEqual([unread.ok, unread.complete, unread.notices?.length], [true, false, 0]);
});

test("a Cause v5 refund that is open is a notice, and one that could not be read is never no refund", async () => {
  const refund = { campaignId: "1", title: "Books", payoutUnits: "392000000", openedAt: 1_795_184_000n };
  const result = await inbox({ v5: async () => ({ refunds: [refund], complete: true }) }).mod.readInboxCauseNotices();
  const [notice, ...more] = JSON.parse(JSON.stringify(result.notices)) as CauseNotice[];
  assert.deepEqual([notice, more, result.complete], [{ kind: "refund", deployment: "v5", campaignId: "1", title: "Books", at: "2026-11-20T14:13:20.000Z", amountUnits: "392000000" }, [], true]);
  // It opens the page with the refund card, not Cause v2's form; the words and the row id are the inbox's own.
  assert.equal(causeNoticeRow(notice, "en").href, "/cause/v5-1"); assert.equal(causeNoticeEntryId(notice), "cause:refund:v5-1:0");
  assert.match(causeNoticeRow(notice, "en").title, /^Refund open: you can take back \$39\.20$/);
  assert.equal(new Set(["en", "id", "tl", "vi"].map(locale => causeNoticeRow(notice, locale).title)).size, 4);
  assert.equal((await inbox({ v5: async () => ({ refunds: [refund], complete: false }) }).mod.readInboxCauseNotices()).complete, false);
  // The same for each read of the earlier causes: the page of gifts, a cause given to, the own causes, a broken record. The
  // notices that were read stay.
  for (const [label, options, ids] of [["gifts", { page: Promise.resolve({ ok: false }) }, undefined], ["given", { donated: { "v3-7": Promise.reject(new Error("RPC down")) } }, ["v3-7"]],
    ["own", { owned: { "C-v4": Promise.reject(new Error("RPC down")) as never } }, []], ["record", { owned: { "C-v4": [null] } }, []]] as [string, Parameters<typeof inbox>[0], string[] | undefined][]) {
    const part = await inbox({ v5: async () => ({ refunds: [refund], complete: true }), ...options }).mod.readInboxCauseNotices(ids);
    assert.deepEqual([part.ok, part.complete, part.notices?.length], [true, false, 1], label);
  }
  // No session or no wallet is an answer; a wallet that could not be read is not.
  const refused = (code: string) => inbox({ wallet: async () => { throw Object.assign(new Error(code), { code }); } }).mod.readInboxCauseNotices();
  assert.deepEqual(JSON.parse(JSON.stringify([await refused("guest"), await refused("no_wallet"), await refused("unavailable")])),
    [{ ok: false, guest: true, complete: true }, { ok: false, guest: false, complete: true }, { ok: false, guest: false, complete: false }]);
  // The screen then says so and offers the read again, instead of "No notifications yet"; an incomplete answer is not kept.
  const screen = source("../components/screens/NotificationsScreen.tsx");
  assert.match(screen, /const unavailable = causesUnread \|\| statuses\.includes\("unavailable"\)/);
  assert.match(screen, /if \(result\.complete\) writeCached\(/);
  assert.match(screen, /const refresh = \(\) => \{[^}]*noticesRead\.current = null; setCausesTry\(/);
});

test("once new causes are Cause v5, the earlier ones still say they are live, beside Cause v5's own news", async () => {
  const cause = (id: string) => ({ id, title: `Cause ${id}`, state: "Funding", escrow: "0", currentStage: 0, unlisted: false, createdAt: "1790000000", fundingClosedAt: null, lastReleaseAt: null,
    reviewDeadline: "0", config: { fundingDeadline: "1990000000", recurring: false }, stages: [{ proofHash: null, reviewDeadline: "0", approvedAt: null, dueDate: "0" }] });
  const live = { kind: "live", deployment: "v5", campaignId: "8", title: "Books", at: "2026-12-20T00:00:00.000Z" }, taken = { ...live, kind: "proved", campaignId: "7", index: 0 };
  const current = { key: "v5", wasm: 5, asset: "USDC" }, owned = { "C-v3": [cause("6")], "C-v4": [cause("1")] };
  const read = async (options: Parameters<typeof inbox>[0]) => { const { notices, complete } = await inbox(options).mod.readInboxCauseNotices();
    return { complete, ids: (JSON.parse(JSON.stringify(notices)) as CauseNotice[]).map(causeNoticeEntryId) }; };
  assert.deepEqual(await read({ current, owned, news: { own: { notices: [live], complete: true }, given: { notices: [taken], complete: true } } }),
    { complete: true, ids: ["cause:live:v4-1:0", "cause:live:v5-8:0", "cause:proved:v5-7:0"] });
  // Whichever half could not be read, the inbox says so instead of an all-clear.
  for (const half of ["own", "given"] as const) assert.equal((await read({ current, owned, news: { [half]: { notices: [], complete: false } } })).complete, false, half);
});

test("Cause v5's notices in every language: what left the cause and why, the photos, and the organizer's turn, never where to", () => {
  const about = { deployment: "v5", campaignId: "7", title: "Books", at: "2026-12-20T00:00:00.000Z" } as const;
  const out = { kind: "withdrawal", ...about, index: 1, amountUnits: "150000000", note: "Books, first batch", underway: false } as const;
  const notices = [out, { ...out, underway: true }, { ...out, returned: true }, { kind: "proved", ...about, index: 0 }, { kind: "proof", ...about, stage: 1, due: null }] satisfies CauseNotice[];
  assert.deepEqual(notices.map(notice => causeNoticeRow(notice, "en")), [
    { title: "$15.00 withdrawn from Books", subtitle: "Books, first batch", href: "/cause/v5-7?tab=proof", kind: "live" },
    { title: "$15.00 on its way to the organizer of Books", subtitle: "Books, first batch", href: "/cause/v5-7?tab=proof", kind: "live" },
    { title: "$15.00 goes back to the donors of Books", subtitle: "Salapi stopped it before it reached the organizer", href: "/cause/v5-7", kind: "refund" },
    { title: "New photos of what Books bought", subtitle: "You gave to this cause", href: "/cause/v5-7?tab=proof", kind: "proof" },
    { title: "Post photos of what the money bought", subtitle: "Books", href: "/manage/v5-7", kind: "proof" },
  ]);
  for (const notice of notices) assert.equal(new Set(["en", "id", "tl", "vi"].map(locale => causeNoticeRow(notice, locale).title)).size, 4, notice.kind);
  assert.equal(new Set(notices.map(causeNoticeEntryId)).size, 3, "a withdrawal keeps its row while it goes from on its way to withdrawn");
  // The note Salapi writes for the first small withdrawal is read in the viewer's language; an organizer's own is as written.
  const first = (locale: string) => causeNoticeRow({ ...out, note: FIRST_WITHDRAWAL_NOTE }, locale).subtitle;
  assert.equal(first("en"), FIRST_WITHDRAWAL_NOTE); assert.equal(new Set(["en", "id", "tl", "vi"].map(first)).size, 4);
  assert.equal(causeNoticeRow(out, "id").subtitle, "Books, first batch");
});

test("Notifications asks for cause notices at once, not after /api/account/activity", () => {
  const screen = source("../components/screens/NotificationsScreen.tsx");
  assert.match(screen, /void readInboxCauseNotices\(\)\.then\(/);
  assert.doesNotMatch(screen, /donatedCauseV2Ids\(walletActivity/);
  assert.match(screen, /if \(started && \(activityOwner === null \|\| started\.owner === null \|\| started\.owner === activityOwner\)\) return;/);
  const action = source("../app/inbox-actions.ts");
  assert.match(action, /readContract\(contractId, "contribution"[\s\S]*readContract\(contractId, "rating"[\s\S]*\]\);/, "contribution and rating read together");
});

function photoHarness() {
  let current: { id: string; email: string; identities: unknown[]; user_metadata: Record<string, unknown> } = { id: ownerA, email: "a@example.invalid", identities: [], user_metadata: {} };
  const signed: string[] = [];
  const bucket = { async createSignedUrl(path: string) { signed.push(path); return { data: { signedUrl: `https://storage.invalid/${path}?token=${signed.length}` }, error: null }; } };
  const mod = load<{ readAccountPhoto(): Promise<{ ok: boolean; profile?: { photoUrl: string | null; ownerId: string } }> }>("../lib/server/accountPhoto.ts", {
    "@supabase/supabase-js": { isAuthSessionMissingError: () => false },
    "@/lib/supabase/env": { supabaseConfigured: () => true },
    "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: current }, error: null }) } }) },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ storage: { from: () => bucket } }) },
  });
  return { mod, signed, as(id: string, path: string | null) {
    current = { id, email: "x@example.invalid", identities: [], user_metadata: path ? { [photo.ACCOUNT_AVATAR_METADATA_KEY]: path } : {} };
  } };
}

test("the photo read loads no image library and reuses a signed URL per owner-verified path, never across owners", async () => {
  const accountPhoto = source("../lib/server/accountPhoto.ts");
  assert.doesNotMatch(accountPhoto, /^import .*accountPhotoImage/m, "sharp loads only when a photo is uploaded");
  assert.match(accountPhoto, /await import\("@\/lib\/server\/accountPhotoImage"\)/);
  const h = photoHarness();
  const pathA = `${ownerA}/00000000-0000-4000-8000-000000000010.jpg`, pathB = `${ownerB}/00000000-0000-4000-8000-000000000010.jpg`;
  h.as(ownerA, pathA);
  const first = await h.mod.readAccountPhoto(), again = await h.mod.readAccountPhoto();
  assert.equal(first.profile?.photoUrl, again.profile?.photoUrl, "a stable URL the browser can reuse");
  assert.deepEqual(h.signed, [pathA]);
  // Owner B's read signs B's own path; it never receives A's URL.
  h.as(ownerB, pathB);
  const other = await h.mod.readAccountPhoto();
  assert.equal(other.profile?.ownerId, ownerB);
  assert.notEqual(other.profile?.photoUrl, first.profile?.photoUrl);
  assert.deepEqual(h.signed, [pathA, pathB]);
  // A path that is not B's own is never followed, kept URL or not.
  h.as(ownerB, pathA);
  const foreign = await h.mod.readAccountPhoto();
  assert.notEqual(foreign.profile?.photoUrl, first.profile?.photoUrl);
  assert.deepEqual(h.signed, [pathA, pathB]);
});

test("Vercel runs the functions in Singapore, beside Supabase (ap-southeast-1)", () => {
  const config = JSON.parse(source("../vercel.json")) as { regions?: string[] };
  assert.deepEqual(config.regions, ["sin1"]);
});
