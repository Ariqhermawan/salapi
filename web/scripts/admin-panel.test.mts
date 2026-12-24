import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { appRequire } from "./app-require.ts";
import { isAuthSessionMissingError, AuthSessionMissingError } from "@supabase/supabase-js";
import { StrKey } from "@stellar/stellar-sdk";
import { accountSegment, activationFunnel, activity, dailySignups, filterUsers, markTeam, monthlySignups, onlyReal, parseAdminIds, parseAdminQuery, sentTransactionCount, storedRows, wibMonth, type AdminAccountRow, type AdminAuthUser, type AdminQuery, type SnapshotState } from "../lib/admin-users.ts";
import { renderCauseReportsInbox, type AdminCauseReport } from "../lib/admin-cause-reports-view.ts";
import { REPORT_HOLD_SECONDS } from "../lib/cause-v2-manage.ts";
import { ADMIN_FILTER_SCRIPT, adminHref, renderAdminDocument, renderAdminGate, renderAdminPanel } from "../lib/admin-view.ts";
import { renderAdminUserDetail, renderAdminUserMissing } from "../lib/admin-detail-view.ts";
import { USDC_TESTNET_ISSUER, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { escapeHtml, html } from "../lib/admin-html.ts";
import { adminHostRoute, hostHeaderName } from "../lib/admin-host.ts";
import { adminUsersXlsx, crc32, excelMonth, excelWib, xlsxFilename } from "../lib/admin-xlsx.ts";
import { inflateRawSync } from "node:zlib";
import { devicesByUser, normalizeUserAgent, parseUserAgent, summarizeDevices, type UserDevice } from "../lib/admin-devices.ts";
import { adminReceiptsFilter, adminReceiptsUrl, parseReceiptSearch, renderReceiptDetail, renderReceiptsPanel, sevenDecimals, type AdminReceiptRow } from "../lib/admin-receipts-view.ts";
import { renderRampPanel, type AdminRampRow } from "../lib/admin-ramp.ts";
import { GAS_FEE_WINDOW_DAYS, adminGasFeeUrl, gasFeeWindowStart, gasXlm, renderGasFeePanel, runwayDays, summarizeGasFees, type GasFeeData, type GasFeeTx } from "../lib/admin-gas-fee.ts";

const adminId = "00000000-0000-4000-8000-0000000000aa";
const otherId = "00000000-0000-4000-8000-0000000000bb";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const user = (over: Partial<AdminAuthUser> = {}): AdminAuthUser => ({ id: otherId, email: "person@gmail.com", created_at: "2026-11-02T03:00:00Z", app_metadata: { provider: "google" }, user_metadata: {}, ...over });
const real = (users: AdminAuthUser[]) => onlyReal(users, accountSegment);

test("segments keep simulation, load test and QA accounts out of real users", () => {
  assert.equal(accountSegment(user()), "real");
  assert.equal(accountSegment(user({ app_metadata: { synthetic: true } })), "simulation");
  assert.equal(accountSegment(user({ email: "x@salapi.app", app_metadata: { provider: "email" }, user_metadata: { is_load_test_user: true } })), "load_test");
  // Anybody can write their own user_metadata. The load test signed in by email, so the flag says nothing about a Google account.
  assert.equal(accountSegment(user({ user_metadata: { is_load_test_user: true } })), "real");
  assert.equal(accountSegment(user({ email: "qa@salapi.invalid" })), "qa");
  assert.equal(accountSegment(user({ email: "qa@salapi.TEST" })), "qa");
  // Only exact boolean flags count; editable metadata can never promote an account to "real".
  assert.equal(accountSegment(user({ app_metadata: { synthetic: "true" } })), "real");
  assert.equal(accountSegment(user({ email: "a@gmail.com.invalid", user_metadata: { is_load_test_user: false } })), "qa");
});

test("admin IDs accept only UUIDs and fail closed when unset", () => {
  assert.equal(parseAdminIds(undefined).size, 0);
  assert.equal(parseAdminIds("").size, 0);
  assert.deepEqual([...parseAdminIds(` ${adminId.toUpperCase()}, not-a-uuid ,person@gmail.com\n${otherId}`)], [adminId, otherId]);
});

test("monthly signups use WIB calendar months, zero-fill gaps and roll over years", () => {
  assert.equal(wibMonth("2026-10-31T16:59:59Z"), "2026-10");
  assert.equal(wibMonth("2026-10-31T17:00:00Z"), "2026-11");
  const months = monthlySignups(real([
    user({ created_at: "2025-11-30T18:00:00Z" }),
    user({ created_at: "2026-01-05T00:00:00Z", app_metadata: { synthetic: true } }),
    user({ created_at: "2026-01-06T00:00:00Z" }),
    user({ created_at: "not a date" }),
  ]), new Date("2026-02-10T00:00:00Z"));
  assert.deepEqual(months, [{ month: "2025-12", count: 1 }, { month: "2026-01", count: 1 }, { month: "2026-02", count: 0 }]);
  assert.deepEqual(monthlySignups([], new Date()), []);
  assert.deepEqual(monthlySignups(real([user({ created_at: "2026-02-01T00:00:00Z" })]), new Date("2026-02-10T00:00:00Z")), [{ month: "2026-02", count: 1 }]);
  // A clock-skewed future signup is still counted, not dropped from the chart.
  assert.deepEqual(monthlySignups(real([user({ created_at: "2026-04-01T00:00:00Z" })]), new Date("2026-02-10T00:00:00Z")).map(m => [m.month, m.count]), [["2026-04", 1]]);
});

test("sent transactions come from the low 32 bits of the account sequence", () => {
  assert.equal(sentTransactionCount(((123456n << 32n) + 7n).toString()), 7);
  assert.equal(sentTransactionCount((987654n << 32n).toString()), 0);
  for (const bad of [null, 12, "", "-1", "1e9", "12a", "1".repeat(21)]) assert.equal(sentTransactionCount(bad), null);
});

test("query parsing clamps unknown segments and pages; filtering searches email and ID newest first", () => {
  // The directory opens on real users; unknown segments fall back to that view.
  assert.deepEqual(parseAdminQuery(new URLSearchParams("")), { segment: "real", q: "", page: 1, month: "", sort: "daftar", from: "", to: "" });
  assert.deepEqual(parseAdminQuery(new URLSearchParams("segment=evil&page=-3&q=%20a%20")), { segment: "real", q: "a", page: 1, month: "", sort: "daftar", from: "", to: "" });
  assert.deepEqual(parseAdminQuery(new URLSearchParams("segment=all&page=2&month=2026-10")), { segment: "all", q: "", page: 2, month: "2026-10", sort: "daftar", from: "", to: "" });
  for (const month of ["2026-13", "2026-1", "26-10", "2026-10-01", "<b>"]) assert.equal(parseAdminQuery(new URLSearchParams({ month })).month, "");
  assert.equal(parseAdminQuery(new URLSearchParams(`q=${"x".repeat(500)}`)).q.length, 100);
  const older = user({ id: adminId, email: "Owner@Example.com", created_at: "2026-09-01T00:00:00Z" });
  const newer = user({ created_at: "2026-11-01T00:00:00Z" });
  const sim = user({ email: "sim@salapi.invalid", app_metadata: { synthetic: true } });
  const base = { q: "", page: 1, month: "", sort: "daftar" as const };
  assert.deepEqual(filterUsers([older, newer, sim], { ...base, segment: "real" }), [newer, older]);
  assert.deepEqual(filterUsers([older, newer, sim], { ...base, segment: "all", q: "owner@" }), [older]);
  assert.deepEqual(filterUsers([older, newer, sim], { ...base, segment: "all", q: "0000aa" }), [older]);
  // Month uses the WIB calendar: 2026-10-31 17:30 UTC is already November in Jakarta.
  const edge = user({ created_at: "2026-10-31T17:30:00Z" });
  assert.deepEqual(filterUsers([older, newer, sim, edge], { ...base, segment: "all", month: "2026-11" }), [sim, newer, edge]);
  assert.deepEqual(filterUsers([older, newer, sim, edge], { ...base, segment: "real", month: "2026-09" }), [older]);
});

test("html escapes every interpolated value unless it is already html", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(html`<p>${"<b>"}${html`<i>ok</i>`}${null}${false}${[1, "<", 2]}</p>`.value, "<p>&lt;b&gt;<i>ok</i>1&lt;2</p>");
});

test("the admin document is script-free and escapes hostile account data", () => {
  const hostile = user({ id: adminId, email: `"><script>alert(1)</script>@gmail.com` });
  const rows: AdminAccountRow[] = [
    { user: hostile, wallet: { status: "ok", value: address }, username: { status: "ok", value: "owner_1" }, sentTx: { status: "ok", value: 1234 } },
    { user: user(), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } },
    { user: user({ id: "00000000-0000-4000-8000-0000000000cc" }), wallet: { status: "error" }, username: { status: "error" }, sentTx: { status: "error" } },
  ];
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users: [hostile, user(), user({ app_metadata: { synthetic: true } })], walletCount: 2, rows,
    query: { segment: "all", q: `"><script>`, page: 1, month: "", sort: "daftar" }, page: 1, pages: 1, matches: 3,
    adminIds: new Set([adminId]), viewerId: adminId, viewerEmail: "<i>owner</i>@example.com", now: new Date("2026-11-19T14:30:00Z"), appUrl: "https://salapi.app",
  }));
  assert.match(page, /Masuk sebagai <b>&lt;i&gt;owner&lt;\/i&gt;@example\.com<\/b>/); // admin email, escaped
  assert.doesNotMatch(page, /<script/i);
  assert.match(page, /value="&quot;&gt;&lt;script&gt;"/); // search box attribute
  assert.match(page, /&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;@gmail\.com/);
  assert.match(page, /@owner_1/);
  assert.match(page, new RegExp(`href="https://stellar.expert/explorer/testnet/account/${address}" target="_blank" rel="noopener noreferrer"`));
  assert.match(page, /<span class="count">1\.234<\/span>/); // id-ID thousands separator
  assert.match(page, /Gagal dimuat/);
  assert.match(page, /Belum aktif/);
  assert.match(page, /<span class="pill admin">Admin<\/span>/);
  assert.match(page, /--mono:'Geist Mono'/); // CSS is not entity-escaped
  assert.match(page, /19 November 2026 · 21\.30 WIB/);
  // Two real accounts out of three; the simulation account is excluded.
  assert.match(page, /<span class="eyebrow">Pengguna asli<\/span><strong>2<\/strong>/);
});

test("filter links keep the segment, month and search; real users is the implied default", () => {
  assert.equal(adminHref({ segment: "real", q: "", page: 1, month: "", sort: "daftar" }, 1), "/?section=users#users");
  assert.equal(adminHref({ segment: "all", q: "", page: 1, month: "", sort: "daftar" }, 1), "/?section=users&segment=all#users");
  assert.equal(adminHref({ segment: "qa", q: "a&b", page: 1, month: "2026-10", sort: "daftar" }, 3), "/?section=users&segment=qa&month=2026-10&q=a%26b&page=3#users");
  assert.equal(adminHref({ segment: "real", q: "", page: 1, month: "", sort: "masuk" }, 1), "/?section=users&sort=masuk#users");
});

test("overview numbers and months link to the matching directory filter", () => {
  const users = [
    user({ created_at: "2026-11-02T03:00:00Z" }),
    user({ created_at: "2026-10-02T03:00:00Z", app_metadata: { synthetic: true } }),
    user({ created_at: "2026-10-03T03:00:00Z", email: "qa@salapi.test" }),
  ];
  const render = (month: string) => renderAdminDocument("Admin", renderAdminPanel({
    users, walletCount: 3, rows: [], query: { segment: "real", q: "", page: 1, month, sort: "daftar" }, page: 1, pages: 1, matches: 0,
    adminIds: new Set(), viewerId: adminId, viewerEmail: "owner@example.com", now: new Date("2026-11-19T14:30:00Z"), appUrl: "https://salapi.app",
  }));
  const page = render("");
  assert.match(page, /<a class="stat-link" href="\/\?section=users#users"><span class="eyebrow">Pengguna asli<\/span><strong>1<\/strong>/);
  assert.match(page, /<a class="stat-link" href="\/\?section=users&amp;month=2026-11#users"><span class="eyebrow">Daftar bulan ini<\/span><strong>1<\/strong>/);
  // Everyone else is one quiet line, each number a link to those accounts.
  assert.match(page, /hanya orang asli\. Tidak ikut: <a href="\/\?section=users&amp;segment=simulation#users">1 akun simulasi<\/a>, <a href="\/\?section=users&amp;segment=qa#users">1 akun QA<\/a>\.<\/p>/);
  assert.doesNotMatch(page, /Total akun<\/span>/);
  assert.match(page, /<a class="mcol now" role="listitem" href="\/\?section=users&amp;month=2026-11#users" aria-label="Nov 2026: 1 orang asli">/);
  // October only had test accounts: a chart of real people starts in November.
  assert.match(page, /<span class="mbars" aria-hidden="true"><i style="height:100.00%" data-v="1"><\/i><\/span>\s*<span class="mlabel" aria-hidden="true">Nov 2026<\/span>/);
  assert.doesNotMatch(page, /class="other"|class="day-other"|Tim &amp; tes|Okt 2026: /);
  // This month leads.
  assert.match(page, /<a class="acq-hero" href="\/\?section=users&amp;month=2026-11#users">/);
  assert.match(page, /<strong>1<\/strong>\s*<span class="acq-sub">pengguna asli baru<\/span>/);
  assert.match(page, /<details class="acq-table"><summary>Rincian per bulan<\/summary>/);
  assert.match(page, /<tr><td><a href="\/\?section=users&amp;month=2026-11#users">Nov 2026<\/a><\/td><td>1<\/td><\/tr>/);
  // Tabs open on Asli, and no month chip without a month filter.
  assert.match(page, /<nav class="tabs" aria-label="Segmen akun"><a href="\/\?section=users#users" aria-current="page">Asli <span>1<\/span><\/a><a href="\/\?section=users&amp;segment=all#users">Semua <span>3<\/span>/);
  assert.doesNotMatch(page, /class="chip"/);
  // With a month filter, tab counts follow the month and a chip clears it.
  const october = render("2026-10");
  assert.match(october, /<a class="chip" href="\/\?section=users#users" aria-label="Hapus filter bulan Okt 2026">Bulan Okt 2026/);
  assert.match(october, /Asli <span>0<\/span><\/a><a href="\/\?section=users&amp;segment=all&amp;month=2026-10#users">Semua <span>2<\/span>/);
  assert.match(october, /<option value="2026-10" selected>Okt 2026<\/option>/);
  assert.match(october, /<option value="2026-11">Nov 2026 · bulan ini<\/option>/);
  // "Bulan ini" lists this month's signups for the active segment in one click.
  assert.match(page, /<nav class="tabs" aria-label="Periode daftar"><a href="\/\?section=users#users" aria-current="page">Semua waktu<\/a><a href="\/\?section=users&amp;month=2026-11#users">Bulan ini · Nov 2026 <span>1<\/span><\/a><\/nav>/);
  assert.match(october, /<nav class="tabs" aria-label="Periode daftar"><a href="\/\?section=users#users">Semua waktu<\/a><a href="\/\?section=users&amp;month=2026-11#users">Bulan ini/);
  assert.match(render("2026-11"), /<a href="\/\?section=users&amp;month=2026-11#users" aria-current="page">Bulan ini · Nov 2026 <span>1<\/span>/);
});

test("gate pages escape the signed-in email and never render account data", () => {
  const denied = renderAdminDocument("Admin", renderAdminGate({ status: "denied", userId: otherId, email: "<b>x</b>@gmail.com" }, "https://salapi.app"));
  assert.match(denied, /&lt;b&gt;x&lt;\/b&gt;@gmail\.com/);
  assert.match(denied, new RegExp(otherId));
  assert.doesNotMatch(denied, /<script/i);
  assert.match(denied, /href="https:\/\/salapi\.app">Kembali ke Salapi/);
  // A browser's default Google account can be the wrong one: offer a switch.
  assert.match(denied, /href="\/signin\?next=%2F">Masuk dengan akun lain/);
  // Sign-in returns to the admin host's root, where the panel lives.
  assert.match(renderAdminDocument("Admin", renderAdminGate({ status: "signin" }, "https://salapi.app")), /href="\/signin\?next=%2F"/);
});

test("the panel is only reachable as / on the admin host, and /admin is 404 everywhere", () => {
  assert.equal(hostHeaderName("Admin.Salapi.app:443"), "admin.salapi.app");
  assert.equal(hostHeaderName("admin.localhost:4848"), "admin.localhost");
  assert.equal(hostHeaderName(null), "");
  for (const host of ["salapi.app", "localhost", "salapi-abc.vercel.app", "admin-salapi.vercel.app"]) {
    assert.equal(adminHostRoute(host, "/"), "pass");
    assert.equal(adminHostRoute(host, "/send"), "pass");
    for (const path of ["/admin", "/admin/", "/admin/x"]) assert.equal(adminHostRoute(host, path), "not-found");
  }
  for (const host of ["admin.salapi.app", "ADMIN.salapi.app", "admin.localhost"]) {
    assert.equal(adminHostRoute(host, "/"), "admin");
    assert.equal(adminHostRoute(host, "/admin"), "not-found");
    for (const path of ["/signin", "/auth/callback", "/api/market-prices", "/_vercel/insights/script.js", "/sw.js", "/icon.svg", "/icon-192.png",
      "/apple-icon.png", "/stellar-white.png", "/manifest.webmanifest"])
      assert.equal(adminHostRoute(host, path), "pass", path);
    // The rest of the app, its APIs and public HTML never share the admin origin,
    // including dynamic routes whose segment merely looks like a file name.
    for (const path of ["/send", "/settings", "/api/account/activity", "/auth", "/auth/other", "/signin/x", "/docs", "/landing", "/landing/index.html",
      "/pitch.html", "/tx/a.b", "/circles/x.png", "/learn/a.svg", "/_next/data/x.json", "/icon-999.png"])
      assert.equal(adminHostRoute(host, path), "not-found", path);
  }
});

// readAdminAccess runs with mocked auth.
type AccessOptions = { preview?: boolean; configured?: boolean; admin?: boolean; ids?: string; user?: unknown; authError?: unknown; authThrows?: unknown };
async function access(o: AccessOptions = {}) {
  return appRequire({ globals: { process: { env: { SALAPI_ADMIN_USER_IDS: o.ids ?? adminId } } }, stubs: {
    "@supabase/supabase-js": { isAuthSessionMissingError },
    "@/lib/local-preview": { isLocalPreview: o.preview ?? false },
    "@/lib/supabase/env": { supabaseConfigured: () => o.configured ?? true, supabaseAdminConfigured: () => o.admin ?? true },
    "@/lib/supabase/server": { async createSupabaseServer() { return { auth: { async getUser() {
      if (o.authThrows) throw o.authThrows;
      return { data: { user: o.user === undefined ? { id: adminId, email: "owner@example.com", is_anonymous: false } : o.user }, error: o.authError ?? null };
    } } }; } },
  } })<{ readAdminAccess(): Promise<{ status: string; userId?: string; email?: string | null }> }>("@/lib/server/adminAccess").readAdminAccess();
}

test("only a listed, non-anonymous user ID gets admin; everything else fails closed", async () => {
  assert.equal((await access()).status, "admin");
  assert.equal((await access()).email, "owner@example.com"); // shown in the panel header
  assert.equal((await access({ ids: adminId.toUpperCase() })).status, "admin");
  assert.deepEqual(JSON.parse(JSON.stringify(await access({ user: { id: otherId, email: "x@gmail.com", is_anonymous: false } }))), { status: "denied", userId: otherId, email: "x@gmail.com" });
  assert.equal((await access({ ids: "" })).status, "denied");
  assert.equal((await access({ user: { id: adminId, is_anonymous: true } })).status, "denied");
  assert.equal((await access({ user: { id: adminId } })).status, "denied");
  // An email match alone is never enough.
  assert.equal((await access({ ids: "owner@example.com" })).status, "denied");
});

test("missing sessions ask to sign in; outages and previews are unavailable, never admin", async () => {
  assert.equal((await access({ user: null })).status, "signin");
  assert.equal((await access({ user: null, authError: new AuthSessionMissingError() })).status, "signin");
  assert.equal((await access({ authThrows: new AuthSessionMissingError() })).status, "signin");
  assert.equal((await access({ user: null, authError: Error("network") })).status, "unavailable");
  assert.equal((await access({ authError: Error("network") })).status, "unavailable");
  assert.equal((await access({ authThrows: Error("network") })).status, "unavailable");
  assert.equal((await access({ user: { id: "" } })).status, "unavailable");
  assert.equal((await access({ preview: true })).status, "unavailable");
  assert.equal((await access({ configured: false })).status, "unavailable");
  assert.equal((await access({ admin: false })).status, "unavailable");
});

// adminDirectory runs with mocked Supabase, registry and Horizon.
type HorizonReply = { status: number; body?: unknown } | "throw";
type DirectoryOptions = { pages?: unknown[][]; listError?: boolean; wallets?: { user_id: string; public_key: unknown; username?: string }[]; walletError?: boolean;
  handles?: Record<string, unknown>; horizon?: Record<string, HorizonReply> };
function directory(o: DirectoryOptions = {}) {
  const calls = { list: 0, columns: [] as string[], fetched: [] as string[] };
  const supabase = {
    auth: { admin: { async listUsers({ page }: { page: number }) {
      calls.list++;
      return o.listError ? { data: { users: [] }, error: Error("down") } : { data: { users: o.pages?.[page - 1] ?? [] }, error: null };
    } } },
    from(table: string) {
      assert.equal(table, "wallets");
      return { select(columns: string) {
        calls.columns.push(columns);
        return { order: () => ({ async range(from: number, to: number) { return o.walletError ? { data: null, error: Error("db") } : { data: (o.wallets ?? []).slice(from, to + 1), error: null }; } }) };
      } };
    },
  };
  async function fetch(url: URL) {
    calls.fetched.push(String(url));
    const reply = o.horizon?.[url.pathname.split("/").pop() ?? ""] ?? { status: 404 };
    if (reply === "throw") throw Error("network");
    return { status: reply.status, ok: reply.status >= 200 && reply.status < 300, async json() { return reply.body; } };
  }
  const api = appRequire({ globals: { process: { env: {} }, fetch }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => supabase },
    "@/lib/server/stellar": { sc: { addr: (x: string) => x },
      async readContract(_id: string, method: string, [owner]: string[]) {
        assert.equal(method, "username_of");
        const value = o.handles?.[owner] ?? Error("Error(Contract, #3)");
        if (value instanceof Error) throw value;
        return value;
      } },
  } })<{ loadAdminDirectory(options?: { wallets?: boolean }): Promise<{ users: AdminAuthUser[]; walletCount: number | null }>; readAccountRows(users: AdminAuthUser[]): Promise<AdminAccountRow[]> }>("@/lib/server/adminDirectory");
  return { api, calls };
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("the directory dedupes paged users, keeps only needed metadata and fails loudly", async () => {
  const full = Array.from({ length: 1000 }, (_, i) => ({ id: `u${i}`, email: `${i}@example.com`, created_at: "2026-11-01T00:00:00Z",
    app_metadata: { provider: "email", synthetic: true, simulation_persona_id: "persona", salapi_segment: { as: "qa" } }, user_metadata: { full_name: "Name", avatar_url: "x" } }));
  const { api, calls } = directory({ pages: [full, [full[999], { id: "last", created_at: "2026-11-02T00:00:00Z" }]], wallets: [{ user_id: "u1", public_key: "G", username: "sari" }] });
  const result = plain(await api.loadAdminDirectory());
  assert.equal(calls.list, 2);
  assert.equal(result.users.length, 1001);
  assert.deepEqual(result.users[0].app_metadata, { provider: "email", synthetic: true, salapi_segment: { as: "qa" } });
  assert.deepEqual(result.users[0].user_metadata, {});
  assert.equal(result.walletCount, 1);
  assert.deepEqual([result.users[0].wallet, result.users[1].wallet], [null, { address: "G", username: "sari" }]);
  await assert.rejects(directory({ listError: true }).api.loadAdminDirectory());
  // Unread wallets leave the accounts without one, which is not "no wallet"; a caller without use for them reads none.
  const down = await directory({ pages: [[{ id: "a", created_at: "" }]], walletError: true }).api.loadAdminDirectory();
  assert.deepEqual([down.walletCount, "wallet" in down.users[0]], [null, false]);
  const bare = directory({ pages: [[{ id: "a", created_at: "" }]] });
  await bare.api.loadAdminDirectory({ wallets: false });
  assert.deepEqual(bare.calls.columns, []);
});

test("the snapshot's account rows separate confirmed absence from failed reads and never select secrets", async () => {
  const other = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
  const third = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
  const { api, calls } = directory({
    pages: [["a", "b", "c", "d", "e"].map(id => ({ id, created_at: "" }))],
    wallets: [{ user_id: "a", public_key: address }, { user_id: "c", public_key: "not-a-key" }, { user_id: "d", public_key: other }, { user_id: "e", public_key: third }],
    handles: { [address]: "owner_1", [other]: Error("rpc down"), [third]: "BAD NAME" },
    horizon: {
      [address]: { status: 200, body: { id: address, sequence: ((77n << 32n) + 12n).toString() } },
      [other]: { status: 200, body: { id: third, sequence: "1" } },
      [third]: "throw",
    },
  });
  const rows = plain(await api.readAccountRows((await api.loadAdminDirectory()).users));
  assert.deepEqual(rows.map((r: AdminAccountRow) => [r.user.id, r.wallet.status, r.username.status, r.sentTx.status]), [
    ["a", "ok", "ok", "ok"],          // registered username, 12 sent
    ["b", "none", "none", "none"],    // no wallet row
    ["c", "error", "error", "error"], // corrupt stored key, nothing fetched for it
    ["d", "ok", "error", "error"],    // RPC failure; Horizon answered for another account
    ["e", "ok", "error", "error"],    // invalid stored handle; Horizon network error
  ]);
  assert.equal(rows[0].username.value, "owner_1");
  assert.equal(rows[0].sentTx.value, 12);
  assert.deepEqual(calls.columns, ["user_id, public_key, username"]);
  assert.deepEqual(calls.fetched.sort(), [address, other, third].map(a => `https://horizon-testnet.stellar.org/accounts/${a}`).sort());
  const unfunded = plain(await directory().api.readAccountRows([user({ id: "a", wallet: { address, username: null } })]));
  assert.deepEqual([unfunded[0].username.status, unfunded[0].sentTx.status], ["none", "none"]);
  const dbDown = plain(await directory().api.readAccountRows([user({ id: "a" })])); // the directory could not read the wallets
  assert.deepEqual([dbDown[0].wallet.status, dbDown[0].sentTx.status], ["error", "error"]);
  assert.deepEqual(plain(await directory().api.readAccountRows([])), []);
});

// Reads back the ZIP the writer produced: local headers in order, deflated bodies, CRC checked.
function unzip(file: Buffer): Map<string, string> {
  const parts = new Map<string, string>();
  let at = 0;
  while (file.readUInt32LE(at) === 0x04034b50) {
    const crc = file.readUInt32LE(at + 14), packedSize = file.readUInt32LE(at + 18), size = file.readUInt32LE(at + 22);
    const nameLength = file.readUInt16LE(at + 26), extraLength = file.readUInt16LE(at + 28);
    const name = file.subarray(at + 30, at + 30 + nameLength).toString("utf8");
    const start = at + 30 + nameLength + extraLength;
    const raw = inflateRawSync(file.subarray(start, start + packedSize));
    assert.equal(raw.length, size, name);
    assert.equal(crc32(raw), crc, name);
    parts.set(name, raw.toString("utf8"));
    at = start + packedSize;
  }
  assert.equal(file.readUInt32LE(at), 0x02014b50); // central directory follows the entries
  const end = file.length - 22;
  assert.equal(file.readUInt32LE(end), 0x06054b50);
  assert.equal(file.readUInt16LE(end + 10), parts.size);
  return parts;
}

test("xlsx helpers: CRC-32, Excel serial dates in WIB, and the dated file name", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  // 2026-11-19 16:11:30 UTC = 23:11:30 WIB; Excel serial 46345 is 2026-11-19.
  assert.ok(Math.abs((excelWib("2026-11-19T16:11:30Z") as number) - (46345 + (23 * 3600 + 11 * 60 + 30) / 86400)) < 1e-9);
  assert.equal(excelWib(null), null);
  assert.equal(excelWib("not a date"), null);
  assert.equal(excelMonth("2026-11"), 46327);
  assert.equal(excelMonth("2026-01"), 46023);
  assert.equal(xlsxFilename(new Date("2026-11-19T17:30:00Z")), "salapi-akun-asli-2026-11-20.xlsx");
});

test("the Excel export has real columns, @usernames as text, numeric tx, filters, a frozen header and a monthly summary", () => {
  const rows: AdminAccountRow[] = [
    { user: user({ id: adminId, email: "owner@example.com", created_at: "2026-11-19T16:11:30Z", last_sign_in_at: "2026-11-19T16:20:00Z" }),
      wallet: { status: "ok", value: address }, username: { status: "ok", value: "owner_1" }, sentTx: { status: "ok", value: 24 } },
    { user: user({ email: `=HYPERLINK("x")<b>&`, created_at: "2026-10-02T03:00:00Z" }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } },
    { user: user({ created_at: "2026-10-03T03:00:00Z" }), wallet: { status: "ok", value: address }, username: { status: "error" }, sentTx: { status: "error" } },
  ];
  const parts = unzip(adminUsersXlsx(rows, new Set([adminId]), new Date("2026-11-19T17:30:00Z")));
  assert.deepEqual([...parts.keys()], ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
  assert.match(parts.get("xl/workbook.xml")!, /<sheet name="Akun asli" sheetId="1" r:id="rId1"\/><sheet name="Ringkasan" sheetId="2" r:id="rId2"\/>/);
  assert.match(parts.get("xl/workbook.xml")!, /'Akun asli'!\$A\$1:\$J\$4/);
  const sheet = parts.get("xl/worksheets/sheet1.xml")!;
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(sheet, /<autoFilter ref="A1:J4"\/>/);
  for (const [i, title] of ["Tanggal daftar (WIB)", "Bulan daftar", "Email", "Username", "Wallet address", "Tx terkirim", "Login via", "Terakhir masuk (WIB)", "Admin", "User ID"].entries())
    assert.match(sheet, new RegExp(`<c r="${String.fromCharCode(65 + i)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${title.replace(/[()]/g, "\\$&")}</t></is></c>`));
  // Row 2: real Excel date + month cells, separate columns, @username kept as text, numeric tx.
  assert.match(sheet, /<c r="A2" s="2"><v>46345\.96/);
  assert.match(sheet, /<c r="B2" s="3"><v>46327<\/v><\/c>/);
  assert.match(sheet, /<c r="C2" t="inlineStr"><is><t xml:space="preserve">owner@example\.com<\/t>/);
  assert.match(sheet, /<c r="D2" t="inlineStr"><is><t xml:space="preserve">@owner_1<\/t>/);
  assert.match(sheet, new RegExp(`<c r="E2" s="4" t="inlineStr"><is><t xml:space="preserve">${address}</t>`));
  assert.match(sheet, /<c r="F2" s="5"><v>24<\/v><\/c>/);
  assert.match(sheet, /<c r="I2" t="inlineStr"><is><t xml:space="preserve">Ya<\/t>/);
  // Row 3: hostile text is XML-escaped text (never a formula), no username/wallet, 0 tx sent.
  assert.match(sheet, /<c r="C3" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\)&lt;b&gt;&amp;<\/t>/);
  assert.doesNotMatch(sheet, /<f>/);
  assert.doesNotMatch(sheet, /r="D3"|r="E3"/);
  assert.match(sheet, /<c r="F3" s="5"><v>0<\/v><\/c>/);
  // Row 4: failed reads say so instead of looking empty.
  assert.match(sheet, /<c r="D4" t="inlineStr"><is><t xml:space="preserve">gagal dimuat<\/t>/);
  assert.match(sheet, /<c r="F4" t="inlineStr"><is><t xml:space="preserve">gagal dimuat<\/t>/);
  const summary = parts.get("xl/worksheets/sheet2.xml")!;
  assert.match(summary, /Total akun asli<\/t><\/is><\/c><c r="B5" s="5"><v>3<\/v>/);
  assert.match(summary, /Total tx terkirim<\/t><\/is><\/c><c r="B6" s="5"><v>24<\/v>/);
  assert.match(summary, /Akun dengan tx gagal dimuat<\/t><\/is><\/c><c r="B7" s="5"><v>1<\/v>/);
  // Months newest first: Nov 2026 (1 account, 24 tx), then Okt 2026 (2 accounts, 0 tx).
  assert.match(summary, /<row r="10"><c r="A10" s="3"><v>46327<\/v><\/c><c r="B10" s="5"><v>1<\/v><\/c><c r="C10" s="5"><v>24<\/v><\/c><\/row>/);
  assert.match(summary, /<row r="11"><c r="A11" s="3"><v>46296<\/v><\/c><c r="B11" s="5"><v>2<\/v><\/c><c r="C11" s="5"><v>0<\/v><\/c><\/row>/);
});

test("rows from what is stored: an account newer than the snapshot is not counted yet, never 0", () => {
  const known = user({ id: adminId, wallet: { address, username: "owner_1" } }), fresh = user({ wallet: { address, username: "sari" } });
  const state: SnapshotState = { day: "2026-11-20", capturedAt: "2026-11-19T18:03:00Z", weekAgoDay: null, weekAgoAt: null, weekAgo: null, latest: new Map([[adminId, { wallet: address, username: null, txSent: 24 }]]) };
  const rows = storedRows([known, fresh, user({ wallet: null }), user()], state);
  // The account got another wallet since: what the old one sent is not what this one sent.
  assert.equal(storedRows([user({ id: adminId, wallet: { address: RECIPIENT, username: "owner_1" } })], state)[0].sentTx.status, "later");
  assert.deepEqual(rows.map(row => [row.username.status, row.sentTx.status]), [["ok", "ok"], ["ok", "later"], ["none", "none"], ["error", "error"]]);
  assert.deepEqual([storedRows([known], null)[0].sentTx.status, storedRows([known], undefined)[0].sentTx.status], ["later", "error"], "no snapshot yet is not a failed read");
  const parts = unzip(adminUsersXlsx(rows, new Set(), new Date("2026-11-20T05:00:00Z")));
  assert.match(parts.get("xl/worksheets/sheet1.xml")!, /<c r="F3" t="inlineStr"><is><t xml:space="preserve">belum dihitung<\/t>/);
  const summary = parts.get("xl/worksheets/sheet2.xml")!;
  assert.match(summary, /Tx dari snapshot \(WIB\)<\/t><\/is><\/c><c r="B\d+" s="2"><v>46346\.04/); // 20 Nov 2026, 01.03 WIB
  assert.match(summary, /Akun belum ada di snapshot<\/t><\/is><\/c><c r="B\d+" s="5"><v>1<\/v>/);
});

test("the panel offers the real-accounts Excel export", () => {
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users: [user()], walletCount: 1, rows: [], query: { segment: "qa", q: "", page: 1, month: "2026-10", sort: "daftar" }, page: 1, pages: 1, matches: 0,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date(), appUrl: "https://salapi.app",
  }));
  assert.match(page, /<a class="button ghost small" href="\/\?section=users&amp;format=xlsx&amp;month=2026-10" download>⬇ Export akun asli \(Excel, sesuai filter\)<\/a>/);
});

test("team accounts leave the real count; test flags still win over the team flag", () => {
  const ids = new Set([adminId]);
  const [admin, person] = markTeam([user({ id: adminId.toUpperCase() }), user()], ids);
  assert.equal(accountSegment(admin), "team");
  assert.equal(accountSegment(person), "real");
  assert.equal(accountSegment({ ...admin, app_metadata: { synthetic: true } }), "simulation");
  assert.equal(accountSegment({ ...admin, email: "qa@salapi.invalid" }), "qa");
  // Editable user_metadata can't claim team: only the server-set flag counts.
  assert.equal(accountSegment(user({ user_metadata: { team: true } })), "real");
  assert.deepEqual(monthlySignups(real([admin, person]), new Date("2026-11-20T00:00:00Z")).at(-1), { month: "2026-11", count: 1 });
});

test("the directory can sort by last sign-in, never-signed-in accounts last", () => {
  const base = { segment: "all" as const, q: "", page: 1, month: "" };
  const a = user({ id: "a", created_at: "2026-11-01T00:00:00Z", last_sign_in_at: "2026-11-02T00:00:00Z" });
  const b = user({ id: "b", created_at: "2026-11-05T00:00:00Z", last_sign_in_at: null });
  const c = user({ id: "c", created_at: "2026-10-01T00:00:00Z", last_sign_in_at: "2026-11-19T00:00:00Z" });
  assert.deepEqual(filterUsers([a, b, c], { ...base, sort: "daftar" }).map(u => u.id), ["b", "a", "c"]);
  assert.deepEqual(filterUsers([a, b, c], { ...base, sort: "masuk" }).map(u => u.id), ["c", "a", "b"]);
  assert.equal(parseAdminQuery(new URLSearchParams("sort=masuk")).sort, "masuk");
  assert.equal(parseAdminQuery(new URLSearchParams("sort=evil")).sort, "daftar");
});

test("daily signups cover the last 30 WIB days, zero-filled", () => {
  const days = dailySignups(real([
    user({ created_at: "2026-11-19T17:30:00Z" }),                                  // 20 Nov WIB
    user({ created_at: "2026-11-20T01:00:00Z", app_metadata: { synthetic: true } }), // 20 Nov WIB
    user({ created_at: "2026-10-01T00:00:00Z" }),                                  // outside the window
  ]), new Date("2026-11-20T05:00:00Z"));
  assert.equal(days.length, 30);
  assert.deepEqual(days[0], { day: "2026-10-22", count: 0 });
  assert.deepEqual(days.at(-1), { day: "2026-11-20", count: 1 });
  assert.equal(days.reduce((sum, day) => sum + day.count, 0), 1);
});

test("the panel shows the team segment, sort links, the 30-day strip and card labels", () => {
  const users = markTeam([user({ id: adminId, created_at: "2026-11-19T03:00:00Z" }), user({ created_at: "2026-11-18T03:00:00Z" })], new Set([adminId]));
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users, walletCount: 2, rows: [{ user: users[0], wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }],
    query: { segment: "all", q: "", page: 1, month: "", sort: "masuk" }, page: 1, pages: 1, matches: 2,
    adminIds: new Set([adminId]), viewerId: adminId, viewerEmail: null, now: new Date("2026-11-20T05:00:00Z"), appUrl: "https://salapi.app",
  }));
  assert.match(page, /<span class="eyebrow">Pengguna asli<\/span><strong>1<\/strong>/);
  assert.match(page, /<a href="\/\?section=users&amp;segment=team#users">1 akun tim<\/a>/);
  assert.match(page, /<a href="\/\?section=users&amp;segment=team&amp;sort=masuk#users">Tim <span>1<\/span><\/a>/);
  assert.match(page, /<span class="pill team">Tim<\/span><span class="pill admin">Admin<\/span>/);
  assert.match(page, /<a href="\/\?section=users&amp;segment=all#users">Daftar terbaru<\/a><a href="\/\?section=users&amp;segment=all&amp;sort=masuk#users" aria-current="page">Terakhir masuk<\/a>/);
  assert.match(page, /<input type="hidden" name="sort" value="masuk">/);
  assert.match(page, /aria-label="Pendaftaran harian 30 hari terakhir: 1 orang asli"/);
  assert.equal((page.match(/<span class="day[^"]*" title=/g) ?? []).length, 30);
  // 18 Nov = one real signup; 19 Nov = one team signup, which no bar shows.
  assert.match(page, /title="18 Nov: 1 orang asli"><i class="day-real" style="height:100.00%"><\/i><\/span>/);
  assert.match(page, /title="19 Nov: 0 orang asli"><i class="day-real" style="height:0.00%"><\/i><\/span>/);
  for (const label of ["Daftar", "Akun", "Username", "Wallet", "Tx terkirim"]) assert.match(page, new RegExp(`<td( class="num")? data-label="${label}">`));
});

const snap = (rows: Record<string, [string | null, number]>) => new Map(Object.entries(rows).map(([id, [username, txSent]]) => [id, { wallet: address, username, txSent }]));

test("activation counts on-chain steps from the snapshot and sign-ins from Auth", () => {
  assert.equal(activity({ wallet: address, username: "a_1", txSent: 1 }), 0); // the username claim alone
  assert.equal(activity({ wallet: address, username: null, txSent: 2 }), 2);
  assert.equal(activity({ wallet: null, username: null, txSent: 0 }), 0);
  const now = new Date("2026-11-20T05:00:00Z");
  const signIns = ["2026-11-19T00:00:00Z", "2026-11-01T00:00:00Z", "2026-09-01T00:00:00Z", null];
  const users = real(["a", "b", "c", "d"].map((id, i) => user({ id, last_sign_in_at: signIns[i] })));
  const latest = snap({ a: ["a_1", 5], b: ["b_1", 2], c: [null, 0] }); // d is not in the snapshot yet
  assert.deepEqual(activationFunnel(users, { day: "2026-11-20", capturedAt: "2026-11-19T17:15:00Z", latest, weekAgoDay: null, weekAgoAt: null, weekAgo: null }, now),
    { registered: 4, covered: 3, username: 2, transacted: 2, regular: 1, signedIn7: 1, signedIn30: 2, transacting7: null });
  // With a week of history: a sent 2 more, b only had its username before and sent 1 since.
  const weekAgo = snap({ a: ["a_1", 3], b: ["b_1", 1] });
  assert.equal(activationFunnel(users, { day: "2026-11-20", capturedAt: "", latest, weekAgoDay: "2026-11-13", weekAgoAt: "2026-11-12T17:15:00Z", weekAgo }, now).transacting7, 2);
  assert.deepEqual(activationFunnel(users, null, now), { registered: 4, covered: 0, username: 0, transacted: 0, regular: 0, signedIn7: 1, signedIn30: 2, transacting7: null });
});

test("the directory can sort by snapshot tx, accounts without a snapshot row last", () => {
  const base = { segment: "all" as const, q: "", page: 1, month: "", sort: "tx" as const };
  const users = ["a", "b", "c"].map((id, i) => user({ id, created_at: `2026-11-0${i + 1}T00:00:00Z` }));
  assert.deepEqual(filterUsers(users, base, new Map([["a", 3], ["c", 9]])).map(u => u.id), ["c", "a", "b"]);
  assert.deepEqual(filterUsers(users, base).map(u => u.id), ["c", "b", "a"]); // no snapshot: newest signup
  assert.equal(parseAdminQuery(new URLSearchParams("sort=tx")).sort, "tx");
});

test("the activation panel reports snapshot state honestly, and tx sort needs a snapshot", () => {
  const users = [user({ id: "a" }), user({ id: "b" })];
  const render = (snapshot: Parameters<typeof renderAdminPanel>[0]["snapshot"]) => renderAdminDocument("Admin", renderAdminPanel({
    users, walletCount: 2, rows: [], query: { segment: "real", q: "", page: 1, month: "", sort: "daftar" }, page: 1, pages: 1, matches: 2,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, snapshot, now: new Date("2026-11-20T05:00:00Z"), appUrl: "https://salapi.app",
  }));
  const none = render(null);
  assert.match(none, /<span class="tag">Belum ada snapshot<\/span>/);
  assert.match(none, /<b>Belum ada<\/b>\s*<span class="fname">Punya username<\/span>/);
  assert.match(none, /<div class="fold-kpis"><span>Belum ada snapshot<\/span><\/div>/);
  assert.doesNotMatch(none, /Tx terbanyak/);
  assert.match(render(undefined), /<span class="tag">Snapshot gagal dimuat<\/span>/);
  const ready = render({ day: "2026-11-20", capturedAt: "2026-11-19T17:15:00Z", latest: snap({ a: ["a_1", 4] }), weekAgoDay: null, weekAgoAt: null, weekAgo: null });
  // Folded by default (no "open"), headline numbers in the summary line.
  assert.match(ready, /<details class="panel fold" id="activation">/);
  assert.match(ready, /<span><b>50%<\/b> pernah bertransaksi<\/span><span><b>1<\/b> rutin<\/span>/);
  assert.match(ready, /<span class="tag">Snapshot 20 Nov 2026, 00\.15 WIB<\/span>/);
  assert.match(ready, /<b>1<\/b>\s*<span class="fname">Punya username<\/span>/);
  assert.match(ready, /<span class="eyebrow">Pernah bertransaksi<\/span><strong>1<\/strong><span class="cue" aria-hidden="true">↗<\/span><\/a><small>50% dari pengguna asli<\/small>/);
  assert.match(ready, /Login 7 hari/); assert.match(ready, /Login 30 hari/); assert.match(ready, /masuk pertama saat mendaftar ikut dihitung/); assert.doesNotMatch(ready, /Login ulang|Masuk 7 hari|Masuk 30 hari|pukul 00\.15/);
  assert.match(ready, /Bertransaksi 7 hari \(butuh 7 hari riwayat snapshot\)/);
  // With a week of history the figure names its two snapshots, each by the time it was taken.
  assert.match(render({ day: "2026-11-20", capturedAt: "2026-11-19T18:03:00Z", latest: snap({ a: ["a_1", 4] }), weekAgoDay: "2026-11-13", weekAgoAt: "2026-11-12T17:41:00Z", weekAgo: snap({ a: ["a_1", 2] }) }),
    /<strong>1<\/strong><span>Bertransaksi 7 hari, antara snapshot 13 Nov 2026, 00\.41 WIB dan 20 Nov 2026, 01\.03 WIB<\/span>/);
  assert.match(ready, /<span class="fname">Pernah bertransaksi<\/span><small>≥1 transaksi selain klaim username<\/small>/);
  assert.match(ready, /50% dari terdaftar · <em>100% dari langkah sebelumnya<\/em>/);
  // Acquisition comes before the folded activation panel.
  assert.ok(ready.indexOf('id="months-title"') < ready.indexOf('id="funnel-title"'));
  assert.match(ready, /1 akun asli belum ada di snapshot/);
  assert.match(ready, /<a href="\/\?section=users&amp;sort=tx#users">Tx terbanyak<\/a>/);
});

// adminSnapshot runs with a mocked directory loader and Supabase.
function snapshotModule(o: { rows?: AdminAccountRow[]; stored?: Record<string, unknown>[]; failWrite?: boolean } = {}) {
  const calls = { upserts: [] as unknown[][], conflict: [] as unknown[] };
  const stored = o.stored ?? [];
  const query = () => {
    let rows = [...stored];
    const chain = {
      select: () => chain,
      order(column: string, opts?: { ascending?: boolean }) { rows = [...rows].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (opts?.ascending === false ? -1 : 1)); return chain; },
      limit(n: number) { rows = rows.slice(0, n); return chain; },
      lte(column: string, value: string) { rows = rows.filter(row => String(row[column]) <= value); return chain; },
      eq(column: string, value: string) { rows = rows.filter(row => String(row[column]) === value); return chain; },
      range(from: number, to: number) { return Promise.resolve({ data: rows.slice(from, to + 1), error: null }); },
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    };
    return chain;
  };
  const api = appRequire({ stubs: {
    "@/lib/server/adminDirectory": {
      async loadAdminDirectory() { return { users: (o.rows ?? []).map(r => r.user), walletCount: 0 }; },
      async readAccountRows() { return o.rows ?? []; },
    },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) {
      assert.equal(table, "admin_account_snapshots");
      return { ...query(), upsert(records: unknown[], options: unknown) { calls.upserts.push(records); calls.conflict.push(options); return Promise.resolve({ error: o.failWrite ? Error("db") : null }); } };
    } }) },
  } })<{ writeAccountSnapshot(now?: Date): Promise<unknown>; readSnapshotState(): Promise<unknown> }>("@/lib/server/adminSnapshot");
  return { api, calls };
}

test("the snapshot writes only fully-read accounts, keyed by WIB day", async () => {
  const rows: AdminAccountRow[] = [
    { user: user({ id: "a" }), wallet: { status: "ok", value: address }, username: { status: "ok", value: "a_1" }, sentTx: { status: "ok", value: 4 } },
    { user: user({ id: "b" }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } },
    { user: user({ id: "c" }), wallet: { status: "ok", value: address }, username: { status: "error" }, sentTx: { status: "ok", value: 1 } },
  ];
  const bare = Array.from({ length: 7 }, (_, i): AdminAccountRow => ({ user: user({ id: `n${i}` }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }));
  const { api, calls } = snapshotModule({ rows: [...rows, ...bare] }); // 1 in 10 unread: still a day worth keeping
  assert.deepEqual(plain(await api.writeAccountSnapshot(new Date("2026-11-19T17:15:00Z"))), { ok: true, day: "2026-11-20", written: 9, skipped: 1 });
  assert.deepEqual(plain(calls.upserts[0]).slice(0, 2), [
    { day: "2026-11-20", user_id: "a", wallet: address, username: "a_1", tx_sent: 4, captured_at: "2026-11-19T17:15:00.000Z" },
    { day: "2026-11-20", user_id: "b", wallet: null, username: null, tx_sent: 0, captured_at: "2026-11-19T17:15:00.000Z" },
  ]);
  assert.deepEqual(plain(calls.conflict[0]), { onConflict: "day,user_id" });
  await assert.rejects(snapshotModule({ rows: [...rows, ...bare], failWrite: true }).api.writeAccountSnapshot());
  // More than 1 in 10 unread: nothing is stored, so the last whole snapshot stays the one every page reads, and the cron says so.
  const poor = snapshotModule({ rows });
  assert.deepEqual(plain(await poor.api.writeAccountSnapshot(new Date("2026-11-19T17:15:00Z"))), { ok: false, day: "2026-11-20", written: 0, skipped: 1 });
  assert.deepEqual(poor.calls.upserts, []);
});

test("reading snapshots returns the latest day and the newest one at least a week older", async () => {
  const row = (day: string, user_id: string, tx_sent: number, username: string | null = null) => ({ day, user_id, wallet: address, username, tx_sent, captured_at: `${day}T00:15:00+07:00` });
  const stored = [row("2026-11-20", "a", 5, "a_1"), row("2026-11-20", "b", 1), row("2026-11-14", "a", 4, "a_1"), row("2026-11-13", "a", 2, "a_1"), row("2026-11-10", "a", 1, "a_1")];
  const state = await snapshotModule({ stored }).api.readSnapshotState() as { day: string; weekAgoDay: string; weekAgoAt: string; latest: Map<string, unknown>; weekAgo: Map<string, unknown> };
  assert.equal(state.day, "2026-11-20");
  assert.deepEqual([state.weekAgoDay, state.weekAgoAt], ["2026-11-13", "2026-11-13T00:15:00+07:00"]);
  assert.deepEqual(plain([...state.latest]), [["a", { wallet: address, username: "a_1", txSent: 5 }], ["b", { wallet: address, username: null, txSent: 1 }]]);
  assert.deepEqual(plain([...state.weekAgo]), [["a", { wallet: address, username: "a_1", txSent: 2 }]]);
  assert.equal(await snapshotModule().api.readSnapshotState(), null);
});

test("the snapshot cron runs only with the exact bearer secret and no query string", async () => {
  const secret = "s".repeat(40);
  let runs = 0;
  const health = { mode: "off", treasury: { configured: true, ok: true, usdcAvailableUnits: "160000000000", usdcAuthorized: true, xlmAvailableStroops: "71000000000", numSponsoring: 3 },
    grants: { ok: true, epoch: 1, open: 0, failed: 0, paid24h: 2 } };
  const load = (env: Record<string, string | undefined>) =>
    appRequire({ globals: { process: { env }, console: { error() {} } }, stubs: {
      "@/lib/server/adminSnapshot": { async writeAccountSnapshot() { runs++; return { ok: true, day: "2026-11-20", written: 1, skipped: 0 }; } },
      // [C30] The shared treasury and the 100 USDC grant counts ride along, read-only; a failed read never fails the snapshot.
      "@/lib/server/usdcGrants": { async readUsdcGrantHealth() {
        if (env.GRANT_HEALTH_THROWS) throw Error("Fixture Horizon outage");
        return health;
      } },
      // Browser agents copied from live Auth sessions ride along too; null (no table yet) never fails the snapshot.
      "@/lib/server/userDevices": { async captureSessionDevices() { return env.DEVICES_MISSING ? null : 4; } },
    } })<{ GET(request: Request): Promise<Response> }>("@/app/api/cron/admin-snapshot/route").GET;
  const get = load({ CRON_SECRET: secret });
  const call = (auth?: string, query = "") => get(new Request(`https://salapi.app/api/cron/admin-snapshot${query}`, { headers: auth ? { authorization: auth } : {} }));
  assert.equal((await call()).status, 401);
  assert.equal((await call(`Bearer ${"x".repeat(40)}`)).status, 401);
  assert.equal((await call(`Bearer ${secret}`, "?x=1")).status, 401);
  assert.equal(runs, 0);
  const ok = await call(`Bearer ${secret}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, day: "2026-11-20", written: 1, skipped: 0, usdcGrants: health, devicesCaptured: 4 });
  assert.equal(runs, 1);
  const degraded = await load({ CRON_SECRET: secret, GRANT_HEALTH_THROWS: "1", DEVICES_MISSING: "1" })(new Request("https://salapi.app/api/cron/admin-snapshot", { headers: { authorization: `Bearer ${secret}` } }));
  assert.equal(degraded.status, 200);
  assert.deepEqual(await degraded.json(), { ok: true, day: "2026-11-20", written: 1, skipped: 0, usdcGrants: { ok: false }, devicesCaptured: null });
  assert.equal((await load({ CRON_SECRET: "short" })(new Request("https://salapi.app/api/cron/admin-snapshot"))).status, 503);
});

const other = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const activityItem = (over: Record<string, unknown> = {}) => ({
  id: "1", hash: "a".repeat(64), createdAt: "2026-11-19T16:11:30Z", direction: "sent", amountStroops: "125000000",
  asset: { code: "XLM", issuer: null, contractId: null, decimals: 7, network: "testnet" }, fee: { status: "unavailable" },
  counterparty: other, kind: "soroban-transfer", ...over,
}) as unknown as WalletActivityItem;

test("the detail page shows each part, says when a part failed, and escapes account data", () => {
  const detailUser = user({ id: adminId, email: `<b>x</b>@gmail.com`, created_at: "2026-11-19T16:11:30Z", last_sign_in_at: null, team: true });
  const page = renderAdminDocument("Admin", renderAdminUserDetail({
    viewerId: adminId, viewerEmail: "owner@example.com", appUrl: "https://salapi.app", isAdmin: true,
    handles: new Map([[other, "teman_1"]]),
    detail: {
      row: { user: detailUser, wallet: { status: "ok", value: address }, username: { status: "ok", value: "owner_1" }, sentTx: { status: "ok", value: 24 } },
      balances: { status: "ok", value: [{ asset: "XLM", amount: "9875.5000000" }, { asset: "USDC", amount: "12.0000000" }] },
      activity: { status: "ok", value: [
        activityItem({ context: { type: "campaign-donation", contractId: "C", referenceId: "7", title: "<i>Solar</i>" } }),
        activityItem({ id: "2", direction: "received", counterparty: address.replace("G", "G"), kind: "account-created", amountStroops: "100000000000" }),
      ] },
      donations: { status: "ok", value: { count: 3, usdcUnits: "500000000", totalStroops: "150000000", unread: 1, recent: [
        { campaignId: "7", asset: "XLM", amountStroops: "125000000", createdAt: "2026-11-19T16:11:30Z", anonymous: true, hash: "b".repeat(64) },
        { campaignId: "v3-14", asset: "USDC", amountStroops: "500000000", createdAt: "2026-11-19T16:11:30Z", anonymous: false, hash: "c".repeat(64) }] } },
      campaigns: { status: "none" },
      arisanRooms: { status: "error" },
      history: { status: "ok", value: [{ capturedAt: "2026-11-18T17:15:00Z", txSent: 23 }, { capturedAt: "2026-11-19T17:15:00Z", txSent: 24 }] },
    },
  }));
  assert.doesNotMatch(page, /<script|<b>x<\/b>|<i>Solar<\/i>/);
  assert.match(page, /<h1 class="detail-email">&lt;b&gt;x&lt;\/b&gt;@gmail\.com<\/h1>/);
  assert.match(page, /<span class="pill team">Tim<\/span><span class="pill admin">Admin<\/span>/);
  assert.match(page, /Masuk terakhir belum pernah/);
  assert.match(page, /<span class="handle">@owner_1<\/span>/);
  assert.match(page, /9875\.5 XLM · 12 USDC/);
  assert.match(page, /<strong>24<\/strong>/);
  assert.match(page, /\$50\.00 USDC · 15 XLM total · 1 jumlahnya tidak terbaca/); // 150000000 stroops; the two assets are never added up
  assert.match(page, /Kampanye #v3-14<\/span><span>\$50\.00 USDC /);
  assert.match(page, /Donasi kampanye<small>&lt;i&gt;Solar&lt;\/i&gt;<\/small>/);
  assert.match(page, /<span class="dir-sent">Kirim<\/span>/);
  assert.match(page, /12\.5 XLM/);
  assert.match(page, /<span class="handle">@teman_1<\/span>/); // a Salapi counterparty is named by username
  assert.match(page, /Pembuatan akun/);
  assert.match(page, new RegExp(`href="https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}" target="_blank" rel="noopener noreferrer"`));
  assert.match(page, /Kampanye #7 <small>\(anonim\)<\/small>/);
  assert.match(page, /<h2 id="campaigns-title">Dibuat<\/h2><\/div><\/div>\s*<span class="muted">Belum ada wallet<\/span>/);
  assert.match(page, /<h2 id="arisan-title">Room<\/h2><\/div><\/div>\s*<span class="warn">Gagal dimuat<\/span>/);
  // Shared shell: section links go back to the overview.
  assert.match(page, /<a aria-current="page" href="\/\?section=users">Pengguna<\/a>/);
  // The history is what was sent between two snapshots, not the running total.
  assert.match(page, /<li><span>19 Nov, 00\.15 sampai 20 Nov, 00\.15 WIB<\/span><b>\+1<\/b><\/li>/);
  assert.match(page, /<a class="back" href="\/\?section=users#users">← Pengguna<\/a>/);
});

test("directory emails open the detail page; unknown ids get a not-found page", () => {
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users: [user()], walletCount: 1, rows: [{ user: user(), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }],
    query: { segment: "real", q: "", page: 1, month: "", sort: "daftar" }, page: 1, pages: 1, matches: 1,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date(), appUrl: "https://salapi.app",
  }));
  assert.match(page, new RegExp(`<a class="strong email" href="/\\?user=${otherId}">person@gmail\\.com</a>`));
  assert.match(page, /<a aria-current="page" href="\/\?section=users">Pengguna<\/a>/);
  assert.match(renderAdminDocument("Admin", renderAdminUserMissing({ viewerId: adminId, viewerEmail: null, appUrl: "https://salapi.app" })), /<h1>Akun tidak ditemukan<\/h1>/);
});

// adminUserDetail runs with mocked account rows, Horizon, wallet history and Supabase.
function detailModule(o: { wallet?: string | null; horizon?: { status: number; body?: unknown }; tables?: Record<string, Record<string, unknown>[] | "error">; history?: "error" } = {}) {
  const filters: string[] = [];
  const table = (name: string) => {
    const data = o.tables?.[name] ?? [];
    const result = data === "error" ? { data: null, error: Error("db") } : { data, error: null };
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "eq"]) chain[method] = (...args: unknown[]) => { if (method === "eq") filters.push(`${name}:${args.join("=")}`); return chain; };
    chain.or = (filter: string) => { filters.push(`${name}:or(${filter})`); return chain; };
    chain.limit = () => Promise.resolve(result);
    chain.range = (from: number, to: number) => Promise.resolve(data === "error" ? result : { data: data.slice(from, to + 1), error: null });
    chain.then = (resolve: (value: unknown) => void) => resolve(result); // awaited without limit()
    return chain;
  };
  const api = appRequire({ globals: { process: { env: {} }, async fetch(url: URL) {
    const reply = o.horizon ?? { status: 404 };
    assert.equal(String(url), `https://horizon-testnet.stellar.org/accounts/${o.wallet}`);
    return { status: reply.status, ok: reply.status === 200, async json() { return reply.body; } };
  } }, stubs: {
    "@/lib/server/walletActivity": { async readWalletActivityPage(wallet: string, cursor: unknown, options: { fees: boolean }) { assert.deepEqual([wallet, cursor, options.fees], [o.wallet, null, false]); return { ok: true, items: Array.from({ length: 20 }, (_, i) => ({ id: String(i) })) }; } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(name: string) {
      if (name === "admin_account_snapshots" && o.history === "error") return table("missing-error");
      return table(name);
    } }) },
  } })<{ loadAdminUserDetail(user: AdminAuthUser): Promise<unknown> }>("@/lib/server/adminUserDetail");
  // The account as loadAdminDirectory() gives it, with the wallet it read.
  return { api: { loadAdminUserDetail: (target: AdminAuthUser) => api.loadAdminUserDetail({ ...target, wallet: o.wallet ? { address: o.wallet, username: "sari" } : null }) }, filters };
}

test("the detail loader totals donations, dedupes rooms, keeps known balances, and isolates failures", async () => {
  const { api, filters } = detailModule({
    wallet: address,
    horizon: { status: 200, body: { id: address, sequence: ((77n << 32n) + 12n).toString(), balances: [
      { asset_type: "native", balance: "100.5000000" },
      { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, balance: "3.0000000" },
      { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "FAKE", balance: "999.0000000" },
    ] } },
    tables: {
      campaign_donors: [
        { campaign_id: "7", amount_stroops: "100000000", created_at: "2026-11-19T00:00:00Z", anonymous: false, transaction_hash: "h1" },
        { campaign_id: "8", amount_stroops: "50000000", created_at: "2026-11-18T00:00:00Z", anonymous: true, transaction_hash: "h2" },
        { campaign_id: "9", amount_stroops: "not-a-number", created_at: "2026-11-17T00:00:00Z", anonymous: false, transaction_hash: "h3" },
      ],
      circles_testnet_campaigns: "error",
      arisan_member_notifications: [
        { room_name: "Arisan RT", room_kind: "upfront", room_id: 1 }, { room_name: "Arisan RT", room_kind: "upfront", room_id: 1 },
        { room_name: "Arisan Kantor", room_kind: "scheduled", room_id: 2 },
      ],
      admin_account_snapshots: [{ captured_at: "2026-11-19T17:15:00Z", tx_sent: 4 }, { captured_at: "2026-11-18T17:15:00Z", tx_sent: 3 }],
    },
  });
  const detail = plain(await api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual(detail.balances, { status: "ok", value: [{ asset: "XLM", amount: "100.5000000" }, { asset: "USDC", amount: "3.0000000" }] });
  assert.equal(detail.activity.value.length, 15);
  assert.deepEqual([detail.donations.value.count, detail.donations.value.totalStroops, detail.donations.value.recent.length], [3, "150000000", 3]);
  assert.deepEqual(detail.campaigns, { status: "error" });
  assert.deepEqual(detail.arisanRooms, { status: "ok", value: ["Arisan RT", "Arisan Kantor"] });
  assert.deepEqual(detail.history, { status: "ok", value: [{ capturedAt: "2026-11-18T17:15:00Z", txSent: 3 }, { capturedAt: "2026-11-19T17:15:00Z", txSent: 4 }] });
  // Balances and the sent count come from one Horizon answer, the username from the saved wallet.
  assert.deepEqual([detail.row.username, detail.row.sentTx], [{ status: "ok", value: "sari" }, { status: "ok", value: 12 }]);
  assert.ok(filters.includes(`campaign_donors:or(owner_id.eq.${adminId},donor_wallet.eq.${address})`));
  assert.ok(filters.includes(`arisan_member_notifications:wallet=${address}`));

  // No wallet: wallet-bound parts are confirmed absent and nothing asks Horizon.
  const bare = plain(await detailModule({ wallet: null }).api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual([bare.row.wallet, bare.row.sentTx], [{ status: "none" }, { status: "none" }]);
  assert.deepEqual([bare.balances, bare.activity, bare.campaigns, bare.arisanRooms], [{ status: "none" }, { status: "none" }, { status: "none" }, { status: "none" }]);
  // Testnet doesn't know the account: no balances rather than a failure.
  const absent = plain(await detailModule({ wallet: address }).api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual([absent.balances, absent.row.sentTx], [{ status: "ok", value: [] }, { status: "none" }]);
  // Horizon answering for another account is a failure, not data.
  const wrong = plain(await detailModule({ wallet: address, horizon: { status: 200, body: { id: other, sequence: "4294967297", balances: [] } } }).api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual([wrong.balances, wrong.row.sentTx], [{ status: "error" }, { status: "error" }]);
});

test("an account's gifts to the causes and the causes it launched are on its page, USDC and XLM apart", async () => {
  const v3 = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
  const gift = (n: number, amount_stroops: string, contract_id = v3) => ({ contract_id, campaign_id: "14", amount_stroops, created_at: `2026-12-2${n}T03:00:00Z`, transaction_hash: String(n).repeat(64) });
  const { api, filters } = detailModule({ wallet: address, tables: {
    campaign_donors: [{ campaign_id: "7", amount_stroops: "50000000", created_at: "2026-11-18T00:00:00Z", anonymous: true, transaction_hash: "h2" }],
    cause_campaign_v2_operations: [gift(0, "100000000"), gift(1, "100000000"), gift(2, "300000000"), gift(3, "10000000", "C".repeat(56))],
    circles_testnet_campaigns: [{ campaign_id: "7", campaign_title: "Old one", created_at: "2026-11-01T00:00:00Z", archived_at: null }],
    cause_campaign_v2_drafts: [{ campaign_id: "14", contract_id: v3, metadata_json: JSON.stringify({ title: "Books for Malaya" }), published_at: "2026-12-10T00:00:00Z" }],
  } });
  const { donations, campaigns } = plain(await api.loadAdminUserDetail(user({ id: adminId })));
  const { recent, ...figures } = donations.value;
  // Three gifts of $50 in all, one old one of 5 XLM, and one on a contract this app does not know: counted, in neither sum.
  assert.deepEqual(figures, { count: 5, usdcUnits: "500000000", totalStroops: "50000000", unread: 1 });
  assert.deepEqual(recent.map((item: { campaignId: string; asset: string | null }) => [item.campaignId, item.asset]),
    [["?-14", null], ["v3-14", "USDC"], ["v3-14", "USDC"], ["v3-14", "USDC"], ["7", "XLM"]]);
  assert.deepEqual(campaigns.value.map((item: { campaignId: string; title: string }) => [item.campaignId, item.title]), [["v3-14", "Books for Malaya"], ["7", "Old one"]]);
  for (const filter of ["owner_id=" + adminId, "action=donate", "status=confirmed"]) assert.ok(filters.includes(`cause_campaign_v2_operations:${filter}`), filter);
  assert.ok(filters.includes("cause_campaign_v2_drafts:status=published"));
  // One table unread: the part says so instead of a smaller total.
  const down = plain(await detailModule({ wallet: address, tables: { cause_campaign_v2_operations: "error", cause_campaign_v1_drafts: "error" } }).api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual([down.donations, down.campaigns], [{ status: "error" }, { status: "error" }]);
});

test("a snapshot within an hour of the last one does no reads or writes", async () => {
  const rows: AdminAccountRow[] = [{ user: user({ id: "a" }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }];
  const stored = [{ day: "2026-11-20", user_id: "a", wallet: null, username: null, tx_sent: 0, captured_at: "2026-11-20T06:56:00.000Z" }];
  const soon = snapshotModule({ rows, stored });
  assert.deepEqual(plain(await soon.api.writeAccountSnapshot(new Date("2026-11-20T07:30:00Z"))), { ok: true, day: "2026-11-20", written: 0, skipped: 0, recent: true });
  assert.equal(soon.calls.upserts.length, 0);
  const later = snapshotModule({ rows, stored });
  assert.deepEqual(plain(await later.api.writeAccountSnapshot(new Date("2026-11-20T08:00:00Z"))), { ok: true, day: "2026-11-20", written: 1, skipped: 0 });
});

test("the page layout class never collides with the Admin pill (the pill once grew to full screen height)", () => {
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users: [user({ id: adminId })], walletCount: 1, rows: [{ user: user({ id: adminId }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }],
    query: { segment: "all", q: "", page: 1, month: "", sort: "daftar" }, page: 1, pages: 1, matches: 1,
    adminIds: new Set([adminId]), viewerId: adminId, viewerEmail: null, now: new Date(), appUrl: "https://salapi.app",
  }));
  assert.match(page, /<div class="shell">/);
  assert.match(page, /<span class="pill admin">Admin<\/span>/);
  // No stylesheet rule may target a bare .admin (only .pill.admin).
  assert.doesNotMatch(page.match(/<style>([\s\S]*)<\/style>/)![1], /(^|[}\s,])\.admin\b/);
});

test("date range filter: real WIB days, inclusive, swapped when reversed, junk ignored", () => {
  const parse = (search: string) => { const q = parseAdminQuery(new URLSearchParams(search)); return [q.from, q.to]; };
  assert.deepEqual(parse("from=2026-11-01&to=2026-11-15"), ["2026-11-01", "2026-11-15"]);
  assert.deepEqual(parse("from=2026-11-15&to=2026-11-01"), ["2026-11-01", "2026-11-15"]);
  for (const bad of ["2026-02-30", "2026-13-01", "20261101", "<b>", "2026-11-1"]) assert.deepEqual(parse(`from=${bad}`), ["", ""]);
  const users = [
    user({ id: "edge-early", created_at: "2026-10-31T16:59:59Z" }), // 31 Okt 23.59 WIB
    user({ id: "edge-start", created_at: "2026-10-31T17:00:00Z" }), // 1 Nov 00.00 WIB
    user({ id: "mid", created_at: "2026-11-10T05:00:00Z" }),
    user({ id: "edge-end", created_at: "2026-11-15T16:59:00Z" }),   // 15 Nov 23.59 WIB
    user({ id: "after", created_at: "2026-11-15T17:00:00Z" }),      // 16 Nov WIB
  ];
  const ids = (from: string, to: string, month = "") => filterUsers(users, { segment: "all", q: "", page: 1, month, sort: "daftar", from, to }).map(u => u.id).sort();
  assert.deepEqual(ids("2026-11-01", "2026-11-15"), ["edge-end", "edge-start", "mid"]);
  assert.deepEqual(ids("2026-11-10", ""), ["after", "edge-end", "mid"]);  // open end
  assert.deepEqual(ids("", "2026-11-01"), ["edge-early", "edge-start"]);  // open start
  assert.deepEqual(ids("2026-10-31", "2026-11-30", "2026-10"), ["edge-early"]); // month AND range
});

test("the filter bar keeps segment and sort, offers every signup month, and shows removable chips", () => {
  const users = [user({ created_at: "2026-09-10T03:00:00Z" }), user({ created_at: "2026-11-05T03:00:00Z" })];
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users, walletCount: 2, rows: [], query: { segment: "all", q: "budi", page: 1, month: "", sort: "masuk", from: "2026-11-01", to: "2026-11-15" }, page: 1, pages: 1, matches: 0,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date("2026-11-20T05:00:00Z"), appUrl: "https://salapi.app",
  }));
  assert.match(page, /<form class="filters" method="get" action="\/#users" novalidate autocomplete="off" role="search" aria-label="Filter pengguna">\s*<input type="hidden" name="section" value="users"><input type="hidden" name="segment" value="all"><input type="hidden" name="sort" value="masuk">/);
  assert.match(page, /<select name="month"><option value="">Semua bulan<\/option><option value="2026-11">Nov 2026 · bulan ini<\/option><option value="2026-10">Okt 2026<\/option><option value="2026-09">Sep 2026<\/option><\/select>/);
  assert.match(page, /<input type="date" name="from" value="2026-11-01" max="2026-11-20">/);
  assert.match(page, /<input type="date" name="to" value="2026-11-15" max="2026-11-20">/);
  assert.match(page, /<a class="chip" href="\/\?section=users&amp;segment=all&amp;q=budi&amp;sort=masuk#users" aria-label="Hapus filter tanggal">Daftar 1 Nov 2026 sampai 15 Nov 2026/);
  assert.match(page, /aria-label="Hapus pencarian">Cari "budi" </);
  assert.match(page, /<a class="clear" href="\/\?section=users&amp;segment=all&amp;sort=masuk#users">Reset<\/a>/);
  assert.match(page, /href="\/\?section=users&amp;format=xlsx&amp;from=2026-11-01&amp;to=2026-11-15" download>⬇ Export akun asli \(Excel, sesuai filter\)/);
  // Tab counts follow the range: only the November signup is inside it.
  assert.match(page, /Semua <span>1<\/span>/);
});

test("the Excel file name and summary state which signups the export covers", () => {
  const now = new Date("2026-11-20T05:00:00Z");
  assert.equal(xlsxFilename(now, {}), "salapi-akun-asli-2026-11-20.xlsx");
  assert.equal(xlsxFilename(now, { from: "2026-11-01", to: "2026-11-15" }), "salapi-akun-asli-2026-11-01-2026-11-15-2026-11-20.xlsx");
  assert.equal(xlsxFilename(now, { month: "2026-10", from: "2026-10-05" }), "salapi-akun-asli-2026-10_2026-10-05-kini-2026-11-20.xlsx");
  const parts = unzip(adminUsersXlsx([], new Set(), now, { from: "2026-11-01", to: "2026-11-15" }));
  assert.match(parts.get("xl/worksheets/sheet2.xml")!, /Filter tanggal daftar<\/t><\/is><\/c><c r="B3" t="inlineStr"><is><t xml:space="preserve">2026-11-01 sampai 2026-11-15<\/t>/);
  assert.match(unzip(adminUsersXlsx([], new Set(), now)).get("xl/worksheets/sheet2.xml")!, />Semua tanggal</);
});

test("period filters left in the URL never hide newer signups or leave an unexplained empty list", () => {
  const oct = user({ id: "00000000-0000-4000-8000-000000000001", created_at: "2026-10-10T03:00:00Z" });
  const nov = user({ id: "00000000-0000-4000-8000-000000000002", created_at: "2026-11-23T22:31:00Z" }); // 24 Nov 05.31 WIB
  const dec = user({ id: "00000000-0000-4000-8000-000000000003", created_at: "2026-12-02T15:51:00Z" }); // 2 Des 22.51 WIB
  const sim = user({ id: "00000000-0000-4000-8000-000000000004", email: "sim.new@gmail.com", created_at: "2026-12-02T10:00:00Z", app_metadata: { synthetic: true } });
  // Rows come from filterUsers like the route does, so the notice is checked next to a filled table too.
  const panel = (users: AdminAuthUser[], search: string) => {
    const query = parseAdminQuery(new URLSearchParams(search));
    const matches = filterUsers(users, query);
    return renderAdminDocument("Admin", renderAdminPanel({
      users, walletCount: users.length, query, page: 1, pages: 1, matches: matches.length,
      rows: matches.map(match => ({ user: match, wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } })),
      adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date("2026-12-02T16:00:00Z"), appUrl: "https://salapi.app",
    }));
  };
  const all = [oct, nov, dec, sim];
  // A stale month (e.g. an old bookmark) names the real signups after it and links to all time, above the rows it does show.
  const stale = panel(all, "month=2026-10");
  assert.match(stale, /<p class="notice warn users-notice" role="status">2 akun asli yang daftar setelah periode ini tidak tampil, terbaru 2 Des 2026 22\.51 WIB\. <a href="\/\?section=users#users">Tampilkan semua waktu<\/a><\/p>[^]*<table class="users">/);
  assert.match(panel(all, "month=2026-11"), /users-notice" role="status">1 akun asli yang daftar setelah periode ini tidak tampil, terbaru 2 Des 2026 22\.51 WIB\.[^]*<table class="users">/);
  // An old end date does the same; on "Semua" the simulation account counts too, and the segment is kept.
  assert.match(panel(all, "segment=all&to=2026-11-20"), /3 akun yang daftar setelah periode ini tidak tampil, terbaru 2 Des 2026 22\.51 WIB\. <a href="\/\?section=users&amp;segment=all#users">Tampilkan semua waktu<\/a>/);
  // The count follows the search box, exactly like the all-time link it offers.
  assert.doesNotMatch(panel(all, "month=2026-10&q=zzz"), /setelah periode ini/);
  assert.match(panel(all, "month=2026-10&q=000000000003"), /1 akun asli yang daftar setelah periode ini tidak tampil[^<]*<a href="\/\?section=users&amp;q=000000000003#users">/);
  // Open-ended or current periods hide nothing newer.
  assert.doesNotMatch(panel(all, "from=2026-11-01"), /setelah periode ini/);
  assert.doesNotMatch(panel(all, "month=2026-12"), /setelah periode ini/);
  // An old, empty period: the notice carries the pointer, the empty state does not repeat it.
  const august = panel(all, "month=2026-08");
  assert.match(august, /3 akun asli yang daftar setelah periode ini tidak tampil/);
  assert.match(august, /<p class="empty">Belum ada akun asli yang daftar di periode ini\.<\/p>/);
  // Start of a month with no signups yet: say so and point at the latest real signup.
  assert.match(panel([oct, nov, sim], "month=2026-12"), /<p class="empty">Belum ada akun asli yang daftar di periode ini\. Pendaftar asli terakhir 24 Nov 2026 05\.31 WIB\. <a href="\/\?section=users#users">Tampilkan semua waktu<\/a><\/p>/);
  const team = markTeam([user({ id: adminId, created_at: "2026-11-20T03:00:00Z" }), oct], new Set([adminId]));
  assert.match(panel(team, "segment=team&month=2026-12"), /<p class="empty">Belum ada akun tim yang daftar di periode ini\. Pendaftar tim terakhir 20 Nov 2026 10\.00 WIB\. <a href="\/\?section=users&amp;segment=team#users">Tampilkan semua waktu<\/a><\/p>/);
  // A month and a date range that cannot overlap are called out instead of an empty table.
  const clash = panel(all, "month=2026-11&from=2026-12-02");
  assert.match(clash, /<p class="empty">Bulan Nov 2026 dan tanggal daftar sejak 2 Des 2026 tidak beririsan, jadi tidak ada akun yang bisa tampil\. <a href="\/\?section=users#users">Hapus semua filter<\/a><\/p>/);
  assert.doesNotMatch(clash, /setelah periode ini/);
  // Search misses say which segment was searched and point at matches elsewhere.
  assert.match(panel(all, "q=zzz"), /<p class="empty">Tidak ada akun asli yang cocok dengan pencarian "zzz"\. <a href="\/\?section=users#users">Hapus semua filter<\/a><\/p>/);
  assert.match(panel(all, "q=sim.new"), /<p class="empty">Tidak ada akun asli yang cocok dengan pencarian "sim\.new"\. 1 akun cocok di segmen lain\. <a href="\/\?section=users&amp;segment=all&amp;q=sim\.new#users">Cari di semua segmen<\/a><\/p>/);
  assert.match(panel(all, "segment=qa"), /<p class="empty">Belum ada akun di segmen QA\.<\/p>/);
  // Search text is escaped in the message.
  assert.match(panel(all, "q=%3Cb%3E"), /pencarian "&lt;b&gt;"/);
});

test("only a valid CSP nonce adds the filter script, and nothing user-controlled reaches it", () => {
  const body = renderAdminPanel({
    users: [user({ email: `"><script>alert(1)</script>@gmail.com` })], walletCount: 1, rows: [], query: parseAdminQuery(new URLSearchParams("q=%3C%2Fscript%3E")), page: 1, pages: 1, matches: 0,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date("2026-12-02T16:00:00Z"), appUrl: "https://salapi.app",
  });
  const page = renderAdminDocument("Admin", body, "YWJjZGVm==");
  assert.equal((page.match(/<script/g) ?? []).length, 1);
  assert.ok(page.includes(`<script nonce="YWJjZGVm==">${ADMIN_FILTER_SCRIPT}</script></body>`));
  assert.doesNotMatch(ADMIN_FILTER_SCRIPT, /<\/script/i);
  for (const nonce of [null, undefined, "", `"><x`, "a b"]) assert.doesNotMatch(renderAdminDocument("Admin", body, nonce), /<script/);
});

test("the filter script applies a changed filter after a short pause and keeps a month and dates apart", () => {
  type Handler = (event: { target?: unknown; persisted?: boolean }) => void;
  const listeners = { change: [] as Handler[], submit: [] as Handler[], search: [] as Handler[], pageshow: [] as Handler[] };
  const valid = { badInput: false };
  const month = { value: "2026-11" }, from = { value: "2026-12-01", validity: { ...valid } }, to = { value: "", validity: { ...valid } };
  const q = { value: "", addEventListener: (type: "search", fn: Handler) => listeners[type].push(fn) };
  const actions = { hidden: false, querySelector: (selector: string) => (selector === "a" ? null : null) };
  const apply = { hidden: false, parentElement: actions };
  let submits = 0, resets = 0;
  let pending: (() => void) | null = null;
  const form = {
    elements: { month, from, to, q },
    addEventListener: (type: "change" | "submit", fn: Handler) => listeners[type].push(fn),
    querySelector: (selector: string) => (selector === ".filter-actions button" ? apply : null),
    requestSubmit: () => { listeners.submit.forEach(fn => fn({})); submits++; },
    reset: () => { resets++; },
  };
  runInNewContext(ADMIN_FILTER_SCRIPT, {
    document: { querySelector: (selector: string) => (selector === "form.filters" ? form : null) },
    addEventListener: (type: "pageshow", fn: Handler) => listeners[type].push(fn),
    setTimeout: (fn: () => void, ms: number) => { assert.equal(ms, 800); pending = fn; return 1; },
    clearTimeout: () => { pending = null; },
  });
  const change = (target: unknown) => listeners.change.forEach(fn => fn({ target }));
  const pause = () => { const fn = pending; pending = null; fn?.(); };
  // "Terapkan" and its now-empty row hide; both stay for pages without JavaScript.
  assert.deepEqual([apply.hidden, actions.hidden], [true, true]);
  // A month applies after a pause and clears the dates; arrow-key steps collapse into one request.
  month.value = "2026-12"; change(month); month.value = "2026-11"; change(month); month.value = "2026-10"; change(month);
  assert.deepEqual([from.value, to.value, submits], ["", "", 0]);
  pause();
  assert.deepEqual([month.value, submits], ["2026-10", 1]);
  // Typed dates: a partial year or a cleared segment sends nothing; a whole date clears the month and applies.
  from.value = "0002-12-01"; change(from); assert.equal(pending, null);
  from.value = ""; from.validity.badInput = true; change(from); assert.equal(pending, null);
  from.validity.badInput = false;
  from.value = "2026-11-02"; change(from); from.value = "2026-11-25"; change(from);
  assert.equal(month.value, "");
  pause(); assert.equal(submits, 2);
  // Emptying a date applies too.
  to.value = ""; change(to); pause(); assert.equal(submits, 3);
  // A submit (Enter) cancels a pending one, so it is never sent twice.
  month.value = "2026-11"; change(month); listeners.submit.forEach(fn => fn({})); assert.equal(pending, null);
  // Search applies on change and when cleared with ✕, at once.
  q.value = "budi"; change(q); assert.equal(submits, 4);
  listeners.search.forEach(fn => fn({})); assert.equal(submits, 4);
  q.value = ""; listeners.search.forEach(fn => fn({})); assert.equal(submits, 5);
  // Back/forward from the cache restores the server-rendered values.
  listeners.pageshow.forEach(fn => fn({ persisted: false })); assert.equal(resets, 0);
  listeners.pageshow.forEach(fn => fn({ persisted: true })); assert.equal(resets, 1);
  // With an active filter the row keeps its Reset link visible.
  const withReset = { hidden: false, querySelector: (selector: string) => (selector === "a" ? {} : null) };
  const apply2 = { hidden: false, parentElement: withReset };
  runInNewContext(ADMIN_FILTER_SCRIPT, {
    document: { querySelector: () => ({ ...form, querySelector: () => apply2 }) },
    addEventListener: () => {}, setTimeout: () => 1, clearTimeout: () => {},
  });
  assert.deepEqual([apply2.hidden, withReset.hidden], [true, false]);
  // Pages without the filter form are untouched.
  assert.doesNotThrow(() => runInNewContext(ADMIN_FILTER_SCRIPT, { document: { querySelector: () => null }, addEventListener: () => {} }));
});

test("the Daftar header sorts by signup date, newest first, and toggles to oldest first", () => {
  const older = user({ id: "00000000-0000-4000-8000-000000000011", created_at: "2026-10-06T13:24:00Z" });
  const newer = user({ id: "00000000-0000-4000-8000-000000000012", created_at: "2026-12-02T15:51:00Z" });
  const bad = user({ id: "00000000-0000-4000-8000-000000000013", created_at: "not a date" });
  // "lama" (oldest first) is a valid sort; unknown sorts still fall back to newest first.
  assert.equal(parseAdminQuery(new URLSearchParams("sort=lama")).sort, "lama");
  assert.equal(parseAdminQuery(new URLSearchParams("sort=oldest")).sort, "daftar");
  const order = (sort: string) => filterUsers([newer, bad, older], parseAdminQuery(new URLSearchParams(`segment=all&sort=${sort}`))).map(u => u.id.slice(-2));
  assert.deepEqual(order("daftar"), ["12", "11", "13"]);
  assert.deepEqual(order("lama"), ["11", "12", "13"]); // an undated account stays last either way
  const head = (search: string, snapshot?: SnapshotState) => renderAdminPanel({
    users: [older, newer], walletCount: 2, query: parseAdminQuery(new URLSearchParams(search)), page: 1, pages: 1, matches: 2,
    rows: [older, newer].map(match => ({ user: match, wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } })),
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date("2026-12-03T05:00:00Z"), appUrl: "https://salapi.app", snapshot,
  }).value.match(/<table class="users">[^]*?<\/thead>/)?.[0] ?? "";
  // Default: newest first is marked, and clicking flips to oldest first.
  assert.match(head(""), /<th aria-sort="descending"><a class="th-sort" href="\/\?section=users&amp;sort=lama#users" title="Urutkan dari pendaftar terlama">Daftar<span class="th-arrow" aria-hidden="true">↓<\/span><\/a><\/th>/);
  // Oldest first: marked ascending, clicking returns to newest first, other filters kept.
  assert.match(head("segment=all&sort=lama"), /<th aria-sort="ascending"><a class="th-sort" href="\/\?section=users&amp;segment=all#users" title="Urutkan dari pendaftar terbaru">Daftar<span class="th-arrow" aria-hidden="true">↑<\/span><\/a><\/th>/);
  // Another sort active: the header offers newest first, unmarked.
  assert.match(head("sort=masuk"), /<th><a class="th-sort" href="\/\?section=users#users" title="Urutkan dari pendaftar terbaru">Daftar<span class="th-arrow" aria-hidden="true">↕<\/span><\/a><\/th>/);
  // Tx terkirim sorts only when the daily snapshot exists.
  assert.match(head(""), /<th class="num">Tx terkirim<\/th>/);
  const snapshot: SnapshotState = { day: "2026-12-03", capturedAt: "2026-12-03T00:00:00Z", latest: new Map(), weekAgoDay: null, weekAgoAt: null, weekAgo: null };
  assert.match(head("", snapshot), /<th class="num"><a class="th-sort" href="\/\?section=users&amp;sort=tx#users" title="Urutkan dari tx terbanyak">Tx terkirim<span class="th-arrow" aria-hidden="true">↕<\/span><\/a><\/th>/);
  assert.match(head("sort=tx", snapshot), /<th class="num" aria-sort="descending"><a class="th-sort" href="\/\?section=users&amp;sort=tx#users" title="Urutkan dari tx terbanyak">Tx terkirim<span class="th-arrow" aria-hidden="true">↓<\/span><\/a><\/th>/);
});

// --- Gas fee section (lib/admin-gas-fee.ts) ---------------------------------------------------------------------

const gasViewer = { viewerId: adminId, viewerEmail: "admin@salapi.app", appUrl: "https://salapi.app" };
const SPONSOR = "GB7IAQUKOYYIGSPFTVLXU7EVLTQOQ4U6G7KA7DCIRMUJUYGW4WUZRJDU";
const gasTx = (over: Partial<GasFeeTx> = {}): GasFeeTx => ({ hash: "a".repeat(64), at: "2026-12-08T10:54:39Z", ok: true, feeStroops: 7_401n, wallet: address, kind: "fee_bump", ...over });
const gasData = (over: Partial<GasFeeData> = {}): GasFeeData => ({
  mode: "on", sponsor: SPONSOR, capStroops: 25_000_000n, dailyLimit: 50, floorStroops: 1_000_000_000n, signupFloorStroops: 10_000_000_000n,
  account: { nativeStroops: 99_999_899_266n, availableStroops: 99_989_899_266n, sponsoring: 0, baseReserveStroops: 5_000_000n },
  history: { txs: [gasTx()], truncated: false }, handles: new Map([[address, { userId: otherId, username: "ariqhermawan" }]]),
  recordedRead: true, unlanded: 0, now: new Date("2026-12-08T11:00:00Z"), offset: 0, ...over,
});

test("gas fee totals use WIB days, the 24 h and 7 day windows, and rank wallets by fee", () => {
  const now = new Date("2026-12-08T11:00:00Z"); // 18:00 WIB
  const other = "GADGNTUI2GJ4UX2F77FQEYCU4JYBUM4P25RNVDY3WMBFLFH45UIAIB4K";
  const summary = summarizeGasFees([
    gasTx({ at: "2026-12-08T10:56:44Z", feeStroops: 93_333n }),
    gasTx({ at: "2026-12-07T17:00:00Z", feeStroops: 100n, wallet: other }), // 00:00 WIB on 8 Dec: today
    gasTx({ at: "2026-12-07T16:59:59Z", feeStroops: 200n, wallet: other }), // 23:59 WIB on 7 Dec
    gasTx({ at: "2026-12-01T00:00:00Z", feeStroops: 300n, wallet: null, kind: "other" }),
    gasTx({ at: "2026-11-08T16:59:59Z", feeStroops: 999n }), // before the 30-day window
    gasTx({ at: "not a date", feeStroops: 999n }),
  ], now);
  assert.equal(summary.days.length, GAS_FEE_WINDOW_DAYS);
  assert.equal(summary.days.at(-1)?.day, "2026-12-08");
  assert.deepEqual(summary.days.at(-1), { day: "2026-12-08", feeStroops: 93_433n, count: 2 });
  assert.deepEqual(summary.days.at(-2), { day: "2026-12-07", feeStroops: 200n, count: 1 });
  assert.deepEqual(summary.total, { feeStroops: 93_933n, count: 4, wallets: 2 });
  assert.deepEqual(summary.last24h, { feeStroops: 93_633n, count: 3 });
  assert.deepEqual(summary.last7d, { feeStroops: 93_633n, count: 3, reserves: 0 });
  // The window the loader reads opens at 00:00 WIB 29 days back, the first bucket's start.
  assert.equal(new Date(gasFeeWindowStart(now)).toISOString(), "2026-11-08T17:00:00.000Z");
  assert.equal(summary.days[0].day, "2026-11-09");
  // Reserves the sponsor took on: a new wallet 2, a trustline 1, nothing for a failed one or one older than 7 days.
  const reserves = summarizeGasFees([
    gasTx({ kind: "account" }), gasTx({ kind: "trustline" }), gasTx({ kind: "account", ok: false }),
    gasTx({ kind: "account", at: "2026-11-30T00:00:00Z" }),
  ], now);
  assert.equal(reserves.last7d.reserves, 3);
  assert.deepEqual(summary.top.map(row => [row.wallet, row.feeStroops, row.count]), [[address, 93_333n, 1], [other, 300n, 2]]);
});

test("gas fee runway counts the reserves new wallets lock, and hides when the history is partial", () => {
  // One new wallet in 7 days: 100 stroops of fee plus 2 x 0.5 XLM of reserve, against 7.00007 XLM of headroom = 49 days.
  const account = { nativeStroops: 1_080_000_700n, availableStroops: 1_070_000_700n, sponsoring: 2, baseReserveStroops: 5_000_000n };
  const txs = [gasTx({ kind: "account", feeStroops: 100n, wallet: address })];
  assert.match(renderGasFeePanel(gasViewer, gasData({ account, history: { txs, truncated: false } })).value, /cukup ±49 hari dengan rata-rata 7 hari terakhir \(fee dan reserve\)/);
  assert.doesNotMatch(renderGasFeePanel(gasViewer, gasData({ account, history: { txs, truncated: true } })).value, /· cukup/);
  // Unread records: the reserves are unknown, so no runway either.
  assert.doesNotMatch(renderGasFeePanel(gasViewer, gasData({ account, recordedRead: false, history: { txs, truncated: false } })).value, /· cukup/);
});

test("gas fee warns before signups are refused, and names a missing sponsor or unread records", () => {
  // 0.3 XLM above the floor, and 900 XLM: fees still pass, but a new wallet is already refused.
  assert.match(renderGasFeePanel(gasViewer, gasData({ account: { nativeStroops: 9_010_000_000n, availableStroops: 9_000_000_000n, sponsoring: 0, baseReserveStroops: 5_000_000n } })).value,
    /Saldo sponsor menipis: pendaftaran baru berhenti saat sisanya 1\.000 XLM/);
  assert.doesNotMatch(renderGasFeePanel(gasViewer, gasData()).value, /Saldo sponsor menipis/);
  const tight = renderGasFeePanel(gasViewer, gasData({ account: { nativeStroops: 1_010_000_000n, availableStroops: 1_003_000_000n, sponsoring: 0, baseReserveStroops: 5_000_000n } })).value;
  assert.match(tight, /Saldo sponsor menipis: .*tiap wallet baru mengunci 1 XLM.*tetap dibayari sampai batas aman 100 XLM/);
  assert.match(tight, /class="stat warn"/);
  assert.doesNotMatch(tight, /sudah di batas aman/);

  const missing = renderGasFeePanel(gasViewer, gasData({ account: "missing", history: { txs: [], truncated: false } })).value;
  assert.match(missing, /Akun sponsor tidak ada di Testnet \(belum didanai/);
  // With the sponsor off nothing is refused: a neutral refill note, never a refusal.
  for (const account of ["missing" as const, { nativeStroops: 1_010_000_000n, availableStroops: 999_000_000n, sponsoring: 0, baseReserveStroops: 5_000_000n }]) {
    const off = renderGasFeePanel(gasViewer, gasData({ mode: "off", account })).value;
    assert.match(off, /isi ulang dulu sebelum sponsor fee dinyalakan lagi/);
    assert.doesNotMatch(off, /ditolak/);
  }
  assert.match(missing, /<strong>0 XLM<\/strong>/);
  assert.doesNotMatch(missing, /Gagal dimuat|Saldo sponsor menipis|sudah di batas aman/);

  const unrecorded = renderGasFeePanel(gasViewer, gasData({ recordedRead: false, history: { txs: [gasTx({ wallet: null, kind: "other" })], truncated: false } })).value;
  assert.match(unrecorded, /Catatan Salapi \(tabel network_fee_sponsorships\) gagal dimuat/);
  assert.match(unrecorded, /Tidak diketahui/);
  assert.doesNotMatch(unrecorded, /Akun sponsor<\/span>/);
  assert.match(renderGasFeePanel(gasViewer, gasData({ history: { txs: [gasTx({ wallet: null, kind: "other" })], truncated: false } })).value, /Akun sponsor<\/span>/);

  const blind = renderGasFeePanel(gasViewer, gasData({ mode: "unavailable", sponsor: null, capStroops: null, account: null, history: null, unlanded: null })).value;
  assert.match(blind, /Alamat sponsor belum diatur/);
  assert.match(blind, /Sponsor tidak tersedia · 50 transaksi per wallet/);
  assert.doesNotMatch(blind, /maks|0 transaksi · 0 wallet/);
});

test("gas fee runway divides the headroom by the last 7 days' daily average", () => {
  assert.equal(runwayDays(70_000_000n, 7_000_000n), 70n);
  assert.equal(runwayDays(-5n, 7_000_000n), 0n);
  assert.equal(runwayDays(70_000_000n, 0n), null);
});

test("gas fee XLM keeps every stroop of one fee and rounds summaries", () => {
  assert.equal(gasXlm(7_401n), "0,0007401");
  assert.equal(gasXlm(100_000_000n), "10");
  assert.equal(gasXlm(0n), "0");
  assert.equal(gasXlm(25_000_000n, 2), "2,50");
  assert.equal(gasXlm(99_999_899_266n, 2), "9.999,99");
  assert.equal(gasXlm(1_000_000_000n, 0), "100");
});

test("the gas fee section links users, escapes data and names what it could not read", () => {
  const page = renderGasFeePanel(gasViewer, gasData()).value;
  assert.match(page, /<h1>Gas fee<\/h1>/);
  assert.match(page, /href="\/\?user=00000000-0000-4000-8000-0000000000bb"><strong>@ariqhermawan<\/strong>/);
  assert.match(page, /0,0007401 XLM/);
  assert.match(page, /9\.999,99 XLM/);
  assert.match(page, /maks 2,50 XLM per transaksi · 50 transaksi per wallet per 24 jam/);
  assert.match(page, /https:\/\/stellar\.expert\/explorer\/testnet\/tx\/a{64}/);
  assert.match(page, /href="\/\?section=gas-fee">Gas fee<\/a>/);
  assert.doesNotMatch(page, /notice warn/);
  assert.match(page, /cukup lebih dari setahun dengan rata-rata 7 hari terakhir/);
  const short = gasData({ account: { nativeStroops: 1_010_074_010n, availableStroops: 1_000_074_010n, sponsoring: 0, baseReserveStroops: 5_000_000n } });
  assert.match(renderGasFeePanel(gasViewer, short).value, /cukup ±70 hari dengan rata-rata 7 hari terakhir/);

  const hostile = renderGasFeePanel(gasViewer, gasData({ handles: new Map([[address, { userId: otherId, username: "<img src=x onerror=alert(1)>" }]]) })).value;
  assert.doesNotMatch(hostile, /<img src=x/);
  assert.match(hostile, /@&lt;img src=x onerror=alert\(1\)&gt;/);

  const blind = renderGasFeePanel(gasViewer, gasData({ account: null, history: null, unlanded: null })).value;
  assert.match(blind, /Gagal dimuat/);
  assert.match(blind, /Riwayat transaksi sponsor tidak bisa dibaca dari Horizon/);

  assert.match(renderGasFeePanel(gasViewer, gasData({ mode: "off" })).value, /Sponsor fee sedang mati/);
  assert.match(renderGasFeePanel(gasViewer, gasData({ mode: "unavailable" })).value, /tidak bisa dipakai/);
  const low = renderGasFeePanel(gasViewer, gasData({ account: { nativeStroops: 1_010_000_000n, availableStroops: 999_000_000n, sponsoring: 3, baseReserveStroops: 5_000_000n } })).value;
  assert.match(low, /Saldo sponsor sudah di batas aman/);
  assert.match(low, /1,50 XLM<\/strong>/); // 3 sponsored entries x 0.5 XLM locked
  assert.match(renderGasFeePanel(gasViewer, gasData({ unlanded: 2 })).value, /<b>2<\/b> transaksi tercatat di Salapi/);
  assert.match(renderGasFeePanel(gasViewer, gasData({ history: { txs: [gasTx()], truncated: true } })).value, /Hanya 1 transaksi terbaru yang dibaca/);
});

test("gas fee history pages by 50 and a stale offset shows the last page", () => {
  const txs = Array.from({ length: 120 }, (_, i) => gasTx({ hash: i.toString(16).padStart(64, "0"), at: new Date(Date.parse("2026-12-08T10:00:00Z") - i * 60_000).toISOString() }));
  const first = renderGasFeePanel(gasViewer, gasData({ history: { txs, truncated: false } })).value;
  assert.match(first, /1–50 dari 120/);
  assert.match(first, /href="\/\?section=gas-fee&amp;offset=50">Lebih lama/);
  assert.doesNotMatch(first, /Lebih baru/);
  const stale = renderGasFeePanel(gasViewer, gasData({ history: { txs, truncated: false }, offset: 9_000 })).value;
  assert.match(stale, /101–120 dari 120/);
  assert.match(stale, /href="\/\?section=gas-fee&amp;offset=50">← Lebih baru/);
  assert.equal(adminGasFeeUrl(), "/?section=gas-fee");
});

// ---------------------------------------------------------------- devices (board farreledwin/salapi#20)

const UA = {
  androidChrome: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1.1 Mobile/15E148 Safari/604.1",
  iphoneApp: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
  windowsChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windowsEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 356.0.0.24.84 (iPhone15,2; iOS 18_0; en_US; en; scale=3.00; 1179x2556; 657396232)",
  webview: "Mozilla/5.0 (Linux; Android 13; 2201117TG Build/TKQ1.221114.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36",
  miui: "Mozilla/5.0 (Linux; Android 12; M2101K6G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.5.10-gn",
  headless: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
  googlebot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  cubot: "Mozilla/5.0 (Linux; Android 11; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  androidTablet: "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
};

test("the user-agent reader names device type, OS and browser, and never takes a phone brand for a bot", () => {
  const read = (agent: string) => { const d = parseUserAgent(agent); return [d.kind, d.os, d.osVersion, d.browser, d.browserVersion, d.model].join("|"); };
  // Chrome's reduced agent freezes "Android 10; K": neither the version nor the model is the phone's.
  assert.equal(read(UA.androidChrome), "phone|Android||Chrome|131|");
  assert.equal(read(UA.samsung), "phone|Android|14|Samsung Internet|26|SAMSUNG SM-A546E");
  assert.equal(read(UA.iphoneSafari), "phone|iOS|18.1|Safari|18|");
  // Safari's engine without its token: a home-screen web app or another app's web view.
  assert.equal(read(UA.iphoneApp), "phone|iOS|17.5|iOS WebView||");
  assert.equal(read(UA.ipad), "tablet|iPadOS|17.2|Safari|17|");
  assert.equal(read(UA.windowsChrome), "desktop|Windows|10/11|Chrome|131|");
  assert.equal(read(UA.windowsEdge), "desktop|Windows|10/11|Edge|131|");
  // Every Mac browser freezes 10.15.7, so no version is claimed.
  assert.equal(read(UA.macSafari), "desktop|macOS||Safari|18|");
  assert.equal(read(UA.linuxFirefox), "desktop|Linux||Firefox|133|");
  assert.equal(read(UA.instagram), "phone|iOS|18.0|Instagram (in-app)|356|");
  assert.equal(read(UA.webview), "phone|Android|13|Android WebView|131|2201117TG");
  assert.equal(read(UA.miui), "phone|Android|12|Mi Browser|14|M2101K6G");
  assert.equal(read(UA.androidTablet), "tablet|Android|14|Chrome|131|SM-X710");
  assert.equal(read(UA.chromebook), "desktop|ChromeOS||Chrome|131|");
  assert.equal(read(UA.iphoneChrome), "phone|iOS|18.1|Chrome|131|");
  // Automation and crawlers are flagged; a Cubot phone is a phone.
  assert.equal(read(UA.headless), "bot|Linux||Headless Chrome|131|");
  assert.equal(parseUserAgent(UA.googlebot).kind, "bot");
  assert.equal(parseUserAgent("curl/8.4.0").kind, "bot");
  assert.equal(parseUserAgent("node").kind, "bot");
  assert.equal(read(UA.cubot), "phone|Android|11|Chrome|120|CUBOT X30");
  assert.equal(read(""), "unknown|Lainnya||Lainnya||");
  assert.equal(read("x".repeat(5000)), "unknown|Lainnya||Lainnya||");
});

test("stored agents are trimmed, capped at 512 characters and free of control characters", () => {
  assert.equal(normalizeUserAgent(`  ${UA.iphoneSafari}  `), UA.iphoneSafari);
  assert.equal(normalizeUserAgent("a".repeat(600))?.length, 512);
  assert.equal(normalizeUserAgent("Mozilla/5.0\nX-Injected: 1"), null);
  assert.equal(normalizeUserAgent("   "), null);
  assert.equal(normalizeUserAgent(null), null);
  assert.equal(normalizeUserAgent(42), null);
});

const device = (userId: string, agent: string, firstSeenAt: string, over: Partial<UserDevice> = {}): UserDevice =>
  ({ userId, deviceKey: `${agent.length.toString(16)}${firstSeenAt}`, userAgent: agent, firstSeenAt, lastSeenAt: firstSeenAt, source: "sign_in", ...over });

test("the device summary counts each account once by its first device, plus distinct devices and bots", () => {
  const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003", "00000000-0000-4000-8000-000000000004"];
  const devices = devicesByUser([
    // Account 1 signed up on a Samsung phone, then also used a Windows laptop: counted as Android, 2 devices.
    device(ids[0].toUpperCase(), UA.windowsChrome, "2026-12-05T00:00:00Z"),
    device(ids[0], UA.samsung, "2026-12-01T00:00:00Z"),
    device(ids[1], UA.iphoneSafari, "2026-12-02T00:00:00Z"),
    device(ids[2], UA.headless, "2026-12-03T00:00:00Z"),
    device("00000000-0000-4000-8000-0000000000ff", UA.macSafari, "2026-12-03T00:00:00Z"), // not in view
  ]);
  assert.deepEqual(devices.get(ids[0])!.map(row => row.userAgent), [UA.samsung, UA.windowsChrome]); // first seen first, ids lowercased
  const summary = summarizeDevices([...ids, ids[1].toUpperCase()], devices);
  assert.equal(summary.accounts, 4); // a repeated id counts once
  assert.equal(summary.recorded, 3);
  assert.equal(summary.devices, 4);
  assert.equal(summary.multiDevice, 1);
  assert.equal(summary.bots, 1);
  assert.deepEqual(summary.byKind, [{ label: "Ponsel", count: 2 }, { label: "Bot / otomasi", count: 1 }]);
  assert.deepEqual(summary.byOs, [{ label: "Android 14", count: 1 }, { label: "iOS 18", count: 1 }, { label: "Linux", count: 1 }]);
  assert.deepEqual(summary.byBrowser, [{ label: "Headless Chrome", count: 1 }, { label: "Safari", count: 1 }, { label: "Samsung Internet", count: 1 }]);
  // A long tail folds into one "Lainnya" row, merged with agents nothing recognised.
  const many = devicesByUser([UA.androidChrome, UA.samsung, UA.iphoneSafari, UA.ipad, UA.windowsChrome, UA.macSafari, UA.linuxFirefox, "???"]
    .map((agent, i) => device(`00000000-0000-4000-8000-00000000010${i}`, agent, "2026-12-01T00:00:00Z")));
  const os = summarizeDevices(many.keys(), many, 4).byOs;
  assert.equal(os.length, 4);
  assert.deepEqual(os.at(-1), { label: "Lainnya", count: 5 });
  assert.equal(os.reduce((sum, row) => sum + row.count, 0), 8);
  assert.deepEqual(summarizeDevices([], new Map()), { accounts: 0, recorded: 0, devices: 0, multiDevice: 0, bots: 0, byKind: [], byOs: [], byBrowser: [] });
});

const devicePanel = (devices: ReadonlyMap<string, readonly UserDevice[]> | null | undefined, query: Partial<AdminQuery> = {}, people?: AdminAuthUser[]) => {
  const users = people ?? [user({ id: adminId, email: "first@gmail.com", created_at: "2026-12-02T03:00:00Z" }), user({ email: "second@gmail.com", created_at: "2026-12-03T03:00:00Z" })];
  return renderAdminDocument("Admin", renderAdminPanel({
    users, walletCount: 2, rows: users.map(u => ({ user: u, wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }) as AdminAccountRow),
    query: { segment: "real", q: "", page: 1, month: "2026-12", sort: "daftar", ...query }, page: 1, pages: 1, matches: 2,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date("2026-12-17T05:00:00Z"), appUrl: "https://salapi.app", devices,
  }));
};

test("the Users section shows each account's first device and the filter's device breakdown, escaped", () => {
  const hostile = `${UA.androidChrome} <script>alert(1)</script>"`;
  const page = devicePanel(devicesByUser([
    device(adminId, UA.iphoneSafari, "2026-12-02T03:01:00Z"), device(adminId, UA.windowsChrome, "2026-12-04T00:00:00Z"),
    device(otherId, hostile, "2026-12-03T03:01:00Z"),
  ]));
  assert.doesNotMatch(page, /<script>alert/);
  assert.match(page, /<th>Akun<\/th><th>Perangkat<\/th><th>Username<\/th>/);
  assert.match(page, /<td data-label="Perangkat" title="Mozilla\/5\.0 \(iPhone[^"]*"><span class="strong">Ponsel<\/span> · iOS 18\.1\s*<small>Safari 18<\/small><small>\+1 perangkat lain<\/small><\/td>/);
  assert.match(page, /title="Mozilla\/5\.0 \(Linux; Android 10; K\)[^"]*&lt;script&gt;alert\(1\)&lt;\/script&gt;&quot;"><span class="strong">Ponsel<\/span> · Android\s*<small>Chrome 131<\/small><\/td>/);
  // The breakdown follows the filter in view and says so.
  assert.match(page, /<span class="eyebrow">PERANGKAT · Akun asli · Des 2026<\/span>/);
  assert.match(page, /<b>2<\/b> dari 2 akun terekam/);
  assert.match(page, /<b>3<\/b> perangkat unik/);
  assert.match(page, /<b>1<\/b> akun &gt;1 perangkat/);
  assert.match(page, /<span class="chip-stat"><b>0<\/b> bot \/ otomasi/);
  assert.match(page, /<span class="eyebrow">Jenis perangkat<\/span>\s*<ul><li><span class="dev-label">Ponsel<\/span><span class="dev-bar" aria-hidden="true"><i style="width:100\.0%"><\/i><\/span><b>2<\/b><small>100%<\/small><\/li><\/ul>/);
  assert.match(page, /<span class="dev-label">iOS 18<\/span>.*?<b>1<\/b><small>50%<\/small>/);
  assert.match(page, /alamat IP tidak disimpan/);
  // A search narrows the breakdown to what is listed.
  assert.match(devicePanel(new Map(), { q: "second", month: "" }), /PERANGKAT · Akun asli · semua waktu · cari &quot;second&quot;<\/span>[\s\S]*<b>0<\/b> dari 1 akun terekam[\s\S]*Belum ada perangkat terekam untuk akun asli di filter ini/);
  assert.match(devicePanel(new Map(), { month: "" }), /PERANGKAT · Akun asli · semua waktu/);
  assert.match(devicePanel(new Map()), /<td data-label="Perangkat"><span class="muted">Belum terekam<\/span><\/td>/);
});

test("the device breakdown is of real people, whichever segment is open", () => {
  const people = [user({ id: adminId }), user({ email: "bot@salapi.invalid" })], devices = devicesByUser([device(adminId, UA.iphoneSafari, "2026-12-02T03:01:00Z"), device(otherId, UA.windowsChrome, "2026-12-02T03:01:00Z")]);
  for (const segment of ["real", "all", "qa"] as const) {
    const page = devicePanel(devices, { segment, month: "" }, people), report = page.slice(page.indexOf('class="devices"'), page.indexOf("</section>", page.indexOf('class="devices"')));
    assert.match(report, /PERANGKAT · Akun asli · semua waktu/, segment); assert.match(report, /<b>1<\/b> dari 1 akun terekam/); assert.match(report, /iOS 18/); assert.doesNotMatch(report, /Windows/);
  }
});

test("without the device table the panel says so and still renders; without device data it shows no device UI", () => {
  const missing = devicePanel(null);
  assert.match(missing, /Data perangkat belum tersedia: tabel perangkat belum ada di database atau gagal dibaca/);
  assert.match(missing, /<td data-label="Perangkat"><span class="muted">Belum tersedia<\/span><\/td>/);
  assert.match(missing, /first@gmail\.com/);
  const none = devicePanel(undefined);
  assert.doesNotMatch(none, /Perangkat|class="devices"/);
  assert.match(none, /<th>Akun<\/th><th>Username<\/th>/);
});

test("the detail page lists every device with first and last seen, and says when there is none", () => {
  const detail = (devices: readonly UserDevice[] | null | undefined) => renderAdminDocument("Admin", renderAdminUserDetail({
    viewerId: adminId, viewerEmail: null, appUrl: "https://salapi.app", isAdmin: false, handles: new Map(), devices,
    detail: {
      row: { user: user(), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } },
      balances: { status: "none" }, activity: { status: "none" }, donations: { status: "none" }, campaigns: { status: "none" },
      arisanRooms: { status: "none" }, history: { status: "none" },
    },
  }));
  const page = detail([device(otherId, UA.samsung, "2026-12-01T03:00:00Z", { lastSeenAt: "2026-12-10T03:00:00Z" }),
    device(otherId, `${UA.headless}<b>`, "2026-12-02T03:00:00Z", { source: "auth_session" })]);
  assert.match(page, /<h2 id="devices-title">Perangkat yang dipakai<\/h2><\/div><span class="tag">2 perangkat<\/span>/);
  assert.match(page, /<span class="strong">Ponsel<\/span><small>SAMSUNG SM-A546E<\/small>/);
  assert.match(page, /<td data-label="Sistem operasi">Android 14<\/td>\s*<td data-label="Browser">Samsung Internet 26<\/td>\s*<td data-label="Pertama terlihat \(WIB\)">1 Des/);
  assert.match(page, /<td data-label="Terakhir terlihat \(WIB\)">10 Des/);
  assert.match(page, /<td data-label="Sumber">Saat masuk<\/td>/);
  assert.match(page, /<span class="strong warn">Bot \/ otomasi<\/span>/);
  assert.match(page, /<td data-label="Sumber">Sesi Auth<\/td>/);
  assert.match(page, /HeadlessChrome\/131\.0\.0\.0 Safari\/537\.36&lt;b&gt;/);
  assert.match(detail([]), /Belum ada perangkat terekam\./);
  assert.match(detail(null), /Data perangkat belum tersedia/);
  assert.doesNotMatch(detail(undefined), /devices-title/);
});

test("the Excel export adds first device, OS, browser and device count, and the device breakdown", () => {
  const rows: AdminAccountRow[] = [
    { user: user({ id: adminId, email: "a@gmail.com", created_at: "2026-12-02T03:00:00Z" }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "ok", value: 2 } },
    { user: user({ email: "b@gmail.com", created_at: "2026-12-03T03:00:00Z" }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "ok", value: 0 } },
  ];
  const devices = devicesByUser([device(adminId, UA.samsung, "2026-12-02T03:00:00Z"), device(adminId, UA.windowsChrome, "2026-12-05T03:00:00Z")]);
  const parts = unzip(adminUsersXlsx(rows, new Set(), new Date("2026-12-17T05:00:00Z"), { month: "2026-12" }, devices));
  const sheet = parts.get("xl/worksheets/sheet1.xml")!;
  assert.match(parts.get("xl/workbook.xml")!, /'Akun asli'!\$A\$1:\$N\$3/);
  assert.match(sheet, /<autoFilter ref="A1:N3"\/>/);
  for (const [i, title] of ["Perangkat pertama", "Sistem operasi", "Browser", "Jumlah perangkat"].entries())
    assert.match(sheet, new RegExp(`<c r="${String.fromCharCode(75 + i)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${title}</t>`));
  assert.match(sheet, /<c r="K2" t="inlineStr"><is><t xml:space="preserve">Ponsel<\/t><\/is><\/c><c r="L2" t="inlineStr"><is><t xml:space="preserve">Android 14<\/t><\/is><\/c><c r="M2" t="inlineStr"><is><t xml:space="preserve">Samsung Internet 26<\/t><\/is><\/c><c r="N2" s="5"><v>2<\/v><\/c>/);
  assert.match(sheet, /<c r="K3" t="inlineStr"><is><t xml:space="preserve">belum terekam<\/t><\/is><\/c><c r="N3" s="5"><v>0<\/v><\/c>/);
  const summary = parts.get("xl/worksheets/sheet2.xml")!;
  assert.match(summary, /Akun dengan perangkat terekam<\/t><\/is><\/c><c r="B\d+" s="5"><v>1<\/v>/);
  assert.match(summary, /Perangkat unik<\/t><\/is><\/c><c r="B\d+" s="5"><v>2<\/v>/);
  assert.match(summary, /Akun dengan &gt;1 perangkat<\/t><\/is><\/c><c r="B\d+" s="5"><v>1<\/v>/);
  assert.match(summary, /Jenis perangkat<\/t>[\s\S]*Ponsel<\/t><\/is><\/c><c r="B\d+" s="5"><v>1<\/v>/);
  // Unavailable device data is said in the summary; the columns stay as before.
  const missing = unzip(adminUsersXlsx(rows, new Set(), new Date("2026-12-17T05:00:00Z"), {}, null));
  assert.match(missing.get("xl/worksheets/sheet1.xml")!, /<autoFilter ref="A1:J3"\/>/);
  assert.match(missing.get("xl/worksheets/sheet2.xml")!, /Data perangkat<\/t><\/is><\/c><c r="B\d+" t="inlineStr"><is><t xml:space="preserve">belum tersedia<\/t>/);
});

// lib/server/userDevices.ts with a mocked Supabase client and next/server's after().
function userDevicesModule(o: { today?: number; rows?: Record<string, unknown>[]; readError?: boolean; rpcError?: boolean; rpcThrows?: boolean } = {}) {
  const calls = { rpc: [] as [string, unknown][], after: [] as (() => Promise<void>)[], ranges: [] as [number, number][], order: [] as string[] };
  const rows = o.rows ?? [];
  const api = appRequire({ globals: { console: { error() {} } }, stubs: {
    "next/server": { after(task: () => Promise<void>) { calls.after.push(task); } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({
      rpc(fn: string, args?: unknown) {
        calls.rpc.push([fn, args]);
        if (o.rpcThrows) throw Error("network");
        return Promise.resolve(o.rpcError ? { data: null, error: { code: "PGRST202" } } : { data: fn === "capture_session_devices" ? 3 : null, error: null });
      },
      from(table: string) {
        assert.equal(table, "user_devices");
        const chain = {
          select(columns: string, options?: unknown) {
            if (options) return { eq: (column: string, id: string) => ({ gte: async (since: string, at: string) => {
              assert.deepEqual([column, id, since], ["user_id", adminId, "first_seen_at"]);
              assert.ok(Math.abs(Date.now() - Date.parse(at) - 86_400_000) < 5_000);
              return { count: o.today ?? 0, error: null };
            } }) };
            assert.equal(columns, "user_id, device_key, user_agent, first_seen_at, last_seen_at, source"); return chain;
          },
          order(column: string) { calls.order.push(column); return chain; },
          range(from: number, to: number) {
            calls.ranges.push([from, to]);
            return Promise.resolve(o.readError ? { data: null, error: { code: "42P01" } } : { data: rows.slice(from, to + 1), error: null });
          },
        };
        return chain;
      },
    }) },
  } })<{ recordSignInDevice(id: unknown, agent: unknown): boolean; captureSessionDevices(): Promise<number | null>; loadUserDevices(): Promise<UserDevice[] | null> }>("@/lib/server/userDevices");
  return { api, calls };
}

test("a sign-in's browser is recorded after the response, only for a real account id and a clean agent", async () => {
  const { api, calls } = userDevicesModule();
  assert.equal(api.recordSignInDevice(adminId.toUpperCase(), `  ${UA.iphoneSafari} `), true);
  assert.equal(calls.rpc.length, 0); // nothing runs before the response
  await calls.after[0]();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.rpc)), [["record_user_device", { p_user_id: adminId, p_user_agent: UA.iphoneSafari }]]);
  assert.equal(api.recordSignInDevice("not-a-uuid", UA.iphoneSafari), false);
  assert.equal(api.recordSignInDevice(undefined, UA.iphoneSafari), false);
  assert.equal(api.recordSignInDevice(adminId, null), false);
  assert.equal(api.recordSignInDevice(adminId, "bad\r\nagent"), false);
  assert.equal(calls.after.length, 1);
  // Ten new browsers in a day are kept; the next one signs in the same, unrecorded.
  for (const [today, kept] of [[9, 1], [10, 0]]) {
    const busy = userDevicesModule({ today });
    assert.equal(busy.api.recordSignInDevice(adminId, UA.samsung), true);
    await busy.calls.after[0]();
    assert.equal(busy.calls.rpc.length, kept);
  }
  // A failed write is logged, never thrown into the sign-in.
  const failing = userDevicesModule({ rpcError: true });
  assert.equal(failing.api.recordSignInDevice(adminId, UA.samsung), true);
  await failing.calls.after[0]();
});

test("loading devices captures live sessions after the answer, pages through the table, and reports a missing table as null", async () => {
  const stored = Array.from({ length: 1001 }, (_, i) => ({ user_id: adminId, device_key: i.toString(16).padStart(64, "0"), user_agent: UA.samsung,
    first_seen_at: "2026-12-01T00:00:00+00:00", last_seen_at: "2026-12-02T00:00:00+00:00", source: i ? "auth_session" : "sign_in" }));
  stored.push({ user_id: adminId, device_key: "f".repeat(64), user_agent: "bad\nagent", first_seen_at: "x", last_seen_at: "x", source: "sign_in" });
  const { api, calls } = userDevicesModule({ rows: stored });
  const devices = await api.loadUserDevices();
  // The page never waits for the capture: it is handed to after(), and what it finds shows on the next opening.
  assert.deepEqual(calls.rpc, []);
  await calls.after[0]();
  assert.equal(calls.rpc[0][0], "capture_session_devices");
  assert.deepEqual(calls.ranges, [[0, 999], [1000, 1999]]);
  assert.deepEqual(calls.order, ["user_id", "device_key", "user_id", "device_key"]);
  assert.equal(devices!.length, 1001); // the malformed agent is dropped
  assert.deepEqual(JSON.parse(JSON.stringify(devices![0])), { userId: adminId, deviceKey: "0".repeat(64), userAgent: UA.samsung, firstSeenAt: "2026-12-01T00:00:00+00:00", lastSeenAt: "2026-12-02T00:00:00+00:00", source: "sign_in" });
  assert.equal(devices![1].source, "auth_session");
  assert.equal(await api.captureSessionDevices(), 3);
  // Before the migration: the capture fails and the read fails, so the panel gets null (unavailable), never a throw.
  const missing = userDevicesModule({ rpcError: true, readError: true });
  assert.equal(await missing.api.loadUserDevices(), null);
  assert.equal(await missing.api.captureSessionDevices(), null);
  assert.equal(await userDevicesModule({ rpcThrows: true }).api.captureSessionDevices(), null);
  // A failed capture still shows what is stored.
  assert.equal((await userDevicesModule({ rpcError: true, rows: stored.slice(0, 2) }).api.loadUserDevices())!.length, 2);
});

test("the device migration is additive, server-only and stores no IP address", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261217150000_user_devices.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.user_devices/);
  assert.match(sql, /references auth\.users \(id\) on delete cascade/);
  assert.match(sql, /alter table public\.user_devices enable row level security;/);
  assert.match(sql, /revoke all on public\.user_devices from public, anon, authenticated, service_role;\s*grant select on public\.user_devices to service_role;/);
  for (const fn of ["record_user_device\\(uuid, text\\)", "capture_session_devices\\(\\)"]) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn} from public, anon, authenticated;`));
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn} to service_role;`));
  }
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /\bip\b|inet/i);
  assert.doesNotMatch(sql, /\b(drop|truncate|alter table (?!public\.user_devices enable))\b/i);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /\b(update|delete)\s+(auth|public)\.(?!user_devices)/i);
});

test("both Google sign-in endpoints record the browser, and the snapshot cron captures sessions", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../app/auth/callback/route.ts"), /recordSignInDevice\(data\?\.user\?\.id, request\.headers\.get\("user-agent"\)\);/);
  assert.match(read("../app/google-signin-actions.ts"), /recordSignInDevice\(data\.user\.id, requestHeaders\.get\("user-agent"\)\);/);
  assert.match(read("../app/api/cron/admin-snapshot/route.ts"), /captureSessionDevices\(\)\.catch\(\(\) => null\)/);
  assert.match(read("../app/admin/route.ts"), /loadUserDevices\(\)\.catch\(\(\) => null\)/);
});

// ---- Receipts (D4 Send receipts, admin.salapi.app/?section=receipts): read-only cross-check of a Send against Testnet.
const RECIPIENT = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const receiptId = "99306702-2ea0-415a-97f5-789ab100fa3b";
const receiptRow = (over: Partial<AdminReceiptRow> = {}): AdminReceiptRow => ({
  id: receiptId, ownerId: otherId, username: "farrel", wallet: address, asset: "USDC", method: "transfer",
  recipient: RECIPIENT, recipientUsername: "jamamam", amountUnits: "10000000", maxFeeStroops: "12168",
  feeChargedStroops: "7372", feePayer: SPONSOR, hash: "7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04",
  innerHash: "01d7fbfdc23ed073fe2045b3bc0f2e715c667dd8953798181c006ef3514d6bde", ledger: 6301708, status: "confirmed",
  maxTime: "2026-12-17T18:34:49Z", createdAt: "2026-12-17T18:29:49Z", updatedAt: "2026-12-17T18:29:56Z", ...over,
});

test("receipts: amounts keep 7 decimals without floats, and the search names a hash, wallet, username or receipt", () => {
  assert.equal(sevenDecimals("10000000"), "1,00");
  assert.equal(sevenDecimals("7372"), "0,0007372");
  assert.equal(sevenDecimals("123456789012345678901234567890"), "12.345.678.901.234.567.890.123,456789");
  assert.equal(sevenDecimals("-1"), "");
  assert.deepEqual(parseReceiptSearch(" 7EDD94D1E7EF2E3C317B1113B134585CF8A3E42F1324BAE5E9B2723A16D46D04 "), { kind: "hash", value: "7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04" });
  assert.deepEqual(parseReceiptSearch(RECIPIENT.toLowerCase()), { kind: "wallet", value: RECIPIENT });
  assert.deepEqual(parseReceiptSearch("@JamaMam"), { kind: "username", value: "jamamam" });
  assert.deepEqual(parseReceiptSearch(receiptId.toUpperCase()), { kind: "receipt", value: receiptId });
  // Anything else is refused, so nothing a person types reaches the database filter.
  for (const bad of ["", "ab", "x".repeat(33), "a,b", "status.eq.confirmed", "jam mam", "@", "G" + "A".repeat(54), "%"]) assert.equal(parseReceiptSearch(bad), null, bad);
  assert.deepEqual(adminReceiptsFilter(new URLSearchParams("section=receipts&state=attention&q=%20@jamamam%20&offset=50")), { state: "attention", q: "@jamamam", offset: 50 });
  assert.deepEqual(adminReceiptsFilter(new URLSearchParams("state=nope&offset=-1")), {});
  assert.equal(adminReceiptsUrl({ state: "confirmed", q: "@jamamam", offset: 50 }), "/?section=receipts&state=confirmed&q=%40jamamam&offset=50");
});

test("receipts: the list puts what needs a look first, links the chain, escapes account data and changes nothing", () => {
  const page = renderReceiptsPanel(gasViewer, {
    rows: [receiptRow({ status: "pending", feeChargedStroops: "", feePayer: "", ledger: null, username: "<script>x</script>" }), receiptRow({ method: "tip", asset: "XLM" })],
    counts: { submitting: 1, pending: 2, confirmed: 5, failed: 1, expired: 0 }, filter: { state: "attention" }, more: true,
  }).value;
  assert.match(page, /<a href="\/\?section=receipts&amp;state=attention" aria-current="page">Perlu dicek <span>4<\/span><\/a>/);
  assert.match(page, /Terkonfirmasi <span>5<\/span>/); assert.match(page, /Semua <span>9<\/span>/);
  assert.match(page, /<strong>1,00 USDC<\/strong><small>Send<\/small>/);
  assert.match(page, /<strong>1,00 XLM<\/strong><small>Tip ke organizer<\/small>/);
  assert.match(page, /class="pill report-status under_review">Menunggu</);
  assert.match(page, /href="https:\/\/stellar\.expert\/explorer\/testnet\/tx\/7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04"/);
  assert.match(page, /href="\/\?section=receipts&amp;receipt=99306702-2ea0-415a-97f5-789ab100fa3b">Detail</);
  assert.match(page, /@jamamam/); assert.match(page, /&lt;script&gt;/); assert.doesNotMatch(page, /<script>x/);
  assert.match(page, /href="\/api\/admin\/receipts\/export">Download CSV</);
  assert.match(page, /Lebih lama →/);
  // Read-only: a search form (GET) and links, never a form that posts.
  assert.doesNotMatch(page, /method="post"/i);
  assert.match(page, /<form class="filters" method="get" action="\/" role="search"/);
  assert.match(page, /<a aria-current="page" href="\/\?section=receipts&amp;state=attention">Receipts<\/a>/, "in the menu");
  for (const [error, text] of [["missing", "Tabel receipt belum ada"], ["unavailable", "Receipt tidak tersedia"], ["invalid_search", "Pencarian tidak dikenali"]] as const)
    assert.match(renderReceiptsPanel(gasViewer, { error, filter: { q: "x" } }).value, new RegExp(text));
  assert.match(renderReceiptsPanel(gasViewer, { rows: [], counts: null, filter: { state: "attention" } }).value, /Tidak ada receipt yang perlu dicek\./);
});

test("receipts: the detail shows the reviewed ceiling apart from the fee charged, who paid it, and every status change", () => {
  const detail = renderReceiptDetail(gasViewer, { row: receiptRow(), events: [
    { from: null, to: "submitting", rpcStatus: null, ledger: null, reason: null, at: "2026-12-17T18:29:49Z" },
    { from: "submitting", to: "pending", rpcStatus: "PENDING", ledger: null, reason: null, at: "2026-12-17T18:29:51Z" },
    { from: "pending", to: "pending", rpcStatus: "NOT_FOUND", ledger: null, reason: "not_found_within_time_bounds", at: "2026-12-17T18:29:53Z" },
    { from: "pending", to: "confirmed", rpcStatus: "SUCCESS", ledger: 6301708, reason: null, at: "2026-12-17T18:29:56Z" },
  ] }).value;
  assert.match(detail, /<dt>Fee maksimal \(review\)<\/dt><dd>0,0012168 XLM<\/dd>/);
  assert.match(detail, /<dt>Fee dipotong<\/dt><dd>0,0007372 XLM<\/dd>/);
  assert.match(detail, /<dt>Pembayar fee<\/dt><dd>Sponsor · <a href="https:\/\/stellar\.expert\/explorer\/testnet\/account\/GB7IAQUKOYYIGSPFTVLXU7EVLTQOQ4U6G7KA7DCIRMUJUYGW4WUZRJDU"/);
  assert.match(detail, /<code>01d7fbfdc23ed073fe2045b3bc0f2e715c667dd8953798181c006ef3514d6bde<\/code>/);
  assert.match(detail, /Menunggu → <strong>Menunggu<\/strong><\/td>\s*<td data-label="RPC">NOT_FOUND<\/td>\s*<td data-label="Ledger">—<\/td>\s*<td data-label="Keterangan">Belum ditemukan, masih dalam batas waktu/);
  assert.match(detail, /Menunggu → <strong>Terkonfirmasi<\/strong><\/td>\s*<td data-label="RPC">SUCCESS<\/td>\s*<td data-label="Ledger">6301708/);
  assert.ok(detail.indexOf("Sedang dikirim") < detail.indexOf("Terkonfirmasi</strong>"), "oldest first");
  assert.doesNotMatch(detail, /method="post"/i);
  // A wallet that paid its own fee, an older fee-bumped receipt with no payer, and one not settled yet.
  assert.match(renderReceiptDetail(gasViewer, { row: receiptRow({ feePayer: address, innerHash: null }), events: [] }).value, /<dd>Wallet pengirim · /);
  assert.match(renderReceiptDetail(gasViewer, { row: receiptRow({ feePayer: "" }), events: null }).value, /Tidak tercatat \(receipt lama dengan fee bump\)[\s\S]*Riwayat tidak tersedia/);
  assert.match(renderReceiptDetail(gasViewer, { row: receiptRow({ status: "pending", feeChargedStroops: "", feePayer: "" }), events: [] }).value, /Belum ada \(belum selesai di chain\)/);
  assert.match(renderReceiptDetail(gasViewer, { error: "not_found" }).value, /Receipt ini tidak ada\./);
});

function receiptsModule(o: { tables?: Record<string, Record<string, unknown>[] | "missing" | "error">; preview?: boolean } = {}) {
  const calls: { table: string; ops: [string, ...unknown[]][] }[] = [];
  const tables = o.tables ?? {};
  const builder = (table: string) => {
    const entry = { table, ops: [] as [string, ...unknown[]][] };
    calls.push(entry);
    const self: Record<string, unknown> = {};
    for (const op of ["select", "eq", "in", "or", "order", "range", "limit", "abortSignal"]) self[op] = (...args: unknown[]) => { entry.ops.push([op, ...args]); return self; };
    const result = () => {
      const data = tables[table];
      if (data === "missing") return { data: null, error: { code: "PGRST205" }, count: null };
      if (data === "error") return { data: null, error: { code: "XX000" }, count: null };
      const head = entry.ops.some(([op, , options]) => op === "select" && (options as { head?: boolean } | undefined)?.head);
      return { data: head ? null : data ?? [], error: null, count: (data ?? []).length };
    };
    self.maybeSingle = () => { entry.ops.push(["maybeSingle"]); const r = result(); return Promise.resolve({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }); };
    self.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
    return self;
  };
  const api = appRequire({ stubs: {
    "@/lib/local-preview": { isLocalPreview: o.preview ?? false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: builder }) },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
  } })<typeof import("../lib/server/adminReceipts.ts")>("@/lib/server/adminReceipts");
  return { api, calls };
}
const storedReceipt = (over: Record<string, unknown> = {}) => ({
  intent_id: receiptId, owner_id: otherId, wallet_address: address, asset: "USDC", method: "transfer", recipient: RECIPIENT,
  amount_units: "10000000", fee_stroops: "12168", transaction_hash: "7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04",
  inner_hash: null, max_time: "2026-12-17T18:34:49Z", status: "confirmed", receipt: { ledger: 6301708, feeChargedStroops: "7372", feePayer: SPONSOR },
  created_at: "2026-12-17T18:29:49Z", updated_at: "2026-12-17T18:29:56Z", ...over,
});

test("receipts loader: reads only, filters by the parsed search, names both sides, and says when the table is missing", async () => {
  const wallets = [{ user_id: otherId, username: "farrel", public_key: address }, { user_id: adminId, username: "jamamam", public_key: RECIPIENT }];
  const { api, calls } = receiptsModule({ tables: { wallet_send_receipts: [storedReceipt()], wallets, transaction_receipt_events: [] } });
  const list = await api.listReceiptsForAdmin({ state: "attention", q: "7EDD94D1E7EF2E3C317B1113B134585CF8A3E42F1324BAE5E9B2723A16D46D04" });
  assert.ok(list.ok);
  if (list.ok) {
    assert.deepEqual(plain(list.rows.map(row => [row.username, row.recipientUsername, row.ledger, row.feeChargedStroops, row.maxFeeStroops])), [["farrel", "jamamam", 6301708, "7372", "12168"]]);
    assert.deepEqual(plain(list.counts), { submitting: 1, pending: 1, confirmed: 1, failed: 1, expired: 1 });
  }
  const read = calls.find(call => call.table === "wallet_send_receipts" && call.ops.some(([op]) => op === "range"))!;
  assert.deepEqual(plain(read.ops.filter(([op]) => op === "in" || op === "or")), [
    ["in", "status", ["submitting", "pending", "failed", "expired"]],
    ["or", "transaction_hash.eq.7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04,inner_hash.eq.7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04"],
  ]);
  // Nothing in the module can write.
  const allOps = calls.flatMap(call => call.ops.map(([op]) => op));
  for (const write of ["insert", "update", "upsert", "delete", "rpc"]) assert.ok(!allOps.includes(write), write);
  assert.doesNotMatch(readFileSync(new URL("../lib/server/adminReceipts.ts", import.meta.url), "utf8"), /\.(insert|update|upsert|delete|rpc)\(/);

  // @username: what the account sent and what was sent to its wallet, like a wallet search; malformed ids stay out.
  const jamamam = receiptsModule({ tables: { wallet_send_receipts: [storedReceipt()], wallets: [
    { user_id: adminId, public_key: RECIPIENT }, { user_id: "x),status.eq.confirmed", public_key: "not-a-key" }] } });
  const named = await jamamam.api.listReceiptsForAdmin({ q: "@jamamam" });
  assert.ok(named.ok && named.rows.length === 1);
  assert.deepEqual(plain(jamamam.calls.find(call => call.table === "wallets")!.ops.filter(([op]) => op === "select" || op === "eq")),
    [["select", "user_id,public_key"], ["eq", "username", "jamamam"]]);
  const namedRead = jamamam.calls.find(call => call.table === "wallet_send_receipts" && call.ops.some(([op]) => op === "range"))!;
  assert.deepEqual(plain(namedRead.ops.filter(([op]) => op === "in" || op === "or")), [["or", `owner_id.in.(${adminId}),recipient.in.(${RECIPIENT})`]]);
  // An unknown username reads no receipts.
  const byName = receiptsModule({ tables: { wallet_send_receipts: [storedReceipt()], wallets: [] } });
  const none = await byName.api.listReceiptsForAdmin({ q: "@nobody" });
  assert.ok(none.ok && none.rows.length === 0);
  assert.ok(!byName.calls.some(call => call.table === "wallet_send_receipts" && call.ops.some(([op]) => op === "range")));
  assert.deepEqual(plain(await receiptsModule().api.listReceiptsForAdmin({ q: "status.eq.confirmed" })), { ok: false, code: "invalid_search" });
  assert.deepEqual(plain(await receiptsModule({ tables: { wallet_send_receipts: "missing" } }).api.listReceiptsForAdmin({})), { ok: false, code: "missing" });
  assert.deepEqual(plain(await receiptsModule({ tables: { wallet_send_receipts: "error" } }).api.listReceiptsForAdmin({})), { ok: false, code: "unavailable" });
  assert.deepEqual(plain(await receiptsModule({ preview: true }).api.listReceiptsForAdmin({})), { ok: false, code: "unavailable" });

  // Detail: the receipt and its events in order, with the reason from each event's detail.
  const detail = await receiptsModule({ tables: { wallet_send_receipts: [storedReceipt()], wallets, transaction_receipt_events: [
    { from_status: "pending", to_status: "pending", rpc_status: "NOT_FOUND", ledger: null, detail: { reason: "not_found_within_time_bounds" }, observed_at: "2026-12-17T18:29:53Z" },
  ] } }).api.getReceiptForAdmin(receiptId);
  assert.ok(detail.ok);
  if (detail.ok) assert.deepEqual(plain(detail.events), [{ from: "pending", to: "pending", rpcStatus: "NOT_FOUND", ledger: null, reason: "not_found_within_time_bounds", at: "2026-12-17T18:29:53Z" }]);
  assert.deepEqual(plain(await receiptsModule({ tables: { wallet_send_receipts: [] } }).api.getReceiptForAdmin(receiptId)), { ok: false, code: "not_found" });
  assert.deepEqual(plain(await receiptsModule().api.getReceiptForAdmin("not-a-uuid")), { ok: false, code: "not_found" });
});

test("receipts wiring: a GET section behind the admin gate, in the menu, with no POST path", () => {
  const route = readFileSync(new URL("../app/admin/route.ts", import.meta.url), "utf8");
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.ok(get.indexOf('if (access.status !== "admin")') < get.indexOf('params.get("section") === "receipts"'), "the admin gate runs first");
  assert.match(get, /listReceiptsForAdmin\(filter\)/); assert.match(get, /getReceiptForAdmin\(receiptId\)/);
  const post = route.slice(route.indexOf("export async function POST"));
  assert.doesNotMatch(post, /receipt/i, "receipts cannot be changed from the panel");
  assert.match(readFileSync(new URL("../lib/admin-view.ts", import.meta.url), "utf8"),
    /<a href="\/\?section=receipts&amp;state=attention">Receipts<\/a>/);
});

test("a report on a Cause v5 says what Under review stops, before and while it does", () => {
  const submittedAt = "2026-12-20T03:00:00Z", launched = Date.parse(submittedAt);
  const page = (causeId: string, status: AdminCauseReport["status"], launchedAt: number | null = launched, stoppedAt: number | null = null) => renderCauseReportsInbox({ viewerId: adminId, viewerEmail: null, appUrl: "https://salapi.app" }, { cause: { contractId: "C", chain: launchedAt === null ? null : { launchedAt, stoppedAt } }, report: {
    id: "00000000-0000-4000-8000-000000000003", reporterId: otherId, causeId, subjectType: "cause", subjectId: causeId, reason: "fraud", details: "The photos are not theirs.", status,
    submittedAt, statusUpdatedAt: submittedAt, closedAt: null, evidenceCount: 0, evidencePurgeAfter: null } }).value;
  const note = (text: string) => /<p class="note" id="report-holds">([^<]+)<\/p>/.exec(text)?.[1];
  const held = `at most ${REPORT_HOLD_SECONDS / 86_400n} days from the oldest open report`;
  const before = page("v5-7", "received"), during = page("v5-7", "under_review");
  assert.match(note(before)!, /^Under review stops every withdrawal of this cause at once\. The stop has no day limit: it ends when every report under review on this cause is closed\./);
  assert.match(before, /<button [^>]*value="under_review" aria-describedby="report-holds">/);
  assert.match(note(during)!, /^Withdrawals of this cause are stopped\. The stop has no day limit/);
  for (const text of [before, during]) {
    assert.ok(note(text)!.includes(held), "the proof's own limit");
    assert.match(note(text)!, /Fee and tips a proof already unlocked can still be moved to the organizer&#39;s Personal wallet, but during a review not to an exchange\.$/);
  }
  // Every contract counts its causes from 1 again: a report from before this cause's launch is about another one, and the
  // server lets it hold nothing (readCauseV5Reports). A cause that cannot be read is never taken for either.
  for (const status of ["received", "under_review"] as const) {
    assert.equal(note(page("v5-7", status, launched + 1)), "This report is from before the cause that has this number now was launched. It holds no money, whatever its status.");
    const unread = note(page("v5-7", status, null))!;
    assert.match(unread, /^This cause could not be read just now\. If this report is from before its launch, it holds no money\. If not: /);
    assert.ok(unread.includes(held));
  }
  // Once the contract stopped the cause, closing the report gives nothing back.
  assert.match(note(page("v5-7", "under_review", launched, launched + 1))!, /^This cause is stopped for good, so nothing can be withdrawn, proven or sent to an exchange, whatever the status of this report\./);
  // An older cause holds a payout by its own rule, and a closed report holds nothing.
  for (const other of [page("v4-7", "received"), page("vault", "received"), page("7", "under_review"), page("v5-7", "resolved")]) {
    assert.equal(note(other), undefined);
    assert.doesNotMatch(other, /aria-describedby/);
  }
});

test("the admin page of a Cause v5 report asks the contract when that cause was launched", async () => {
  const causeId = "v5-7", id = "00000000-0000-4000-8000-000000000003", submittedAt = "2026-12-20T03:00:00Z", launched = BigInt(Date.parse(submittedAt)) / 1000n;
  const open = async (causeId: string, read: () => Promise<unknown>) => {
    const load = appRequire({ stubs: {
      "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: "admin", userId: adminId, email: null }) },
      "@/lib/server/causeReports": { signedCauseReportEvidence: async () => ({ ok: true, files: [] }), getCauseReportForModerators: async () => ({ ok: true, report: {
        id, reporterId: otherId, causeId, subjectType: "cause", subjectId: causeId, reason: "fraud", details: "x", status: "received", submittedAt, statusUpdatedAt: submittedAt, closedAt: null, evidenceCount: 0, evidencePurgeAfter: null } }) },
      "@/lib/server/causeCampaignV5": { readCauseV5: read },
    } });
    const { GET } = load<typeof import("../app/admin/route.ts")>("@/app/admin/route");
    const response = await GET(new Request(`https://admin.salapi.app/?section=cause-reports&report=${id}`, { headers: { host: "admin.salapi.app" } }));
    assert.equal(response.status, 200);
    return /id="report-holds">([^<]+)</.exec(await response.text())?.[1];
  };
  const at = (createdAt: bigint) => async (asked?: unknown) => { assert.equal(asked, 7n); return { contractId: "C", campaign: { id: 7n, createdAt, frozenAt: null } }; };
  assert.match((await open(causeId, at(launched)))!, /^Under review stops every withdrawal/);
  assert.match((await open(causeId, at(launched + 1n)))!, /^This report is from before the cause/);
  for (const unread of [async () => null, async () => { throw new Error("RPC down"); }]) assert.match((await open(causeId, unread))!, /^This cause could not be read just now/);
  assert.equal(await open("v4-7", async () => assert.fail("an older cause is not looked up")), undefined);
});

test("the page of a Cause v5 report says whether the cause is stopped, and writes the owner's two commands out", async () => {
  const id = "00000000-0000-4000-8000-000000000003", submittedAt = "2026-12-24T03:00:00Z", launched = BigInt(Date.parse(submittedAt)) / 1000n;
  const pinned = /causeCampaignV5Usdc: "(C[A-Z2-7]{55})"/.exec(readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8"))![1];
  /** The part's text and its commands, as the admin reads and copies them; null when the page has no such part. */
  const open = async (causeId: string, read: () => Promise<unknown>, status = "under_review") => {
    const load = appRequire({ stubs: {
      "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: "admin", userId: adminId, email: null }) },
      "@/lib/server/causeReports": { signedCauseReportEvidence: async () => ({ ok: true, files: [] }), getCauseReportForModerators: async () => ({ ok: true, report: {
        id, reporterId: otherId, causeId, subjectType: "cause", subjectId: causeId, reason: "fraud", details: "x", status, submittedAt, statusUpdatedAt: submittedAt, closedAt: null, evidenceCount: 0, evidencePurgeAfter: null } }) },
      "@/lib/server/causeCampaignV5": { readCauseV5: read },
    } });
    const { GET } = load<typeof import("../app/admin/route.ts")>("@/app/admin/route");
    const text = await (await GET(new Request(`https://admin.salapi.app/?section=cause-reports&report=${id}`, { headers: { host: "admin.salapi.app" } }))).text();
    assert.doesNotMatch(text, /<script|onclick/i, "the page copies without a script");
    const part = /<h3>Stop this cause for good<\/h3>([\s\S]*?)(?:<div class="report-actions">|<p class="note">This report is closed)/.exec(text)?.[1];
    if (part === undefined) { assert.doesNotMatch(text, /stellar contract invoke/); return null; }
    return { text: part.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(), commands: [...part.matchAll(/<code class="id">([^<]+)<\/code>/g)].map(match => match[1]) };
  };
  const cause = (over: object = {}) => async () => ({ contractId: pinned, campaign: { id: 7n, createdAt: launched, frozenAt: null, ...over } });
  const invoke = `stellar contract invoke --network testnet --id ${pinned} --source salapi-cause-v5-admin-20261220`;
  const commands = [`${invoke} --send=no -- campaign --id 7`, `${invoke} -- freeze --id 7`];

  const running = (await open("v5-7", cause()))!;
  assert.match(running.text, /^The contract shows this cause as not stopped\. .*It can't be undone\. Close this report only after it/);
  assert.deepEqual(running.commands, commands);
  assert.doesNotMatch((await open("v5-7", cause(), "resolved"))!.text, /Close this report/, "a closed report is not told to wait");

  const stopped = (await open("v5-7", cause({ frozenAt: BigInt(Date.parse("2026-12-24T04:05:00Z")) / 1000n })))!;
  assert.match(stopped.text, /^The contract shows this cause as stopped since 24 Dec 2026, 11:05 WIB\./);
  assert.deepEqual(stopped.commands, [], "nothing is left to freeze");

  // Nobody knows: the page says so, and how to tell this cause from an earlier one with its number.
  for (const unread of [async () => null, async () => { throw new Error("RPC down"); }]) {
    const page = (await open("v5-7", unread))!;
    assert.match(page.text, /^The contract could not be read just now, so this page can't say whether the cause is already stopped\./);
    assert.ok(page.text.includes(`created_at is not above ${launched}:`));
    assert.deepEqual(page.commands, commands);
  }
  // Another cause had this number when the report came in: no command may name the one that has it now.
  assert.deepEqual((await open("v5-7", cause({ createdAt: launched + 1n })))!.commands, []);
  // Older contracts have no freeze, and only a checked number may reach a command.
  for (const other of ["v4-7", "7", "vault", "v5-0", "v5-7; rm -rf ~", "v5-7\n8", "v5-18446744073709551616"]) assert.equal(await open(other, cause()), null, other);

  // The runbook keeps the same commands for a cause nobody reported.
  const doc = readFileSync(new URL("../../docs/operations/cause-v5-money-rules.md", import.meta.url), "utf8");
  for (const command of [`C=${pinned}`, ...commands.map(line => line.replace(pinned, "$C").replace(/7$/, "<N>"))]) assert.ok(doc.includes(`\n${command}\n`), command);
});

// ---- Identity checks (Didit) and wallet types: the real admin route over saved rows (lib/server/adminIdentity.ts).
const LIVE_DIDIT = {
  NEXT_PUBLIC_DIDIT_ENVIRONMENT: "live", DIDIT_LIVE_API_KEY: "VALUE-ONE", DIDIT_LIVE_WEBHOOK_SECRET: "VALUE-TWO",
  DIDIT_LIVE_KYC_WORKFLOW_ID: "11111111-2222-4333-8444-555555555555", DIDIT_LIVE_KYB_WORKFLOW_ID: "11111111-2222-4333-8444-555555555556",
};
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const checkRow = (over: Record<string, unknown> = {}) => ({
  owner_id: otherId, wallet_address: address, applicant_type: "individual", vendor_data: "VENDOR-SECRET", session_id: "7c1a4f00-0000-4000-8000-00000ab12cd3",
  session_url: "https://verify.didit.me/session/LINK-SECRET", status: "approved", didit_status: "Approved", environment: "live",
  approved_at: hoursAgo(2), last_event_at: hoursAgo(2), last_event_id: "EVENT-SECRET", created_at: hoursAgo(5), updated_at: hoursAgo(1), ...over,
});
function identityPanel(o: { tables?: Record<string, Record<string, unknown>[] | "down">; users?: AdminAuthUser[] | "down"; env?: Record<string, string>; access?: string } = {}) {
  const tables: Record<string, Record<string, unknown>[] | "down"> = {
    didit_kyc_sessions: [], passkey_wallet_setups: [], app_error_logs: [], cause_campaign_v1_drafts: [], cause_campaign_v2_drafts: [],
    wallets: [{ user_id: otherId, public_key: address, username: "sari", custody: "server" }], ...o.tables,
  };
  const users = o.users ?? [user()], read: string[] = [];
  const from = (table: string) => {
    const rows = tables[table] ?? [], keep: ((row: Record<string, unknown>) => boolean)[] = [];
    let first = 0, last = 999, head = false; // PostgREST never returns more than 1,000 rows at once
    const query: Record<string, unknown> = {
      select(columns: string, options?: { head?: boolean }) { read.push(`${table}: ${columns}`); head = !!options?.head; return query; },
      eq(column: string, value: unknown) { keep.push(row => row[column] === value); return query; },
      in(column: string, values: unknown[]) { assert.ok(values.length <= 100, "a list of ids stays short enough for a URL"); keep.push(row => values.includes(row[column])); return query; },
      or(filter: string) {
        const parts = filter.split(",").map(part => part.split("."));
        keep.push(row => parts.some(([column, op, value]) => op === "is" ? row[column] === null : row[column] === value)); return query;
      },
      like(column: string, pattern: string) { assert.ok(pattern.endsWith("%")); keep.push(row => String(row[column]).startsWith(pattern.slice(0, -1))); return query; },
      gte(column: string, value: string) { keep.push(row => String(row[column]) >= value); return query; },
      range(a: number, b: number) { first = a; last = Math.min(b, a + 999); return query; },
      order: () => query, abortSignal: () => query, limit: () => query, async maybeSingle() { return { data: null, error: null }; },
      then(resolve: (value: unknown) => unknown) {
        if (rows === "down") return resolve({ data: null, count: null, error: { message: "RAW DATABASE ERROR" } });
        const found = rows.filter(row => keep.every(passes => passes(row)));
        return resolve({ data: head ? null : found.slice(first, last + 1), count: found.length, error: null });
      },
    };
    return query;
  };
  const load = appRequire({ globals: { process: { env: o.env ?? LIVE_DIDIT }, fetch: async () => ({ status: 404, ok: false }) }, stubs: {
    "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: o.access ?? "admin", userId: adminId, email: null, adminIds: new Set([adminId]) }) },
    "@/lib/server/adminDirectory": {
      async loadAdminDirectory() { if (users === "down") throw new Error("RAW DATABASE ERROR"); return { users, walletCount: 5 }; },
      async loadAccountRows(list: AdminAuthUser[]) { return list.map(item => ({ user: item, wallet: { status: "ok", value: address }, username: { status: "none" }, sentTx: { status: "ok", value: 1 } })); },
    },
    "@/lib/server/adminSnapshot": { readSnapshotState: async () => undefined }, "@/lib/server/userDevices": { loadUserDevices: async () => [] },
    "@/lib/server/walletActivity": { readWalletActivityPage: async () => ({ ok: true, items: [] }) },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
  } });
  const { GET } = load<typeof import("../app/admin/route.ts")>("@/app/admin/route");
  const open = async (path: string) => {
    const response = await GET(new Request(`https://admin.salapi.app${path}`, { headers: { host: "admin.salapi.app" } }));
    const page = await response.text();
    assert.doesNotMatch(page, /(LINK|VENDOR|EVENT)-SECRET|RAW DATABASE|VALUE-(ONE|TWO)|verify\.didit\.me/, `${path}: no session link, settings value or raw error`);
    return { status: response.status, page };
  };
  return { open, GET, read };
}
const listed = (page: string) => (page.match(/data-label="Status"/g) ?? []).length;
const total = (page: string, card: string, label: string) => new RegExp(`${card} · [\\d.]+</span>[\\s\\S]*?${label}</span>.*?<b>([\\d.]+)</b>`).exec(page)?.[1];

test("verifications: every check past 1,000 rows is counted, newest first, 50 a page, and never with its link", async () => {
  const many = Array.from({ length: 1_203 }, (_, i) => checkRow({ owner_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, last_event_at: hoursAgo(i + 1) }));
  const { open, read } = identityPanel({ users: [user(), ...many.map(row => user({ id: String(row.owner_id) }))], tables: { didit_kyc_sessions: [...many.toReversed(), checkRow({ applicant_type: "company", status: "retry", didit_status: "Resubmitted", last_event_at: hoursAgo(0.5) })] } });
  const { status, page } = await open("/?section=verifications");
  assert.equal(status, 200);
  assert.equal(total(page, "Orang", "Terverifikasi"), "1.203");
  assert.equal(total(page, "Perusahaan", "Perlu diulang"), "1");
  assert.equal(listed(page), 50);
  assert.match(page, /data-label="Status">[\s\S]*?Perlu diulang/, "the newest change stands first");
  assert.match(page, /Menampilkan 1 sampai 50 dari 1\.204/);
  assert.match(page, /<code class="session">…b12cd3<\/code>/);
  assert.equal(listed((await open("/?section=verifications&offset=99999")).page), 4, "an offset past the end shows the last page");
  const columns = read.filter(line => line.startsWith("didit_kyc_sessions")).join();
  assert.doesNotMatch(columns, /session_url|vendor_data|last_event_id|\*/, "the link that opens a check is never read");
});

test("verifications: one status, one mode, a search, and what waits too long", async () => {
  const waiting = "00000000-0000-4000-8000-0000000000c1", company = "00000000-0000-4000-8000-0000000000c2";
  const { open } = identityPanel({
    users: [user({ email: `"><script>alert(1)</script>@x.io` }), user({ id: waiting, email: "wait@gmail.com" }), user({ id: company, email: "firm@gmail.com" })],
    tables: { didit_kyc_sessions: [
      checkRow(), checkRow({ owner_id: waiting, status: "pending", didit_status: "In Review", approved_at: null, last_event_at: hoursAgo(25), updated_at: hoursAgo(1) }),
      // Its own people still have to finish: nobody at Salapi can decide it. A status Salapi does not know is never a pass.
      checkRow({ owner_id: company, applicant_type: "company", status: "pending", didit_status: "Awaiting User", last_event_at: hoursAgo(90) }),
      checkRow({ owner_id: company, status: "new_state", didit_status: "Something <new>", last_event_at: hoursAgo(1) }),
      checkRow({ environment: null, status: "rejected", didit_status: "Declined" }),
    ] },
  });
  const all = (await open("/?section=verifications")).page;
  assert.doesNotMatch(all, /<script>alert|<new>/);
  assert.equal(listed(all), 4, "the other mode is not mixed in");
  assert.match(all, /1 cek menunggu lebih dari 24 jam/);
  assert.equal(all.match(/>Menunggu lebih dari 24 jam</g)?.length, 1);
  assert.equal(total(all, "Orang", "Terverifikasi"), "1");
  assert.equal(total(all, "Orang", "Sedang diperiksa"), "2");
  const sandbox = (await open("/?section=verifications&mode=sandbox")).page;
  assert.equal(listed(sandbox), 1, "a row from before the mode was saved is a Sandbox one");
  assert.match(sandbox, /class="pill fail">Ditolak/);
  assert.equal(listed((await open("/?section=verifications&status=pending")).page), 3);
  assert.equal(listed((await open("/?section=verifications&status=nope&mode=nope")).page), 4, "an unknown filter is dropped");
  for (const [q, count] of [["%40SARI", 1], ["wait%40gmail", 1], [waiting, 1], ["b12cd3", 4], ["nobody", 0]] as const) assert.equal(listed((await open(`/?section=verifications&q=${q}`)).page), count, q);
  assert.match((await open("/?section=verifications&q=nobody")).page, /Tidak ada cek yang cocok/);
  assert.match((await open("/?section=verifications&q=%22%3E%3Cimg%3E")).page, /value="&quot;&gt;&lt;img&gt;"/);
});

test("verifications: names what Didit still needs without its value, counts refused checks, and says what was not read", async () => {
  const rows = [checkRow({ last_event_at: "2026-12-24T03:04:00Z" })];
  const good = (await identityPanel({ tables: { didit_kyc_sessions: rows } }).open("/?section=verifications")).page;
  assert.match(good, /Didit terhubung \(mode live\)\. Hasil terakhir masuk 24 Des 2026, 10\.04 WIB\./);
  const without = async (name: string, value?: string) => {
    return (await identityPanel({ env: { ...LIVE_DIDIT, [name]: value } }).open("/?section=verifications")).page;
  };
  for (const name of ["DIDIT_LIVE_API_KEY", "DIDIT_LIVE_KYC_WORKFLOW_ID", "DIDIT_LIVE_KYB_WORKFLOW_ID"])
    assert.match(await without(name), new RegExp(`Didit belum terhubung[^:]*:? *[^<]*<code>${name}</code>\\.</p>`), name);
  assert.match(await without("DIDIT_LIVE_API_KEY", "sk_test_VALUE-ONE"), /<code>DIDIT_LIVE_API_KEY<\/code>/, "a key of the other mode does not count");
  assert.match(await without("DIDIT_LIVE_WEBHOOK_SECRET"), /Didit terhubung \(mode live\), tapi webhook-nya belum aktif[^<]*<code>DIDIT_LIVE_WEBHOOK_SECRET<\/code>/);

  const log = (message: string, hours: number) => ({ message, created_at: hoursAgo(hours) });
  const refused = (await identityPanel({ tables: { app_error_logs: [
    log("[server] startIdentityCheck: Didit answered 403", 3), log("[server] startIdentityCheck: fetch failed", 100),
    log("[server] startIdentityCheck: Didit answered 402", 200), log("[server] sendPayment: fetch failed", 3), log("startIdentityCheck in a browser", 3),
  ] } }).open("/?section=verifications")).page;
  assert.match(refused, /2 cek gagal dibuka di Didit dalam 7 hari terakhir/);
  assert.match(refused, /Belum ada cek di mode ini/);

  const down = await identityPanel({ tables: { didit_kyc_sessions: "down", app_error_logs: "down" } }).open("/?section=verifications");
  assert.equal(down.status, 503);
  assert.match(down.page, /Data verifikasi gagal dimuat/);
  assert.match(down.page, /Log error aplikasi gagal dimuat/);
  assert.doesNotMatch(down.page, /Belum ada cek|0 cek/);
});

test("verifications: the figures are of real people, and one line says whose checks are only in the list", async () => {
  const id = (n: number) => `00000000-0000-4000-8000-0000000000f${n}`, qa = user({ id: id(1), email: "a@load.invalid" }), team = user({ id: id(2), app_metadata: { provider: "google", salapi_segment: { as: "team", by: adminId, at: hoursAgo(9) } } });
  const rows = [checkRow(), checkRow({ owner_id: id(1) }), checkRow({ owner_id: id(2) }), checkRow({ owner_id: id(2), applicant_type: "company" }), checkRow({ owner_id: id(3) })];
  const { page } = await identityPanel({ users: [user(), qa, team], tables: { didit_kyc_sessions: rows } }).open("/?section=verifications");
  assert.equal(total(page, "Orang", "Terverifikasi"), "1"); assert.match(page, /Perusahaan · 0</); assert.match(page, /<h2 id="totals-title">Hasil cek orang asli<\/h2><\/div><span class="tag">1 cek</);
  assert.match(page, /Tidak dihitung: 2 cek dari akun tim, 1 cek dari akun QA, 1 cek dari akun yang sudah dihapus\. Daftar di bawah memuat semuanya\./);
  assert.equal(listed(page), 5); assert.match(page, /<span class="pill team">Tim<\/span>/); assert.match(page, /<span class="pill qa">QA<\/span>/);
  // Without the accounts nobody knows whose they are: no figure, instead of a 0.
  const lost = (await identityPanel({ users: "down", tables: { didit_kyc_sessions: rows } }).open("/?section=verifications")).page;
  assert.match(lost, /Data akun gagal dimuat, jadi cek orang asli tidak bisa dipisahkan/); assert.doesNotMatch(lost, /Orang · \d|Tidak dihitung/); assert.equal(listed(lost), 5);
});

test("verifications: organizers are real accounts with a published cause, each counted once", async () => {
  const id = (n: number) => `00000000-0000-4000-8000-0000000000d${n}`;
  const users = [user({ id: adminId }), user({ id: id(1) }), user({ id: id(2) }), user({ id: id(3) }), user({ id: id(4), email: "a@load.invalid" })];
  const cause = (owner_id: string, status = "published") => ({ owner_id, status });
  const tables = {
    didit_kyc_sessions: [checkRow({ owner_id: id(1) }), checkRow({ owner_id: id(2), environment: "sandbox" }), checkRow({ owner_id: adminId })],
    cause_campaign_v1_drafts: [cause(id(1))], cause_campaign_v2_drafts: [cause(id(1)), cause(id(2)), cause(id(3), "draft"), cause(id(4)), cause(adminId)],
  };
  const { page } = await identityPanel({ users, tables }).open("/?section=verifications");
  assert.match(page, /Penggalang asli · 2<\/span>/);
  assert.equal(total(page, "Penggalang asli", "Terverifikasi"), "1", "a Sandbox pass does not count in live mode");
  assert.match((await identityPanel({ users, tables: { ...tables, cause_campaign_v1_drafts: "down" } }).open("/?section=verifications")).page, /Penggalang asli<\/span><p class="warn">Gagal dimuat/);
});

test("verifications wiring: only an admin opens it, in the menu, and nothing is changed from the panel", async () => {
  for (const access of ["signed_out", "forbidden", "unavailable"]) {
    const { open, read } = identityPanel({ access, tables: { didit_kyc_sessions: [checkRow()] } });
    assert.doesNotMatch((await open("/?section=verifications")).page, /b12cd3|Terverifikasi|Hasil cek/, access);
    assert.deepEqual(read, [], `${access}: nothing is read`);
  }
  assert.match((await identityPanel().open("/?section=verifications")).page, /<a href="\/\?section=users">Pengguna<\/a><a href="\/\?section=verifications">Verifikasi<\/a>/);
  const route = readFileSync(new URL("../app/admin/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(route.slice(route.indexOf("export async function POST")), /verification|identity/i);
  assert.doesNotMatch(readFileSync(new URL("../lib/server/adminIdentity.ts", import.meta.url), "utf8"), /\.(insert|update|upsert|delete|rpc)\(|fetch\(/, "read only, and Didit is never asked");
});

test("the directory marks each account's best check and a passkey wallet, filters on the check, and exports both", async () => {
  const none = "00000000-0000-4000-8000-0000000000e1";
  const wallet = { address, username: null };
  const users = [user({ wallet }), user({ id: none, email: "none@gmail.com", wallet }), user({ id: adminId, app_metadata: { synthetic: true }, wallet })];
  const tables = {
    didit_kyc_sessions: [checkRow({ status: "retry" }), checkRow({ applicant_type: "company" }), checkRow({ owner_id: none, environment: "sandbox" })],
    wallets: [{ user_id: none, public_key: address, custody: "turnkey" }, { user_id: otherId, public_key: address, custody: "server" }],
    passkey_wallet_setups: [{ stage: "started" }, { stage: "done" }, { stage: "done" }],
  };
  const { open, GET } = identityPanel({ users, tables, env: { ...LIVE_DIDIT, NONCUSTODIAL_WALLET_MODE: "allowlist", NONCUSTODIAL_WALLET_OWNERS: none } });
  const { page } = await open("/");
  assert.equal(page.match(/class="pill ok">Terverifikasi/g)?.length, 1, "the furthest check, and only the mode in use");
  assert.equal(page.match(/<span class="pill admin">Passkey<\/span>/g)?.length, 1);
  assert.match(page, /<b>1<\/b> Salapi<\/span><span><b>1<\/b> passkey/, "real people's wallets only");
  assert.match(page, /Dimulai <b>1<\/b> · Terhubung <b>0<\/b> · Kunci ditambahkan <b>0<\/b> · Selesai <b>2<\/b>/);
  const wallets = page.slice(page.indexOf('id="wallets"'), page.indexOf("</details>", page.indexOf('id="wallets"')));
  assert.match(wallets, /<strong>Aktif<\/strong>/);
  assert.ok(!wallets.includes(none), "who is on the list is never shown");
  assert.match((await identityPanel({ users, tables }).open("/")).page, /<strong>Mati<\/strong>/);

  const passed = (await open("/?check=approved")).page;
  assert.match(passed, /person@gmail\.com/); assert.doesNotMatch(passed, /none@gmail\.com/);
  assert.match(passed, /<option value="approved" selected>Terverifikasi<\/option>/);
  assert.match(passed, /aria-label="Hapus filter verifikasi">Verifikasi: Terverifikasi/);
  assert.match(passed, /href="\/\?section=users&amp;check=approved&amp;sort=masuk#users"/, "sorting keeps the filter");
  const never = (await open("/?check=none")).page;
  assert.match(never, /none@gmail\.com/); assert.doesNotMatch(never, /person@gmail\.com/);
  assert.match((await open("/?check=rejected")).page, /Tidak ada akun asli dengan status verifikasi "Ditolak"/);
  // Checks that could not be read cannot be filtered on: the filter is left out and the page says why.
  const down = (await identityPanel({ users, tables: { ...tables, didit_kyc_sessions: "down", wallets: "down" } }).open("/?check=approved")).page;
  assert.match(down, /Data verifikasi gagal dimuat/); assert.match(down, /person@gmail\.com/);
  assert.doesNotMatch(down, /name="check"|class="pill admin">Passkey/); assert.match(down, /<span class="warn">Gagal dimuat<\/span>/);

  const sheets = async (get: typeof GET) => unzip(Buffer.from(await (await get(new Request("https://admin.salapi.app/?format=xlsx", { headers: { host: "admin.salapi.app" } }))).arrayBuffer()));
  const sheet = (await sheets(GET)).get("xl/worksheets/sheet1.xml")!;
  assert.match(sheet, /<c r="O1"[^>]*><is><t[^>]*>Verifikasi<\/t><\/is><\/c><c r="P1"[^>]*><is><t[^>]*>Jenis wallet<\/t>/);
  assert.match(sheet, /<c r="O\d" t="inlineStr"><is><t[^>]*>Terverifikasi<\/t><\/is><\/c><c r="P\d" t="inlineStr"><is><t[^>]*>Salapi</);
  assert.match(sheet, /<c r="O\d" t="inlineStr"><is><t[^>]*>Belum mulai<\/t><\/is><\/c><c r="P\d" t="inlineStr"><is><t[^>]*>Passkey</);
  const lost = (await sheets(identityPanel({ users, tables: { ...tables, didit_kyc_sessions: "down" } }).GET)).get("xl/worksheets/sheet1.xml")!;
  assert.doesNotMatch(lost, /Belum mulai/, "an unread check is not a check that never started");
});

test("an account's page shows its checks, its wallet type and how far the move to a passkey got", async () => {
  const tables = {
    didit_kyc_sessions: [checkRow({ environment: "sandbox", status: "rejected", didit_status: "Declined", last_event_at: hoursAgo(50) }),
      checkRow({ applicant_type: "company", status: "pending", didit_status: "In Review", last_event_at: hoursAgo(30) })],
    wallets: [{ user_id: otherId, public_key: address, custody: "turnkey" }],
    passkey_wallet_setups: [{ owner_id: otherId, stage: "signer_added", created_at: "2026-12-20T02:00:00Z", updated_at: "2026-12-21T02:00:00Z" }],
  };
  const { page } = await identityPanel({ tables }).open(`/?user=${otherId}`);
  const card = page.slice(page.indexOf('id="identity-title"'), page.indexOf("</section>", page.indexOf('id="identity-title"')));
  assert.match(card, /Perusahaan[\s\S]*Sedang diperiksa[\s\S]*Menunggu lebih dari 24 jam[\s\S]*Live[\s\S]*…b12cd3[\s\S]*Orang[\s\S]*Ditolak[\s\S]*Sandbox/);
  assert.match(page, /WALLET PASSKEY/);
  assert.match(page, /Kunci ditambahkan · mulai 20 Des, 09\.00 WIB · terakhir berubah 21 Des, 09\.00 WIB/);
  const plainAccount = (await identityPanel().open(`/?user=${otherId}`)).page;
  assert.match(plainAccount, /WALLET CUSTODIAL/); assert.match(plainAccount, /Akun ini belum pernah memulai cek identitas/); assert.doesNotMatch(plainAccount, /Pindah ke passkey/);
  const down = (await identityPanel({ tables: { didit_kyc_sessions: "down" } }).open(`/?user=${otherId}`)).page;
  assert.doesNotMatch(down, /belum pernah memulai cek/); assert.match(down, /person@gmail\.com[\s\S]*WALLET CUSTODIAL/, "one part that can't be read hides only itself");
  const noSetup = (await identityPanel({ tables: { ...tables, passkey_wallet_setups: "down" } }).open(`/?user=${otherId}`)).page;
  assert.match(noSetup, /WALLET PASSKEY[\s\S]*Pindah ke passkey:<\/b> <span[^>]*>Gagal dimuat[\s\S]*Sedang diperiksa/);
  assert.doesNotMatch((await identityPanel({ tables: { wallets: "down" } }).open(`/?user=${otherId}`)).page, /WALLET CUSTODIAL/, "an unread wallet type is not a guess");
});

// ── Isi saldo & Tarik dana ────────────────────────────────────────────────────────────────────────────────────────
const RAMP_NOW = new Date("2026-12-24T03:00:00Z");
const rampRow = (over: Partial<AdminRampRow> = {}): AdminRampRow => ({
  id: "00000000-0000-4000-8000-000000000001", kind: "deposit", stage: "done", currency: "IDR", method: "qris", payUnits: "50000000", feeUnits: "5000000", getUnits: "45000000",
  partnerOrderId: "partner-1", transactionHash: "a".repeat(64), createdAt: "2026-12-24T01:00:00Z", completedAt: "2026-12-24T01:01:00Z", payBy: null,
  ownerId: otherId, username: "farrel", segment: "real" as const, wallet: address, sentAt: null, ...over,
});
const rampViewer = { viewerId: adminId, viewerEmail: "admin@example.com", appUrl: "https://salapi.app" };

test("ramp view: totals from finished orders only, a stuck order first and marked, stages in words, times in WIB, everything escaped", () => {
  const page = renderRampPanel(rampViewer, { rows: [
    rampRow(), rampRow({ kind: "withdraw", currency: "PHP", method: "ewallet", payUnits: "20000000", getUnits: "18000000", sentAt: "2026-12-24T01:00:30Z" }),
    // Open for exactly 30 minutes is not stuck yet; one second more is. A finished or cancelled one never is.
    rampRow({ stage: "processing", createdAt: "2026-12-24T02:30:00Z", completedAt: null, transactionHash: null, username: null }),
    rampRow({ stage: "sending", kind: "withdraw", createdAt: "2026-12-24T02:29:59Z", completedAt: null, username: "<b>x</b>", partnerOrderId: "<script>" }),
    rampRow({ stage: "cancelled", createdAt: "2026-12-01T00:00:00Z", completedAt: null, getUnits: null, feeUnits: null, partnerOrderId: null, transactionHash: null }),
    rampRow({ stage: "failed", kind: "withdraw", completedAt: null, sentAt: "2026-12-24T01:00:30Z" }), rampRow({ stage: "failed", completedAt: null }),
  ] }, RAMP_NOW).value;
  assert.match(page, /<strong>4,50<\/strong><small>USDC dari 1 pesanan selesai/); assert.match(page, /<strong>2,00<\/strong><small>USDC dari 1 pesanan selesai/);
  assert.equal(page.match(/>Macet<\/span><span class="pill/g)?.length, 1);
  const body = page.slice(page.indexOf("<tbody>"));
  assert.ok(body.indexOf("Dikirim, menunggu Stellar") < body.indexOf("Selesai") && body.indexOf("Dikirim, menunggu Stellar") < body.indexOf("Diproses mitra"), "the stuck one leads");
  assert.match(page, /1 pesanan masih terbuka lebih dari 30 menit/); assert.match(page, /1 penarikan gagal sesudah USDC-nya sampai di mitra/);
  assert.equal(page.match(/Gagal sesudah USDC keluar/g)?.length, 1, "a deposit that failed took nothing");
  assert.match(page, /24 Des 2026, 08\.00 WIB/); assert.match(page, /5,00 USD → 4,50 USDC/); assert.match(page, /2,00 USDC → 1,80 USD/); assert.match(page, /5,00 USD → belum ada/);
  assert.match(page, /IDR · QRIS/); assert.ok(page.includes(`href="/?user=${otherId}"`)); assert.ok(page.includes(`https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`));
  assert.doesNotMatch(page, /<script>|<b>x/); assert.doesNotMatch(page, /<form|method="post"/i, "read-only");
});

test("ramp view: the totals are real people's; a team or test order is in the list with its label, and still counts as work when it is stuck", () => {
  const page = renderRampPanel(rampViewer, { rows: [rampRow(), rampRow({ ownerId: adminId, segment: "team", getUnits: "900000000" }), rampRow({ ownerId: adminId, segment: "team", stage: "processing", createdAt: "2026-12-24T02:00:00Z", completedAt: null }),
    rampRow({ kind: "withdraw", segment: "qa", payUnits: "900000000" }), rampRow({ kind: "withdraw", segment: null, payUnits: "900000000" })] }, RAMP_NOW).value;
  assert.match(page, /Semua pesanan<\/span><strong>1<\/strong><small>1 orang asli · 0 masih terbuka/); assert.match(page, /<strong>4,50<\/strong><small>USDC dari 1 pesanan selesai/); assert.match(page, /<strong>0,00<\/strong><small>USDC dari 0 pesanan selesai/);
  assert.match(page, /Tidak dihitung: 2 pesanan dari akun tim, 1 pesanan dari akun QA, 1 pesanan dari akun yang sudah dihapus\./);
  assert.match(page, /1 pesanan masih terbuka lebih dari 30 menit/); assert.equal(page.match(/data-label="Akun"/g)?.length, 5); assert.equal(page.match(/<span class="pill team">Tim<\/span>/g)?.length, 2);
  assert.doesNotMatch(renderRampPanel(rampViewer, { rows: [rampRow()] }, RAMP_NOW).value, /Tidak dihitung/);
});

test("ramp view: pages of 50, a stale offset shows the last page, and a missing table or a failed read never reads as no orders", () => {
  const rows = Array.from({ length: 60 }, (_, i) => rampRow({ partnerOrderId: `order-${i}` }));
  const second = renderRampPanel(rampViewer, { rows }, RAMP_NOW, 9_999).value;
  assert.match(second, /51 sampai 60 dari 60/); assert.ok(second.includes("order-59") && !second.includes("order-49<")); assert.doesNotMatch(second, /Berikutnya/);
  assert.match(renderRampPanel(rampViewer, { rows: [] }, RAMP_NOW).value, /Belum ada pesanan\./);
  assert.match(renderRampPanel(rampViewer, { error: "missing" }, RAMP_NOW).value, /Tabel pesanan belum ada/);
  const down = renderRampPanel(rampViewer, { error: "unavailable" }, RAMP_NOW).value;
  assert.match(down, /tidak bisa dibaca/); assert.doesNotMatch(down, /Belum ada pesanan|Semua pesanan/);
});

test("ramp loader and wiring: reads only, every page, usernames by account, behind the admin gate, with no POST path", async () => {
  const saved = (i: number, over: Record<string, unknown> = {}) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, owner_id: otherId, wallet_address: address, kind: "withdraw", partner_order_id: "p", currency: "IDR", method: "bank",
    pay_units: "20000000", fee_units: "2000000", get_units: "18000000", status: "review", memo: "1", partner_account: RECIPIENT, pay_by: "2026-12-24T00:00:00Z", transaction_hash: "b".repeat(64), payment_inner_hash: "c".repeat(64), payment_sequence: "2", payment_max_time: "3",
    payment_attempts: 1, sent_at: null, completed_at: null, created_at: "2026-12-24T00:00:00Z", ...over });
  const load = (orders: Record<string, unknown>[] | { code: string }, accounts: AdminAuthUser[] | null = [user({ wallet: { address, username: "farrel" }, app_metadata: { salapi_segment: { as: "team", by: adminId, at: "2026-12-25T00:00:00Z" } } })]) => {
    const used: string[] = [];
    const from = (table: string) => {
      let range: [number, number] = [0, 999];
      const query = new Proxy({} as Record<string, unknown>, { get: (_, name: string) => name === "then"
        ? (resolve: (value: unknown) => unknown) => resolve(table === "cause_wallets" ? { data: [], error: null } : Array.isArray(orders) ? { data: orders.slice(range[0], range[1] + 1), error: null } : { data: null, error: orders })
        : (...args: unknown[]) => { used.push(name); if (name === "range") range = args as [number, number]; return query; } });
      return query;
    };
    const api = appRequire({ stubs: { "@/lib/local-preview": { isLocalPreview: false }, "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
      "@/lib/server/adminDirectory": { async loadAdminDirectory() { if (!accounts) throw Error("down"); return { users: accounts, walletCount: 1 }; } }, "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) } } })<typeof import("../lib/server/adminRamp.ts")>("@/lib/server/adminRamp");
    return { api, used };
  };
  const many = load(Array.from({ length: 501 }, (_, i) => saved(i)));
  const read = plain(await many.api.loadAdminRamp()) as { rows: AdminRampRow[] };
  assert.equal(read.rows.length, 501); assert.equal(read.rows[0].username, "farrel"); assert.equal(read.rows[0].segment, "team");
  assert.equal((await load([saved(1)], []).api.loadAdminRamp() as { rows: AdminRampRow[] }).rows[0].segment, null, "the account is gone");
  assert.deepEqual(plain(await load([saved(1)], null).api.loadAdminRamp()), { error: "unavailable" }, "nobody can say whose orders they are");
  assert.equal(read.rows[0].stage, "review", "what is stored, though its time ran out"); assert.equal(read.rows[0].transactionHash, null, "a payment that never landed shows no transaction");
  assert.deepEqual([...new Set(many.used)].filter(name => ["insert", "update", "upsert", "delete", "rpc"].includes(name)), []);
  assert.deepEqual(plain(await load({ code: "PGRST205" }).api.loadAdminRamp()), { error: "missing" }); assert.deepEqual(plain(await load({ code: "57014" }).api.loadAdminRamp()), { error: "unavailable" });

  const route = readFileSync(new URL("../app/admin/route.ts", import.meta.url), "utf8"), post = route.indexOf("export async function POST");
  assert.ok(route.indexOf('if (access.status !== "admin")') < route.indexOf('params.get("section") === "ramp"') && route.indexOf('params.get("section") === "ramp"') < post);
  assert.doesNotMatch(route.slice(post), /ramp/i, "orders cannot be changed from the panel");
  assert.ok(renderRampPanel(rampViewer, { rows: [] }, RAMP_NOW).value.includes('<a href="/?section=ramp">Isi saldo &amp; Tarik dana</a>'));
});
