// How many rows one account may save: each limit counts the caller's own rows, in a window the table's index covers, and
// stops before anything is written. One row under the limit still saves, and a count that cannot be read never stops a person.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as causeBudget from "../lib/cause-budget.ts";
import * as causePartner from "../lib/cause-partner.ts";
import * as clientErrors from "../lib/client-errors.ts";
import * as causeReports from "../lib/cause-reports.ts";
import { readRequestBodyUpTo } from "../lib/server/readRequestBodyUpTo.ts";
import { supabaseOrigin } from "../lib/supabase/env.ts";
import { causeOrganizerText } from "../lib/i18n/cause-organizer.ts";
import { SPONSOR_REFUSAL_COPY } from "../lib/i18n/sponsor-refusals.ts";
import { causeDeploymentsStub } from "./cause-deployments-stub.mts";

const load = createRequire(import.meta.url);
const OWNER = "00000000-0000-4000-8000-000000000001", ROW = "00000000-0000-4000-8000-000000000002";
const WALLET = `G${"A".repeat(55)}`, CONTRACT = `C${"A".repeat(55)}`;
type Call = [string, ...unknown[]];

/** A table whose reads answer `answer`; it keeps every filter, and every write that was let through. */
function database(answer: { count?: number | null; data?: unknown }) {
  const filters: Call[] = [], writes: Call[] = [];
  const query = (written: boolean): unknown => new Proxy({}, { get: (_, name: string) => name === "then"
    ? (resolve: (value: unknown) => void) => resolve(written ? { data: { id: ROW, draft_id: ROW, update_id: ROW }, error: null } : { ...answer, error: null })
    : (...args: unknown[]) => {
      const writing = ["insert", "upsert", "update", "rpc"].includes(name);
      (writing ? writes : filters).push([name, ...args]);
      return query(written || writing);
    } });
  const admin = { from: (table: string) => { filters.push(["from", table]); return query(false); },
    rpc: async (name: string) => { writes.push(["rpc", name]); return { data: { ok: true, reportId: ROW, status: "received" }, error: null }; },
    storage: { from: () => ({ upload: async (path: string) => { writes.push(["upload"]); return { data: { path }, error: null }; } }) } };
  const since = (column: string) => Date.now() - Date.parse(String(filters.find(([name, key]) => (name === "gte" || name === "gt") && key === column)?.[2]));
  return { admin, filters, writes, since, mine: (column: string) => filters.some(([name, key, value]) => name === "eq" && key === column && value === OWNER) };
}

function module(path: string, db: ReturnType<typeof database>, modules: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const target = { exports: {} as Record<string, (...args: never[]) => Promise<{ ok: boolean; error?: string }>> };
  const known: Record<string, unknown> = { "@/lib/supabase/admin": { createSupabaseAdmin: () => db.admin },
    "@/lib/supabase/env": { SUPABASE_URL: "https://fixture.supabase.co", supabaseAdminConfigured: () => true, supabaseConfigured: () => true, supabaseOrigin },
    "@/lib/local-preview": { isLocalPreview: false }, ...modules };
  runInNewContext(code, { module: target, exports: target.exports, URL, Response, TextDecoder, Buffer, FormData, File, process: { env: {} }, ...globals,
    require: (name: string) => name in known ? known[name] : name.startsWith("node:") ? load(name) : {} });
  return target.exports as Record<string, (...args: unknown[]) => Promise<{ ok: boolean; error?: string }>>;
}

test("reviews: 60 an hour for one account, and the next one saves nothing", async () => {
  const review = (db: ReturnType<typeof database>) => module("../lib/server/confirmationIntent.ts", db, {
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId: OWNER, address: WALLET }) },
    "@/lib/confirmation-intent": { CONFIRMATION_INTENT_TTL_SECONDS: 120, confirmationIntentDigest: () => "digest" },
  }).createConfirmationIntent({ action: "username_send", payload: {}, transactionXdr: "AAAA", feeStroops: "100" });
  for (const count of [0, 59, null]) { const db = database({ count }); await review(db); assert.equal(db.writes.length, 1, `${count}`); }
  const full = database({ count: 60 });
  await assert.rejects(review(full), /You've already reviewed many transactions this hour/);
  assert.equal(full.writes.length, 0);
  assert.ok(full.mine("owner_id"));
  assert.ok(Math.abs(full.since("expires_at") - (3_600_000 - 120_000)) < 5_000, "opened within the last hour");
});

test("drafts: 30 new causes a day, while a saved draft always saves again", async () => {
  const drafts = (db: ReturnType<typeof database>) => module("../lib/server/causeV1Drafts.ts", db, {
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId: OWNER, address: WALLET }) },
    "@/lib/server/stellar": { causeCampaignV1Id: () => CONTRACT, causeCampaignV2Id: () => null },
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v1: CONTRACT }), "@/lib/cause-budget": causeBudget, "@/lib/cause-partner": causePartner,
  });
  const under = database({ count: 29 });
  assert.equal((await drafts(under).saveCauseV1Draft(OWNER, null, {})).ok, true);
  const full = database({ count: 30 });
  const refused = await drafts(full).saveCauseV1Draft(OWNER, null, {});
  assert.match(refused.error!, /You've started many new causes today/);
  assert.equal(full.writes.length, 0);
  assert.ok(full.mine("owner_id"));
  assert.ok(Math.abs(full.since("created_at") - 86_400_000) < 5_000, "started, not edited, in the last day");
  const saved = database({ count: 30, data: { status: "draft" } });
  assert.equal((await drafts(saved).saveCauseV1Draft(OWNER, ROW, {})).ok, true);
  assert.equal(saved.writes.length, 1);
  assert.ok(!saved.filters.some(([name, , options]) => name === "select" && options), "an existing draft is never counted");
});

test("bookmarks: the older saved causes stop at 500, and removing one always works", async () => {
  const saved = (db: ReturnType<typeof database>, save: boolean) => module("../lib/server/savedCampaigns.ts", db,
    { "@/lib/server/verifiedAccountOwner": { verifiedAccountOwner: async () => ({ ok: true, userId: OWNER }) } }).setSavedCampaign("7", save, OWNER);
  const under = database({ count: 499 }), full = database({ count: 500 }), remove = database({ count: 500 });
  assert.equal((await saved(under, true)).ok, true); assert.equal(under.writes.length, 1);
  assert.equal((await saved(full, true)).ok, false); assert.equal(full.writes.length, 0); assert.ok(full.mine("user_id"));
  assert.equal((await saved(remove, false)).ok, true);
});

test("reports: 3 in ten minutes and 10 a day for one reporter, refused before any photo is opened", async () => {
  const ago = (...minutes: number[]) => minutes.map(m => ({ created_at: new Date(Date.now() - m * 60_000).toISOString() }));
  const send = async (data: unknown[] | null) => {
    const db = database({ data }); let looked = 0;
    const form = new FormData();
    for (const [key, value] of [["causeId", "v3-7"], ["reason", "Fraud"], ["text", "The photos are of another village."]]) form.append(key, value);
    form.append("evidence", new File([new Uint8Array([0xff, 0xd8, 0xff])], "a.jpg", { type: "image/jpeg" }));
    const result = await module("../lib/server/causeReports.ts", db, { "@/lib/cause-reports": causeReports, "@/lib/server/causeDeployments": { causeDeployment: () => null },
      "@/lib/server/causeCampaignV2": { publicCauseV2ReportTarget: async () => { looked++; return { ok: false }; } } }).submitCauseReport(OWNER, form);
    assert.equal(db.writes.length, 0); assert.ok(db.mine("reporter_id"));
    return { looked, result: result as { ok: boolean; code: string; error: string } };
  };
  for (const data of [[], ago(1, 2, 11), ago(20, 60, 90, 120, 200, 300, 400, 500, 600), null]) assert.equal((await send(data)).looked, 1, "goes on to check the cause");
  const recent = await send(ago(1, 2, 9)), day = await send(ago(20, 60, 90, 120, 200, 300, 400, 500, 600, 700));
  assert.deepEqual([recent.looked, recent.result.code], [0, "rate_limited"]); assert.match(recent.result.error, /in 10 minutes/);
  assert.deepEqual([day.looked, day.result.code], [0, "rate_limited"]); assert.match(day.result.error, /tomorrow/);
});

test("page errors: 200 in ten minutes from everyone, never counting the server's own rows", async () => {
  const post = async (count: number) => {
    const db = database({ count });
    const route = module("../app/api/client-errors/route.ts", db, { "@/lib/client-errors": clientErrors, "@/lib/server/readRequestBodyUpTo": { readRequestBodyUpTo },
      "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) } }, { process: { env: { VERCEL_ENV: "production" } } });
    const answer = await route.POST(new Request("https://salapi.app/api/client-errors", { method: "POST", headers: { origin: "https://salapi.app" },
      body: JSON.stringify({ message: "TypeError: x is not a function" }) })) as unknown as Response;
    assert.equal(answer.status, 204, "the page learns nothing either way");
    return db;
  };
  assert.equal((await post(199)).writes.length, 1);
  const full = await post(200);
  assert.equal(full.writes.length, 0);
  assert.ok(full.filters.some(call => JSON.stringify(call) === JSON.stringify(["not", "message", "like", "[server] %"])));
  assert.ok(Math.abs(full.since("created_at") - 600_000) < 5_000);
});

test("the digest counts page errors and money failures together, and names the money ones apart", async () => {
  const page = { message: "TypeError: x is not a function", user_id: null, user_agent: "Safari" }, money = { message: "[server] refund.confirm: fetch failed", user_id: null, user_agent: null };
  const answers = { not: [page, page, page, { ...page, user_agent: "Chrome" }], like: [money, money] };
  let stats: { errors: unknown } | undefined;
  const table = (name: string) => {
    let rows: unknown[] | null = null;
    const query: unknown = new Proxy({}, { get: (_, method: string) => method === "then"
      ? (resolve: (value: unknown) => void) => resolve(name === "app_error_logs" && rows ? { data: rows, error: null } : { data: name === "monitoring_digests" ? [] : null, error: name === "monitoring_digests" ? null : { code: "unread" } })
      : (...args: unknown[]) => {
        if (name === "app_error_logs" && (method === "not" || method === "like")) { assert.equal(args.at(-1), "[server] %"); rows = answers[method]; }
        return query;
      } });
    return query;
  };
  await module("../lib/server/dailyDigest.ts", database({}), { "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: table }) },
    "@/lib/server/landingStats": { readLandingStats: async () => null }, "@/lib/server/usdcGrants": { readUsdcGrantHealth: async () => null },
    "@/lib/server/adminFeedback": { countOpenFeedback: async () => null }, "@/lib/server/adminIdentity": { countVerifications: async () => null }, "@/lib/server/adminRamp": { rampAttention: async () => null }, "@/lib/server/adminGasFee": { loadGasFeeData: async () => null }, "@/lib/server/adminCauses": { heldNearRefunds: async () => null },
    "@/lib/server/adminDirectory": { loadAdminDirectory: async () => null }, "@/lib/server/telegram": { sendTelegram: async () => ({ ok: true, configured: true }) },
    "@/lib/ops-messages": { formatDigest: (given: typeof stats) => { stats = given; return ""; } } }).runDailyDigest();
  assert.deepEqual(JSON.parse(JSON.stringify(stats!.errors)), { total: 6, identities: 3, top: page.message, topCount: 4, money: { total: 2, top: money.message, topCount: 2 } });
});

test("Create keeps the reason on the screen when no draft could be opened, and asks to sign in only when signed out", () => {
  const save = readFileSync(new URL("../components/screens/PrototypeCreateCauseScreen.tsx", import.meta.url), "utf8").split("async function saveProgress() {")[1];
  assert.match(save, /^[^}]*if \(!ownerId\) \{ setLiveError\([^}]*return false; \}[^{}]*if \(!draftId\) return false;/);
});

test("the closed Circles catalog takes no more sign-ups outside the preview", () => {
  const actions = readFileSync(new URL("../app/actions.ts", import.meta.url), "utf8");
  const join = actions.slice(actions.indexOf("export async function joinCirclesWaitlist("));
  assert.match(join, /^[^]*?if \(!isLocalPreview\) return \{ ok: false as const,[^\n]+\n\s+const \{ saveCirclesLaunchSubscription \}/);
});

test("the update, draft and review refusals have their Tagalog, Indonesian and Vietnamese words", () => {
  for (const text of ["You've posted many updates today. Try again tomorrow.", "You've started many new causes today. Continue a saved draft, or try again tomorrow.",
    "You've already reviewed many transactions this hour. Nothing was sent. Try again later."])
    for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(causeOrganizerText(locale, text), text, `${locale}: ${text}`);
  const code = readFileSync(new URL("../lib/server/confirmationIntent.ts", import.meta.url), "utf8");
  assert.ok(Object.keys(SPONSOR_REFUSAL_COPY).some(key => code.includes(JSON.stringify(key))), "the review limit is worded as the dictionaries know it");
});
