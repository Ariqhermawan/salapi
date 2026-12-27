// The admin's money pages Fee masuk and Gas fee (lib/admin-money-view.ts). Above all, people and the team are in every figure,
// drawing, scale and list, and nobody else is; the others stay in the history, dimmed. Ringkasan has scripts/admin-overview.test.mts. How the
// pages look and answer in a browser is e2e/admin-money-view.spec.ts. Everyone here is made up (scripts/admin-money-fixture.ts).
import test from "node:test";
import assert from "node:assert/strict";
import type { FeeRow } from "../lib/admin-money.ts";
import type { MoneyRow } from "../lib/admin-money-view.ts";
import { CAST, COUNTED, data, FEE_UNITS, FORMER, gas, GAS_UNITS, ledger, LIMITS, MAIN, MOVES, open, real, row, SECOND, SEGMENTS, seven, SPONSOR, view, wallet } from "./admin-money-fixture.ts";

type Page = { main: string };
const FEES = "section=fee-wallets", GAS = "section=gas-fee";
const plain = (markup: string) => markup.replace(/<\/?i>/g, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/ ([.,)])/g, "$1");
/** The exact amount behind a figure on top: its title, or what it says. */
const figure = (page: Page, key: string) => { const [, title, said] = new RegExp(`<span class="fig"(?: title="([^"]*)")?><span class="nf" data-n="${key}">([^<]*)<`).exec(page.main) ?? assert.fail(`no ${key}`); return title ?? said; };
const tile = (page: Page, key: string) => plain([...page.main.matchAll(/<div class="tile[\s\S]*?<\/div>/g)].map(([item]) => item).find(item => item.includes(`data-n="${key}"`))!);
/** The one quiet line under the figures: who was left out, and whether the wallets match Stellar. */
const quiet = (page: Page) => plain(/<p class="quiet whole">[\s\S]*?<\/p>/.exec(page.main)![0]);
/** Everything that is drawn or listed as a figure: the bars and the drawing with their tables. */
const drawn = (page: Page) => [...page.main.matchAll(/<section class="card desk"[\s\S]*?<\/section>/g)].join("");
const people = (page: Page) => /<details class="all" id="\w+-orang">[\s\S]*?<\/details>/.exec(page.main)![0];
const history = (page: Page) => /<section class="card ledger"[\s\S]*?<\/section>/.exec(page.main)![0];
const total = (page: Page) => plain(/<p class="total">[\s\S]*?<\/p>/.exec(page.main)![0]).trim();
const lines = (page: Page) => [...history(page).matchAll(/<tr id="t-[^"]+"(?: class="out")?><td class="t">[\s\S]*?<\/tr>/g)].map(([line]) => line);
const links = (markup: string) => [...markup.matchAll(/href="([^"]+)"/g)].map(([, link]) => link.replaceAll("&amp;", "&"));
const days = (page: Page) => [...page.main.split('<ol class="bars')[1].split("</ol>")[0].matchAll(/<li class="([^"]*)"[^>]*><a href="([^"]+)" data-tip="([^"]+)"/g)].map(([, kind, link, tip]) => ({ kind, link: link.replaceAll("&amp;", "&").replace("/?", ""), tip }));
const TICK = "cocok dengan Stellar";
const others = SEGMENTS.filter(segment => !COUNTED.includes(segment)), nameIn = (segment: (typeof SEGMENTS)[number]) => CAST[segment].name ?? (segment === "salapi" ? "Wallet fee utama" : CAST[segment].wallet.slice(0, 4));
const units = (value: bigint) => `${value / 10_000_000n},${String(value % 10_000_000n).padStart(7, "0").replace(/0+$/, "")}`;
/** The ledger as it is when Stellar does not answer: the stored rows, no balance. */
const unasked = (rows: FeeRow[]) => ledger(rows, { caughtUp: false, accounts: ledger(rows).accounts.map(({ address }) => ({ address, held: null, gap: null })) });

test("a person and a teammate are in every figure, drawing, scale and list, and nobody else; the history holds all seven", () => {
  for (const [query, amounts, key, unit] of [[FEES, FEE_UNITS, "fees-total", "USDC"], [GAS, GAS_UNITS, "gas-bayar", "XLM"]] as const) {
    const page = open(query), out = others.reduce((sum, segment) => sum + amounts[segment], 0n), picture = drawn(page), mine = `${units(amounts.real + amounts.team)} ${unit}`;
    assert.equal(page.status, 200); assert.equal(figure(page, key), mine); assert.match(tile(page, key), /2 transaksi, sejak awal/);
    assert.match(picture, /@wening/); assert.match(picture, /@timsatu/); for (const segment of others) assert.ok(!picture.includes(nameIn(segment)), `${query} draws ${segment}`);
    // The tallest bar is theirs alone, so nobody else set the scale, and the list of people has two lines.
    assert.deepEqual(days(page).filter(day => !/tidak ada$/.test(day.tip)).map(({ tip }) => tip), [`20 Des: ${mine}`]); assert.match(days(page).find(day => day.tip.startsWith("20 Des"))!.kind, /strong/); assert.equal(people(page).match(/<tr>/g)!.length, 3);
    assert.equal(lines(page).length, 7); assert.equal(lines(page).filter(line => /^<tr id="t-[^"]+" class="out">/.test(line)).length, 5);
    for (const segment of SEGMENTS) assert.ok(lines(page).some(line => line.includes(nameIn(segment))), `${segment} is in the history`);
    // The sum of what the history shows is the figure on top; the rest stands beside it, never added.
    assert.match(total(page), new RegExp(`^2 transaksi \\(1 orang asli, 1 akun tim\\), ${mine} Redup, tidak dihitung: 5 transaksi \\((?:1 [^,)]+, ){4}1 [^,)]+\\), ${units(out)} ${unit}$`));
    assert.match(quiet(page), new RegExp(`Tidak ikut: 5 transaksi \\(.+\\), ${units(out)} ${unit}\\. Isi wallet ✓ ${TICK}`));
    for (const label of ["akun tim", "akun tes", "akun simulasi", "akun uji beban", "tanpa akun", "Salapi"]) assert.ok(lines(page).some(line => line.includes(`<span class="seg">${label}</span>`)), label);
  }
});

test("Gas fee opens with the XLM Salapi has left, in which wallet and for how long; Fee masuk with what came in and what its wallets hold", () => {
  const rows = [row({ account: SPONSOR, kind: "other", units: 100_000_000_000n, at: "2026-12-01T05:00:00Z" }), ...["23", "24", "25"].map((day, i) => gas(real(1 + i % 2).wallet, BigInt(i + 1) * 10_000_000n, { at: `2026-12-${day}T01:00:00Z` })), gas(CAST.team.wallet, 70_000_000n, { at: "2026-12-25T01:00:00Z" })];
  const from = data(rows, {}, [real(1), real(2)]), page = open(GAS, from), first = tile(page, "gas-sisa");
  assert.ok(page.main.indexOf('data-n="gas-sisa"') < page.main.indexOf('data-n="gas-bayar"')); assert.equal(figure(page, "gas-sisa"), "9.987 XLM", "everyone's network fees left the wallet, the team's too");
  // 13 XLM in seven days, 9,700 above the sponsor's floor: more than a year.
  assert.match(first, /Cukup untuk lebih dari setahun dengan pemakaian semua akun, termasuk tes, 7 hari terakhir\. 9\.700 XLM lagi sampai sponsor berhenti\. Wallet gas GSPO…AAAA ↗ Salin/);
  assert.ok(page.main.includes(`data-copy="${SPONSOR}"`)); assert.ok(links(page.main).includes(`https://stellar.expert/explorer/testnet/account/${SPONSOR}`));
  assert.deepEqual(["gas-bayar", "gas-hari-ini", "gas-orang"].map(key => figure(page, key)), ["13 XLM", "10 XLM", "3"]); assert.match(tile(page, "gas-hari-ini"), /Kemarin 2 XLM/);
  // A period cuts what was paid and who was helped, never what is left or today.
  const day = open(`${GAS}&from=2026-12-23&to=2026-12-23`, from); assert.deepEqual(["gas-sisa", "gas-bayar", "gas-hari-ini", "gas-orang"].map(key => figure(day, key)), ["9.987 XLM", "1 XLM", "10 XLM", "1"]);
  for (const [cut, on] of [["", "Semua"], ["&from=2026-12-25&to=2026-12-25", "Hari ini"], ["&from=2026-12-24&to=2026-12-24", "Kemarin"], ["&from=2026-12-19&to=2026-12-25", "7 hari"], ["&from=2026-11-26&to=2026-12-25", "30 hari"]])
    assert.deepEqual([...open(GAS + cut, from).main.matchAll(/aria-current="true">([^<]+)<\/a>(?=[^<]*(?:<a[^>]*>[^<]+<\/a>[^<]*)*<\/nav>)/g)].map(([, name]) => name).filter(name => !name.startsWith("Per ")), [on, on], cut);

  const paid = (["cause_withdrawal", "tip", "gift_tip", "withdrawal_fee"] as const).map((kind, i) => row({ account: i % 2 ? SECOND : MAIN, kind, units: BigInt(i + 1), payerWallet: CAST.real.wallet })), fees = open(FEES, data([...paid, row({ units: 900n, payerWallet: CAST.qa.wallet })]));
  assert.deepEqual(["fees-total", "fees-donasi", "fees-tip", "fees-isi"].map(key => figure(fees, key)), ["0,000001 USDC", "0,0000001 USDC", "0,0000005 USDC", "0,000001 USDC"], "the former wallet is a team member's: not in the sum");
  assert.match(tile(fees, "fees-total"), /Termasuk biaya tarik 0,0000004/); assert.match(tile(fees, "fees-isi"), /Utama GAGO…NV3F ↗ Salin 0,0000004 USDC Kedua .+ Salin 0,0000006 USDC Lama .+ Salin Milik anggota tim, tidak ikut dijumlah\. 0,00009 USDC/);
  for (const address of [MAIN, SECOND, FORMER]) assert.ok(fees.main.includes(`data-copy="${address}"`));
});

test("drawn from the table alone: it says so, keeps the sums, shows no tick, and asks for the same page read fresh", () => {
  const page = open(`${FEES}&src=tip`, data(undefined, { ledger: ledger(seven(), { stored: true }) }));
  assert.match(plain(page.main), /Angka tersimpan, disegarkan\. Stellar Testnet/); assert.equal(figure(page, "fees-total"), "5,0200001 USDC"); assert.ok(!page.main.includes(TICK)); assert.doesNotMatch(plain(page.main), /belum terbaca|belum bisa dicocokkan/);
  assert.match(page.body.value, /data-live="\/\?section=fee-wallets&amp;src=tip&amp;fresh=1"/); assert.doesNotMatch(open(FEES).body.value, /data-live=/);
});

test("what a page drawn from the table alone does not know keeps its place, so nothing moves when the fresh one comes in", () => {
  const stored = data(undefined, { ledger: ledger(seven(), { stored: true }), limits: { ...LIMITS, account: null } });
  for (const [query, told] of [["", "Semua isi wallet cocok dengan Stellar"], [FEES, "Isi wallet ✓ cocok dengan Stellar"], [GAS, "Isi wallet ✓ cocok dengan Stellar"]]) {
    const old = plain(open(query, stored).main), fresh = plain(open(query).main), days = (page: string) => /Cukup untuk [^.]+\./.exec(page)?.[0];
    assert.ok(fresh.includes(told)); assert.match(old, /Isi wallet sedang dicocokkan dengan Stellar/); assert.doesNotMatch(old, /✓/); assert.equal(days(old), days(fresh));
  }
  assert.match(open(GAS, stored).main, /data-failed="belum bisa dicocokkan">sedang dicocokkan dengan Stellar</); assert.match(plain(open(GAS, stored).main), /Kira-kira [\d.,]+ XLM lagi sampai sponsor berhenti\./);
});

test("a stored page from days ago: no day since is drawn or counted as nothing, and the stamp says until when it is whole", () => {
  const old = data(undefined, { ledger: ledger(seven(), { stored: true, readAt: "2026-12-20T05:00:00Z" }) });
  const page = open("periode=hari-ini", old); assert.equal(figure(page, "ov-gas"), "?"); assert.match(tile(page, "ov-gas"), /XLM Belum terbaca\./);
  assert.match(page.main, /data-tip="Jumat, 25 Desember: belum terbaca, bukan nol"/); assert.match(page.main, /data-failed="Angka tersimpan, lengkap sampai 20 Des 2026, 12\.00 WIB"/);
  assert.equal(figure(open(GAS, old), "gas-hari-ini"), "?"); assert.match(plain(open(GAS, old).main), /Sesudah 20 Des belum terbaca, bukan nol/);
  // Read to the middle of a day on which nothing was found by then: that day is no zero either. The day before it is.
  const half = data(undefined, { ledger: ledger(seven(), { stored: true, readAt: "2026-12-24T05:00:00Z" }) });
  for (const query of [GAS, FEES]) assert.deepEqual(days(open(query, half)).slice(-3).map(({ tip }) => tip), ["23 Des: tidak ada", "24 Des: belum terbaca, bukan nol", "25 Des: belum terbaca, bukan nol"]);
  assert.match(tile(open(GAS, half), "gas-hari-ini"), /Kemarin belum terbaca\./); assert.match(tile(open(GAS), "gas-hari-ini"), /Kemarin 0 XLM\./);
});

test("while the days since are on their way: what cannot be said yet says so, in the room of what the fresh page will say", () => {
  const old = data(undefined, { ledger: ledger(seven(), { stored: true, readAt: "2026-12-24T05:00:00Z" }), limits: { ...LIMITS, account: null } }), fresh = data(undefined, { limits: { ...LIMITS, account: { ...LIMITS.account as Exclude<typeof LIMITS.account, "missing" | null>, availableStroops: 100_000_000_000n - 202_234_594n - 10_000_000n } } });
  const rooms = (page: Page) => [...page.main.matchAll(/<span class="room"><span data-failed="([^"]*)">([^<]*)<\/span><span aria-hidden="true">([\s\S]*?)<\/span><\/span>/g)].map(([, failed, said, later]) => [said, failed, plain(later)]);
  // Nothing in it is on screen: neither a guess nor a zero.
  assert.match(view.STYLES, /\.room>:last-child\{visibility:hidden\}/);
  for (const [query, sentence, hint] of [["", /Cukup untuk [^]+?7 hari terakhir, oleh semua akun termasuk tes\./, "Klik satu batang untuk melihat hari itu saja."], [GAS, /Cukup untuk [^]+? sampai sponsor berhenti\./, "Klik satu batang untuk melihat hari itu saja."]] as const) {
    const page = open(query, old), said = rooms(page);
    assert.deepEqual(said.find(([now]) => now === "Sedang dihitung."), ["Sedang dihitung.", "Berapa hari cukupnya belum bisa dihitung.", sentence.exec(plain(open(query, fresh).main))![0]]);
    assert.ok(said.some(([now, , later]) => /esudah 24 Des belum terbaca, bukan nol\.$/.test(now) && later === hint)); assert.doesNotMatch(plain(page.main.replace(/<span class="room">[\s\S]*?<\/span><\/span>/g, "")), /Cukup untuk|Sedikitnya|Klik satu batang/);
    // The least it can be: said when no fresh page comes.
    assert.match(page.main, /<span data-failed="Sedikitnya\. "><\/span>/);
  }
  assert.deepEqual(rooms(open(`${GAS}&from=2026-12-25&to=2026-12-25`, old)).filter(([now]) => now === "Belum terbaca.").map(([, failed, later]) => [failed, later]), [["Belum terbaca, bukan nol.", "0 transaksi, 25 Des."], ["Belum terbaca, bukan nol.", "Kemarin belum terbaca."], ["Belum terbaca, bukan nol.", "Rata-rata 1,61 XLM per orang."]]);
});

test("a wallet nobody ever read: its page says so and shows no zero of it, and the other flow is as it was", () => {
  const rows = seven().map(item => item.account === MAIN ? { ...item, account: SECOND } : item), whole = ledger(rows, { stored: true }), never = data(rows, { ledger: { ...whole, accounts: whole.accounts.map(item => item.address === MAIN ? { ...item, held: null, gap: null } : item) } });
  const page = open(FEES, never); assert.equal(page.status, 200); assert.equal(figure(page, "fees-isi"), "?"); assert.match(tile(page, "fees-isi"), /Utama GAGO…NV3F ↗ Salin belum terbaca/);
  assert.match(page.main, /data-failed="Angka tersimpan, belum lengkap"/); assert.match(plain(page.main), /Sesudah 19 Des belum terbaca, bukan nol/); assert.ok(days(page).every(({ tip }) => !/tidak ada/.test(tip)));
  assert.equal(open(GAS, never).main.replace(/data-failed="Angka tersimpan, [^"]+"/, ""), open(GAS, data(rows, { ledger: whole })).main.replace(/data-failed="Angka tersimpan, [^"]+"/, ""));
});

test("the bars never add up to something else than the figure above them, and say when they are only the newest", () => {
  const X = 10_000_000n, from = data(Array.from({ length: 60 }, (_, i) => gas(CAST.real.wallet, X, { at: new Date(Date.parse("2026-12-25T02:00:00Z") - i * 86_400_000).toISOString() })));
  const added = (page: ReturnType<typeof open>) => [...page.main.split('<ol class="bars')[1].split("</ol>")[0].matchAll(/data-tip="[^:]+: (\d+) XLM/g)].reduce((all, [, n]) => all + Number(n), 0);
  for (const [days, start] of [[7, "2026-12-19"], [30, "2026-11-26"], [1, "2026-12-25"]] as const) for (const by of ["hari", "minggu", "bulan"]) {
    const page = open(`${GAS}&from=${start}&to=2026-12-25&by=${by}`, from);
    if (days > 1 || by !== "hari") assert.deepEqual([added(page), figure(page, "gas-bayar")], [days, `${days} XLM`], `${days} by ${by}`);
  }
  const all = open(GAS, from); assert.deepEqual([added(all), figure(all, "gas-bayar")], [31, "60 XLM"]); assert.match(all.main, /Gas fee per hari <small>XLM, 31 hari terakhir saja<\/small>/);
  assert.match(open(`${GAS}&by=bulan`, from).main, /Gas fee per bulan <small>XLM<\/small>/);
});

test("income says what of it is in a team member's wallet, on both pages, and its parts exactly under the pointer", () => {
  const U = 10_000_000n, from = data([row({ account: FORMER, kind: "cause_withdrawal", units: 5n * U + 50_000n, payerWallet: CAST.real.wallet }), row({ account: SECOND, kind: "tip", units: U, payerWallet: CAST.real.wallet })]);
  assert.match(tile(open("", from), "ov-fee"), /Termasuk 5,01 USDC di wallet Lama milik anggota tim\./); assert.match(tile(open(FEES, from), "fees-total"), /Termasuk 5,01 USDC di wallet Lama milik anggota tim\./);
  assert.match(open("", from).main, /Dari donasi <span class="amt" title="5,005 USDC">5,01<\/span>/);
  assert.doesNotMatch(tile(open("", data([row({ account: SECOND, units: U, payerWallet: CAST.real.wallet })])), "ov-fee"), /Termasuk/);
});

test("Ringkasan opens on Salapi's income, a month under way ends today, and donations say which ones are known", () => {
  const from = data([gas(CAST.real.wallet, 5n, { at: "2026-12-08T05:00:00Z", amountUnits: 10_000_000n }), gas(CAST.real.wallet, 5n, { at: "2026-12-24T05:00:00Z", contractId: "CCAUSE", campaignId: "7" })]);
  assert.match(open("", from).main, /<h2 id="ov-days">Per hari <small>Pendapatan dalam USDC/);
  assert.match(open("periode=semua&hari=2026-12", from).main, /aria-label="Angka 1 sampai 25 Des"/);
  assert.match(tile(open("periode=semua", from), "ov-donasi"), /1 donasi dari 1 orang\. Yang tercatat: gas fee-nya dibayar Salapi \(sejak 8 Des\) atau disertai tip\./);
  assert.doesNotMatch(tile(open("periode=7-hari", data([gas(CAST.real.wallet, 5n, { at: "2026-12-08T05:00:00Z" }), gas(CAST.real.wallet, 5n, { at: "2026-12-24T05:00:00Z", amountUnits: 10_000_000n })])), "ov-donasi"), /Yang tercatat/);
  // A donation that did not go through is not one that was not written down.
  assert.match(plain(open("jenis=donasi", from).main), /Donasi ke .+?, gagal atau bukan USDC/);
});

test("a chart takes only what onlyCounted() returned", () => {
  const rows: MoneyRow[] = [];
  // @ts-expect-error: rows nobody filtered cannot be drawn as a flow
  const flow: Parameters<typeof view.flow>[2] = rows;
  // @ts-expect-error: nor as bars, which also sets their scale
  const bars: Parameters<typeof view.days>[2] = rows;
  assert.equal(flow, bars);
  const filtered: Parameters<typeof view.flow>[2] = view.onlyCounted(rows); assert.deepEqual(filtered, []);
  assert.deepEqual(view.onlyCounted(SEGMENTS.map(segment => ({ segment }))), COUNTED.map(segment => ({ segment })));
});

test("the drawing: five names a side and one line for the rest, nothing for what did not happen, and every amount in words", () => {
  const crowd = Array.from({ length: 9 }, (_, i) => real(i + 1)), acts = ["donate", "claim_username", "send", "open_account", "tip", "trustline", "create_cause"];
  const rows = crowd.flatMap((person, i) => acts.map((action, n) => gas(person.wallet, BigInt((9 - i) * (7 - n)) * 1_000_000n, { action }))), page = open(GAS, data(rows, {}, crowd)), flow = page.main.split('<div class="flow')[1].split('<div class="folds')[0];
  const names = (side: string) => [...flow.matchAll(new RegExp(`data-n="${side}\\d+"[\\s\\S]*?<span class="nm">([^<]+)<`, "g"))].map(([, name]) => name);
  assert.deepEqual(names("w"), ["@orang1", "@orang2", "@orang3", "@orang4", "@orang5", "4 orang lain"]); assert.deepEqual(names("k"), ["Donasi", "Username", "Lainnya"]);
  // A name says all of its streams, the ones too thin to draw too, and a stream its own.
  const tips = [...flow.matchAll(/data-tip="([^"]+)"/g)].map(([, tip]) => tip); assert.ok(tips.includes("@orang1: 25,20 XLM. Lainnya 13,50, Donasi 6,30, Username 5,40"), tips[0]); assert.ok(tips.includes("@orang1, Donasi: 6,30 XLM, 1 transaksi")); assert.ok(tips.includes("Lainnya: 67,50 XLM, 45 transaksi. Kirim uang 22,50, Buat akun 18, Tip 13,50, Aktifkan USDC 9, Buat cause 4,50"), tips.find(tip => tip.startsWith("Lainnya")));
  // A chosen kind is drawn by its own name, and beside each name stands what is lit of it, not that person's total over every kind.
  const tipped = open(`${GAS}&src=tip`, data(rows, {}, crowd)).main.split('<div class="flow')[1].split('<div class="folds')[0], beside = (side: string) => [...tipped.matchAll(new RegExp(`data-n="${side}\\d+"[\\s\\S]*?<span class="nm">([^<]+)<\\/span>([\\s\\S]*?)<\\/span><\\/a>`, "g"))].map(([, name, amount]) => `${name} ${plain(amount).trim()}`);
  assert.deepEqual(beside("w"), ["@orang1 2,70", "@orang2 2,40", "@orang3 2,10", "@orang4 1,80", "@orang5 1,50", "4 orang lain 3"]); assert.ok(beside("k").includes("Tip 13,50"), beside("k").join(", "));
  // The rest leads to the whole list under the drawing, and one more than five is no rest of one.
  assert.ok(links(flow).includes("/?section=gas-fee#gas-orang-semua")); assert.match(people(page), /<table class="rank" id="gas-orang-semua">/); assert.match(plain(people(page)), /Semua 9 orang/); assert.ok(!open(GAS, data(rows.filter(item => crowd.slice(0, 6).some(person => person.wallet === item.payerWallet)), {}, crowd)).main.includes("orang lain"));
  const few = open(FEES).main; assert.doesNotMatch(few.split('<div class="flow')[1].split('<div class="folds')[0], /Fee dari donasi|>Utama<|>Kedua</, "no line for a kind or a wallet without money");
});

test("a ledger or accounts that cannot be read are a 503 without one figure, never a zero", () => {
  for (const query of ["", FEES, GAS, `${GAS}&who=wening`]) for (const over of [{ ledger: null }, { accounts: null }, { ledger: ledger([], { caughtUp: false, accounts: [] }) }]) {
    const page = open(query, data(undefined, over));
    assert.equal(page.status, 503, `${query} ${Object.keys(over)}`); assert.match(page.main, /<h1>[^<]+ belum bisa dibaca\.<\/h1>/); assert.match(page.main, /bukan nol/);
    const [ledgerPart, moves] = page.main.split('<section class="moves"');
    assert.doesNotMatch(ledgerPart, /class="(?:amt|fig|flow|bars|tile)|\d (?:USDC|XLM|orang)|cocok dengan/);
    // Moving a wallet's contents needs neither: its form and what was moved before stay on Fee masuk, and only there.
    assert.equal(moves?.match(/<form class="filters"/g)?.length, query === FEES ? 2 : undefined, query);
  }
  const sent = { id: "1", actorId: CAST.team.user!.id, wallet: MAIN, destination: wallet("tujuan"), destinationName: "tujuan", memo: "", units: 5n, status: "done", failure: null, expiresAt: 0, hash: "a".repeat(64), createdAt: "2026-12-24T05:00:00Z", sentAt: "2026-12-24T05:00:00Z" } as const;
  assert.match(plain(open(FEES, data(undefined, { ledger: null, noTable: true, moves: { ...MOVES, moves: [sent] } })).main), /belum disiapkan.+@tujuan .+ 0,0000005 USDC Berhasil/);
  // What stopped a move is still said.
  assert.match(open(FEES, data(undefined, { ledger: null, asked: { problem: "unread" } })).main, /role="alert">Catatan pemindahan ini tidak bisa dibaca/);
});

test("Horizon down: the stored rows as a lower bound, the days since marked, no tick and no days left", () => {
  const rows = seven();
  for (const [query, key] of [[FEES, "fees"], [GAS, "gas"]]) {
    const page = open(query, data(rows, { ledger: unasked(rows), limits: { ...LIMITS, account: null } }));
    assert.equal(page.status, 200); assert.match(tile(page, key === "gas" ? "gas-bayar" : "fees-total"), /Sedikitnya\. 2 transaksi/); assert.match(plain(page.main), /Belum lengkap\. Catatan tersimpan baru sampai 20 Des/); assert.ok(!page.main.includes(TICK), query);
    assert.equal(figure(page, key === "gas" ? "gas-sisa" : "fees-isi"), "?"); assert.match(quiet(page), /Isi wallet ! belum bisa dicocokkan/); assert.doesNotMatch(page.main, /Cukup untuk/);
    assert.equal(days(page).filter(day => /belum terbaca, bukan nol$/.test(day.tip)).length, 5, "21 to 25 December are not known to be zero"); assert.match(plain(page.main), /Sesudah 20 Des belum terbaca, bukan nol/);
  }
  assert.match(tile(open(GAS), "gas-sisa"), /Cukup untuk sekitar|Cukup untuk lebih dari setahun/);
  assert.doesNotMatch(open(GAS, data(undefined, { limits: null })).main, /Cukup untuk/);
});

test("a ledger that is not read to the end: nobody found who counts is not read yet, never a zero", () => {
  const strangers = seven().filter(item => !COUNTED.some(segment => item.payerWallet === CAST[segment].wallet)), blind = data(strangers, { ledger: unasked(strangers) });
  const zero = /[Bb]elum (?:pernah )?(?:menerima|membayar)|[Tt]idak ada (?:fee|gas fee|aliran|transaksi|yang keluar)|Belum ada transaksi|belum ada|data-l="[^"]*"><span class="muted">0</;
  for (const query of [FEES, GAS, `${FEES}&src=tip`, `${FEES}&wallet=main`, `${GAS}&who=wening`, `${GAS}&from=2026-12-01&to=2026-12-02`]) {
    const page = open(query, blind), gasPage = query.startsWith(GAS); assert.equal(page.status, 200); assert.doesNotMatch(plain(page.main) + page.main, zero, query);
    for (const key of gasPage ? ["gas-bayar", "gas-hari-ini", "gas-orang"] : ["fees-total", "fees-donasi", "fees-tip"]) { assert.equal(figure(page, key), "?", `${query} ${key}`); assert.match(tile(page, key), /Belum terbaca, bukan nol/); }
    assert.match(plain(page.main), /Aliran belum terbaca/); assert.match(plain(history(page)), /Yang dihitung belum terbaca|Transaksi yang cocok belum terbaca/, query);
  }
  // Read to the end, the same rows are a zero.
  const zeros = open(FEES, data(strangers)); assert.equal(figure(zeros, "fees-total"), "0 USDC"); assert.match(plain(zeros.main), /Tidak ada aliran yang dihitung/); assert.match(total(zeros), /^0 transaksi, 0 USDC/);
});

test("a missing row shows as an amber gap of exactly that amount, and takes the tick away", () => {
  const rows = seven(), whole = ledger(rows), lost = rows.find(item => item.account === FORMER && item.payerWallet === CAST.team.wallet)!;
  const short = ledger(rows.filter(item => item !== lost), { accounts: whole.accounts.map(item => item.address === FORMER ? { ...item, gap: lost.units } : item) });
  const page = open(FEES, data(rows, { ledger: short }));
  assert.match(quiet(page), /Isi wallet ! 5,0000001 belum terbaca/); assert.match(tile(page, "fees-total"), /Sedikitnya/);
  assert.equal(page.main.split(TICK).length - 1, 2, "the two other wallets still match"); assert.ok(days(page).every(day => !/belum terbaca/.test(day.tip)));
  assert.ok(open(GAS, data(rows, { ledger: short })).main.includes(TICK), "the gas wallet is its own proof");
});

test("nothing yet, nothing in this period, and one account that does not count", () => {
  const funded = [row({ account: SPONSOR, kind: "other", units: 5n })];
  for (const [query, says] of [[FEES, /Belum pernah ada fee yang masuk\./], [GAS, /Belum pernah ada gas fee yang dibayar Salapi\./]] as const) { const page = open(query, data(funded)); assert.equal(page.status, 200); assert.match(plain(page.main), says); assert.doesNotMatch(page.main, /class="(?:bars|flow|hist)/); }
  assert.equal(figure(open(GAS, data(funded)), "gas-sisa"), "0,0000005 XLM", "what is left is said before the first network fee too");
  const empty = open(`${GAS}&from=2026-12-01&to=2026-12-02`); assert.match(tile(empty, "gas-bayar"), /0 XLM 0 transaksi, 1 sampai 2 Des/); assert.match(plain(empty.main), /Tidak ada aliran yang dihitung, 1 sampai 2 Des\. Tampilkan semua waktu/); assert.match(plain(empty.main), /Tidak ada transaksi yang cocok\. Hapus semua saringan/);
  const calm = open(`${GAS}&from=2026-12-22&to=2026-12-22`, data([...seven(), gas(CAST.qa.wallet, 5n, { at: "2026-12-22T05:00:00Z" })]));
  assert.match(total(calm), /^0 transaksi, 0 XLM Redup, tidak dihitung: 1 transaksi akun tes, 0,0000005 XLM$/); assert.equal(figure(calm, "gas-bayar"), "0 XLM");

  for (const [query, key, says] of [[FEES, "fees-total", /1 transaksi akun tes, 6,0000002 USDC/], [GAS, "gas-bayar", /1 transaksi akun tes, 3,2000002 XLM/]] as const) {
    const page = open(`${query}&who=ujisatu`);
    assert.match(figure(page, key), /^0 /); assert.match(total(page), says); assert.doesNotMatch(page.main, /class="(?:flow|bars|recon|rank)/); assert.equal(lines(page).length, 1); assert.ok(!page.main.includes(TICK));
    // A teammate's own page is a person's: their figure, their days and the drawing.
    const team = open(`${query}&who=timsatu`); assert.equal(figure(team, key), query === FEES ? "5,0000001 USDC" : "3,1000001 XLM"); assert.match(team.main, /class="bars/); assert.match(team.main, /class="flow/); assert.match(total(team), /^1 transaksi akun tim, /);
  }
});

test("a move from the panel is Salapi's own: labelled, not a person, not counted", () => {
  const page = open(`${GAS}&who=${MAIN}`), [line] = lines(page);
  assert.equal(figure(page, "gas-bayar"), "0 XLM"); assert.match(plain(line), /Wallet fee utama Salapi Memindahkan isi wallet fee ke @penggalang/); assert.match(line, /^<tr id="t-[^"]+" class="out">/);
  assert.match(plain(page.main), /Ini wallet Salapi sendiri/); assert.doesNotMatch(page.main, /class="mark"|\?user=/);
});

test("the history: one line per transaction under its day, the whole sum above it, a hundred a page", () => {
  // One withdrawal pays two wallets, one older tip paid Salapi and the Disaster Vault.
  const hash = "e".repeat(64), split = { kind: "cause_withdrawal", payerWallet: CAST.real.wallet, contractId: "CCAUSE", campaignId: "7", amountUnits: 160_000_000n, hash } as const;
  const fees = open(FEES, data([row({ ...split, account: SECOND, units: 800_000n }), row({ ...split, units: 800_000n }), row({ units: 100_000n, payerWallet: CAST.real.wallet })])), [withdrawal, tip] = lines(fees).sort((a, b) => b.length - a.length);
  assert.equal(lines(fees).length, 2); assert.match(plain(withdrawal), /Mencairkan dana Buku untuk <b>desa<\/b> 16 USDC 0,16 USDC ke Kedua dan Lama, sama besar/); assert.doesNotMatch(plain(withdrawal), /Disaster Vault/); assert.match(plain(tip), /tidak tercatat 0,01 USDC ke Lama, sama besar ke Disaster Vault/);
  assert.match(plain(lines(open(FEES, data([row({ ...split, account: SECOND, units: 800_000n }), row({ ...split, units: 700_000n })])))[0]), /0,15 USDC ke Kedua 0,08 \+ Lama 0,07/);

  const busy = data([...Array.from({ length: 105 }, () => gas(CAST.real.wallet, 1_000n)), ...Array.from({ length: 3 }, () => gas(CAST.qa.wallet, 7n)), gas(CAST.qa.wallet, 9n, { at: "2026-12-21T05:00:00Z" }), gas(CAST.real.wallet, 5n, { at: "2026-12-19T05:00:00Z" })]);
  const page = open(GAS, busy), heads = (item: Page) => [...history(item).matchAll(/<tr class="hday">[\s\S]*?<\/tr>/g)].map(([head]) => plain(head).trim());
  // A day says its whole sum, also where the page cuts it.
  assert.deepEqual(heads(page), ["Senin, 21 Desember 2026 Tidak dihitung: 1 transaksi akun tes, 0,0000009 XLM", "Minggu, 20 Desember 2026 105 transaksi, 0,0105 XLM. Tidak dihitung: 3 transaksi akun tes, 0,0000021 XLM"]);
  assert.match(total(page), /^106 transaksi orang asli, 0,0105005 XLM Redup, tidak dihitung: 4 transaksi akun tes, 0,000003 XLM$/); assert.match(history(page), /<div class="scroll log"[^>]* tabindex="0" role="region"/);
  assert.equal(lines(page).length, 100); assert.match(plain(history(page)), /1 sampai 100 dari 110 transaksi/); assert.ok(links(history(page)).includes("/?section=gas-fee&page=2#gas-riwayat")); assert.ok(links(history(page)).includes("/?section=gas-fee&from=2026-12-20&to=2026-12-20#gas-riwayat"));
  const second = open(`${GAS}&page=2`, busy); assert.equal(lines(second).length, 10); assert.equal(heads(second).length, 2); const box = (item: Page) => /<div class="scroll log" id="([^"]+)"/.exec(item.main)![1]; assert.notEqual(box(page), box(second), "another page of the list starts at its top"); assert.equal(lines(open(`${GAS}&page=99`, busy)).length, 10, "past the end is the last page");
  assert.ok(links(second.main).filter(item => item.includes("who=")).every(item => !item.includes("page=")), "another filter starts at page 1");
});

test("the bars: a click is that day, the same day again lets go, and the other days stay to compare", () => {
  const day = (page: Page, name: string) => days(page).find(item => item.tip.startsWith(`${name}: `))!;
  const one = day(open(GAS), "23 Des").link; assert.equal(one, `${GAS}&from=2026-12-23&to=2026-12-23`);
  const cut = open(one); assert.equal(days(cut).length, days(open(GAS)).length); assert.match(day(cut, "23 Des").kind, /strong|on/); assert.equal(day(cut, "23 Des").link, GAS); assert.equal(day(cut, "21 Des").link, `${GAS}&from=2026-12-21&to=2026-12-21`);
  assert.deepEqual(days(open(`${GAS}&from=2026-12-19&to=2026-12-22`)).map(({ tip }) => tip.split(":")[0]), ["20 Des", "21 Des", "22 Des"], "a period is only its own days, from the first record on");
  // A week cut by the period is a bar like any other: its second click lets it go too.
  const weeks = data([gas(CAST.real.wallet, 5n, { at: "2026-11-10T05:00:00Z" }), ...seven()]), part = days(open(`${GAS}&from=2026-11-26&to=2026-12-25&by=minggu`, weeks))[0]; assert.equal(part.link, `${GAS}&from=2026-11-26&to=2026-11-29&by=minggu`);
  const chosen = open(part.link, weeks); assert.deepEqual(days(chosen).map(({ tip, link }) => [tip.split(":")[0], link]), [["26 sampai 29 Nov", `${GAS}&by=minggu`]]); assert.match(chosen.main, /aria-current="true"><b>/); assert.match(plain(chosen.main), /Klik batangnya untuk melepas\./);
  assert.deepEqual(days(open(`${GAS}&by=bulan`)).map(({ tip, link }) => [tip, link]), [["Des 2026: 3,2234568 XLM", `${GAS}&from=2026-12-01&to=2026-12-25&by=bulan`]]);
  const two = [gas(CAST.real.wallet, 5n), gas(CAST.real.wallet, 7n, { action: "claim_username" }), gas(CAST.real.wallet, 9n, { action: "send" })]; assert.equal(day(open(GAS, data(two)), "20 Des").tip, "20 Des: 0,0000021 XLM (Donasi 0,0000005, Username 0,0000007, Lainnya 0,0000009)");
});

test("the query: what does not fit is dropped, what was typed is escaped, and filters add up", () => {
  const same = data(), all = open(GAS, same);
  for (const bad of ["&src=nope", "&src=__proto__", "&wallet=main", "&from=2026-13-40", "&from=yesterday", "&by=tahun", "&page=-1", "&page=1e9"]) assert.equal(open(GAS + bad, same).main, all.main, bad);
  const evil = "\"><script>alert(1)</script>", odd = open(`${GAS}&who=${encodeURIComponent(evil)}`); assert.equal(odd.status, 200); assert.doesNotMatch(odd.body.value, /<script/); assert.equal(figure(odd, "gas-bayar"), "0 XLM");
  assert.doesNotMatch(all.body.value, /<b>desa/, "a cause title is text"); assert.match(all.main, /&lt;b&gt;desa/);
  assert.equal(open(`${GAS}&from=2026-12-22&to=2026-12-18`, same).main, open(`${GAS}&from=2026-12-18&to=2026-12-22`, same).main);
  const [a, b] = [real(1), real(2)], rows = [gas(a.wallet, 100_000n), gas(a.wallet, 30_000n, { action: "claim_username" }), gas(b.wallet, 7_000n), gas(b.wallet, 1n, { action: "brand_new_call" })], find = (extra: string) => open(GAS + extra, data(rows, {}, [a, b])), chips = (page: Page) => [...page.main.matchAll(/<a class="chip" href="([^"]+)" aria-label="Lepas saringan ([^"]+)"/g)].map(([, link, label]) => [label, link.replaceAll("&amp;", "&")]);
  for (const [extra, paid, chip] of [["&who=@Orang1", "0,013 XLM", [["@orang1", "/?section=gas-fee"]]], [`&who=${b.wallet}`, "0,0007001 XLM", [["@orang2", "/?section=gas-fee"]]], ["&who=orang", "0,0137001 XLM", [["“orang”", "/?section=gas-fee"]]],
    ["&who=orang1&src=donate", "0,01 XLM", [["@orang1", "/?section=gas-fee&src=donate"], ["Donasi", "/?section=gas-fee&who=orang1"]]], ["", "0,0137001 XLM", []]] as const) { const page = find(extra); assert.equal(figure(page, "gas-bayar"), paid, extra); assert.deepEqual(chips(page), chip, extra); }
  assert.match(plain(find("").main), /Lainnya 0,0000001/);
  // Every link stays in the panel or opens a public explorer page.
  for (const query of [FEES, GAS]) for (const link of links(open(query).main)) assert.match(link, /^(?:\/(?:\?|$)|#pindah$|https:\/\/stellar\.expert\/explorer\/testnet\/(?:tx\/[0-9a-f]{64}|account\/G[A-Z2-7]{55})$)/);
});

test("what an account is, is changed on the person: two fields, not where a rule decides, and it says who marked it", () => {
  const person = open(`${GAS}&who=wening`).main, form = /<form method="post"[\s\S]*?<\/form>/.exec(person)![0];
  assert.match(form, /action="\/\?section=users"/); assert.deepEqual([...form.matchAll(/name="(\w+)"/g)].map(([, name]) => name), ["userId", "as", "as", "as"]); assert.deepEqual([...form.matchAll(/value="([^"]+)"( checked)?/g)].map(([, value, on]) => [value, Boolean(on)]), [[CAST.real.user!.id, false], ["real", true], ["team", false], ["qa", false]]);
  assert.match(plain(form), /Orang asli dan akun tim ikut dihitung di semua angka dan grafik[^]*Akun tes tidak\./); assert.ok(links(person).includes(`/?user=${CAST.real.user!.id}`));
  for (const segment of ["team", "qa", "simulation", "load_test"] as const) { const page = open(`${GAS}&who=${CAST[segment].name}`).main; assert.doesNotMatch(page, /<form method="post"/, segment); assert.match(plain(page), segment === "team" ? /jadi ikut dihitung, dan tidak bisa diubah di sini/ : /jadi tidak dihitung, dan tidak bisa diubah di sini/); }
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
  assert.equal(said.length, acts.length); assert.equal(new Set(said.map(line => /@wening (.+?) (?:tanpa nilai|tidak tercatat|gagal atau bukan USDC)/.exec(line)?.[1])).size, acts.length - 1, "only the two unknown acts share their words");
  const kinds = ["tip", "gift_tip", "cause_withdrawal", "cause_refund", "withdrawal_fee"] as const, fees = open(FEES, data(kinds.map((kind, i): FeeRow => row({ kind, units: BigInt(i + 1), payerWallet: CAST.real.wallet, amountUnits: 500_000_000n, tipUnits: kind === "gift_tip" ? 20_000_000n : null })))).main;
  assert.match(plain(fees), /Tip untuk penggalang saat donasi 50 USDC ke cause 2 USDC/); assert.match(plain(fees), /Menarik 50 USDC keluar dari Salapi/); assert.match(plain(fees), /Fee dari donasi dan refund/); assert.doesNotMatch(plain(fees), /belum pernah masuk/);
  assert.match(plain(open(FEES).main), /Biaya tarik 0,25 USDC belum pernah masuk/);
});

test("a page read now says when a part of it did not answer, and every line of a history has an address of its own", () => {
  const whole = ledger(seven()), marked = (over: Parameters<typeof data>[1] = {}, query = FEES) => / data-partial>/.test(open(query, data(undefined, over)).main);
  const without = (part: "held" | "gap") => ({ ledger: { ...whole, accounts: whole.accounts.map((item, i) => i ? item : { ...item, [part]: null }) } });
  for (const query of ["", FEES, GAS]) {
    assert.deepEqual([marked({}, query), marked({ ledger: ledger(seven(), { stored: true, caughtUp: false }) }, query)], [false, false], `${query}: whole, or the stored one that is read again anyway`);
    for (const over of [{ ledger: { ...whole, caughtUp: false } }, without("held"), without("gap")]) assert.equal(marked(over, query), true, query);
    const ids = [...open(query).main.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    assert.deepEqual(ids, [...new Set(ids)], query); assert.equal(ids.filter(id => /^t-[0-9a-f]{64}$/.test(id)).length, query ? 7 : 14, query);
  }
  // The sponsor's own account is asked for by Gas fee alone: Ringkasan shows the limits it knows, with no account when there is none yet.
  const unasked = { limits: { ...LIMITS, account: null } };
  assert.deepEqual([marked(unasked, GAS), marked({ limits: null }, GAS), marked({ limits: { ...LIMITS, account: "missing" } }, GAS), marked(unasked, ""), marked(unasked)], [true, true, false, false, false]);
  assert.deepEqual([marked({ moves: { ...MOVES, moves: "unavailable" } }), marked({ moves: { ...MOVES, moves: "missing" } })], [true, false]);
  // A wallet that does not match Stellar is news, not a hole.
  assert.equal(marked({ ledger: { ...whole, accounts: whole.accounts.map((item, i) => i ? item : { ...item, gap: 5n }) } }), false);
});
