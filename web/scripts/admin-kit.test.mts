// The parts of the admin panel (lib/admin-kit.ts), the cards an admin minimised (lib/server/adminFolds.ts through the real
// route), and the committed script. What the script does in a browser: e2e/admin-client.spec.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { html } from "../lib/admin-html.ts";
import { ADMIN_SCRIPT } from "../lib/admin-script.ts";
import { bars, choices, copy, fig, foldCard, periodDays, periodOf, scrollRows, tiles } from "../lib/admin-kit.ts";
import { sourceHash } from "./admin-panel/build.mjs";
import { appRequire } from "./app-require.ts";

const EVIL = `"><img src=x onerror=alert(1)>`, SAFE = "&quot;&gt;&lt;img src=x onerror=alert(1)&gt;";
const count = (page: string, what: string) => page.split(what).length - 1;

test("every text and address is escaped, in each part", () => {
  const parts = [fig(EVIL, EVIL, { unit: EVIL, title: EVIL }), tiles(EVIL, [{ key: "a", label: EVIL, text: EVIL, note: EVIL, href: EVIL }]), choices(EVIL, [{ label: EVIL, href: EVIL, on: true, count: EVIL }]), copy(EVIL, EVIL),
    bars({ id: "a", label: EVIL, list: [{ label: EVIL, name: EVIL, value: 1n, show: EVIL, href: EVIL }, { label: EVIL, name: EVIL, value: 1n, show: EVIL }] }), foldCard(undefined, { id: "a", title: EVIL, eyebrow: EVIL, aside: EVIL }, html`${EVIL}`), scrollRows({ id: "a", label: EVIL, rows: Array(9).fill(html`${EVIL}`) })];
  for (const part of parts) { assert.ok(!String(part).includes("<img"), String(part).slice(0, 80)); assert.ok(String(part).includes(SAFE)); }
});

test("a figure and a tile show the text they were given: nothing is worked out here, so a page writes a failed read as words", () => {
  assert.equal(String(fig("masuk", "9.987,94", { unit: "XLM", title: "9987.9410000" })), `<span class="fig" title="9987.9410000"><span class="nf" data-n="masuk">9.987,94</span> <small>XLM</small></span>`);
  assert.equal(String(fig("a", "0")), `<span class="fig"><span class="nf" data-n="a">0</span></span>`);
  const unread = String(tiles("Uang", [{ key: "a", label: "Masuk", text: "belum terbaca" }]));
  assert.match(unread, />belum terbaca</); assert.doesNotMatch(unread, />0|<p>|<small>|<a /);
  assert.match(String(tiles("Uang", [{ key: "a", label: "Masuk", text: "1", href: "/?a=1&b=2", tone: "green", note: "hari ini" }])), /class="tile spot t-green" style="--i:0">\s*<span class="tl"><a href="\/\?a=1&amp;b=2">Masuk<\/a><\/span>.*<p>hari ini<\/p>/s);
});

test("bars: the tallest is full, the others in proportion, nothing is nothing, and the parts of a bar fill it", () => {
  const list = [3n, 0n, 12n, 6n].map((value, i) => ({ label: `d${i}`, name: `Hari ${i}`, value, show: `${value} USDC` }));
  const page = String(bars({ id: "hari", label: "Per hari", list }));
  assert.deepEqual([...page.matchAll(/class="stack" style="height:([\d.]+)%"/g)].map(([, height]) => Number(height)), [25, 0, 100, 50]);
  assert.deepEqual([...page.matchAll(/<li class="([^"]*)"/g)].map(([, names]) => names), ["bar1", "bar1 zero", "bar1 strong", "bar1"]);
  assert.match(page, /data-tip="Hari 2: 12 USDC" title="Hari 2: 12 USDC"><b>12 USDC<\/b>/); assert.equal(count(page, 'aria-hidden="true">d'), 4);
  // Nothing at all: no bar is the tallest, and none is drawn.
  const none = String(bars({ id: "a", label: "a", list: list.map(bar => ({ ...bar, value: 0n })) })); assert.doesNotMatch(none, /strong|<i /); assert.equal(count(none, "height:0%"), 4);
  // The chosen one is in full colour instead of the tallest, and is a link that says it is chosen.
  const chosen = String(bars({ id: "a", label: "a", list: list.map((bar, i) => ({ ...bar, href: `/?d=${i}`, on: i === 3 })) }));
  assert.equal(count(chosen, "strong"), 1); assert.match(chosen, /href="\/\?d=3" data-tip="Hari 3: 6 USDC" aria-label="Hari 3: 6 USDC" aria-current="true"/);
  // Past what a number holds, still in proportion; the parts of each bar add up to it.
  const big = 2n ** 80n, parts = [{ hue: "tip", value: big / 4n }, { hue: "gift", value: 0n }, { hue: "donate", value: big - big / 4n }], split = String(bars({ id: "a", label: "a", list: [{ ...list[0], value: big, parts }, { ...list[1], value: big / 2n }] }));
  assert.match(split, /height:100%"><i class="k-tip" style="flex:2500"><\/i><i class="k-donate" style="flex:7500"><\/i></); assert.match(split, /height:50%/);
});

test("bars past twelve say the tallest and the chosen value, and every few a day", () => {
  const list = Array.from({ length: 30 }, (_, i) => ({ label: String(i + 1), name: `Hari ${i + 1}`, value: BigInt(i), show: `v${i}` })), page = String(bars({ id: "a", label: "a", list }));
  assert.match(page, /class="bars dense"/); assert.equal(count(page, "hush"), 29); assert.equal(30 - count(page, "sparse"), 8); assert.match(page, /<li class="bar1 strong"[^>]*>(?:(?!<li).)*<b>v29<\/b>/);
  assert.match(page, /title="Hari 1: v0"><b><\/b>/, "a day of nothing says so on hover only");
  assert.doesNotMatch(String(bars({ id: "a", label: "a", list: list.slice(0, 12) })), /dense|hush|sparse/);
});

test("periods are WIB days with both ends in, over the end of a month and a year, and an unknown one is the usual one", () => {
  assert.deepEqual(periodDays("hari-ini", "2026-12-26"), { from: "2026-12-26", to: "2026-12-26" }); assert.deepEqual(periodDays("kemarin", "2027-01-01"), { from: "2026-12-31", to: "2026-12-31" });
  assert.deepEqual(periodDays("7-hari", "2026-03-02"), { from: "2026-02-24", to: "2026-03-02" }); assert.deepEqual(periodDays("7-hari", "2028-03-01"), { from: "2028-02-24", to: "2028-03-01" });
  assert.deepEqual(periodDays("30-hari", "2026-12-26"), { from: "2026-11-27", to: "2026-12-26" }); assert.deepEqual(periodDays("semua", "2026-12-26"), { from: "", to: "" });
  assert.equal(periodOf("kemarin", "semua"), "kemarin"); for (const odd of [null, undefined, "", "__proto__", "7-HARI"]) assert.equal(periodOf(odd, "7-hari"), "7-hari");
});

test("a card opens unless this admin minimised it, a long list can be scrolled by keyboard, and copying waits for the script", () => {
  const card = (folded?: ReadonlySet<string>) => String(foldCard(folded, { id: "perangkat", title: "Perangkat" }, html`isi`));
  for (const folded of [undefined, new Set<string>(), new Set(["lain"])]) assert.match(card(folded), /^<details class="card fcard " id="perangkat" data-fold="perangkat" open>/);
  assert.match(card(new Set(["perangkat"])), /data-fold="perangkat">/); assert.match(card(new Set(["perangkat"])), /<div class="fb">isi<\/div>/);
  const rows = (n: number) => String(scrollRows({ id: "a", label: "Akun baru", rows: Array(n).fill(html`x`) }));
  assert.match(rows(6), /tabindex="0" role="region" aria-label="Akun baru"/); assert.doesNotMatch(rows(5), /tabindex/); assert.equal(count(rows(6), "<li"), 6);
  assert.match(String(copy("GABC", "alamat")), /data-copy="GABC" aria-label="Salin alamat" hidden>/);
});

test("the committed script is built from the source as it is now, with number-flow in it, and is asked for by that name", () => {
  const script = readFileSync(new URL("../public/admin-panel.js", import.meta.url), "utf8"), hash = sourceHash(), again = "run: node scripts/admin-panel/build.mjs";
  assert.ok(script.startsWith(`/* ${hash} · `), again); assert.equal(ADMIN_SCRIPT, `/admin-panel.js?v=${hash}`, again);
  assert.match(script, /"number-flow"/); assert.doesNotMatch(script, /\beval\(|new Function|sourceMappingURL/);
});

// ── Minimised cards, through the real route ──
const ADMIN = "00000000-0000-4000-8000-000000000001", NOBODY = "00000000-0000-4000-8000-000000000002";
/** `folds`: what the account holds before. The fake merges app_metadata by key, as GoTrue does. */
function panel({ who = ADMIN, folds = [] as unknown, refuse = false } = {}) {
  const account = { id: who, email: null, is_anonymous: false, app_metadata: { provider: "google", salapi_socials: { x: "salapi" }, ...(folds === undefined ? {} : { admin_folds: folds }) } as Record<string, unknown> }, writes: unknown[] = [];
  const load = appRequire({ globals: { process: { ...process, env: { SALAPI_ADMIN_USER_IDS: ADMIN } } }, stubs: {
    "@/lib/supabase/env": { supabaseConfigured: () => true, supabaseAdminConfigured: () => true }, "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: account }, error: null }) } }) },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ auth: { admin: { async updateUserById(id: string, change: { app_metadata: Record<string, unknown> }) {
      writes.push([id, change]); if (refuse) return { error: { message: "down" } }; Object.assign(account.app_metadata, change.app_metadata); return { error: null };
    } } } }) },
  } });
  const { POST } = load<{ POST(request: Request): Promise<Response> }>("@/app/admin/route");
  const send = async (body: string, headers: Record<string, string> = {}) => (await POST(new Request("https://admin.salapi.app/?section=folds", { method: "POST", body, headers: { host: "admin.salapi.app", origin: "https://admin.salapi.app", "content-type": "application/x-www-form-urlencoded;charset=UTF-8", ...headers } }))).status;
  return { account, writes, send };
}

test("minimising a card is kept on the admin's own account beside everything else it holds, and opening it takes it off", async () => {
  const { account, writes, send } = panel();
  assert.equal(await send("id=perangkat&open=0"), 204); assert.equal(await send("id=daftar-baru&open=0"), 204);
  assert.deepEqual(account.app_metadata, { provider: "google", salapi_socials: { x: "salapi" }, admin_folds: ["perangkat", "daftar-baru"] });
  assert.equal(await send("id=perangkat&open=1"), 204); assert.deepEqual(account.app_metadata.admin_folds, ["daftar-baru"]); assert.ok(writes.every(write => (write as [string])[0] === ADMIN));
  // What is so already is not written again.
  writes.length = 0; assert.equal(await send("id=perangkat&open=1"), 204); assert.equal(await send("id=daftar-baru&open=0"), 204); assert.deepEqual(writes, []);
});

test("only an admin, from the panel itself, with exactly one card in the known shape", async () => {
  const other = panel({ who: NOBODY }); assert.equal(await other.send("id=perangkat&open=0"), 403); assert.deepEqual(other.writes, []);
  const { writes, send } = panel();
  for (const body of ["", "id=perangkat", "open=0", "id=perangkat&open=2", "id=perangkat&open=", "id=&open=0", "id=Perangkat&open=0", "id=a%20b&open=0", `id=${"a".repeat(41)}&open=0`, "id=a&open=0&more=1", "id=a&id=b&open=0", "id=a&open=0&open=1"]) assert.equal(await send(body), 400, body);
  assert.equal(await send("id=perangkat&open=0", { origin: "https://evil.example" }), 400); assert.equal(await send("id=perangkat&open=0", { "content-type": "text/plain" }), 400);
  assert.deepEqual(writes, []);
});

test("at most forty are kept, the newest; odd stored values are dropped; a save that failed says so", async () => {
  const full = panel({ folds: Array.from({ length: 40 }, (_, i) => `k-${i}`) }); assert.equal(await full.send("id=baru&open=0"), 204);
  const kept = full.account.app_metadata.admin_folds as string[]; assert.equal(kept.length, 40); assert.deepEqual([kept[0], kept.at(-1)], ["k-1", "baru"]);
  for (const folds of ["perangkat", { 0: "a" }, [1, null, "<b>", "A", "baik"], undefined]) { const odd = panel({ folds }); assert.equal(await odd.send("id=baru&open=0"), 204); assert.deepEqual(odd.account.app_metadata.admin_folds, Array.isArray(folds) ? ["baik", "baru"] : ["baru"]); }
  const down = panel({ refuse: true }); assert.equal(await down.send("id=perangkat&open=0"), 503); assert.deepEqual(down.account.app_metadata.admin_folds, []);
});
