import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isAuthSessionMissingError, AuthSessionMissingError } from "@supabase/supabase-js";
import { StrKey } from "@stellar/stellar-sdk";
import { accountSegment, activationFunnel, activity, dailySignups, filterUsers, markTeam, monthlySignups, parseAdminIds, parseAdminQuery, sentTransactionCount, wibMonth, type AdminAccountRow, type AdminAuthUser, type SnapshotState } from "../lib/admin-users.ts";
import { ADMIN_FILTER_SCRIPT, adminHref, renderAdminDocument, renderAdminGate, renderAdminPanel } from "../lib/admin-view.ts";
import { renderAdminUserDetail, renderAdminUserMissing } from "../lib/admin-detail-view.ts";
import type { WalletActivityItem } from "../lib/wallet-activity.ts";
import { escapeHtml, html } from "../lib/admin-html.ts";
import { adminHostRoute, hostHeaderName } from "../lib/admin-host.ts";
import { adminUsersXlsx, crc32, excelMonth, excelWib, xlsxFilename } from "../lib/admin-xlsx.ts";
import { inflateRawSync } from "node:zlib";
import { GAS_FEE_WINDOW_DAYS, adminGasFeeUrl, gasFeeWindowStart, gasXlm, renderGasFeePanel, runwayDays, summarizeGasFees, type GasFeeData, type GasFeeTx } from "../lib/admin-gas-fee.ts";

const adminId = "00000000-0000-4000-8000-0000000000aa";
const otherId = "00000000-0000-4000-8000-0000000000bb";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const user = (over: Partial<AdminAuthUser> = {}): AdminAuthUser => ({ id: otherId, email: "person@gmail.com", created_at: "2026-11-02T03:00:00Z", app_metadata: { provider: "google" }, user_metadata: {}, ...over });

test("segments keep simulation, load test and QA accounts out of real users", () => {
  assert.equal(accountSegment(user()), "real");
  assert.equal(accountSegment(user({ app_metadata: { synthetic: true } })), "simulation");
  assert.equal(accountSegment(user({ email: "x@salapi.app", user_metadata: { is_load_test_user: true } })), "load_test");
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
  const months = monthlySignups([
    user({ created_at: "2025-11-30T18:00:00Z" }),
    user({ created_at: "2026-01-05T00:00:00Z", app_metadata: { synthetic: true } }),
    user({ created_at: "2026-01-06T00:00:00Z" }),
    user({ created_at: "not a date" }),
  ], new Date("2026-02-10T00:00:00Z"));
  assert.deepEqual(months, [
    { month: "2025-12", total: 1, real: 1 },
    { month: "2026-01", total: 2, real: 1 },
    { month: "2026-02", total: 0, real: 0 },
  ]);
  assert.deepEqual(monthlySignups([], new Date()), []);
  assert.deepEqual(monthlySignups([user({ created_at: "2026-02-01T00:00:00Z" })], new Date("2026-02-10T00:00:00Z")), [{ month: "2026-02", total: 1, real: 1 }]);
  // A clock-skewed future signup is still counted, not dropped from the chart.
  assert.deepEqual(monthlySignups([user({ created_at: "2026-04-01T00:00:00Z" })], new Date("2026-02-10T00:00:00Z")).map(m => [m.month, m.total]), [["2026-04", 1]]);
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
  assert.equal(adminHref({ segment: "real", q: "", page: 1, month: "", sort: "daftar" }, 1), "/#users");
  assert.equal(adminHref({ segment: "all", q: "", page: 1, month: "", sort: "daftar" }, 1), "/?segment=all#users");
  assert.equal(adminHref({ segment: "qa", q: "a&b", page: 1, month: "2026-10", sort: "daftar" }, 3), "/?segment=qa&month=2026-10&q=a%26b&page=3#users");
  assert.equal(adminHref({ segment: "real", q: "", page: 1, month: "", sort: "masuk" }, 1), "/?sort=masuk#users");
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
  assert.match(page, /<a class="stat-link" href="\/#users"><span class="eyebrow">Pengguna asli<\/span><strong>1<\/strong>/);
  assert.match(page, /<a class="stat-link" href="\/\?segment=all&amp;month=2026-11#users"><span class="eyebrow">Daftar bulan ini<\/span><strong>1<\/strong>/);
  assert.match(page, /<a href="\/\?month=2026-11#users">1 asli<\/a>/);
  assert.match(page, /<a class="stat-link" href="\/\?segment=all#users"><span class="eyebrow">Total akun<\/span><strong>3<\/strong>/);
  assert.match(page, /<a href="\/\?segment=simulation#users">1 simulasi<\/a>/);
  assert.match(page, /<a href="\/\?segment=qa#users">1 QA<\/a>/);
  assert.match(page, /<a class="mcol" role="listitem" href="\/\?segment=all&amp;month=2026-10#users" aria-label="Okt 2026: 2 pendaftaran, 0 asli">/);
  // Test and real accounts are side-by-side bars, real on the right, each labelled with its own count.
  assert.match(page, /<div class="legend"><span class="key muted"><\/span>Tim &amp; tes<span class="key blue"><\/span>Asli<\/div>/);
  assert.match(page, /<span class="mbars" aria-hidden="true"><i class="other" style="height:100.00%" data-v="2"><\/i><i class="real" style="height:0.00%" data-v="0"><\/i><\/span>\s*<span class="mlabel" aria-hidden="true">Okt 2026<\/span>\s*<span class="mtotal" aria-hidden="true">2 total<\/span>/);
  // This month leads: hero card (1 real of 1), compared with October (0 real).
  assert.match(page, /<a class="acq-hero" href="\/\?month=2026-11#users">/);
  assert.match(page, /<strong>1<\/strong>\s*<span class="acq-sub">pengguna asli baru<\/span>\s*<span class="delta up">▲ 1 dari Okt 2026<\/span>/);
  assert.match(page, /<details class="acq-table"><summary>Rincian per bulan<\/summary>/);
  assert.match(page, /<td><a href="\/\?month=2026-10#users">0<\/a><\/td>/); // the month's "Asli" cell
  // Tabs open on Asli, and no month chip without a month filter.
  assert.match(page, /<nav class="tabs" aria-label="Segmen akun"><a href="\/#users" aria-current="page">Asli <span>1<\/span><\/a><a href="\/\?segment=all#users">Semua <span>3<\/span>/);
  assert.doesNotMatch(page, /class="chip"/);
  // With a month filter, tab counts follow the month and a chip clears it.
  const october = render("2026-10");
  assert.match(october, /<a class="chip" href="\/#users" aria-label="Hapus filter bulan Okt 2026">Bulan Okt 2026/);
  assert.match(october, /Asli <span>0<\/span><\/a><a href="\/\?segment=all&amp;month=2026-10#users">Semua <span>2<\/span>/);
  assert.match(october, /<option value="2026-10" selected>Okt 2026<\/option>/);
  assert.match(october, /<option value="2026-11">Nov 2026 · bulan ini<\/option>/);
  // "Bulan ini" lists this month's signups for the active segment in one click.
  assert.match(page, /<nav class="tabs" aria-label="Periode daftar"><a href="\/#users" aria-current="page">Semua waktu<\/a><a href="\/\?month=2026-11#users">Bulan ini · Nov 2026 <span>1<\/span><\/a><\/nav>/);
  assert.match(october, /<nav class="tabs" aria-label="Periode daftar"><a href="\/#users">Semua waktu<\/a><a href="\/\?month=2026-11#users">Bulan ini/);
  assert.match(render("2026-11"), /<a href="\/\?month=2026-11#users" aria-current="page">Bulan ini · Nov 2026 <span>1<\/span>/);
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

// readAdminAccess runs with mocked auth, transpiled like the other server-module tests.
const accessSource = ts.transpileModule(readFileSync(new URL("../lib/server/adminAccess.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
type AccessOptions = { preview?: boolean; configured?: boolean; admin?: boolean; ids?: string; user?: unknown; authError?: unknown; authThrows?: unknown };
async function access(o: AccessOptions = {}) {
  const api = {} as { readAdminAccess(): Promise<{ status: string; userId?: string; email?: string | null }> };
  runInNewContext(accessSource, { exports: api, Error, process: { env: { SALAPI_ADMIN_USER_IDS: o.ids ?? adminId } }, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@supabase/supabase-js") return { isAuthSessionMissingError };
    if (name === "@/lib/local-preview") return { isLocalPreview: o.preview ?? false };
    if (name === "@/lib/supabase/env") return { supabaseConfigured: () => o.configured ?? true, supabaseAdminConfigured: () => o.admin ?? true };
    if (name === "@/lib/admin-users") return { parseAdminIds };
    if (name === "@/lib/supabase/server") return { async createSupabaseServer() { return { auth: { async getUser() {
      if (o.authThrows) throw o.authThrows;
      return { data: { user: o.user === undefined ? { id: adminId, email: "owner@example.com", is_anonymous: false } : o.user }, error: o.authError ?? null };
    } } }; } };
    throw Error(`Unexpected dependency ${name}`);
  } });
  return api.readAdminAccess();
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
const directorySource = ts.transpileModule(readFileSync(new URL("../lib/server/adminDirectory.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
type HorizonReply = { status: number; body?: unknown } | "throw";
type DirectoryOptions = { pages?: unknown[][]; listError?: boolean; wallets?: { user_id: string; public_key: unknown }[]; walletError?: boolean;
  handles?: Record<string, unknown>; horizon?: Record<string, HorizonReply> };
function directory(o: DirectoryOptions = {}) {
  const calls = { list: 0, columns: [] as string[], fetched: [] as string[] };
  const api = {} as { loadAdminDirectory(): Promise<unknown>; loadAccountRows(users: AdminAuthUser[]): Promise<AdminAccountRow[]> };
  const supabase = {
    auth: { admin: { async listUsers({ page }: { page: number }) {
      calls.list++;
      return o.listError ? { data: { users: [] }, error: Error("down") } : { data: { users: o.pages?.[page - 1] ?? [] }, error: null };
    } } },
    from(table: string) {
      assert.equal(table, "wallets");
      return { select(columns: string, options?: unknown) {
        calls.columns.push(columns);
        if (options) return Promise.resolve({ count: o.walletError ? null : (o.wallets ?? []).length, error: o.walletError ? Error("db") : null });
        return { async in(column: string, ids: string[]) {
          assert.equal(column, "user_id");
          return o.walletError ? { data: null, error: Error("db") } : { data: (o.wallets ?? []).filter(w => ids.includes(w.user_id)), error: null };
        } };
      } };
    },
  };
  async function fetch(url: URL) {
    calls.fetched.push(String(url));
    const reply = o.horizon?.[url.pathname.split("/").pop() ?? ""] ?? { status: 404 };
    if (reply === "throw") throw Error("network");
    return { status: reply.status, ok: reply.status >= 200 && reply.status < 300, async json() { return reply.body; } };
  }
  runInNewContext(directorySource, { exports: api, Error, Map, Promise, Array, URL, AbortSignal, setTimeout, clearTimeout, fetch, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@stellar/stellar-sdk") return { StrKey };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => supabase };
    if (name === "@/lib/server/stellar") return { CONTRACTS: { usernameRegistry: "registry" }, HORIZON: "https://horizon-testnet.stellar.org", sc: { addr: (x: string) => x },
      async readContract(_id: string, method: string, [owner]: string[]) {
        assert.equal(method, "username_of");
        const value = o.handles?.[owner] ?? Error("Error(Contract, #3)");
        if (value instanceof Error) throw value;
        return value;
      } };
    if (name === "@/lib/username-onboarding") return { USERNAME_PATTERN: /^[a-z0-9_]{3,32}$/ };
    if (name === "@/lib/admin-users") return { sentTransactionCount };
    throw Error(`Unexpected dependency ${name}`);
  } });
  return { api, calls };
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("the directory dedupes paged users, keeps only needed metadata and fails loudly", async () => {
  const full = Array.from({ length: 1000 }, (_, i) => ({ id: `u${i}`, email: `${i}@example.com`, created_at: "2026-11-01T00:00:00Z",
    app_metadata: { provider: "email", synthetic: true, simulation_persona_id: "persona" }, user_metadata: { full_name: "Name", avatar_url: "x" } }));
  const { api, calls } = directory({ pages: [full, [full[999], { id: "last", created_at: "2026-11-02T00:00:00Z" }]], wallets: [{ user_id: "u1", public_key: "G" }] });
  const result = plain(await api.loadAdminDirectory());
  assert.equal(calls.list, 2);
  assert.equal(result.users.length, 1001);
  assert.deepEqual(result.users[0].app_metadata, { provider: "email", synthetic: true });
  assert.deepEqual(result.users[0].user_metadata, {});
  assert.equal(result.walletCount, 1);
  await assert.rejects(directory({ listError: true }).api.loadAdminDirectory());
});

test("account rows separate confirmed absence from failed reads and never select secrets", async () => {
  const other = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
  const third = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
  const accounts = ["a", "b", "c", "d", "e"].map(id => user({ id }));
  const { api, calls } = directory({
    wallets: [{ user_id: "a", public_key: address }, { user_id: "c", public_key: "not-a-key" }, { user_id: "d", public_key: other }, { user_id: "e", public_key: third }],
    handles: { [address]: "owner_1", [other]: Error("rpc down"), [third]: "BAD NAME" },
    horizon: {
      [address]: { status: 200, body: { id: address, sequence: ((77n << 32n) + 12n).toString() } },
      [other]: { status: 200, body: { id: third, sequence: "1" } },
      [third]: "throw",
    },
  });
  const rows = plain(await api.loadAccountRows(accounts));
  assert.deepEqual(rows.map((r: AdminAccountRow) => [r.user.id, r.wallet.status, r.username.status, r.sentTx.status]), [
    ["a", "ok", "ok", "ok"],          // registered username, 12 sent
    ["b", "none", "none", "none"],    // no wallet row
    ["c", "error", "error", "error"], // corrupt stored key, nothing fetched for it
    ["d", "ok", "error", "error"],    // RPC failure; Horizon answered for another account
    ["e", "ok", "error", "error"],    // invalid stored handle; Horizon network error
  ]);
  assert.equal(rows[0].username.value, "owner_1");
  assert.equal(rows[0].sentTx.value, 12);
  assert.deepEqual(calls.columns, ["user_id, public_key"]);
  assert.deepEqual(calls.fetched.sort(), [address, other, third].map(a => `https://horizon-testnet.stellar.org/accounts/${a}`).sort());
  const unfunded = plain(await directory({ wallets: [{ user_id: "a", public_key: address }] }).api.loadAccountRows([user({ id: "a" })]));
  assert.deepEqual([unfunded[0].username.status, unfunded[0].sentTx.status], ["none", "none"]);
  const dbDown = plain(await directory({ walletError: true }).api.loadAccountRows([user({ id: "a" })]));
  assert.deepEqual([dbDown[0].wallet.status, dbDown[0].sentTx.status], ["error", "error"]);
  assert.deepEqual(plain(await directory().api.loadAccountRows([])), []);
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

test("the panel offers the real-accounts Excel export", () => {
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users: [user()], walletCount: 1, rows: [], query: { segment: "qa", q: "", page: 1, month: "2026-10", sort: "daftar" }, page: 1, pages: 1, matches: 0,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date(), appUrl: "https://salapi.app",
  }));
  assert.match(page, /<a class="button ghost small" href="\/\?format=xlsx&amp;month=2026-10" download>⬇ Export akun asli \(Excel, sesuai filter\)<\/a>/);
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
  assert.deepEqual(monthlySignups([admin, person], new Date("2026-11-20T00:00:00Z")).at(-1), { month: "2026-11", total: 2, real: 1 });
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
  const days = dailySignups([
    user({ created_at: "2026-11-19T17:30:00Z" }),                                  // 20 Nov WIB
    user({ created_at: "2026-11-20T01:00:00Z", app_metadata: { synthetic: true } }), // 20 Nov WIB
    user({ created_at: "2026-10-01T00:00:00Z" }),                                  // outside the window
  ], new Date("2026-11-20T05:00:00Z"));
  assert.equal(days.length, 30);
  assert.deepEqual(days[0], { day: "2026-10-22", total: 0, real: 0 });
  assert.deepEqual(days.at(-1), { day: "2026-11-20", total: 2, real: 1 });
  assert.equal(days.reduce((sum, day) => sum + day.total, 0), 2);
});

test("the panel shows the team segment, sort links, the 30-day strip and card labels", () => {
  const users = markTeam([user({ id: adminId, created_at: "2026-11-19T03:00:00Z" }), user({ created_at: "2026-11-18T03:00:00Z" })], new Set([adminId]));
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users, walletCount: 2, rows: [{ user: users[0], wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }],
    query: { segment: "all", q: "", page: 1, month: "", sort: "masuk" }, page: 1, pages: 1, matches: 2,
    adminIds: new Set([adminId]), viewerId: adminId, viewerEmail: null, now: new Date("2026-11-20T05:00:00Z"), appUrl: "https://salapi.app",
  }));
  assert.match(page, /<span class="eyebrow">Pengguna asli<\/span><strong>1<\/strong>/);
  assert.match(page, /<a href="\/\?segment=team#users">1 tim<\/a>/);
  assert.match(page, /<a href="\/\?segment=team&amp;sort=masuk#users">Tim <span>1<\/span><\/a>/);
  assert.match(page, /<span class="pill team">Tim<\/span><span class="pill admin">Admin<\/span>/);
  assert.match(page, /<a href="\/\?segment=all#users">Daftar terbaru<\/a><a href="\/\?segment=all&amp;sort=masuk#users" aria-current="page">Terakhir masuk<\/a>/);
  assert.match(page, /<input type="hidden" name="sort" value="masuk">/);
  assert.match(page, /aria-label="Pendaftaran harian 30 hari terakhir: 2 daftar, 1 asli"/);
  assert.equal((page.match(/<span class="day[^"]*" title=/g) ?? []).length, 30);
  // Side by side like the monthly chart: real bar on the right. 18 Nov = one real signup, 19 Nov = one team signup.
  assert.match(page, /title="18 Nov: 1 daftar, 1 asli"><i class="day-other" style="height:0.00%"><\/i><i class="day-real" style="height:100.00%"><\/i>/);
  assert.match(page, /title="19 Nov: 1 daftar, 0 asli"><i class="day-other" style="height:100.00%"><\/i><i class="day-real" style="height:0.00%"><\/i>/);
  for (const label of ["Daftar", "Akun", "Username", "Wallet", "Tx terkirim"]) assert.match(page, new RegExp(`<td( class="num")? data-label="${label}">`));
});

const snap = (rows: Record<string, [string | null, number]>) => new Map(Object.entries(rows).map(([id, [username, txSent]]) => [id, { wallet: address, username, txSent }]));

test("activation counts on-chain steps from the snapshot and sign-ins from Auth", () => {
  assert.equal(activity({ wallet: address, username: "a_1", txSent: 1 }), 0); // the username claim alone
  assert.equal(activity({ wallet: address, username: null, txSent: 2 }), 2);
  assert.equal(activity({ wallet: null, username: null, txSent: 0 }), 0);
  const now = new Date("2026-11-20T05:00:00Z");
  const signIns = ["2026-11-19T00:00:00Z", "2026-11-01T00:00:00Z", "2026-09-01T00:00:00Z", null];
  const users = ["a", "b", "c", "d"].map((id, i) => user({ id, last_sign_in_at: signIns[i] }));
  const latest = snap({ a: ["a_1", 5], b: ["b_1", 2], c: [null, 0] }); // d is not in the snapshot yet
  assert.deepEqual(activationFunnel(users, { day: "2026-11-20", capturedAt: "2026-11-19T17:15:00Z", latest, weekAgoDay: null, weekAgo: null }, now),
    { registered: 4, covered: 3, username: 2, transacted: 2, regular: 1, signedIn7: 1, signedIn30: 2, transacting7: null });
  // With a week of history: a sent 2 more, b only had its username before and sent 1 since.
  const weekAgo = snap({ a: ["a_1", 3], b: ["b_1", 1] });
  assert.equal(activationFunnel(users, { day: "2026-11-20", capturedAt: "", latest, weekAgoDay: "2026-11-13", weekAgo }, now).transacting7, 2);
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
  const ready = render({ day: "2026-11-20", capturedAt: "2026-11-19T17:15:00Z", latest: snap({ a: ["a_1", 4] }), weekAgoDay: null, weekAgo: null });
  // Folded by default (no "open"), headline numbers in the summary line.
  assert.match(ready, /<details class="panel fold" id="activation">/);
  assert.match(ready, /<span><b>50%<\/b> pernah bertransaksi<\/span><span><b>1<\/b> rutin<\/span>/);
  assert.match(ready, /<span class="tag">Snapshot 20 Nov 2026, 00\.15 WIB<\/span>/);
  assert.match(ready, /<b>1<\/b>\s*<span class="fname">Punya username<\/span>/);
  assert.match(ready, /<span class="fname">Pernah bertransaksi<\/span><small>≥1 transaksi selain klaim username<\/small>/);
  assert.match(ready, /50% dari terdaftar · <em>100% dari langkah sebelumnya<\/em>/);
  // Acquisition comes before the folded activation panel.
  assert.ok(ready.indexOf('id="months-title"') < ready.indexOf('id="funnel-title"'));
  assert.match(ready, /1 akun asli belum ada di snapshot/);
  assert.match(ready, /<a href="\/\?sort=tx#users">Tx terbanyak<\/a>/);
});

// adminSnapshot runs with a mocked directory loader and Supabase.
const snapshotSource = ts.transpileModule(readFileSync(new URL("../lib/server/adminSnapshot.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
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
  const api = {} as { writeAccountSnapshot(now?: Date): Promise<unknown>; readSnapshotState(): Promise<unknown> };
  runInNewContext(snapshotSource, { exports: api, Error, Map, Promise, Number, String, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/admin-users") return { wibDay: (iso: string) => new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 10) };
    if (name === "@/lib/server/adminDirectory") return {
      async loadAdminDirectory() { return { users: (o.rows ?? []).map(r => r.user), walletCount: 0 }; },
      async loadAccountRows() { return o.rows ?? []; },
    };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => ({ from(table: string) {
      assert.equal(table, "admin_account_snapshots");
      return { ...query(), upsert(records: unknown[], options: unknown) { calls.upserts.push(records); calls.conflict.push(options); return Promise.resolve({ error: o.failWrite ? Error("db") : null }); } };
    } }) };
    throw Error(`Unexpected dependency ${name}`);
  } });
  return { api, calls };
}

test("the snapshot writes only fully-read accounts, keyed by WIB day", async () => {
  const rows: AdminAccountRow[] = [
    { user: user({ id: "a" }), wallet: { status: "ok", value: address }, username: { status: "ok", value: "a_1" }, sentTx: { status: "ok", value: 4 } },
    { user: user({ id: "b" }), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } },
    { user: user({ id: "c" }), wallet: { status: "ok", value: address }, username: { status: "error" }, sentTx: { status: "ok", value: 1 } },
  ];
  const { api, calls } = snapshotModule({ rows });
  assert.deepEqual(plain(await api.writeAccountSnapshot(new Date("2026-11-19T17:15:00Z"))), { ok: true, day: "2026-11-20", written: 2, skipped: 1 });
  assert.deepEqual(plain(calls.upserts[0]), [
    { day: "2026-11-20", user_id: "a", wallet: address, username: "a_1", tx_sent: 4, captured_at: "2026-11-19T17:15:00.000Z" },
    { day: "2026-11-20", user_id: "b", wallet: null, username: null, tx_sent: 0, captured_at: "2026-11-19T17:15:00.000Z" },
  ]);
  assert.deepEqual(plain(calls.conflict[0]), { onConflict: "day,user_id" });
  await assert.rejects(snapshotModule({ rows, failWrite: true }).api.writeAccountSnapshot());
});

test("reading snapshots returns the latest day and the newest one at least a week older", async () => {
  const row = (day: string, user_id: string, tx_sent: number, username: string | null = null) => ({ day, user_id, wallet: address, username, tx_sent, captured_at: `${day}T00:15:00+07:00` });
  const stored = [row("2026-11-20", "a", 5, "a_1"), row("2026-11-20", "b", 1), row("2026-11-14", "a", 4, "a_1"), row("2026-11-13", "a", 2, "a_1"), row("2026-11-10", "a", 1, "a_1")];
  const state = await snapshotModule({ stored }).api.readSnapshotState() as { day: string; weekAgoDay: string; latest: Map<string, unknown>; weekAgo: Map<string, unknown> };
  assert.equal(state.day, "2026-11-20");
  assert.equal(state.weekAgoDay, "2026-11-13");
  assert.deepEqual(plain([...state.latest]), [["a", { wallet: address, username: "a_1", txSent: 5 }], ["b", { wallet: address, username: null, txSent: 1 }]]);
  assert.deepEqual(plain([...state.weekAgo]), [["a", { wallet: address, username: "a_1", txSent: 2 }]]);
  assert.equal(await snapshotModule().api.readSnapshotState(), null);
});

const cronSource = ts.transpileModule(readFileSync(new URL("../app/api/cron/admin-snapshot/route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
test("the snapshot cron runs only with the exact bearer secret and no query string", async () => {
  const secret = "s".repeat(40);
  let runs = 0;
  const health = { mode: "off", treasury: { configured: true, ok: true, usdcAvailableUnits: "160000000000", usdcAuthorized: true, xlmAvailableStroops: "71000000000", numSponsoring: 3 },
    grants: { ok: true, epoch: 1, open: 0, failed: 0, paid24h: 2 } };
  const load = (env: Record<string, string | undefined>) => {
    const api = {} as { GET(request: Request): Promise<Response> };
    runInNewContext(cronSource, { exports: api, URL, Buffer, Response, console: { error() {} }, process: { env }, require(name: string) {
      if (name === "node:crypto") return { timingSafeEqual: (a: Buffer, b: Buffer) => a.equals(b) };
      if (name === "@/lib/server/adminSnapshot") return { async writeAccountSnapshot() { runs++; return { ok: true, day: "2026-11-20", written: 1, skipped: 0 }; } };
      // [C30] The shared treasury and the 100 USDC grant counts ride along, read-only; a failed read never fails the snapshot.
      if (name === "@/lib/server/usdcGrants") return { async readUsdcGrantHealth() {
        if (env.GRANT_HEALTH_THROWS) throw Error("Fixture Horizon outage");
        return health;
      } };
      throw Error(`Unexpected dependency ${name}`);
    } });
    return api.GET;
  };
  const get = load({ CRON_SECRET: secret });
  const call = (auth?: string, query = "") => get(new Request(`https://salapi.app/api/cron/admin-snapshot${query}`, { headers: auth ? { authorization: auth } : {} }));
  assert.equal((await call()).status, 401);
  assert.equal((await call(`Bearer ${"x".repeat(40)}`)).status, 401);
  assert.equal((await call(`Bearer ${secret}`, "?x=1")).status, 401);
  assert.equal(runs, 0);
  const ok = await call(`Bearer ${secret}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, day: "2026-11-20", written: 1, skipped: 0, usdcGrants: health });
  assert.equal(runs, 1);
  const degraded = await load({ CRON_SECRET: secret, GRANT_HEALTH_THROWS: "1" })(new Request("https://salapi.app/api/cron/admin-snapshot", { headers: { authorization: `Bearer ${secret}` } }));
  assert.equal(degraded.status, 200);
  assert.deepEqual(await degraded.json(), { ok: true, day: "2026-11-20", written: 1, skipped: 0, usdcGrants: { ok: false } });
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
      donations: { status: "ok", value: { count: 2, totalStroops: "150000000", recent: [{ campaignId: "7", amountStroops: "125000000", createdAt: "2026-11-19T16:11:30Z", anonymous: true, hash: "b".repeat(64) }] } },
      campaigns: { status: "none" },
      arisanRooms: { status: "error" },
      history: { status: "ok", value: [{ day: "2026-11-19", txSent: 23 }, { day: "2026-11-20", txSent: 24 }] },
    },
  }));
  assert.doesNotMatch(page, /<script|<b>x<\/b>|<i>Solar<\/i>/);
  assert.match(page, /<h1 class="detail-email">&lt;b&gt;x&lt;\/b&gt;@gmail\.com<\/h1>/);
  assert.match(page, /<span class="pill team">Tim<\/span><span class="pill admin">Admin<\/span>/);
  assert.match(page, /Masuk terakhir belum pernah/);
  assert.match(page, /<span class="handle">@owner_1<\/span>/);
  assert.match(page, /9875\.5 XLM · 12 USDC/);
  assert.match(page, /<strong>24<\/strong>/);
  assert.match(page, /15 XLM total/); // 150000000 stroops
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
  assert.match(page, /<a href="\/#users">Pengguna<\/a>/);
  assert.match(page, /<a class="back" href="\/#users">← Pengguna<\/a>/);
});

test("directory emails open the detail page; unknown ids get a not-found page", () => {
  const page = renderAdminDocument("Admin", renderAdminPanel({
    users: [user()], walletCount: 1, rows: [{ user: user(), wallet: { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }],
    query: { segment: "real", q: "", page: 1, month: "", sort: "daftar" }, page: 1, pages: 1, matches: 1,
    adminIds: new Set(), viewerId: adminId, viewerEmail: null, now: new Date(), appUrl: "https://salapi.app",
  }));
  assert.match(page, new RegExp(`<a class="strong email" href="/\\?user=${otherId}">person@gmail\\.com</a>`));
  assert.match(page, /<a href="#users">Pengguna<\/a>/); // on the overview the anchors stay on the page
  assert.match(renderAdminDocument("Admin", renderAdminUserMissing({ viewerId: adminId, viewerEmail: null, appUrl: "https://salapi.app" })), /<h1>Akun tidak ditemukan<\/h1>/);
});

// adminUserDetail runs with mocked account rows, Horizon, wallet history and Supabase.
const detailSource = ts.transpileModule(readFileSync(new URL("../lib/server/adminUserDetail.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function detailModule(o: { wallet?: string | null; horizon?: { status: number; body?: unknown }; tables?: Record<string, Record<string, unknown>[] | "error">; history?: "error" } = {}) {
  const filters: string[] = [];
  const api = {} as { loadAdminUserDetail(user: AdminAuthUser): Promise<unknown> };
  const table = (name: string) => {
    const data = o.tables?.[name] ?? [];
    const result = data === "error" ? { data: null, error: Error("db") } : { data, error: null };
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "eq"]) chain[method] = (...args: unknown[]) => { if (method === "eq") filters.push(`${name}:${args.join("=")}`); return chain; };
    chain.or = (filter: string) => { filters.push(`${name}:or(${filter})`); return chain; };
    chain.limit = () => Promise.resolve(result);
    chain.then = (resolve: (value: unknown) => void) => resolve(result); // awaited without limit()
    return chain;
  };
  runInNewContext(detailSource, { exports: api, Error, Map, Promise, Number, String, BigInt, URL, AbortSignal, async fetch(url: URL) {
    const reply = o.horizon ?? { status: 404 };
    assert.equal(String(url), `https://horizon-testnet.stellar.org/accounts/${o.wallet}`);
    return { status: reply.status, ok: reply.status === 200, async json() { return reply.body; } };
  }, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/server/stellar") return { HORIZON: "https://horizon-testnet.stellar.org" };
    if (name === "@/lib/wallet-activity") return { USDC_TESTNET_ISSUER: "ISSUER" };
    if (name === "@/lib/server/adminDirectory") return { async loadAccountRows([target]: AdminAuthUser[]) {
      return [{ user: target, wallet: o.wallet ? { status: "ok", value: o.wallet } : { status: "none" }, username: { status: "none" }, sentTx: { status: "none" } }];
    } };
    if (name === "@/lib/server/walletActivity") return { async readWalletActivityPage() { return { ok: true, items: Array.from({ length: 20 }, (_, i) => ({ id: String(i) })) }; } };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => ({ from(name: string) {
      if (name === "admin_account_snapshots" && o.history === "error") return table("missing-error");
      return table(name);
    } }) };
    throw Error(`Unexpected dependency ${name}`);
  } });
  return { api, filters };
}

test("the detail loader totals donations, dedupes rooms, keeps known balances, and isolates failures", async () => {
  const { api, filters } = detailModule({
    wallet: address,
    horizon: { status: 200, body: { id: address, balances: [
      { asset_type: "native", balance: "100.5000000" },
      { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "ISSUER", balance: "3.0000000" },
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
      admin_account_snapshots: [{ day: "2026-11-20", tx_sent: 4 }, { day: "2026-11-19", tx_sent: 3 }],
    },
  });
  const detail = plain(await api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual(detail.balances, { status: "ok", value: [{ asset: "XLM", amount: "100.5000000" }, { asset: "USDC", amount: "3.0000000" }] });
  assert.equal(detail.activity.value.length, 15);
  assert.deepEqual([detail.donations.value.count, detail.donations.value.totalStroops, detail.donations.value.recent.length], [3, "150000000", 3]);
  assert.deepEqual(detail.campaigns, { status: "error" });
  assert.deepEqual(detail.arisanRooms, { status: "ok", value: ["Arisan RT", "Arisan Kantor"] });
  assert.deepEqual(detail.history, { status: "ok", value: [{ day: "2026-11-19", txSent: 3 }, { day: "2026-11-20", txSent: 4 }] });
  assert.ok(filters.includes(`campaign_donors:or(owner_id.eq.${adminId},donor_wallet.eq.${address})`));
  assert.ok(filters.includes(`arisan_member_notifications:wallet=${address}`));

  // No wallet: wallet-bound parts are confirmed absent and nothing asks Horizon.
  const bare = plain(await detailModule({ wallet: null }).api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual([bare.balances, bare.activity, bare.campaigns, bare.arisanRooms], [{ status: "none" }, { status: "none" }, { status: "none" }, { status: "none" }]);
  // Testnet doesn't know the account: no balances rather than a failure.
  assert.deepEqual(plain(await detailModule({ wallet: address }).api.loadAdminUserDetail(user({ id: adminId }))).balances, { status: "ok", value: [] });
  // Horizon answering for another account is a failure, not data.
  const wrong = plain(await detailModule({ wallet: address, horizon: { status: 200, body: { id: other, balances: [] } } }).api.loadAdminUserDetail(user({ id: adminId })));
  assert.deepEqual(wrong.balances, { status: "error" });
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
  assert.match(page, /<form class="filters" method="get" action="\/#users" novalidate autocomplete="off" role="search" aria-label="Filter pengguna">\s*<input type="hidden" name="segment" value="all"><input type="hidden" name="sort" value="masuk">/);
  assert.match(page, /<select name="month"><option value="">Semua bulan<\/option><option value="2026-11">Nov 2026 · bulan ini<\/option><option value="2026-10">Okt 2026<\/option><option value="2026-09">Sep 2026<\/option><\/select>/);
  assert.match(page, /<input type="date" name="from" value="2026-11-01" max="2026-11-20">/);
  assert.match(page, /<input type="date" name="to" value="2026-11-15" max="2026-11-20">/);
  assert.match(page, /<a class="chip" href="\/\?segment=all&amp;q=budi&amp;sort=masuk#users" aria-label="Hapus filter tanggal">Daftar 1 Nov 2026 sampai 15 Nov 2026/);
  assert.match(page, /aria-label="Hapus pencarian">Cari "budi" </);
  assert.match(page, /<a class="clear" href="\/\?segment=all&amp;sort=masuk#users">Reset<\/a>/);
  assert.match(page, /href="\/\?format=xlsx&amp;from=2026-11-01&amp;to=2026-11-15" download>⬇ Export akun asli \(Excel, sesuai filter\)/);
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
  assert.match(stale, /<p class="notice warn users-notice" role="status">2 akun asli yang daftar setelah periode ini tidak tampil, terbaru 2 Des 2026 22\.51 WIB\. <a href="\/#users">Tampilkan semua waktu<\/a><\/p>[^]*<table class="users">/);
  assert.match(panel(all, "month=2026-11"), /users-notice" role="status">1 akun asli yang daftar setelah periode ini tidak tampil, terbaru 2 Des 2026 22\.51 WIB\.[^]*<table class="users">/);
  // An old end date does the same; on "Semua" the simulation account counts too, and the segment is kept.
  assert.match(panel(all, "segment=all&to=2026-11-20"), /3 akun yang daftar setelah periode ini tidak tampil, terbaru 2 Des 2026 22\.51 WIB\. <a href="\/\?segment=all#users">Tampilkan semua waktu<\/a>/);
  // The count follows the search box, exactly like the all-time link it offers.
  assert.doesNotMatch(panel(all, "month=2026-10&q=zzz"), /setelah periode ini/);
  assert.match(panel(all, "month=2026-10&q=000000000003"), /1 akun asli yang daftar setelah periode ini tidak tampil[^<]*<a href="\/\?q=000000000003#users">/);
  // Open-ended or current periods hide nothing newer.
  assert.doesNotMatch(panel(all, "from=2026-11-01"), /setelah periode ini/);
  assert.doesNotMatch(panel(all, "month=2026-12"), /setelah periode ini/);
  // An old, empty period: the notice carries the pointer, the empty state does not repeat it.
  const august = panel(all, "month=2026-08");
  assert.match(august, /3 akun asli yang daftar setelah periode ini tidak tampil/);
  assert.match(august, /<p class="empty">Belum ada akun asli yang daftar di periode ini\.<\/p>/);
  // Start of a month with no signups yet: say so and point at the latest real signup.
  assert.match(panel([oct, nov, sim], "month=2026-12"), /<p class="empty">Belum ada akun asli yang daftar di periode ini\. Pendaftar asli terakhir 24 Nov 2026 05\.31 WIB\. <a href="\/#users">Tampilkan semua waktu<\/a><\/p>/);
  const team = markTeam([user({ id: adminId, created_at: "2026-11-20T03:00:00Z" }), oct], new Set([adminId]));
  assert.match(panel(team, "segment=team&month=2026-12"), /<p class="empty">Belum ada akun tim yang daftar di periode ini\. Pendaftar tim terakhir 20 Nov 2026 10\.00 WIB\. <a href="\/\?segment=team#users">Tampilkan semua waktu<\/a><\/p>/);
  // A month and a date range that cannot overlap are called out instead of an empty table.
  const clash = panel(all, "month=2026-11&from=2026-12-02");
  assert.match(clash, /<p class="empty">Bulan Nov 2026 dan tanggal daftar sejak 2 Des 2026 tidak beririsan, jadi tidak ada akun yang bisa tampil\. <a href="\/#users">Hapus semua filter<\/a><\/p>/);
  assert.doesNotMatch(clash, /setelah periode ini/);
  // Search misses say which segment was searched and point at matches elsewhere.
  assert.match(panel(all, "q=zzz"), /<p class="empty">Tidak ada akun asli yang cocok dengan pencarian "zzz"\. <a href="\/#users">Hapus semua filter<\/a><\/p>/);
  assert.match(panel(all, "q=sim.new"), /<p class="empty">Tidak ada akun asli yang cocok dengan pencarian "sim\.new"\. 1 akun cocok di segmen lain\. <a href="\/\?segment=all&amp;q=sim\.new#users">Cari di semua segmen<\/a><\/p>/);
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
  assert.match(head(""), /<th aria-sort="descending"><a class="th-sort" href="\/\?sort=lama#users" title="Urutkan dari pendaftar terlama">Daftar<span class="th-arrow" aria-hidden="true">↓<\/span><\/a><\/th>/);
  // Oldest first: marked ascending, clicking returns to newest first, other filters kept.
  assert.match(head("segment=all&sort=lama"), /<th aria-sort="ascending"><a class="th-sort" href="\/\?segment=all#users" title="Urutkan dari pendaftar terbaru">Daftar<span class="th-arrow" aria-hidden="true">↑<\/span><\/a><\/th>/);
  // Another sort active: the header offers newest first, unmarked.
  assert.match(head("sort=masuk"), /<th><a class="th-sort" href="\/#users" title="Urutkan dari pendaftar terbaru">Daftar<span class="th-arrow" aria-hidden="true">↕<\/span><\/a><\/th>/);
  // Tx terkirim sorts only when the daily snapshot exists.
  assert.match(head(""), /<th class="num">Tx terkirim<\/th>/);
  const snapshot: SnapshotState = { day: "2026-12-03", capturedAt: "2026-12-03T00:00:00Z", latest: new Map(), weekAgoDay: null, weekAgo: null };
  assert.match(head("", snapshot), /<th class="num"><a class="th-sort" href="\/\?sort=tx#users" title="Urutkan dari tx terbanyak">Tx terkirim<span class="th-arrow" aria-hidden="true">↕<\/span><\/a><\/th>/);
  assert.match(head("sort=tx", snapshot), /<th class="num" aria-sort="descending"><a class="th-sort" href="\/\?sort=tx#users" title="Urutkan dari tx terbanyak">Tx terkirim<span class="th-arrow" aria-hidden="true">↓<\/span><\/a><\/th>/);
});

// --- Gas fee section (lib/admin-gas-fee.ts) ---------------------------------------------------------------------

const gasViewer = { viewerId: adminId, viewerEmail: "admin@salapi.app", appUrl: "https://salapi.app" };
const SPONSOR = "GB7IAQUKOYYIGSPFTVLXU7EVLTQOQ4U6G7KA7DCIRMUJUYGW4WUZRJDU";
const gasTx = (over: Partial<GasFeeTx> = {}): GasFeeTx => ({ hash: "a".repeat(64), at: "2026-12-08T10:54:39Z", ok: true, feeStroops: 7_401n, wallet: address, kind: "fee_bump", ...over });
const gasData = (over: Partial<GasFeeData> = {}): GasFeeData => ({
  mode: "on", sponsor: SPONSOR, capStroops: 25_000_000n, dailyLimit: 50, floorStroops: 1_000_000_000n,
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
  // 0.3 XLM above the floor: fees still pass, but a new wallet (1 XLM of reserve) is already refused.
  const tight = renderGasFeePanel(gasViewer, gasData({ account: { nativeStroops: 1_010_000_000n, availableStroops: 1_003_000_000n, sponsoring: 0, baseReserveStroops: 5_000_000n } })).value;
  assert.match(tight, /Saldo sponsor menipis: kurang dari 3,50 XLM di atas batas aman\. Wallet baru butuh reserve 1 XLM/);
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
