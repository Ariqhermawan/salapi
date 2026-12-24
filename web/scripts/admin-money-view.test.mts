// The admin's money pages (lib/admin-money-view.ts): Ringkasan, Fee masuk and Gas fee. Above all, only real accounts are in a
// headline, a drawing, a scale or a list; the others stay in the history, dimmed. How the pages look and answer in a browser
// is e2e/admin-money-view.spec.ts. Everyone here is made up (scripts/admin-money-fixture.ts).
import test from "node:test";
import assert from "node:assert/strict";
import type { FeeRow } from "../lib/admin-money.ts";
import type { MoneyRow } from "../lib/admin-money-view.ts";
import { CAST, data, FEE_UNITS, FORMER, gas, GAS_UNITS, ledger, LIMITS, MAIN, MOVES, open, real, row, SECOND, SEGMENTS, seven, SPONSOR, view, wallet } from "./admin-money-fixture.ts";

const FEES = "section=fee-wallets", GAS = "section=gas-fee";
const plain = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/ ([.,)])/g, "$1");
const h1 = (page: { main: string }) => /<h1>([\s\S]*?)<\/h1>/.exec(page.main)![1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
const sums = (page: { main: string }) => [.../<div class="sum">([\s\S]*?)<\/dl>/.exec(page.main)![1].matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map(([, cell]) => cell.replace(/<[^>]+>/g, ""));
/** Everything that is drawn or listed as a figure: the panels, without the history and without the wallet table. */
const drawn = (page: { main: string }) => [...page.main.matchAll(/<section class="desk"[\s\S]*?<\/section>/g)].join("");
const history = (page: { main: string }) => /<section class="ledger"[\s\S]*?<\/section>/.exec(page.main)![0];
const lines = (page: { main: string }) => [...history(page).matchAll(/<tr(?: class="out")?><td class="t">[\s\S]*?<\/tr>/g)].map(([line]) => line);
const links = (markup: string) => [...markup.matchAll(/href="([^"]+)"/g)].map(([, link]) => link.replaceAll("&amp;", "&"));
const TICK = "cocok dengan Stellar";
const others = SEGMENTS.filter(segment => segment !== "real"), nameIn = (segment: (typeof SEGMENTS)[number]) => CAST[segment].name ?? (segment === "salapi" ? "Wallet fee utama" : CAST[segment].wallet.slice(0, 4));
const units = (value: bigint) => `${value / 10_000_000n},${String(value % 10_000_000n).padStart(7, "0")}`;

test("only the real account is in a headline, a drawing, its scale and its lists; the history holds all seven", () => {
  for (const [query, amounts, says, peak] of [[FEES, FEE_UNITS, /^Salapi menerima 0,02 USDC dari 1 orang\.$/, "0,02"], [GAS, GAS_UNITS, /^Salapi membayar gas fee 0,12 XLM untuk 1 orang\.$/, "0,12"]] as const) {
    const page = open(query), out = others.reduce((sum, segment) => sum + amounts[segment], 0n), picture = drawn(page);
    assert.equal(page.status, 200); assert.match(h1(page), says);
    assert.deepEqual(sums(page), [units(amounts.real), units(out), units(amounts.real + out)]); assert.ok(page.main.includes(TICK));
    assert.match(picture, /@wening/); for (const segment of others) assert.ok(!picture.includes(nameIn(segment)), `${query} draws ${segment}`);
    // The tallest column is the real one's own, so nobody else set the scale, and the list of people has one line.
    assert.match(picture, new RegExp(`<em style="bottom:112px">${peak}</em>`)); assert.equal(picture.match(/<table class="rank">[\s\S]*?<\/table>/)![0].match(/<tr>/g)!.length, 2);
    assert.equal(lines(page).length, 7); assert.equal(lines(page).filter(line => line.startsWith('<tr class="out">')).length, 6);
    for (const segment of SEGMENTS) assert.ok(lines(page).some(line => line.includes(nameIn(segment))), `${segment} is in the history`);
    assert.match(plain(page.main), /Tidak dihitung 6 transaksi \((?:1 [^,)]+, ){5}1 [^,)]+\)/);
    for (const label of ["akun tim", "akun tes", "akun simulasi", "akun load test", "tanpa akun", "Salapi"]) assert.ok(lines(page).some(line => line.includes(`<span class="seg">${label}</span>`)), label);
  }
  const page = open(), picture = drawn(page), recent = /<ul class="recent">([\s\S]*?)<\/ul>/.exec(page.main)![1];
  assert.equal(h1(page), "Salapi menerima fee 0,02 USDC dari 1 orang, dan membayar gas fee 0,12 XLM untuk 1 orang.");
  for (const segment of others) assert.ok(!(picture + recent).includes(nameIn(segment)), `Ringkasan draws ${segment}`);
  assert.equal(recent.match(/<li>/g)!.length, 2); assert.match(plain(picture), /Tidak ikut: 6 transaksi \(/);
  // The funnel and the sign-ups: wening and the organizer.
  assert.match(plain(picture), /2 terdaftar 2 punya username 1 pernah bertransaksi 1 bertransaksi 3 kali lebih/); assert.match(plain(picture), /Tidak ikut: 4 akun \(tim, tes, simulasi dan load test\)/);
});

test("a chart takes only what onlyReal() returned", () => {
  const rows: MoneyRow[] = [];
  // @ts-expect-error: rows nobody filtered cannot be drawn as a flow
  const flow: Parameters<typeof view.flow>[2] = rows;
  // @ts-expect-error: nor as columns, which also sets their scale
  const strip: Parameters<typeof view.strip<MoneyRow>>[0]["rows"] = rows;
  assert.equal(flow, strip);
  const filtered: Parameters<typeof view.flow>[2] = view.onlyReal(rows); assert.deepEqual(filtered, []);
  assert.deepEqual(view.onlyReal(SEGMENTS.map(segment => ({ segment }))), [{ segment: "real" }]);
});

test("a ledger or accounts that cannot be read are a 503 without one figure, never a zero", () => {
  for (const query of ["", FEES, GAS, `${GAS}&who=wening`]) for (const over of [{ ledger: null }, { accounts: null }, { ledger: ledger([], { caughtUp: false, accounts: [] }) }]) {
    const page = open(query, data(undefined, over));
    assert.equal(page.status, 503, `${query} ${Object.keys(over)}`); assert.match(h1(page), /belum bisa dibaca/); assert.match(page.main, /bukan nol/);
    const [ledgerPart, moves] = page.main.split('<section class="moves"');
    assert.doesNotMatch(ledgerPart, /class="amt"|class="flow|class="strip|\d (?:USDC|XLM|orang)|cocok dengan/);
    // Moving a wallet's contents needs neither: its form and what was moved before stay on Fee masuk, and only there.
    assert.equal(moves?.match(/<form class="filters"/g)?.length, query === FEES ? 2 : undefined, query);
  }
  const sent = { id: "1", actorId: CAST.team.user!.id, wallet: MAIN, destination: wallet("tujuan"), destinationName: "tujuan", memo: "", units: 5n, status: "done", failure: null, expiresAt: 0, hash: "a".repeat(64), createdAt: "2026-12-24T05:00:00Z", sentAt: "2026-12-24T05:00:00Z" } as const;
  assert.match(plain(open(FEES, data(undefined, { ledger: null, noTable: true, moves: { ...MOVES, moves: [sent] } })).main), /belum disiapkan.+@tujuan .+ 0,0000005 USDC Berhasil/);
  // What stopped a move is still said.
  assert.match(open(FEES, data(undefined, { ledger: null, asked: { problem: "unread" } })).main, /role="alert">Catatan pemindahan ini tidak bisa dibaca/);
});

test("Horizon down: the stored rows as a lower bound, the days since marked, no tick and no days left", () => {
  const rows = seven(), blind = ledger(rows, { caughtUp: false, accounts: ledger(rows).accounts.map(({ address }) => ({ address, held: null, gap: null })) });
  for (const query of ["", FEES, GAS]) {
    const page = open(query, data(rows, { ledger: blind }));
    assert.equal(page.status, 200); assert.match(h1(page), /sedikitnya 0,/); assert.match(plain(page.main), /Belum lengkap\. Catatan tersimpan baru sampai 20 Des/); assert.ok(!page.main.includes(TICK), query || "Ringkasan");
    assert.match(plain(page.main), /belum terbaca/); assert.doesNotMatch(page.main, /Cukup untuk/);
    if (query) assert.equal(page.main.match(/<li class="dark/g)!.length, 5, "21 to 25 December are not known to be zero");
  }
  assert.match(plain(open(GAS).main), /Cukup untuk sekitar|Cukup untuk lebih dari setahun/);
  assert.doesNotMatch(open(GAS, data(undefined, { limits: null })).main, /Cukup untuk/);
});

test("a ledger that is not read to the end: no real person found is not read yet, never a zero", () => {
  const strangers = seven().filter(item => item.payerWallet !== CAST.real.wallet), blind = (rows: FeeRow[]) => data(rows, { ledger: ledger(rows, { caughtUp: false, accounts: ledger(rows).accounts.map(({ address }) => ({ address, held: null, gap: null })) }) });
  const zero = /[Bb]elum (?:pernah )?(?:menerima|membayar)|[Tt]idak ada (?:fee|gas fee|aliran|transaksi|yang keluar)|Belum ada transaksi|belum ada|belum terisi|semua isinya fee|, 0 di antaranya|data-l="[^"]*"><span class="muted">0</;
  for (const query of ["", FEES, GAS, `${FEES}&src=tip`, `${FEES}&wallet=main`, `${GAS}&who=wening`, `${GAS}&from=2026-12-01&to=2026-12-02`]) {
    const page = open(query, blind(strangers)); assert.equal(page.status, 200); assert.match(h1(page), /belum terbaca/, query); assert.doesNotMatch(plain(page.main) + page.main, zero, query);
    if (query) assert.equal(sums(page)[0], "belum terbaca", query);
  }
  assert.equal(h1(open("", blind(strangers))), "Fee dari orang asli belum terbaca, dan gas fee untuk orang asli belum terbaca.");
  assert.equal(h1(open("", blind(seven().filter(item => item.kind !== "tip" || item.payerWallet !== CAST.real.wallet)))), "Fee dari orang asli belum terbaca, dan Salapi membayar gas fee sedikitnya 0,12 XLM untuk 1 orang.");
  assert.equal(h1(open(FEES, blind(strangers))), "Fee dari orang asli belum terbaca."); assert.match(plain(open("", blind(strangers)).main), /Fee utama asal isinya belum terbaca/);
  // Read to the end, the same rows are a zero.
  assert.match(plain(open("", data(strangers)).main), /Salapi belum menerima fee dari orang asli.+Fee utama baru, belum terisi/); assert.match(h1(open(FEES, data(strangers))), /^Tidak ada fee dari orang asli/);
});

test("a missing row shows as an amber gap of exactly that amount, and takes the tick away", () => {
  const rows = seven(), whole = ledger(rows), lost = rows.find(item => item.account === FORMER && item.payerWallet === CAST.team.wallet)!;
  const short = ledger(rows.filter(item => item !== lost), { accounts: whole.accounts.map(item => item.address === FORMER ? { ...item, gap: lost.units } : item) });
  const page = open(FEES, data(rows, { ledger: short }));
  assert.match(plain(/<div class="sum">[\s\S]*?<\/div><\/dl>[\s\S]*?<\/div>/.exec(page.main)![0]), /! 5,0000001 belum terbaca/); assert.match(h1(page), /sedikitnya/);
  assert.equal(page.main.split(TICK).length - 1, 2, "the two other wallets still match"); assert.doesNotMatch(page.main, /<li class="dark/);
  assert.ok(!open("", data(rows, { ledger: short })).main.includes(TICK)); assert.ok(open(GAS, data(rows, { ledger: short })).main.includes(TICK), "the gas wallet is its own proof");
});

test("nothing yet, nothing in this period, and one person who is not real", () => {
  const funded = [row({ account: SPONSOR, kind: "other", units: 5n })];
  for (const [query, says] of [[FEES, "Belum pernah ada fee yang masuk."], [GAS, "Belum pernah ada gas fee yang dibayar Salapi."]]) { const page = open(query, data(funded)); assert.equal(page.status, 200); assert.equal(h1(page), says); assert.doesNotMatch(page.main, /class="strip|class="sum/); }
  assert.match(h1(open("", data(funded))), /^Salapi belum menerima fee dari orang asli, dan belum membayar gas fee untuk orang asli\.$/);
  const empty = open(`${GAS}&from=2026-12-01&to=2026-12-02`); assert.match(h1(empty), /Tidak ada gas fee untuk orang asli, 1 sampai 2 Des/); assert.match(plain(empty.main), /Tampilkan semua waktu/); assert.match(empty.main, /Tidak ada transaksi yang cocok/);
  const quiet = [...seven(), gas(CAST.team.wallet, 5n, { at: "2026-12-22T05:00:00Z" })], day = open(`${GAS}&from=2026-12-22&to=2026-12-22`, data(quiet));
  assert.match(h1(day), /Tidak ada gas fee untuk orang asli pada 22 Des/); assert.match(plain(day.main), /Ada 0,0000005 XLM dari yang tidak dihitung: 1 transaksi akun tim/);

  for (const [query, says] of [[FEES, /menerima 5 USDC dari akun tim @timsatu/], [GAS, /membayar gas fee 3,10 XLM untuk akun tim @timsatu/]] as const) {
    const page = open(`${query}&who=timsatu`);
    assert.match(h1(page), says); assert.equal(sums(page)[0], "0,0000000"); assert.doesNotMatch(page.main, /class="flow|class="strip|class="recon|class="rank/); assert.equal(lines(page).length, 1); assert.ok(!page.main.includes(TICK));
  }
});

test("a move from the panel is Salapi's own: labelled, not a person, not counted", () => {
  const page = open(`${GAS}&who=${MAIN}`), [line] = lines(page);
  assert.match(h1(page), /untuk Salapi Wallet fee utama/); assert.match(plain(line), /Wallet fee utama Salapi Memindahkan isi wallet fee ke @penggalang/); assert.match(line, /^<tr class="out">/);
  assert.match(plain(page.main), /Ini wallet Salapi sendiri/); assert.doesNotMatch(page.main, /class="mark"|\?user=/);
});

test("the history: one line per transaction, a fold per day once it is long, 40 a page", () => {
  // One withdrawal pays two wallets, one older tip paid Salapi and the Disaster Vault.
  const hash = "e".repeat(64), split = { kind: "cause_withdrawal", payerWallet: CAST.real.wallet, contractId: "CCAUSE", campaignId: "7", amountUnits: 160_000_000n, hash } as const;
  const fees = open(FEES, data([row({ ...split, account: SECOND, units: 800_000n }), row({ ...split, units: 800_000n }), row({ units: 100_000n, payerWallet: CAST.real.wallet })])), [withdrawal, tip] = lines(fees).sort((a, b) => b.length - a.length);
  assert.equal(lines(fees).length, 2); assert.match(plain(withdrawal), /Mencairkan dana Buku untuk <b>desa<\/b> 16 USDC 0,16 USDC ke Kedua 0,08 \+ Lama 0,08/); assert.doesNotMatch(plain(withdrawal), /Disaster Vault/); assert.match(plain(tip), /tidak tercatat 0,01 USDC ke Lama, sama besar ke Disaster Vault/);

  const busy = [...Array.from({ length: 45 }, () => gas(CAST.real.wallet, 1_000n)), ...Array.from({ length: 3 }, () => gas(CAST.team.wallet, 7n)), gas(CAST.team.wallet, 9n, { at: "2026-12-21T05:00:00Z" }), gas(CAST.real.wallet, 5n, { at: "2026-12-19T05:00:00Z" })];
  const page = open(GAS, data(busy)), folds = [...history(page).matchAll(/<details class="d"( open)?>([\s\S]*?)<\/details>/g)];
  assert.deepEqual(folds.map(([, isOpen]) => Boolean(isOpen)), [false, true, false], "the newest day with a real person is open"); assert.match(plain(folds[0][2]), /Tidak ada orang asli 1 transaksi akun tim/);
  assert.equal(folds[1][2].match(/<td class="t">/g)!.length, 8); assert.match(plain(folds[1][2]), /Buka semua 48 transaksi 20 Des → termasuk 3 transaksi akun tim, 0,0000021 XLM, yang tidak dihitung/);
  const link = links(folds[1][2]).find(item => item.includes("riwayat"))!; assert.equal(link, "/?section=gas-fee&from=2026-12-20&to=2026-12-20#gas-riwayat");
  const day = (extra: string) => open(`${GAS}&from=2026-12-20&to=2026-12-20${extra}`, data(busy));
  assert.equal(lines(day("")).length, 40); assert.equal(lines(day("&page=2")).length, 8); assert.match(plain(day("&page=2").main), /41 sampai 48 dari 48 transaksi/); assert.equal(lines(day("&page=99")).length, 8, "past the end is the last page");
  assert.ok(links(day("").main).includes("/?section=gas-fee&from=2026-12-20&to=2026-12-20&page=2#gas-riwayat")); assert.ok(links(day("&page=2").main).filter(item => item.includes("who=")).every(item => !item.includes("page=")), "another filter starts at page 1");
});

test("the columns: one click cuts to a day, a second stretches the cut, the same day again lets go", () => {
  const column = (page: { main: string }, day: string) => links([...page.main.matchAll(/<li class="[^"]*"><a[^>]+aria-label="[^"]+"/g)].map(([item]) => item).find(item => item.includes(`aria-label="${day}`))!)[0].split("?")[1].split("#")[0];
  const one = column(open(GAS), "23 Des"); assert.equal(one, `${GAS}&from=2026-12-23&to=2026-12-23`);
  const two = column(open(one), "21 Des"); assert.equal(two, `${GAS}&from=2026-12-21&to=2026-12-23`); assert.equal(column(open(one), "23 Des"), GAS); assert.equal(column(open(two), "25 Des"), `${GAS}&from=2026-12-25&to=2026-12-25`);
  assert.match(open(two).main, /<div class="cut" style="--a:\d+;--w:3"/); assert.match(open(`${GAS}&by=bulan`).main, /aria-label="Des 2026: 0,1234567 XLM"/);
});

test("the query: what does not fit is dropped, what was typed is escaped, and filters add up", () => {
  const same = data(), all = open(GAS, same);
  for (const bad of ["&src=nope", "&src=__proto__", "&wallet=main", "&from=2026-13-40", "&from=yesterday", "&by=tahun", "&page=-1", "&page=1e9"]) assert.equal(open(GAS + bad, same).main, all.main, bad);
  const evil = "\"><script>alert(1)</script>", odd = open(`${GAS}&who=${encodeURIComponent(evil)}`); assert.equal(odd.status, 200); assert.doesNotMatch(odd.body.value, /<script/); assert.match(h1(odd), /Tidak ada gas fee untuk/);
  assert.doesNotMatch(all.body.value, /<b>desa/, "a cause title is text"); assert.match(all.main, /&lt;b&gt;desa/);
  assert.equal(open(`${GAS}&from=2026-12-22&to=2026-12-18`, same).main, open(`${GAS}&from=2026-12-18&to=2026-12-22`, same).main);
  const [a, b] = [real(1), real(2)], rows = [gas(a.wallet, 100_000n), gas(a.wallet, 30_000n, { action: "claim_username" }), gas(b.wallet, 7_000n), gas(b.wallet, 1n, { action: "brand_new_call" })], find = (extra: string) => open(GAS + extra, data(rows, {}, [a, b]));
  assert.match(h1(find("&who=@Orang1")), /0,013 XLM untuk @orang1/); assert.match(h1(find(`&who=${b.wallet}`)), /untuk @orang2/); assert.match(h1(find("&who=orang")), /0,014 XLM untuk “orang”/); assert.match(h1(find("&who=orang1&src=donate")), /0,01 XLM untuk @orang1×? ?saat berdonasi/);
  assert.match(plain(find("").main), /Lainnya 0,0000001/); assert.equal(sums(find(""))[0], "0,0137001");
  // Every link stays in the panel or opens a public explorer page.
  for (const query of ["", FEES, GAS]) for (const link of links(open(query).main)) assert.match(link, /^(?:\/(?:\?|$)|#pindah$|https:\/\/stellar\.expert\/explorer\/testnet\/(?:tx\/[0-9a-f]{64}|account\/G[A-Z2-7]{55})$)/);
});

test("who counts is changed on the person: two fields, not where a rule decides, and it says who marked it", () => {
  const person = open(`${GAS}&who=wening`).main, form = /<form method="post"[\s\S]*?<\/form>/.exec(person)![0];
  assert.match(form, /action="\/\?section=users"/); assert.deepEqual([...form.matchAll(/name="(\w+)"/g)].map(([, name]) => name), ["userId", "as", "as", "as"]); assert.deepEqual([...form.matchAll(/value="([^"]+)"( checked)?/g)].map(([, value, on]) => [value, Boolean(on)]), [[CAST.real.user!.id, false], ["real", true], ["team", false], ["qa", false]]);
  assert.match(plain(form), /halaman depan Salapi, akun tim tidak/); assert.ok(links(person).includes(`/?user=${CAST.real.user!.id}`));
  for (const segment of ["team", "qa", "simulation", "load_test"] as const) { const page = open(`${GAS}&who=${CAST[segment].name}`).main; assert.doesNotMatch(page, /<form method="post"/, segment); assert.match(plain(page), /tidak bisa diubah di sini/); }
  assert.match(plain(open(`${GAS}&who=${CAST.unknown.wallet}`).main), /tidak punya akun Salapi sekarang/);
  const marked = { ...real(3), user: { ...real(3).user, app_metadata: { salapi_segment: { as: "team", by: CAST.team.user!.id, at: "2026-12-24T03:00:00Z" } } } };
  assert.match(plain(open(`${GAS}&who=orang3`, data([gas(CAST.team.wallet, 1n), gas(marked.wallet, 2n)], {}, [marked])).main), /Ditandai @timsatu pada 24 Des 2026, 10\.00 WIB/);
});

test("the ends of the pages: the move form on Fee masuk, the sponsor's limits on Gas fee", () => {
  const fees = open(FEES, data(undefined, { asked: { problem: "amount", form: { wallet: SECOND, destination: wallet("tujuan"), memo: "", amount: "0", all: false } } })).main;
  assert.match(fees, /<section class="moves" id="pindah"/); assert.match(fees, /role="alert">Jumlah harus lebih dari 0/);
  // The wallets are empty here but for the former one, which Salapi has no key for: nothing to move, and no link to try.
  assert.doesNotMatch(fees, /<form class="filters"/); const full = open(FEES, data([row({ account: SECOND, units: 5n, payerWallet: CAST.real.wallet })])).main; assert.match(full, /href="#pindah"/); assert.equal(full.match(/<form class="filters"/g)!.length, 1);
  assert.match(full, /action="\/\?section=fee-wallets#pindah"/); assert.match(full, new RegExp(`name="wallet" value="${SECOND}"`));
  assert.doesNotMatch(open(GAS).main, /id="pindah"/); assert.match(plain(open(GAS).main), /Per wallet dalam 24 jam 200 transaksi/); assert.doesNotMatch(open(GAS).main, /class="notice"/);
  for (const [over, says] of [[{ mode: "off" }, /sedang mati/], [{ mode: "unavailable" }, /kuncinya tidak bisa dipakai/], [{ account: "missing" }, /tidak ada di Stellar Testnet, transaksi pengguna ditolak/],
    [{ account: { ...LIMITS.account as object, availableStroops: 9n } }, /sudah di batas aman 100 XLM/], [{ account: { ...LIMITS.account as object, availableStroops: 10_500_000_000n } }, /menipis, pendaftaran baru berhenti saat sisanya 1\.000 XLM/]] as [Partial<typeof LIMITS>, RegExp][])
    assert.match(plain(open(GAS, data(undefined, { limits: { ...LIMITS, ...over } })).main), says);
});

test("every kind of row has words, and an amount nobody recorded is not a zero", () => {
  const acts = ["donate", "claim_username", "vault_gift", "send", "open_account", "tip", "trustline", "create_cause", "post_proof", "cause_setting", "withdraw", "refund", "claim", "anything_new", null];
  const page = open(GAS, data(acts.map((action, i) => gas(CAST.real.wallet, BigInt(i + 1), { action })))), said = lines(page).map(line => plain(line));
  assert.equal(said.length, acts.length); assert.equal(new Set(said.map(line => /@wening (.+?) (?:tanpa nilai|tidak tercatat)/.exec(line)?.[1])).size, acts.length - 1, "only the two unknown acts share their words");
  const kinds = ["tip", "gift_tip", "cause_withdrawal", "cause_refund", "withdrawal_fee"] as const, fees = open(FEES, data(kinds.map((kind, i): FeeRow => row({ kind, units: BigInt(i + 1), payerWallet: CAST.real.wallet, amountUnits: 500_000_000n, tipUnits: kind === "gift_tip" ? 20_000_000n : null })))).main;
  assert.match(plain(fees), /Tip untuk penggalang saat donasi 50 USDC ke cause 2 USDC/); assert.match(plain(fees), /Menarik 50 USDC keluar dari Salapi/); assert.match(plain(fees), /Penarikan dan refund cause/); assert.doesNotMatch(plain(fees), /belum pernah masuk/);
  assert.match(plain(open(FEES).main), /Biaya tarik 0,25 USDC belum pernah masuk/);
});
