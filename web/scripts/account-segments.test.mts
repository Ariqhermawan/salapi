// Who counts as a real person in the admin panel (lib/admin-users.ts, lib/server/accountSegments.ts), the mark an admin gives
// an account, and what opening Pengguna, its Excel export and one account reads. Every name and id here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { ACCOUNT_MARKS, accountMark, accountSegment, activationFunnel, asksForUsers, dailySignups, markTeam, monthlySignups, onlyReal, ruleSegment, storedRows, type AdminAuthUser, type SnapshotState } from "../lib/admin-users.ts";
import { renderAccountMark } from "../lib/admin-detail-view.ts";
import { renderAdminPanel, renderShell } from "../lib/admin-view.ts";
import { html } from "../lib/admin-html.ts";
import { countSignups } from "../lib/landing-stats.ts";
import { appRequire } from "./app-require.ts";

const { SALAPI_SECOND_FEE_WALLET, USDC_WITHDRAWAL_FEE_WALLET } = appRequire()<typeof import("../lib/usdc.ts")>("@/lib/usdc");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wallet = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();
const ADMIN = id(1), TEAMMATE = id(2), NOW = new Date("2026-12-25T05:00:00Z"), AT = "2026-12-25T01:15:00.000Z";
const marked = (as: unknown) => ({ salapi_segment: { as, by: ADMIN, at: AT } });
const account = (n: number, over: Partial<AdminAuthUser> = {}): AdminAuthUser =>
  ({ id: id(n), created_at: "2026-12-24T03:00:00Z", app_metadata: {}, user_metadata: {}, wallet: { address: wallet(n), username: `user_${n}` }, ...over });
/** One of each kind: two decided by the server's list, three by their own data, two by the panel's mark, one real. */
const everyKind = () => markTeam([
  account(1), account(2), account(3, { app_metadata: { synthetic: true } }), account(4, { user_metadata: { is_load_test_user: true } }), account(5, { email: "x@salapi.invalid" }),
  account(6, { app_metadata: marked("team") }), account(7, { app_metadata: marked("qa") }), account(8),
], new Set([ADMIN, TEAMMATE]));
const snapshot = (users: readonly AdminAuthUser[]): SnapshotState => ({ day: "2026-12-25", capturedAt: "2026-12-24T18:03:00Z", weekAgoDay: null, weekAgoAt: null, weekAgo: null,
  latest: new Map(users.map(user => [user.id, { wallet: user.wallet!.address, username: user.wallet!.username, txSent: 9 }])) });

test("order: what an account's own data or the server decides beats every mark, and a mark only takes a real account out", () => {
  assert.deepEqual(everyKind().map(accountSegment), ["team", "team", "simulation", "load_test", "qa", "team", "qa", "real"]);
  const ruled = everyKind().slice(0, 5);
  for (const as of [...ACCOUNT_MARKS, "simulation"]) for (const user of ruled) {
    const contradicted = { ...user, app_metadata: { ...user.app_metadata, ...marked(as) } };
    assert.equal(accountSegment(contradicted), accountSegment(user), `${as} on ${accountSegment(user)}`);
    assert.equal(ruleSegment(contradicted), accountSegment(user));
  }
  // Only a known mark counts, and only in app_metadata, which a person cannot edit.
  for (const bad of [null, "team", {}, { as: "owner", by: ADMIN, at: AT }, { as: "real", by: ADMIN, at: AT }])
    assert.equal(accountSegment(account(9, { app_metadata: { salapi_segment: bad } as never })), "real", JSON.stringify(bad));
  assert.equal(accountSegment(account(9, { user_metadata: marked("team") as never })), "real");
  assert.deepEqual(accountMark(account(9, { app_metadata: marked("qa") })), { as: "qa", by: ADMIN, at: AT });
});

test("real only: every headline and chart of Pengguna counts the real account, and one line says who is left out", () => {
  const users = everyKind(), real = onlyReal(users, accountSegment);
  assert.deepEqual(real.map(user => user.id), [id(8)]);
  assert.deepEqual([monthlySignups(real, NOW), dailySignups(real, NOW).reduce((sum, day) => sum + day.count, 0), activationFunnel(real, snapshot(users), NOW).regular],
    [[{ month: "2026-12", count: 1 }], 1, 1]);
  // @ts-expect-error A chart takes people from onlyReal() and nothing else: plain accounts do not compile.
  monthlySignups(users, NOW);
  // @ts-expect-error The same for the 30-day strip.
  dailySignups(users, NOW);
  // @ts-expect-error The same for the activation steps.
  activationFunnel(users, null, NOW);
  const page = renderAdminPanel({ users, rows: storedRows(users, snapshot(users)), query: { segment: "all", q: "", page: 1, month: "", sort: "daftar" }, page: 1, pages: 1, matches: 8,
    adminIds: new Set([ADMIN]), viewerId: ADMIN, viewerEmail: null, snapshot: snapshot(users), now: NOW, appUrl: "https://salapi.app" }).value;
  for (const label of ["Pengguna asli", "Daftar bulan ini", "Pernah bertransaksi", "Punya wallet"])
    assert.match(page, new RegExp(`<span class="eyebrow">${label}</span><strong>1</strong>`), label);
  assert.match(page, /Tidak ikut: <a [^>]*>3 akun tim<\/a>, <a [^>]*>1 akun simulasi<\/a>, <a [^>]*>1 akun load test<\/a>, <a [^>]*>2 akun QA<\/a>\.<\/p>/);
  const chart = page.slice(page.indexOf('id="months-title"'), page.indexOf('id="users"'));
  assert.deepEqual([...chart.matchAll(/data-v="(\d+)"/g)].map(found => found[1]), ["1"]);
  assert.match(chart, /Pendaftaran harian 30 hari terakhir: 1 orang asli/);
  // The directory still holds everyone.
  for (let n = 1; n <= 8; n++) assert.ok(page.includes(`href="/?user=${id(n)}"`));
  // The landing page keeps counting real and team accounts and leaves test accounts out, marked ones included.
  assert.equal(countSignups(users, new Set([ADMIN, TEAMMATE])), 4);
});

type Row = Record<string, unknown>;
/** The real loaders over tables in memory. `reads` counts what left the server: database, Auth list and the internet. */
function server(o: { users?: AdminAuthUser[]; tables?: Record<string, Row[] | "down">; env?: Record<string, string>; authDown?: boolean; access?: string } = {}) {
  const users = o.users ?? everyKind(), reads = { database: [] as string[], auth: 0, chain: [] as string[] }, saved: [string, unknown][] = [], after: (() => unknown)[] = [];
  const tables: Record<string, Row[] | "down"> = {
    wallets: users.flatMap(user => user.wallet ? [{ user_id: user.id, public_key: user.wallet.address, username: user.wallet.username, custody: "server" }] : []),
    admin_account_snapshots: users.map(user => ({ day: "2026-12-25", captured_at: "2026-12-24T18:03:00Z", user_id: user.id, wallet: user.wallet?.address, username: user.wallet?.username, tx_sent: 9 })), ...o.tables };
  const from = (table: string) => {
    const keep: ((row: Row) => boolean)[] = [];
    let columns = "", range = [0, 999], one = false;
    const query: Row = new Proxy({}, { get: (_, name: string) => name === "then"
      ? (resolve: (value: unknown) => unknown) => {
        reads.database.push(`${table}: ${columns}`);
        const source = tables[table] ?? [], rows = source === "down" ? [] : source.filter(row => keep.every(passes => passes(row)));
        return resolve(source === "down" ? { data: null, count: null, error: { message: "down" } } : { data: one ? rows[0] ?? null : rows.slice(range[0], range[1] + 1), count: rows.length, error: null });
      }
      : (...args: unknown[]) => {
        if (name === "select") columns = String(args[0]);
        if (name === "range") range = args as number[];
        if (name === "limit") range = [0, Number(args[0]) - 1];
        if (name === "maybeSingle") one = true;
        if (name === "eq") keep.push(row => row[String(args[0])] === args[1]);
        if (name === "in") keep.push(row => (args[1] as unknown[]).includes(row[String(args[0])]));
        return query;
      } });
    return query;
  };
  const admin = {
    async listUsers({ page, perPage }: { page: number; perPage: number }) { reads.auth++; return { data: { users: users.slice((page - 1) * perPage, page * perPage) }, error: null }; },
    async getUserById(asked: string) { return o.authDown ? { data: { user: null }, error: { message: "down" } } : { data: { user: users.find(user => user.id === asked) ?? null }, error: null }; },
    async updateUserById(asked: string, change: unknown) { saved.push([asked, change]); return { data: {}, error: o.authDown ? { message: "down" } : null }; },
  };
  const load = appRequire({
    globals: { process: { env: { SALAPI_ADMIN_USER_IDS: ADMIN, SALAPI_TEAM_USER_IDS: TEAMMATE, ...o.env } }, console: { ...console, error() {} }, async fetch(url: URL) {
      reads.chain.push(new URL(url).pathname.replace(/G[A-Z2-7]{55}/, "G"));
      return new Response(JSON.stringify({ id: /G[A-Z2-7]{55}/.exec(String(url))?.[0], sequence: "4294967305", balances: [], _embedded: { records: [] } }), { status: 200 });
    } },
    stubs: {
      "next/server": { after: (task: () => unknown) => after.push(task) }, "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
      "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from, auth: { admin }, async rpc(name: string) { reads.database.push(`rpc ${name}`); return { data: 0, error: null }; } }) },
      "@/lib/server/stellar": { async readContract(_contract: string, method: string) { reads.chain.push(method); return "user_1"; } },
      "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: o.access ?? "admin", userId: ADMIN, email: null, adminIds: new Set([ADMIN]) }) },
    },
  });
  return { ...load<typeof import("../lib/server/accountSegments.ts")>("@/lib/server/accountSegments"), load, reads, saved, after };
}

test("the person behind a wallet: its own account, a cause wallet's creator, Salapi, or nobody we know", async () => {
  const causes = [{ public_key: wallet(90), owner_id: id(8) }, { public_key: wallet(91), owner_id: id(3) }, { public_key: wallet(92), owner_id: id(77) }];
  const api = server({ tables: { cause_wallets: causes } }), { users, person } = await api.readAccounts();
  assert.equal(users.length, 8);
  assert.deepEqual(person(wallet(8)), { wallet: wallet(8), userId: id(8), username: "user_8", segment: "real" });
  assert.deepEqual(person(wallet(90)), { wallet: wallet(90), userId: id(8), username: "user_8", segment: "real" }, "a cause pays as the person who created it");
  assert.deepEqual([wallet(1), wallet(2), wallet(3), wallet(6), wallet(7), wallet(91)].map(address => person(address).segment), ["team", "team", "simulation", "team", "qa", "simulation"]);
  for (const stranger of [wallet(92), wallet(99), "", "not a wallet"]) assert.deepEqual(person(stranger), { wallet: stranger, userId: null, username: null, segment: "unknown" });
  assert.deepEqual([USDC_WITHDRAWAL_FEE_WALLET, SALAPI_SECOND_FEE_WALLET].map(address => person(address).segment), ["salapi", "salapi"], "the panel moving its own fees is not a person paying");
  assert.deepEqual(onlyReal([wallet(8), wallet(90), wallet(3), wallet(99), SALAPI_SECOND_FEE_WALLET], address => person(address).segment), [wallet(8), wallet(90)]);
  assert.ok(!api.reads.database.some(read => /cipher|\*/.test(read)), "public columns only");
  // Without the wallets every payer would look like a stranger: no answer at all, never a smaller one.
  await assert.rejects(server({ tables: { wallets: "down" } }).readAccounts());
  await assert.rejects(server({ tables: { cause_wallets: "down" } }).readAccounts());
  // Past the 1,000 rows one answer holds, every wallet is still read.
  const many = Array.from({ length: 1_203 }, (_, i) => account(i + 10, { wallet: { address: `G${i}`, username: null } }));
  const all = await server({ users: many }).readAccounts();
  assert.deepEqual([all.users.filter(user => user.wallet).length, all.person("G1202").segment], [1_203, "real"]);
});

test("the mark form's POST: two fields, once each, and nothing else", () => {
  const { parseAccountMark } = server();
  const parse = (body: string) => parseAccountMark(new URLSearchParams(body));
  for (const as of ["real", "team", "qa"]) assert.deepEqual(parse(`userId=${id(8)}&as=${as}`), { userId: id(8), as });
  assert.deepEqual(parse(`as=team&userId=${id(171).toUpperCase()}`), { userId: id(171), as: "team" });
  for (const bad of ["", `userId=${id(8)}`, "as=team", `userId=${id(8)}&as=simulation`, `userId=${id(8)}&as=`, "userId=nobody&as=team", `userId=${id(8)},${id(9)}&as=team`, `userId=+${id(8)}&as=team`,
    `userId=${id(8)}&as=team&as=real`, `userId=${id(8)}&userId=${id(9)}&as=team`, `userId=${id(8)}&as=team&extra=1`]) assert.equal(parse(bad), null, bad);
});

test("a mark is written to app_metadata with who and when; real takes it away; everything else writes nothing", async () => {
  const mark = async (userId: string, as: "real" | "team" | "qa", o: Parameters<typeof server>[0] & { actorId?: string } = {}) => {
    const api = server(o), answer = await api.setAccountMark({ userId, as, actorId: o.actorId ?? ADMIN });
    return { ok: answer.ok, saved: api.saved };
  };
  for (const as of ["team", "qa"] as const) {
    const { ok, saved } = await mark(id(8), as);
    const [[target, change]] = saved as [string, { app_metadata: { salapi_segment: { as: string; by: string; at: string } } }][];
    assert.deepEqual([ok, saved.length, target, Object.keys(change), Object.keys(change.app_metadata)], [true, 1, id(8), ["app_metadata"], ["salapi_segment"]]);
    assert.deepEqual([change.app_metadata.salapi_segment.as, change.app_metadata.salapi_segment.by], [as, ADMIN]);
    assert.ok(Math.abs(Date.now() - Date.parse(change.app_metadata.salapi_segment.at)) < 5_000);
  }
  // A marked account can be changed again; null removes the key and leaves the rest of app_metadata alone.
  assert.deepEqual(JSON.parse(JSON.stringify(await mark(id(6), "real"))), { ok: true, saved: [[id(6), { app_metadata: { salapi_segment: null } }]] });
  // Decided by the server's list or the account's own data: no mark, and above all never "real".
  for (const ruled of [1, 2, 3, 4, 5]) for (const as of ACCOUNT_MARKS) assert.deepEqual(await mark(id(ruled), as), { ok: false, saved: [] }, `${as} on ${ruled}`);
  assert.deepEqual(await mark(id(77), "team"), { ok: false, saved: [] }, "an id nobody has");
  assert.deepEqual(await mark(id(8), "owner" as never), { ok: false, saved: [] });
  assert.deepEqual(await mark(id(8), "team", { actorId: TEAMMATE }), { ok: false, saved: [] }, "a teammate is not an admin");
  assert.deepEqual(await mark(id(8), "team", { env: { SALAPI_ADMIN_USER_IDS: "" } }), { ok: false, saved: [] });
  assert.deepEqual(await mark(id(8), "team", { authDown: true }), { ok: false, saved: [] }, "an account that cannot be read is not changed");
});

test("the account page offers the mark, says who set it, and offers nothing where a rule decides", () => {
  const open = renderAccountMark(account(8), "@user_8").value;
  assert.match(open, /Dihitung sebagai <b>Orang asli<\/b>\./);
  assert.match(open, new RegExp(`<form method="post" action="/\\?section=users"><input type="hidden" name="userId" value="${id(8)}">`));
  assert.deepEqual([...open.matchAll(/name="as" value="(\w+)"( checked)?/g)].map(found => [found[1], !!found[2]]), [["real", true], ["team", false], ["qa", false]]);
  assert.match(open, /halaman depan salapi\.app, akun tim tidak/);
  assert.match(renderAccountMark(account(8, { app_metadata: marked("team") }), "@user_8", "boss").value, /<b>Akun tim<\/b>\. Ditandai @boss pada 25 Des 2026, 08\.15 WIB\.[^]*value="team" checked/);
  for (const [n, text] of [[1, "akun tim dari setelan server"], [3, "akun simulasi menurut data akunnya"], [4, "akun load test menurut"], [5, "akun tes menurut"]] as const) {
    const ruled = renderAccountMark(everyKind()[n - 1], "@x").value;
    assert.match(ruled, new RegExp(text)); assert.doesNotMatch(ruled, /<form|<input/);
  }
  assert.doesNotMatch(renderAccountMark(account(8), "<script>").value, /<script>/);
});

test("the server's team list is read in one place", () => {
  const files = ["app", "lib"].flatMap(folder => readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true, encoding: "utf8" })
    .filter(name => /\.tsx?$/.test(name)).map(name => `${folder}/${name.replaceAll("\\", "/")}`));
  const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const readers = files.filter(file => /process\.env\.SALAPI_TEAM_USER_IDS/.test(text(file)));
  // The admin route keeps its own copy only until it uses this module (its lane does that); from then on it may not.
  const old = "app/admin/route.ts", expected = ["lib/server/accountSegments.ts"];
  assert.deepEqual(readers, /accountSegments"/.test(text(old)) ? expected : [old, ...expected]);
});

test("the menu marks the page's own entry, keeps every section, and old links still name Pengguna", () => {
  const shell = (current: Parameters<typeof renderShell>[1]) => renderShell({ viewerId: ADMIN, viewerEmail: null, appUrl: "https://salapi.app" }, current, html`x`).value;
  const links = [...shell("/").slice(0, shell("/").indexOf("<details")).matchAll(/<a href="(\/[^"]*)">([^<]+)</g)].map(found => [found[1], found[2]]);
  assert.deepEqual(links, [["/", "Ringkasan"], ["/?section=fee-wallets", "Fee masuk"], ["/?section=gas-fee", "Gas fee"], ["/?section=users", "Pengguna"], ["/?section=verifications", "Verifikasi"],
    ["/?section=ramp", "Isi saldo &amp; Tarik dana"], ["/?section=receipts&amp;state=attention", "Receipts"], ["/?section=cause-reports", "Cause reports"], ["/?section=cause-reviews", "Cause reviews"],
    ["/?section=cause-comments", "Cause comments"], ["/?section=feedback&amp;state=open", "Feedback"]]);
  assert.doesNotMatch(shell("/"), /aria-current/);
  for (const [current, label] of [["", "Ringkasan"], ["fee-wallets", "Fee masuk"], ["gas-fee", "Gas fee"]] as const)
    assert.deepEqual([...shell(current).matchAll(/aria-current="page" href="[^"]*">([^<]+)/g)].map(found => found[1]), [label]);
  // The rest of the menu is on the page twice: in the sidebar, and folded on a phone.
  for (const [current, label] of [["users", "Pengguna"], ["receipts", "Receipts"], ["feedback", "Feedback"], ["cause-comments", "Cause comments"]] as const)
    assert.deepEqual([...shell(current).matchAll(/aria-current="page" href="[^"]*">([^<]+)/g)].map(found => found[1]), [label, label]);
  for (const link of ["section=users", "q=a", "segment=team", "month=2026-10", "from=2026-10-01", "sort=tx", "check=none", "page=2", "format=xlsx"]) assert.ok(asksForUsers(new URLSearchParams(link)), link);
  for (const link of ["", "section=gas-fee&from=2026-10-01&page=2", "section=receipts&q=a", "notice=updated"]) assert.ok(!asksForUsers(new URLSearchParams(link)), link);
});

test("opening Pengguna or its Excel asks the chain nothing, and one account asks it twice", async () => {
  const users = Array.from({ length: 129 }, (_, i) => account(i + 10));
  const open = async (path: string, shown = users) => {
    const api = server({ users: shown }), { GET } = api.load<typeof import("../app/admin/route.ts")>("@/app/admin/route");
    const response = await GET(new Request(`https://admin.salapi.app${path}`, { headers: { host: "admin.salapi.app" } }));
    assert.equal(response.status, 200, path);
    return { ...api, page: Buffer.from(await response.arrayBuffer()) };
  };
  const list = await open("/?section=users");
  assert.deepEqual(list.reads.chain, []);
  assert.equal(list.page.toString().match(/<span class="handle">@user_\d+<\/span>/g)?.length, 25, "usernames come from the saved wallets");
  assert.equal(list.page.toString().match(/<span class="count">9<\/span>/g)?.length, 25, "sent transactions from the daily snapshot");
  assert.ok(!list.reads.database.some(read => read.startsWith("rpc ")), "the device capture waits until the page was sent");
  assert.equal(list.after.length, 1);
  const file = await open("/?section=users&format=xlsx");
  assert.deepEqual(file.reads.chain, []);
  assert.ok(file.page.length > 10_000);
  // The same reads for 129 accounts as for one: nothing is asked per row.
  assert.equal(list.reads.database.length, (await open("/?section=users", users.slice(0, 1))).reads.database.length);
  const one = await open(`/?user=${id(10)}`);
  assert.deepEqual(one.reads.chain.sort(), ["/accounts/G", "/accounts/G/payments"]);
  assert.match(one.page.toString(), /Dihitung sebagai <b>Orang asli<\/b>/);
});
