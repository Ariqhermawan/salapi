// Ringkasan, the admin panel's first page (lib/admin-overview.ts): only real people in a figure, exact sums, one line for one
// transaction, and what could not be read never looks like a zero. Everyone here is made up (scripts/admin-money-fixture.ts).
import test from "node:test";
import assert from "node:assert/strict";
import type { FeeRow } from "../lib/admin-money.ts";
import { CAST, data, FORMER, gas, ledger, LIMITS, MAIN, open, real, row, SECOND, SEGMENTS, seven, SPONSOR } from "./admin-money-fixture.ts";

type Page = ReturnType<typeof open>;
const bare = (markup: string) => markup.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/ ([.,)])/g, "$1").replace(/\( /g, "(");
const cut = (page: Page, from: string, to: string) => page.main.split(from)[1]?.split(to)[0] ?? assert.fail(`no ${from}`);
/** The exact amount behind a figure: its title, or what it says. */
const figure = (page: Page, key: string) => { const [, title, text] = new RegExp(`<span class="fig"(?: title="([^"]*)")?><span class="nf" data-n="${key}">([^<]*)<`).exec(page.main) ?? assert.fail(`no ${key}`); return title ?? text; };
const tile = (page: Page, key: string) => bare([...page.main.matchAll(/<div class="tile[\s\S]*?<\/div>/g)].map(([item]) => item).find(item => item.includes(`data-n="${key}"`))!);
const lines = (page: Page) => [...page.main.matchAll(/<div class="ev">[\s\S]*?<\/div>/g)].map(([line]) => bare(line).trim());
const summary = (page: Page) => bare(/<p class="ov-sum">[\s\S]*?<\/p>/.exec(page.main)![0]).trim();
const days = (page: Page) => [...cut(page, '<ol class="bars', "</ol>").matchAll(/<li class="([^"]*)"[^>]*><a href="([^"]+)" data-tip="([^"]+)"/g)].map(([, kind, link, tip]) => ({ kind, link: link.replaceAll("&amp;", "&"), tip }));
const links = (page: Page) => [...page.main.matchAll(/href="([^"]+)"/g)].map(([, link]) => link.replaceAll("&amp;", "&"));
const me = CAST.real.wallet, at = (day: string, hour = "05") => `2026-12-${day}T${hour}:00:00Z`, USDC = 10_000_000n;
const bps = new Map([["CCAUSE", 200], ["COLD", 100]]), give = (amount: bigint, over: Partial<FeeRow> = {}) => gas(me, 1_000n, { contractId: "CCAUSE", campaignId: "7", amountUnits: amount, ...over });

test("only real people are in the figures, the bars, the history and the drawings; the rest is named in one line", () => {
  const page = open("", data(undefined, { feeBps: bps })), text = bare(page.main);
  assert.equal(page.status, 200);
  assert.deepEqual(["ov-fee", "ov-due", "ov-donasi", "ov-gas"].map(key => figure(page, key)), ["0,02 USDC", "0,05 USDC", "2,50 USDC", "0,1234567 XLM"]);
  for (const segment of SEGMENTS.filter(segment => segment !== "real")) for (const name of [CAST[segment].name, CAST[segment].wallet]) assert.ok(!name || !page.main.replaceAll(/account\/G\w+|data-copy="\w+"/g, "").includes(name), `${segment} is on the page`);
  assert.match(text, /Hanya orang asli\. Tidak ikut: 12 transaksi \((?:2 [^,)]+, ){5}2 [^,)]+\)/);
  assert.equal(lines(page).length, 2); assert.match(tile(page, "ov-donasi"), /1 donasi dari 1 orang/); assert.match(tile(page, "ov-gas"), /1 transaksi, untuk 1 orang/);
  // The old sentence and the funnel are gone; the sign-ups lead to Pengguna.
  assert.doesNotMatch(page.main, /<mark|class="chan"/); assert.match(page.main, /<h1>Ringkasan<\/h1>/); assert.ok(links(page).includes("/?section=users#baru"));
});

test("sign-ups count real people by their day in WIB", () => {
  const born = (n: number, created_at: string) => ({ ...real(n), user: { ...real(n).user, created_at } }), team = born(3, at("25", "01"));
  // NOW is 25 December, 10.00 WIB: 17.00 UTC on the 24th is already today.
  const page = open("", data(undefined, {}, [born(1, at("24", "17")), born(2, at("24", "16")), { ...team, user: { ...team.user, team: true } }]));
  assert.match(bare(page.main), /Pendaftar baru hari ini: 1 \(2 dalam 7 hari\)/);
});

test("a donation with a tip is one line, and its fees from two wallets are one sum", () => {
  const hash = "e".repeat(64), when = at("24"), tip = { kind: "gift_tip", units: 200_000n, amountUnits: 50n * USDC, tipUnits: 2n * USDC, payerWallet: me, contractId: "CCAUSE", campaignId: "7", hash, at: when } as const;
  const rows = [give(50n * USDC, { tipUnits: 2n * USDC, hash, at: when }), row({ ...tip, account: MAIN }), row({ ...tip, account: SECOND }), row({ account: SECOND, payerWallet: me, amountUnits: USDC, units: 100_000n, at: at("23") })];
  const show = (query: string) => open(query, data(rows, { feeBps: bps })), [line, plain] = lines(show(""));
  assert.equal(lines(show("")).length, 2); assert.match(line, /^@wening Donasi 50 USDC ke Buku untuk <b>desa<\/b>, ditambah tip 2 USDC 24 Des, 12\.00 WIB eeee…eeee ↗ \+ ?0,04 USDC gas fee − ?0,0001 XLM$/); assert.match(plain, /^@wening Memberi tip 1 USDC /);
  assert.equal(summary(show("")), "2 transaksi, fee masuk 0,05 USDC, gas fee 0,0001 XLM."); assert.equal(summary(show("jenis=donasi")), "1 transaksi, 50 USDC didonasikan."); assert.equal(summary(show("jenis=tip")), "2 transaksi, tip 3 USDC.");
  assert.equal(summary(show("jenis=fee")), "2 transaksi, fee masuk 0,05 USDC."); assert.equal(summary(show("jenis=gas")), "1 transaksi, gas fee 0,0001 XLM.");
  assert.match(lines(show("jenis=donasi"))[0], /50 USDC perkiraan fee 1 USDC$/); assert.match(tile(show(""), "ov-fee"), /Dari donasi 0, dari tip 0,05, biaya tarik 0\./);
  assert.equal(figure(show(""), "ov-fee"), "0,05 USDC"); assert.equal(figure(show(""), "ov-donasi"), "50 USDC");
});

test("the fee a donation will bring: each contract's own share, rounded down per donation, never a guess", () => {
  const due = (rows: FeeRow[], over = {}) => open("", data(rows, { feeBps: bps, ...over }));
  // 2% of 149 base units is 2, twice: 4, not 5. The older contract gives 1%.
  assert.equal(figure(due([give(149n), give(149n)]), "ov-due"), "0,0000004 USDC"); assert.equal(figure(due([give(10_000n, { contractId: "COLD" })]), "ov-due"), "0,00001 USDC");
  const half = due([give(USDC), give(USDC, { contractId: "CNEW" })]); assert.equal(figure(half, "ov-due"), "0,02 USDC"); assert.match(tile(half, "ov-due"), /Perkiraan fee dari donasi .*sebagian mungkin sudah masuk\. 1 donasi belum ikut\./);
  for (const none of [due([give(USDC, { contractId: "CNEW" })]), due([give(USDC)], { feeBps: undefined })]) { assert.equal(figure(none, "ov-due"), "?"); assert.match(tile(none, "ov-due"), /belum diketahui/); }
  // A failed transaction, or one in XLM, has no amount: it is no donation in the figures, and says so in the history.
  const lost = due([give(USDC), give(0n, { amountUnits: null })]); assert.match(tile(lost, "ov-donasi"), /1 donasi dari 1 orang/); assert.ok(lines(open("jenis=donasi", data([give(0n, { amountUnits: null })]))).every(line => /gagal atau bukan USDC/.test(line)));
});

test("a period cuts the figures, the history and the drawings; a day is one click on its bar, and off again", () => {
  const rows = [...["25", "24", "19", "18", "01"].map((day, i) => give(BigInt(i + 1) * USDC, { at: at(day, "01") })), give(100n * USDC, { at: "2026-11-20T05:00:00Z" })], show = (query: string) => open(query, data(rows, { feeBps: bps }));
  for (const [query, sum, n] of [["periode=hari-ini", "1 USDC", 7], ["periode=kemarin", "2 USDC", 7], ["periode=7-hari", "6 USDC", 7], ["", "15 USDC", 30], ["periode=semua", "115 USDC", 36], ["periode=besok", "15 USDC", 30]] as const) {
    assert.equal(figure(show(query), "ov-donasi"), sum, query); assert.equal(days(show(query)).length, n, query);
  }
  assert.equal(days(show("periode=kemarin")).findIndex(day => day.kind.includes("strong")), 5, "yesterday is marked among the last seven days");
  assert.equal(lines(show("periode=7-hari")).length, 3); assert.match(cut(show("periode=7-hari"), 'id="ov-gas"', "</section>"), /0,0003 XLM/);
  const click = days(show("ukuran=gas&jenis=donasi&cari=wening")).find(day => day.tip.startsWith("Sabtu, 19 Desember"))!;
  assert.equal(click.link, "/?hari=2026-12-19&ukuran=gas&jenis=donasi&cari=wening"); assert.match(click.tip, /: 0,0001 XLM$/);
  const day = show(click.link.slice(2)); assert.equal(figure(day, "ov-donasi"), "3 USDC"); assert.equal(lines(day).length, 1); assert.equal(days(day).find(item => item.tip === click.tip)!.link, "/?ukuran=gas&jenis=donasi&cari=wening"); assert.match(day.main, /aria-current="true">19 Des ×</);
  assert.ok(links(day).some(link => link.startsWith("/?section=gas-fee&") && link.includes("from=2026-12-19&to=2026-12-19")), "the drawing's links keep the day");
  for (const bad of ["hari=2026-02-31", "hari=2026-13", "hari=2027-01-01", "hari=x", "ukuran=apa", "jenis=__proto__"]) assert.equal(show(bad).main, show("").main, bad);
  // Longer than 45 days: a bar per month.
  const long = data([...rows, give(7n * USDC, { at: "2026-10-31T18:00:00Z" }), give(9n * USDC, { at: "2026-10-31T16:00:00Z" })]), months = open("periode=semua&ukuran=donasi", long);
  assert.deepEqual(days(months).map(({ tip }) => tip), ["Okt 2026: 9 USDC", "Nov 2026: 107 USDC", "Des 2026: 15 USDC"], "the month is the one in WIB"); assert.equal(figure(open(days(months)[1].link.slice(2), long), "ov-donasi"), "107 USDC");
});

test("the wallets: the XLM left and how long, the fee wallets, and a team member's own one out of the sum", () => {
  const day = 1_000_000_000n, rows = [row({ account: SPONSOR, kind: "other", units: 101n * day, at: at("01") }), ...["19", "20", "21", "22", "23", "24", "25"].map((d, i) => gas(i % 2 ? CAST.team.wallet : me, day, { at: at(d, "02") })),
    row({ account: MAIN, units: 30n, payerWallet: me }), row({ account: SECOND, units: 4n, payerWallet: me }), row({ account: FORMER, units: 500n, payerWallet: me })];
  // The balance was not asked: worked out from the rows, less the wallet's own reserve and the floor where the sponsor stops.
  const page = open("", data(rows, { limits: { ...LIMITS, account: null } })), card = bare(cut(page, 'class="ov-hold"', "</section>"));
  assert.equal(figure(page, "ov-sisa"), "9.400 XLM"); assert.match(card, /Cukup untuk sekitar 92 hari\. Rata-rata 100 XLM terpakai per hari/, "team accounts spend it too");
  assert.equal(figure(page, "ov-simpan"), "0,0000034 USDC"); assert.match(card, /Lama .*Milik anggota tim, tidak ikut dijumlah\. 0,00005 USDC/); assert.match(card, /Semua isi wallet cocok dengan Stellar/);
  for (const address of [SPONSOR, MAIN, SECOND, FORMER]) { assert.ok(page.main.includes(`data-copy="${address}"`)); assert.ok(links(page).includes(`https://stellar.expert/explorer/testnet/account/${address}`)); }
  // With the sponsor's limits: only what it may still spend above its floor.
  assert.match(bare(open("", data(rows, { limits: LIMITS })).main), /sekitar 97 hari/);
  // Nobody asked Stellar: the stored sum is shown, the tick is not.
  const stored = open("", data(rows, { ledger: ledger(rows, { stored: true }) })); assert.match(bare(stored.main), /Angka tersimpan, disegarkan/); assert.doesNotMatch(stored.main, /cocok dengan Stellar/); assert.match(stored.body.value, /data-live="\/\?fresh=1"/);
});

test("Horizon down or a ledger not read to the end: the least it can be, or not read yet, never a zero", () => {
  const blind = (rows: FeeRow[]) => data(rows, { feeBps: bps, ledger: ledger(rows, { caughtUp: false, accounts: ledger(rows).accounts.map(({ address }) => ({ address, held: null, gap: null })) }) });
  const some = open("periode=7-hari", blind(seven())), text = bare(some.main);
  assert.match(text, /Belum lengkap\./); assert.match(tile(some, "ov-fee"), /Sedikitnya\./); assert.match(summary(some), /2 transaksi atau lebih/); assert.match(text, /Berapa hari cukupnya belum bisa dihitung/); assert.doesNotMatch(some.main, /data-n="ov-sisa"|data-n="ov-simpan"|cocok dengan Stellar/);
  assert.equal(days(some).filter(day => /belum terbaca, bukan nol/.test(day.tip)).length, 5, "21 to 25 December"); assert.equal(days(open("periode=7-hari&ukuran=tip", blind([...seven(), row({ payerWallet: CAST.team.wallet, at: at("21") })]))).filter(day => /belum terbaca, bukan nol/.test(day.tip)).length, 5, "read up to the 21st, with nothing found on that day"); assert.match(text, /Hari sesudah 20 Des belum terbaca, bukan nol\./);
  const none = open("", blind(seven().filter(item => item.payerWallet !== me)));
  for (const key of ["ov-fee", "ov-due", "ov-donasi", "ov-gas"]) { assert.equal(figure(none, key), "?", key); assert.match(tile(none, key), /Belum terbaca, bukan nol/, key); }
  assert.match(bare(none.main), /Pendapatan belum terbaca\. .*Transaksi yang cocok belum terbaca/); assert.doesNotMatch(bare(none.main), /Semua 0/); assert.doesNotMatch(bare(none.main), /[Tt]idak ada (?:transaksi|fee|gas|donasi)/);
  // Read to the end, the same rows are a zero.
  const zero = open("", data(seven().filter(item => item.payerWallet !== me), { feeBps: bps })); assert.equal(figure(zero, "ov-fee"), "0 USDC"); assert.match(bare(zero.main), /Tidak ada transaksi orang asli yang cocok/);
});

test("the history: 200 at most with the whole sum, a search that is escaped, and links that stay in the panel", () => {
  const busy = data([...Array.from({ length: 230 }, () => give(USDC)), gas(real(1).wallet, 5n, { action: "claim_username" })], {}, [real(1)]), page = open("", busy);
  assert.equal(lines(page).length, 200); assert.match(summary(page), /^231 transaksi, .* Yang tampil 200 terbaru\.$/); assert.match(page.main, /<div class="scroll" id="ov-rows" style="--rows:5/);
  assert.equal(lines(open("cari=@ORANG", busy)).length, 1); assert.equal(lines(open(`cari=${real(1).wallet}`, busy)).length, 1); assert.equal(lines(open("cari=wening&jenis=gas", busy)).length, 200);
  assert.match(bare(open("cari=siapa", busy).main), /Tidak ada transaksi orang asli yang cocok\. Tampilkan semua jenis dan orang/);
  const evil = open(`cari=${encodeURIComponent("\"><script>alert(1)</script>")}`, busy); assert.doesNotMatch(evil.body.value, /<script/); assert.doesNotMatch(page.main, /<b>desa/);
  assert.match(cut(open("periode=7-hari&ukuran=tip&jenis=donasi", busy), '<form method="get"', "</form>"), /name="periode" value="7-hari"><input type="hidden" name="ukuran" value="tip"><input type="hidden" name="jenis" value="donasi"><input type="search" name="cari"/);
  for (const link of links(page)) assert.match(link, /^(?:\/(?:\?|$)|https:\/\/stellar\.expert\/explorer\/testnet\/(?:tx\/[0-9a-f]{64}|account\/G[A-Z2-7]{55})$)/);
});

test("every measure keeps the same days, so the bars move and not the axis", () => {
  const rows = [give(5n * USDC, { at: at("10"), tipUnits: USDC }), row({ units: 200_000n, amountUnits: 10n * USDC, payerWallet: me, at: at("20") }), row({ account: SECOND, kind: "cause_withdrawal", units: 7n, amountUnits: 350n, payerWallet: me, at: at("20") })], tips = (measure: string) => days(open(`periode=semua&ukuran=${measure}`, data(rows)));
  for (const measure of ["pendapatan", "donasi", "tip", "gas"]) assert.equal(tips(measure).length, 16, measure);
  assert.match(tips("pendapatan")[10].tip, /^Minggu, 20 Desember: 0,0200007 USDC \(Fee dari donasi 0,0000007, Tip langsung 0,02\)$/); assert.match(tips("tip")[0].tip, /: 1 USDC$/); assert.match(tips("tip")[10].tip, /: 10 USDC$/); assert.match(tips("donasi")[10].tip, /tidak ada donasi$/);
});
