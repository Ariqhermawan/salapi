// The admin panel's money pages (admin.salapi.app): Ringkasan, Fee masuk (?section=fee-wallets) and Gas fee (?section=gas-fee).
// Pure: the stored ledger, the accounts and the query in, HTML out, script-free like the rest of the panel. The ledger is read
// in lib/server/feeLedger.ts, who is behind a wallet in lib/server/accountSegments.ts. Every amount is a BigInt of base units.
import { renderFeeMoves, FEE_WALLETS } from "./admin-fee-wallets.ts";
import { runwayDays, type SponsorLimits } from "./admin-gas-fee.ts";
import { html, SafeHtml } from "./admin-html.ts";
import type { Person, Segment } from "./admin-money.ts";
import { about, brief, type By, CLEAR, CLOCK, count, DAY, DAY_ROWS, dayMs, type Desk, deskOf, type End, exact, EXPLORER, FEE_ENDS, type FlowKey, FLOWS, href, inCut, int, isFiltered, listed, long, moment, money, type MoneyData, type MoneyRow, month, msDay, nameOf, NO_VALUE, onlyReal, PAGE, people, picker, type Query, readQuery, type RealRow, SEGMENT, SEGMENT_HEAD, short, span, split, sum, tally, text, UNREAD, weekday, whoSet, whoValue } from "./admin-money-desk.ts";
import { buckets, flow, groupsOf, legend, strip } from "./admin-money-flow.ts";
import { overview } from "./admin-overview.ts";
import { accountSegment, wibDay, type AdminAuthUser } from "./admin-users.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

export { onlyReal, type MoneyData, type MoneyRow, type RealRow } from "./admin-money-desk.ts";
export { flow, strip } from "./admin-money-flow.ts";

// ---------- history ----------
export type Line = MoneyRow & { parts: MoneyRow[] };
/** Newest first. Rows that share a hash become one line with one total. */
export function lines(rows: readonly MoneyRow[]): Line[] {
  const map = new Map<string, Line>();
  for (const row of rows) { const line = map.get(row.hash); if (line) { line.u += row.u; line.parts.push(row); } else map.set(row.hash, { ...row, parts: [row] }); }
  return [...map.values()].reverse();
}
export function did(row: MoneyRow): SafeHtml {
  const to = row.to && html` ke <b>${row.to}</b>`, cause = row.cause ? html`<cite>${row.cause}</cite>` : "cause", value = row.value ? html` ${text(row.value)} USDC` : "";
  switch (row.kind) {
    case "tip": return html`Memberi tip${to}`;
    case "gift_tip": return html`Tip untuk penggalang saat donasi${row.gift && html` ${text(row.gift)} USDC`} ke ${cause}`;
    case "cause_withdrawal": return html`Mencairkan dana ${cause}`;
    case "cause_refund": return html`Mengembalikan dana donatur ${cause}`;
    case "withdrawal_fee": return html`Menarik${value || " USDC"} keluar dari Salapi`;
    case "donate": return html`Donasi ke ${cause}${row.tip && html`, termasuk tip ${text(row.tip)} USDC`}`;
    case "claim_username": return html`Mengklaim username`;
    case "vault_gift": return html`Memberi ke Disaster Vault`;
    case "send": return html`${row.segment === "salapi" ? "Memindahkan isi wallet fee" : "Mengirim uang"}${to}`;
    case "open_account": return html`Membuat akun`;
    case "trustline": return html`Mengaktifkan USDC`;
    case "create_cause": return html`Membuat ${cause}`;
    case "post_proof": return html`Mengunggah bukti ${cause}`;
    case "cause_setting": return html`Mengatur ${cause}`;
    case "withdraw": return row.cause || !row.to ? html`Mencairkan dana ${cause}` : html`Memindahkan${value || " USDC"}${to}, di luar Salapi`;
    case "refund": return html`Mengembalikan donasi ${cause}`;
    case "claim": return html`Mengambil bagiannya dari ${cause}`;
    default: return html`Transaksi lain`;
  }
}
export const personLink = (row: MoneyRow, q: Query, key: FlowKey) => html`<a class="who" href="${href({ ...q, key }, { who: whoValue(row.person) })}" title="Saring ke ${nameOf(row.person)}">${nameOf(row.person)}</a>${row.segment !== "real" && html` <span class="seg">${SEGMENT[row.segment]}</span>`}`;
export const proof = (hash: string) => html`<a class="proof" href="${EXPLORER}/tx/${hash}" target="_blank" rel="noopener noreferrer" aria-label="Buka transaksi ${hash.slice(0, 8)} di Stellar Expert">${brief(hash)} ↗</a>`;
export const isOut = (row: MoneyRow) => row.segment !== "real";
/** "79 transaksi (69 akun tim, 8 tanpa akun, 2 akun simulasi)": who is behind the rows no chart counts. */
export function outWords(rows: readonly MoneyRow[]): string {
  const parts = tally(rows, row => row.segment).sort(([, a], [, b]) => b.hashes.size - a.hashes.size);
  return parts.length === 1 ? `${int(parts[0][1].hashes.size)} transaksi ${SEGMENT[parts[0][0]]}` : `${int(count(rows))} transaksi (${parts.map(([segment, { hashes }]) => `${int(hashes.size)} ${SEGMENT[segment]}`).join(", ")})`;
}
/** Every row is in the history. Real people in full ink; the others are dimmed, labelled and never added to a total. */
export function history(D: Desk, key: FlowKey, q: Query, set: ReadonlySet<string> | null): SafeHtml {
  const F = FLOWS[key], rows = D.rows[key].filter(inCut(q)).filter(picker(q, set)), all = lines(rows), flat = Boolean(q.from) && q.from === q.to || all.length <= PAGE;
  const pages = flat ? Math.max(1, Math.ceil(all.length / PAGE)) : 1, page = Math.min(q.page, pages), shown = flat ? all.slice((page - 1) * PAGE, page * PAGE) : all;
  const byDay = Map.groupBy(shown, line => line.day), dayRows = new Map([...Map.groupBy(rows, row => row.day)].map(([day, list]) => [day, { real: onlyReal(list), out: list.filter(isOut) }]));
  const row = (line: Line) => html`<tr${isOut(line) && html` class="out"`}><td class="t">${CLOCK.format(line.at)}</td><td class="p">${personLink(line, q, key)}</td><td class="w"><i class="k-${F.kinds[line.kind].hue}" title="${F.kinds[line.kind].label}"></i><span>${did(line)}</span></td>
          <td class="n g">${line.value ? money(line.value, "USDC") : html`<span class="muted">${NO_VALUE.has(line.kind) ? "tanpa nilai" : "tidak tercatat"}</span>`}</td>
          <td class="n f">${money(line.u, F.unit)}${key === "fees" && html`<small>${line.parts.map((item, i) => html`${i ? " + " : "ke "}${FEE_ENDS[item.end].label}${line.parts.length > 1 ? ` ${text(item.u)}` : ""}`)}${line.vault && ", sama besar ke Disaster Vault"}</small>`}</td><td class="b">${proof(line.hash)}</td></tr>`;
  const head = html`<thead><tr><th class="t">Jam</th><th class="p">Siapa</th><th>Melakukan apa</th><th class="n g">Nilainya</th><th class="n f">${key === "gas" ? "Dibayar Salapi" : "Fee untuk Salapi"}</th><th class="n b">Bukti</th></tr></thead>`;
  type DayRows = { real: RealRow[]; out: MoneyRow[] };
  const total = ({ real, out }: DayRows) => html`${real.length > 0 && `${int(count(real))} transaksi, ${text(sum(real))} ${F.unit}`}${out.length > 0 && `${real.length ? ". " : ""}Tidak dihitung: ${outWords(out)}, ${text(sum(out))} ${F.unit}`}`;
  const names = (real: RealRow[]) => { const top = tally(real, item => item.pid).map(([pid]) => nameOf(D.people.get(pid)!)); return top.length > 3 ? `${top.slice(0, 2).join(", ")} dan ${int(top.length - 2)} orang lain` : listed(top); };
  const most = (real: RealRow[], n: number) => { const kinds = tally(real, item => item.kind); return `${n > 1 ? kinds.length > 1 ? "paling banyak " : "semuanya " : ""}${F.kinds[kinds[0][0]].phrase.replace(/^(saat|lewat) /, "")}`; };
  const openDay = [...byDay].find(([, list]) => list.some(line => !isOut(line)))?.[0];
  const fold = ([day, list]: [string, Line[]]) => {
    const { real, out } = dayRows.get(day)!, mine = list.filter(line => !isOut(line)), some = (mine.length ? mine : list).slice(0, DAY_ROWS);
    return html`<details class="d"${day === openDay && html` open`}><summary><span class="dd"><b>${Number(day.slice(8))}</b> ${short(day).split(" ")[1]}<small>${weekday(day)}</small></span>
        <span class="dw">${mine.length ? html`<b>${names(real)}</b><small>${int(mine.length)} transaksi, ${most(real, mine.length)}</small>` : html`<span class="muted">Tidak ada orang asli</span><small>${outWords(out)}</small>`}</span>
        <span class="da">${mine.length ? money(sum(real), F.unit) : html`<span class="muted">0</span>`}</span></summary>
      <table class="hist">${head}<tbody>${some.map(row)}</tbody></table>
      ${some.length < list.length && html`<p class="rest"><a href="${href(q, { from: day, to: day }, `${key}-riwayat`)}">Buka semua ${int(list.length)} transaksi ${short(day)} →</a>${out.length > 0 && html` <span>termasuk ${outWords(out)}, ${text(sum(out))} ${F.unit}, yang tidak dihitung</span>`}</p>`}</details>`;
  };
  return html`<section class="ledger" id="${key}-riwayat" aria-labelledby="${key}-riwayat-h">
    <div class="bar"><h2 id="${key}-riwayat-h">Riwayat</h2><p class="quiet">${all.length > 0 && `${int(all.length)} transaksi, terbaru di atas. Yang redup tidak dihitung.`}</p></div>
    ${!all.length ? html`<p class="none">${D.partial[key] ? `Transaksi yang cocok ${UNREAD}` : "Tidak ada transaksi yang cocok"}. <a href="${href(q, CLEAR)}">Hapus semua saringan</a></p>`
      : flat ? html`<table class="hist open">${head}${[...byDay].map(([day, list]) => html`<tbody><tr class="hday"><th colspan="6" scope="rowgroup"><span>${long(day)}</span><span>${total(dayRows.get(day)!)}</span></th></tr>${list.map(row)}</tbody>`)}</table>
        ${pages > 1 && html`<nav class="pager" aria-label="Halaman riwayat"><span>${int((page - 1) * PAGE + 1)} sampai ${int(Math.min(page * PAGE, all.length))} dari ${int(all.length)} transaksi</span><span>${page > 1 && html`<a href="${href(q, { page: page - 1 }, `${key}-riwayat`)}">← Lebih baru</a>`}${page < pages && html`<a href="${href(q, { page: page + 1 }, `${key}-riwayat`)}">Lebih lama →</a>`}</span></nav>`}`
      : html`<div class="days">${[...byDay].map(fold)}</div>`}
  </section>`;
}

// ---------- where it sits now ----------
export const wallet = (end: End) => html`<b>${end.label}</b>${end.address && html` <a class="proof" href="${EXPLORER}/account/${end.address}" target="_blank" rel="noopener noreferrer" aria-label="Buka wallet ${end.label} di Stellar Expert">${brief(end.address)} ↗</a>`}`;
export const ok = html`<span class="ok"><span aria-hidden="true">✓</span> cocok dengan Stellar</span>`;
export const abs = (units: bigint) => units < 0n ? -units : units;
/** What was read against the live balance, to the last unit. 0 is the proof that nothing is missing. */
export const check = (gap: bigint | null) => gap === 0n ? ok : html`<span class="miss"><span aria-hidden="true">!</span> ${gap === null ? "belum bisa dicocokkan" : `${text(abs(gap))} belum terbaca`}</span>`;
export const heldMoney = (held: bigint | null, unit: string) => held === null ? html`<span class="muted">${UNREAD}</span>` : money(held, unit);
/** Counted over everyone the sponsor paid for, deposits of new wallets included. Nothing when a figure behind it is not known. */
export function daysLeft(D: Desk): string {
  const { limits } = D.data, account = limits?.account;
  if (!limits || !account || account === "missing" || D.partial.gas) return "";
  const week = D.rows.gas.filter(row => row.at >= D.now.getTime() - 7 * DAY), deposits = week.reduce((n, row) => n + (row.kind === "open_account" ? 2n : row.kind === "trustline" ? 1n : 0n), 0n);
  const days = runwayDays(account.availableStroops - limits.floorStroops, sum(week) + deposits * account.baseReserveStroops);
  return days === null ? "" : ` Cukup untuk ${days > 365n ? "lebih dari setahun" : `sekitar ${int(days)} hari`} dengan pemakaian 7 hari terakhir.`;
}
/** What the drawing leaves out is said here: real accounts plus the rest is what the wallet holds. */
export function contents(D: Desk, key: FlowKey): SafeHtml {
  const rows = D.rows[key], cell = (label: string, u: bigint, gap: bigint | null) => html`<td class="n" data-l="${label}">${u ? money(u) : html`<span class="muted">${gap === 0n ? 0 : UNREAD}</span>`}</td>`;
  if (key === "gas") {
    const { sponsor } = D.held, end = D.ends.gas.sponsor, by = new Map(tally(rows, row => row.segment)), account = D.data.limits?.account;
    const segments = (Object.keys(SEGMENT_HEAD) as Segment[]).filter(segment => segment === "real" || by.has(segment)), locked = account && account !== "missing" ? BigInt(account.sponsoring) * account.baseReserveStroops : 0n;
    return html`<table class="recon${segments.length > 4 && " many"}"><caption>Isi wallet gas sekarang</caption><thead><tr><th>Wallet</th><th class="n">Diisi</th>${segments.map(segment => html`<th class="n">${SEGMENT_HEAD[segment]}</th>`)}<th class="n">Isi sekarang</th></tr></thead>
      <tbody><tr><td class="w0">${wallet(end)}<small>${end.about}${daysLeft(D)}${locked > 0n && ` ${text(locked)} XLM di antaranya terkunci sebagai deposit wallet pengguna.`}</small></td>
        ${cell("Diisi", sponsor.other, sponsor.gap)}${segments.map(segment => cell(SEGMENT_HEAD[segment], -(by.get(segment)?.u ?? 0n), sponsor.gap))}<td class="n is" data-l="Isi sekarang">${heldMoney(sponsor.held, "XLM")}${check(sponsor.gap)}</td></tr></tbody></table>`;
  }
  const outs = rows.filter(isOut), out = outs.every(row => row.segment === "team") ? "Fee dari tim" : "Fee tidak dihitung";
  return html`<table class="recon"><caption>Isi wallet sekarang</caption><thead><tr><th>Wallet</th><th class="n">Fee orang asli</th><th class="n">${out}</th><th class="n">Uang lain</th><th class="n">Isi sekarang</th></tr></thead>
    <tbody>${Object.entries(FEE_ENDS).map(([id, end]) => { const { held, gap, other } = D.held[id], mine = rows.filter(row => row.end === id);
      return html`<tr><td class="w0">${wallet(end)}<small>${end.about}</small></td>${cell("Fee orang asli", sum(onlyReal(mine)), gap)}${cell(out, sum(mine.filter(isOut)), gap)}${cell("Uang lain", other, gap)}
        <td class="n is" data-l="Isi sekarang">${heldMoney(held, "USDC")}${check(gap)}${D.data.moves && !end.owner && held !== 0n && html`<a href="#pindah">Pindahkan ↓</a>`}</td></tr>`; })}</tbody></table>`;
}
export function everyone(key: FlowKey, rows: readonly RealRow[], q: Query): SafeHtml | "" {
  const F = FLOWS[key], total = sum(rows), list = tally(rows, row => row.pid), first = new Map(rows.map(row => [row.pid, row]));
  if (!list.length) return "";
  return html`<details class="all" id="${key}-orang"><summary>Semua ${int(list.length)} orang, dari yang ${key === "gas" ? "paling banyak dibayari" : "paling banyak membayar"}</summary>
    <table class="rank"><thead><tr><th>Siapa</th><th class="n">${F.unit}</th><th class="n">Bagian</th><th class="n">Transaksi</th><th class="n">Terakhir</th></tr></thead><tbody>${list.map(([pid, item]) => html`<tr><td>${personLink(first.get(pid)!, q, key)}</td><td class="n">${money(item.u)}</td><td class="n">${total ? `${(Number(item.u * 1000n / total) / 10).toLocaleString("id-ID")}%` : ""}</td><td class="n">${int(item.hashes.size)}</td><td class="n">${short(item.last)}</td></tr>`)}</tbody></table></details>`;
}
export function numbers(rows: readonly RealRow[], key: FlowKey, by: By, first: string, today: string, unread: (day: string) => boolean): SafeHtml {
  const groups = groupsOf(key, rows), list = buckets(by, first, today).filter(bucket => !bucket.before).reverse();
  return html`<details class="all"><summary>Angkanya per ${by}</summary><table class="rank"><thead><tr><th>${by === "hari" ? "Hari" : by === "minggu" ? "Minggu" : "Bulan"}</th>${groups.map(([, name]) => html`<th class="n">${name}</th>`)}<th class="n">Jumlah ${FLOWS[key].unit}</th></tr></thead>
    <tbody>${list.map(({ a, b }) => { const mine = rows.filter(row => row.day >= a && row.day <= b), show = (list: readonly RealRow[]) => html`<td class="n">${unread(b) ? html`<span class="muted">belum terbaca</span>` : money(sum(list))}</td>`;
      return html`<tr><td>${by === "bulan" ? month(a) : span(a, b)}</td>${groups.map(([, , has]) => show(mine.filter(has)))}${show(mine)}</tr>`; })}</tbody></table></details>`;
}

// ---------- the sentence: the answer, and the filters you can take off ----------
export const token = (label: string, link: string, what: string) => html`<a class="tok" href="${link}" aria-label="Lepas ${what} ${label}">${label}<span aria-hidden="true">×</span></a>`;
export const when = (q: Query) => q.from && q.to ? span(q.from, q.to) : q.from ? `sejak ${short(q.from)}` : `sampai ${short(q.to)}`;
export function sentence(D: Desk, key: FlowKey, rows: readonly RealRow[], out: readonly MoneyRow[], q: Query, one: Person | null): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", u = sum(rows), n = people(rows), least = D.partial[key] ? "sedikitnya " : "", [verb, ...what] = q.src ? F.kinds[q.src].phrase.split(" ") : [];
  const who = q.who ? token(one ? nameOf(one) : `“${q.who}”`, href(q, { who: "" }), "saringan") : html`${n ? int(n) : ""} orang${n ? "" : " asli"}`;
  const tail = html`${q.src && html` ${verb} ${token(what.join(" "), href(q, { src: "" }), "saringan")}`}${q.wallet && html` ke wallet ${token(FEE_ENDS[q.wallet].label, href(q, { wallet: "" }), "saringan")}`}${(q.from || q.to) && html`${q.from && q.from === q.to ? " pada" : ","} ${token(when(q), href(q, { from: "", to: "" }), "potongan waktu")}`}`;
  // One person who is not real: the amount is said, underlined in grey, and named for what the account is.
  if (!u && one && out.length) return html`<h1>${gas ? "Salapi membayar gas fee" : "Salapi menerima"} ${least}<mark class="dim">${about(sum(out), F.unit)}</mark> ${gas ? "untuk" : "dari"} ${SEGMENT[one.segment].replace(/^tanpa/, "wallet tanpa")} ${who}${tail}.</h1>`;
  if (!u) return html`<h1>${D.partial[key] ? gas ? "Gas fee untuk" : "Fee dari" : gas ? "Tidak ada gas fee untuk" : "Tidak ada fee dari"} ${who}${tail}${D.partial[key] && ` ${UNREAD}`}.</h1>`;
  return html`<h1>${gas ? html`Salapi membayar gas fee ${least}<mark class="x">${about(u, "XLM")}</mark> untuk ` : html`Salapi menerima ${least}<mark>${about(u, "USDC")}</mark> dari `}${who}${tail}.</h1>`;
}
export function filterForm(D: Desk, key: FlowKey, q: Query): SafeHtml {
  const F = FLOWS[key], keep = [["section", F.section], ["by", q.by === "hari" ? "" : q.by], ["wallet", q.wallet]].filter(([, value]) => value), used = [q.who, q.src, q.wallet, q.from || q.to].filter(Boolean).length;
  const names = [...new Set(D.rows[key].flatMap(row => row.person.username ?? []))].sort();
  return html`<details class="sift"><summary>Saring${used > 0 && html` <span>${used} aktif</span>`}</summary><form method="get" action="/">${keep.map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`)}
    <label class="grow"><span>Siapa</span><input name="who" list="${key}-names" value="${q.who}" placeholder="@username atau alamat wallet" autocapitalize="off" spellcheck="false" maxlength="60"></label><datalist id="${key}-names">${names.map(name => html`<option value="${name}">`)}</datalist>
    <label><span>${key === "gas" ? "Saat apa" : "Lewat apa"}</span><select name="src"><option value="">Semua</option>${Object.entries(F.kinds).map(([kind, { label }]) => html`<option value="${kind}"${q.src === kind && html` selected`}>${label}</option>`)}</select></label>
    <label><span>Dari tanggal</span><input type="date" name="from" value="${q.from}" max="${D.today}"></label><label><span>Sampai</span><input type="date" name="to" value="${q.to}" max="${D.today}"></label>
    <button class="button" type="submit">Terapkan</button>${used > 0 && html`<a class="reset" href="${href(q, CLEAR)}">Hapus semua</a>`}</form></details>`;
}
export function presets(D: Desk, q: Query): SafeHtml {
  const ago = (days: number) => msDay(dayMs(D.today) - days * DAY), cuts = [["Semua", "", ""], ["7 hari", ago(6), D.today], ["30 hari", ago(29), D.today], ["Bulan ini", `${D.today.slice(0, 7)}-01`, D.today]];
  return html`<nav class="seg-nav" aria-label="Periode">${cuts.map(([label, from, to]) => html`<a href="${href(q, { from, to })}"${q.from === from && q.to === to && html` aria-current="true"`}>${label}</a>`)}</nav>`;
}
export const grain = (q: Query) => html`<nav class="seg-nav" aria-label="Lebar kolom">${(["hari", "minggu", "bulan"] as const).map(by => html`<a href="${href(q, { by })}"${q.by === by && html` aria-current="true"`}>Per ${by}</a>`)}</nav>`;

// ---------- pages ----------
/** The sum that closes: real people plus what no chart counts is everything that moved. The tick needs every wallet to match Stellar. */
export function closing(D: Desk, key: FlowKey, hit: readonly RealRow[], out: readonly MoneyRow[], q: Query): SafeHtml {
  const gaps = Object.keys(D.ends[key]).map(id => D.held[id].gap), miss = gaps.reduce<bigint>((total, gap) => total + abs(gap ?? 0n), 0n);
  const total = (rows: readonly MoneyRow[]) => !rows.length && D.partial[key] ? html`<span class="muted">${UNREAD}</span>` : exact(sum(rows));
  return html`<div class="sum"><dl><div><dt>Orang asli</dt><dd>${total(hit)}</dd></div>
      <div class="no"><dt>Tidak dihitung${out.length > 0 && html`<small>${outWords(out)}</small>`}</dt><dd>${total(out)}</dd></div>
      <div class="all"><dt>${key === "gas" ? "Semua gas fee" : "Semua fee"} <small>${FLOWS[key].unit}</small></dt><dd>${total([...hit, ...out])}</dd></div></dl>
    ${!isFiltered(q) && html`<p>${check(miss || (D.partial[key] ? null : 0n))}</p>`}</div>`;
}
/** The panel's mark on an account, as lib/server/accountSegments.ts stores it. */
export function markOf(user: AdminAuthUser): { by: string; at: string } | null {
  const mark = user.app_metadata?.salapi_segment as { by?: unknown; at?: unknown } | null | undefined;
  return typeof mark?.by === "string" && typeof mark.at === "string" && Number.isFinite(Date.parse(mark.at)) ? { by: mark.by, at: mark.at } : null;
}
/** Who counts as real is changed here, on the person, and holds for every chart and total. Accounts a rule decides cannot be changed. */
export function markForm(D: Desk, person: Person): SafeHtml {
  const user = D.accounts.users.find(item => item.id === person.userId);
  if (person.segment === "salapi") return html`<p class="lead">Ini wallet Salapi sendiri, jadi tidak dihitung sebagai orang.</p>`;
  if (!user) return html`<p class="lead">Wallet ini tidak punya akun Salapi sekarang, jadi tidak dihitung.</p>`;
  const unmarked = accountSegment({ ...user, app_metadata: { ...user.app_metadata, salapi_segment: null } });
  if (unmarked !== "real") return html`<p class="lead">${nameOf(person)} adalah ${SEGMENT[person.segment]} ${unmarked === "team" ? "dari setelan server" : "menurut data akunnya"}, jadi tidak dihitung dan tidak bisa diubah di sini.</p>`;
  const mark = markOf(user), by = mark && [...D.people.values()].find(item => item.userId === mark.by);
  return html`<details class="mark"><summary>Dihitung sebagai <b>${SEGMENT[person.segment]}</b>. <span>Ubah</span></summary><form method="post" action="/?section=users"><input type="hidden" name="userId" value="${user.id}">
      <fieldset><legend>${nameOf(person)} adalah</legend>${([["real", "Orang asli"], ["team", "Akun tim"], ["qa", "Akun tes"]] as const).map(([value, label]) => html`<label><input type="radio" name="as" value="${value}"${person.segment === value && html` checked`}> ${label}</label>`)}</fieldset>
      <button class="button" type="submit">Simpan</button><p>${mark && `Ditandai ${by ? nameOf(by) : `admin ${mark.by.slice(0, 8)}`} pada ${moment(mark.at)}. `}Akun tim dan akun tes keluar dari semua grafik dan total, riwayatnya tetap ada. Akun tes juga keluar dari angka pendaftar di halaman depan Salapi, akun tim tidak.</p></form></details>`;
}
export const stamp = (name: string, read: string, link: string) => html`<p class="stamp"><b>${name}</b> <span>${read} WIB, Stellar Testnet. <a href="${link}">Baca ulang</a></span></p>`;
/** Why every total on this page is a lower bound. */
export const unfinished = (D: Desk, flow: FlowKey, q: Query) => D.partial[flow] && html`<p class="notice" role="status"><b><span aria-hidden="true">!</span> Belum lengkap.</b> ${
  D.seen[flow] ? `Catatan tersimpan baru sampai ${short(D.seen[flow])}. Hari sesudahnya belum terbaca dari Stellar` : `Catatan ${FLOWS[flow].name.toLowerCase()} belum selesai dicocokkan dengan Stellar`}, jadi angka di halaman ini adalah batas bawah. <a href="${href(q, { page: q.page })}">Baca lagi</a></p>`;
/** No figure at all: a broken pipe, not a zero. */
export function broken(q: Query, { now, noTable }: MoneyData): SafeHtml {
  const name = q.key ? FLOWS[q.key].name : "Ringkasan";
  return html`<header class="top"><div class="say">${stamp(name, `Dicoba ${moment(now.toISOString()).slice(0, -4)}`, href(q, { page: q.page }))}<h1>${name} belum ${noTable ? "disiapkan" : "bisa dibaca"}.</h1></div></header>
    <section class="desk broken" role="alert"><svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 34C250 34 260 46 400 46L386 62 402 78C260 78 250 86 0 86Z"/><path d="M1000 34C750 34 740 46 600 46L612 62 596 78C740 78 750 86 1000 86Z"/></svg>
      <p><b>Alirannya putus di sini, bukan nol.</b> ${noTable ? html`Tabel fee_ledger belum ada di database ini, jadi belum ada angka yang bisa ditampilkan. Jalankan migrasi <code>20261225110000_fee_ledger.sql</code>, lalu halaman ini mengisi catatannya sendiri dari Stellar. Halaman lain di menu tetap bisa dibuka.` : "Catatan Salapi sedang tidak bisa dibaca, jadi tidak ada angka yang ditampilkan."} Uang di wallet tidak terpengaruh.</p><p><a class="button" href="${href(q, { page: q.page })}">Coba lagi</a>${q.key !== "gas" && html` <a href="${EXPLORER}/account/${FEE_WALLETS[0].address}" target="_blank" rel="noopener noreferrer">Lihat walletnya di Stellar ↗</a>`}${!q.key && html` <a href="/?section=users" id="users">Buka daftar pengguna →</a>`}</p></section>`;
}
/** What needs a top-up or a setting now. Refusals happen only while the sponsor is on: with it off, users pay their own fee. */
export function sponsorAlert({ mode, account, floorStroops, signupFloorStroops, capStroops }: SponsorLimits): string {
  const empty = account === "missing", low = !empty && account !== null && account.availableStroops <= floorStroops, signups = signupFloorStroops > floorStroops ? signupFloorStroops : floorStroops;
  const thin = empty ? "Wallet gas tidak ada di Stellar Testnet" : low ? `Isi wallet gas sudah di batas aman ${text(floorStroops)} XLM`
    : account && account.availableStroops < signups + 2n * account.baseReserveStroops + (capStroops ?? 0n) ? "Isi wallet gas menipis" : "";
  const state = mode === "off" ? "Sponsor gas fee sedang mati: pengguna membayar gas fee dari XLM mereka sendiri." : mode === "unavailable" ? "Sponsor gas fee menyala tetapi kuncinya tidak bisa dipakai: transaksi pengguna ditolak." : "";
  return `${state}${thin && `${state && " "}${thin}, ${mode !== "on" ? "isi dulu sebelum sponsor dinyalakan lagi." : empty || low ? "transaksi pengguna ditolak sampai diisi lagi." : `pendaftaran baru berhenti saat sisanya ${text(signups)} XLM. Isi lagi.`}`}`;
}
export const xlm = (units: bigint) => `${text(units)} XLM`;
export const limitsFold = ({ mode, capStroops, dailyLimit, floorStroops, signupFloorStroops, unlanded }: SponsorLimits) => html`<details class="all limits"><summary>Batas sponsor gas fee</summary><dl>${[
  ["Sponsor", { on: "Menyala", off: "Mati", unavailable: "Kuncinya tidak bisa dipakai" }[mode]],
  ["Paling banyak per transaksi", capStroops === null ? "Belum diketahui" : xlm(capStroops)], ["Per wallet dalam 24 jam", `${int(dailyLimit)} transaksi`],
  ["Berhenti membayar saat sisanya", xlm(floorStroops)], ["Pendaftaran baru berhenti saat sisanya", xlm(signupFloorStroops)],
  ["Tercatat tetapi tidak pernah sampai ke Stellar", unlanded === null ? "Belum diketahui" : `${int(unlanded)} transaksi, tanpa biaya`],
].map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl></details>`;

export function moneyPage(D: Desk, key: FlowKey, q: Query): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", known = D.rows[key], { ledger, limits, moves, asked } = D.data, alert = gas && limits ? sponsorAlert(limits) : "";
  const top = html`<div class="say">${stamp(F.name, `Dibaca ${moment(D.readAt).slice(0, -4)}`, href(q, { page: q.page }))}`, warn = alert && html`<p class="notice" role="status">${alert}</p>`;
  const after = html`${moves && !gas && renderFeeMoves(moves, address => ledger?.accounts.find(account => account.address === address)?.held ?? null, asked)}${gas && limits && limitsFold(limits)}`;
  if (!known.length) return html`<header class="top">${top}<h1>Belum pernah ada ${gas ? "gas fee yang dibayar Salapi" : "fee yang masuk"}.</h1>${warn}</div></header>
    <section class="desk">${flow(D, key, [], { ...q, ...CLEAR }, { budget: 0, top: 0 })}<p class="none">${gas ? "Biaya pertama muncul di sini begitu ada pengguna yang memakai Salapi." : "Fee pertama muncul di sini begitu ada tip, penarikan cause, atau penarikan USDC."} Salurannya sudah siap, alirannya belum ada.</p></section>${after}`;
  const set = whoSet(D, key, q.who), real = onlyReal(known), period = real.filter(inCut(q)), hit = period.filter(picker(q, set)), out = known.filter(isOut).filter(inCut(q)).filter(picker(q, set));
  const one = set?.size === 1 ? D.people.get([...set][0])! : null, groups = groupsOf(key, real), first = known[0].day, seen = D.seen[key], unread = (day: string) => seen !== null && day > seen;
  return html`<header class="top">${top}${sentence(D, key, hit, out, q, one)}
      ${!hit.length && out.length > 0 && !one && html`<p class="lead">Ada ${text(sum(out))} ${F.unit} dari yang tidak dihitung: ${outWords(out)}.</p>`}
      ${one && markForm(D, one)}
      ${one?.userId && html`<p class="lead"><a href="/?user=${encodeURIComponent(one.userId)}">Buka akun ${nameOf(one)} →</a></p>`}
      ${unfinished(D, key, q)}${warn}</div>
      ${closing(D, key, hit, out, q)}${filterForm(D, key, q)}</header>
    ${(!one || one.segment === "real") && html`<section class="desk" id="${key}-arus" aria-label="Aliran ${F.unit}">
      ${flow(D, key, period, q, { budget: gas ? 210 : 116, top: gas ? 7 : 8 })}
      ${!period.length && html`<p class="none">${D.partial[key] ? `Aliran dari orang asli ${UNREAD}` : "Tidak ada aliran dari orang asli"}${(q.from || q.to) && html`, ${when(q)}. <a href="${href(q, { from: "", to: "" })}">Tampilkan semua waktu</a>`}</p>`}
      <div class="bar strip-bar"><h2>${gas ? "Kapan dibayar" : "Kapan masuk"}</h2>${presets(D, q)}${grain(q)}</div>
      ${strip({ rows: real.filter(picker(q, set)), all: real, groups, q, by: q.by, today: D.today, first, say: u => `${text(u)} ${F.unit}`, tick: (u, full) => full ? split(u)[0] : text(u), link: cut => href(q, cut, `${key}-arus`), unread })}
      ${legend(groups, "Klik satu kolom untuk memotong waktu, klik kolom kedua untuk melebarkannya.")}
      <div class="folds">${everyone(key, period, q)}${numbers(real, key, q.by, first, D.today, unread)}</div>
      <p class="quiet">Gambar dan grafik hanya orang asli.</p>
    </section>
    ${contents(D, key)}
    ${!gas && html`<p class="quiet how">Salapi mengambil 2%, dibagi rata ke dua wallet. Pada tip sebelum 25 Des 2026 dan cause lama, separuhnya masuk ke Disaster Vault, jadi di sini yang dihitung hanya 1%.${!D.partial.fees && known.every(row => row.kind !== "withdrawal_fee") && " Biaya tarik 0,25 USDC belum pernah masuk."} Di luar tiga wallet ini ada satu fee lama, 0,003 XLM pada 1 Des 2026, di wallet arsip GCVW…MAA4.</p>`}`}
    ${history(D, key, q, set)}${after}`;
}

/** What the figure beside a wallet is made of, in a few words. */
export function heldNote(D: Desk, id: string, end: End): string {
  const { held, gap, other, moved } = D.held[id], fees = sum(D.rows.fees.filter(row => row.end === id));
  if (id === "sponsor") return "membayar gas fee pengguna";
  // Without the proof (a gap of 0), what no row was found for may still be there.
  if (end.owner) return `milik ${end.owner}${fees || gap === 0n ? `, ${text(fees)} di antaranya fee` : ""}`;
  if (gap !== 0n && held !== 0n && !other) return `asal isinya ${UNREAD}`;
  return !moved ? "baru, belum terisi" : held === 0n ? "sudah dikosongkan" : other === 0n ? "semua isinya fee" : other < 0n ? `${text(-other)} sudah dipindahkan` : `${text(other)} di antaranya bukan fee`;
}
/** The whole answer to `/`, `?section=fee-wallets` and `?section=gas-fee`: a 503 and no figure when the ledger or the accounts could not be read. */
export function renderMoneyPage(viewer: AdminViewer, data: MoneyData, params: URLSearchParams): { title: string; status: 200 | 503; body: SafeHtml } {
  const q = readQuery(params), D = data.ledger && data.accounts && deskOf(data, data.ledger, data.accounts);
  // Nothing stored and nothing readable now is not "never happened".
  const readable = D && (["fees", "gas"] as const).every(flow => D.rows[flow].length || !D.partial[flow] || q.key && q.key !== flow);
  // Moving a wallet's contents has its own table and reads the balance itself, so it stays on Fee masuk without the ledger.
  const main = !D || !readable ? html`${broken(q, data)}${q.key === "fees" && data.moves && renderFeeMoves(data.moves, () => null, data.asked)}` : q.key ? moneyPage(D, q.key, q) : overview(D, q);
  return { title: `${q.key ? FLOWS[q.key].name : "Ringkasan"} · Salapi Admin`, status: D && readable ? 200 : 503, body: renderShell(viewer, q.key ? FLOWS[q.key].section : "", html`<style>${new SafeHtml(STYLES)}</style>${main}`,
    // Drawn from the table alone: the script gets the same page read fresh.
    data.ledger?.stored ? `/?${new URLSearchParams([...params].filter(([name]) => name !== "fresh").concat([["fresh", "1"]]))}` : "") };
}

// ---------- look ----------
// On top of the panel's own styles (lib/admin-view.ts), and only on these pages: this stands inside their <main>.
/** A wallet's figures under its name, each with its own label, for a table whose columns do not fit. */
export const stackedTable = (table: string) => `${table},${table} tbody,${table} caption{display:block}${table} thead{display:none}${table} tr{display:flex;flex-wrap:wrap;gap:4px 16px;padding:14px 0;border-top:1px solid var(--line)}${table} td{min-width:min(110px,33% - 16px);border:0;padding:0;text-align:left}${table} .w0{flex:0 0 100%;max-width:none}${table} .is{margin-left:auto;text-align:right}${table} td[data-l]::before{content:attr(data-l);display:block;font-size:12px;color:var(--ink3)}`;
export const STYLES = `
main{--tip:#5b8cff;--gift:#2eb599;--cause:#b42c92;--donate:#e5667f;--user:#a462f0;--etc:#7f8fae}
h1,h2,p,ul,ol{margin:0;padding:0}ul,ol{list-style:none}h2{font-size:17px;font-weight:600}
.quiet{color:var(--ink3);font-size:13px;max-width:92ch}
.k-tip{--c:var(--tip)}.k-gift{--c:var(--gift)}.k-cause{--c:var(--cause)}.k-donate{--c:var(--donate)}.k-user{--c:var(--user)}.k-etc{--c:var(--etc)}
.amt{white-space:nowrap;font-variant-numeric:tabular-nums}.amt i{font-style:normal;color:var(--ink3)}.amt small{font-size:.8em;color:var(--ink2);font-weight:500}
main{padding:26px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:minmax(0,1fr);gap:34px;align-content:start;min-width:0;max-width:1240px}
.top{display:grid;grid-template-columns:minmax(0,1fr) 350px;gap:18px 48px;align-items:end}.say{display:grid;gap:12px;align-self:start}.top>.sift{grid-column:1/-1}.held{align-self:start}.stamp{color:var(--ink3);font-size:13px}.stamp b{color:var(--ink);font-weight:600;margin-right:6px}
h1{font-size:clamp(25px,3.1vw,38px);line-height:1.22;font-weight:600;letter-spacing:-.03em;max-width:27ch;text-wrap:balance}
h1 .amt{font-variant-numeric:normal}h1 .amt small{font-size:.62em;color:var(--ink);font-weight:600}
mark{color:inherit;background:linear-gradient(var(--tip),var(--tip)) 0 100%/100% 5px no-repeat;padding-bottom:3px;white-space:nowrap}mark.x{background-image:linear-gradient(var(--donate),var(--donate))}mark.dim{background-image:linear-gradient(var(--etc),var(--etc))}
.tok{color:var(--ink);text-decoration:underline;text-decoration-thickness:2px;text-decoration-color:var(--ink3);text-underline-offset:5px;overflow-wrap:anywhere}.tok span{display:inline-block;margin-left:.18em;font-size:.72em;color:var(--ink2)}.tok:hover{text-decoration-line:line-through}
/* Usernames and cause titles are typed by people: one long word breaks instead of pushing the page wide. */
.w,.did,.dw,.rest,.mark,.lead,.moves strong{overflow-wrap:anywhere}
.lead{color:var(--ink2)}
/* The sum that closes, ruled like a cash book: single line above the total, double line below it. */
.sum dl{margin:0;font-variant-numeric:tabular-nums}.sum dl>div{display:flex;justify-content:space-between;gap:16px;padding:7px 0;align-items:baseline}.sum dt small{display:block;color:var(--ink3);font-size:12px;line-height:1.4}.sum .all dt small{display:inline}.sum dd{margin:0;font-size:16px;font-weight:600}
.sum .no dt,.sum .no dd{color:var(--ink3);font-weight:400}.sum .all{border-top:1px solid rgba(169,182,204,.6);border-bottom:3px double rgba(169,182,204,.6);font-weight:600}.sum p,.held p{text-align:right;margin-top:7px}
.mark summary{cursor:pointer;width:max-content;max-width:100%;color:var(--ink2)}.mark summary b{color:var(--ink);font-weight:600}.mark summary span{color:var(--blue);text-decoration:underline;margin-left:4px}.mark form{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-top:10px;padding:14px 16px;border-radius:14px;background:var(--panel)}.mark fieldset{display:flex;flex-wrap:wrap;gap:4px 18px;border:0;padding:0;margin:0}.mark legend{padding:0;color:var(--ink3);font-size:12px}.mark label{display:flex;align-items:center;gap:7px;min-height:32px}.mark input{accent-color:var(--action);width:17px;height:17px;margin:0}.mark p{flex-basis:100%;color:var(--ink3);font-size:13px}
.notice{padding:12px 14px;border-radius:12px;border-color:transparent;background:rgba(245,180,84,.1);color:#f8d49a;max-width:92ch}.notice b{color:var(--amber)}.notice a{color:inherit;font-weight:600}
.sift summary{cursor:pointer;color:var(--ink2);width:max-content;padding:6px 0}.sift summary span{color:var(--ink)}
.sift form{display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin-top:6px}.sift label{display:grid;gap:4px;font-size:12px;color:var(--ink3);min-width:0}.sift .grow{flex:0 1 260px}
.sift input,.sift select{width:100%;min-width:0;height:38px;background:var(--panel);border:1px solid rgba(150,172,214,.28);color:var(--ink);border-radius:10px;padding:0 11px;font:inherit;font-size:14px;color-scheme:dark}.sift input::placeholder{color:var(--ink3)}.sift .button{height:38px}.reset{line-height:38px}
@supports selector(details::details-content){@media(min-width:861px){.sift summary{display:none}.sift::details-content{display:block;content-visibility:visible}}}
.desk{background:var(--panel);border-radius:18px;padding:20px 22px;display:grid;gap:14px;min-width:0;scroll-margin-top:12px}
.bar{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap}.bar h2{margin-right:auto}.more{text-decoration:none;font-weight:500}.more:hover{text-decoration:underline}
.bar.second{margin-top:12px;padding-top:20px;border-top:1px solid var(--line)}.strip-bar{margin-top:14px;padding-top:18px;border-top:1px solid var(--line)}
/* The flow: five columns that share one height, so a ribbon drawn by the server lines up at any width. */
.flow{--p:216px;--k:196px;--w:190px}.tight{display:none}.fhead,.fbody{display:grid;grid-template-columns:var(--p) minmax(0,1fr) var(--k) minmax(0,1fr) var(--w)}
.fhead{color:var(--ink3);font-size:13px;margin-bottom:12px}.fhead b{position:relative;align-self:center;height:1.5px;margin:0 12px;background:rgba(169,182,204,.45)}.fhead b::after{content:"";position:absolute;right:0;top:-3px;width:7px;height:7px;border:solid var(--ink2);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}.gas .fhead b::after{right:auto;left:0;transform:rotate(-135deg)}.fhead span:last-child{padding-left:34px}
.fbody{position:relative;height:var(--h)}.col,.gap{position:relative;height:var(--h);min-width:0}
.lay{position:absolute;inset:0;width:100%;height:100%;overflow:visible;-webkit-mask:var(--fade),linear-gradient(90deg,#000 42%,rgba(0,0,0,.7) 50%,#000 58%) 100% 0/300% 100%;mask:var(--fade),linear-gradient(90deg,#000 42%,rgba(0,0,0,.7) 50%,#000 58%) 100% 0/300% 100%;-webkit-mask-composite:source-in;mask-composite:intersect;animation:tide 1.5s ease-in-out 2 both}
/* Pale where the money starts, full where it arrives. */
.fees{--a:.42;--b:.48;--c1:.54;--d:.6;--e:.7}.gas{--a:.64;--b:.62;--c1:.58;--d:.52;--e:.44}
.l1{--fade:linear-gradient(90deg,rgb(0 0 0/var(--a)),rgb(0 0 0/var(--b)))}.l2{--fade:linear-gradient(90deg,rgb(0 0 0/var(--b)),rgb(0 0 0/var(--c1)))}.l3{--fade:linear-gradient(90deg,rgb(0 0 0/var(--c1)),rgb(0 0 0/var(--d)))}.l4{--fade:linear-gradient(90deg,rgb(0 0 0/var(--d)),rgb(0 0 0/var(--e)))}
.fees .l2{animation-delay:.3s}.fees .l3{animation-delay:.6s}.fees .l4{animation-delay:.9s}
.gas .lay{animation-direction:reverse}.gas .l3{animation-delay:.3s}.gas .l2{animation-delay:.6s}.gas .l1{animation-delay:.9s}
@keyframes tide{from{-webkit-mask-position:0 0,100% 0;mask-position:0 0,100% 0}to{-webkit-mask-position:0 0,0 0;mask-position:0 0,0 0}}
.lay path,.lay rect,.bowl rect{fill:var(--c);stroke:var(--c);stroke-width:1px;vector-effect:non-scaling-stroke}.lay path{pointer-events:visiblePainted}.lay a:hover path{fill:color-mix(in srgb,var(--c) 70%,#fff);stroke:color-mix(in srgb,var(--c) 70%,#fff)}
.hair{opacity:.55}.gap .lay{width:calc(100% + .6px)}.lay .off{opacity:.16}
.nd{position:absolute;left:0;right:0;display:flex;align-items:flex-start;gap:8px;justify-content:space-between;color:var(--ink);text-decoration:none;font-size:14px;line-height:20px;border-radius:6px;padding:0 6px 0 2px;z-index:1}
.nd>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}.nd.in{padding:7px 10px 0;border-radius:3px}.nd.in .amt{font-weight:600}.nd.in .amt i{color:inherit;font-weight:400}.nd.in em{color:inherit}
.nd em,.seg{font-style:normal;font-weight:500;font-size:11px;color:var(--ink2);margin-left:5px}.nd .amt{font-size:13px}
a.nd:hover>span:first-child,a.nd:hover b{text-decoration:underline;text-underline-offset:3px}.nd[aria-current]{box-shadow:inset 0 0 0 1.5px var(--ink2);background:rgba(238,243,251,.06)}
.nd.dim{color:var(--ink3)}.nd.dim .amt{color:var(--ink3)}.nd.dry{color:var(--ink3)}.nd.dry small{font-size:12px;white-space:nowrap}
.c-kind .nd.dry::after{content:"";position:absolute;left:0;right:0;bottom:0;height:7px;border-block:1px solid rgba(150,172,214,.22)}
.end{padding:0;justify-content:flex-start;gap:8px;align-items:center}.bowl{flex:none;overflow:visible}.bowl rect{opacity:.72}.bowl rect.off{opacity:.16}.arc{fill:none;stroke:var(--ink);stroke-width:5;stroke-linecap:round}.dry .arc,.dim .arc{stroke:#4d5f83}
.el{display:grid;line-height:1.35;font-size:13px;white-space:normal!important;overflow:visible!important;font-weight:400!important}.el b{font-size:15px;font-weight:600}.el em{margin:0}.el>span{color:var(--ink2)}.el>span .amt{color:var(--ink)}.el small{color:var(--ink3);font-size:12px}.dry .el b{color:var(--ink2)}.dry .el>span{color:var(--ink3)}
.strip{position:relative;padding:18px 0 0 38px}.strip ol{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr))}
.ticks{position:absolute;left:0;right:0;top:18px;height:var(--plot)}.ticks span{position:absolute;left:0;right:0;border-bottom:1px solid var(--line);font-size:11px;line-height:1;color:var(--ink3);padding-bottom:3px;font-variant-numeric:tabular-nums}
.strip li>*{display:block;position:relative;color:inherit;text-decoration:none;text-align:center}.strip li a:focus-visible{outline-offset:-2px}
.plot{position:relative;display:flex;flex-direction:column-reverse;align-items:center;gap:2px;height:var(--plot);border-bottom:1px solid rgba(150,172,214,.34)}
.plot i,.plot s{display:block;width:min(24px,64%);background:var(--c)}.plot i:last-of-type{border-radius:4px 4px 0 0}.plot s{position:absolute;bottom:0;background:rgba(150,172,214,.13);border-radius:4px 4px 0 0}.plot em{position:absolute;font-style:normal;font-size:12px;font-weight:600;padding-bottom:3px}
.strip b{display:block;padding:5px 0 2px;font-size:12px;font-weight:400;color:var(--ink2);font-variant-numeric:tabular-nums;line-height:1.25;white-space:nowrap}.strip b small{display:block;font-size:11px;color:var(--ink3)}
.nil .plot::after{content:"";width:4px;height:4px;border-radius:50%;background:rgba(150,172,214,.4);margin-bottom:3px}.before{opacity:.5}.before .plot{border-bottom-color:transparent}
.dark .plot{background:repeating-linear-gradient(135deg,rgba(245,180,84,.3) 0 1.5px,transparent 1.5px 7px)}.dark b{color:var(--amber)}
.out .plot i{opacity:.28}.out b{color:var(--ink3)}.strip li a:hover .plot{background-color:rgba(122,162,255,.12)}
.cut{position:absolute;top:8px;height:calc(var(--plot) + 11px);left:calc(38px + (100% - 38px)/var(--n)*var(--a));width:calc((100% - 38px)/var(--n)*var(--w));border:solid var(--ink);border-width:2px 0;pointer-events:none}
.cut::before,.cut::after{content:"";position:absolute;top:-2px;bottom:-2px;width:9px;border:5px solid var(--ink);border-width:2px 0 2px 5px;border-radius:9px 0 0 9px;left:-5px}.cut::after{left:auto;right:-5px;border-width:2px 5px 2px 0;border-radius:0 9px 9px 0}
.strip [data-tip]:is(:hover,:focus-visible)::before{content:attr(data-tip);position:absolute;z-index:3;bottom:calc(100% - 14px);left:50%;transform:translateX(-50%);width:max-content;max-width:210px;padding:7px 10px;border-radius:9px;background:#e9effb;color:#0a1224;font-size:12px;line-height:1.4;text-align:left;pointer-events:none}
.strip li:nth-child(-n+4) [data-tip]::before{left:0!important;transform:none!important}.strip li:nth-last-child(-n+4) [data-tip]::before{left:auto!important;right:0;transform:none!important}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--ink2)}.legend i,.w>i,.recent li>i{display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--c);margin-right:7px;flex:none}
.seg-nav{display:flex;gap:2px;background:var(--bg);border-radius:10px;padding:3px}.seg-nav a{padding:4px 10px;border-radius:8px;color:var(--ink2);text-decoration:none;font-size:13px;white-space:nowrap}.seg-nav a:hover{color:var(--ink)}.seg-nav a[aria-current]{background:var(--panel2);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
th{font:500 12px/1.5 'Geist',system-ui,sans-serif;letter-spacing:0;text-transform:none;white-space:normal;padding:8px 10px;border-bottom:0}td{padding:10px;border-bottom:0}tbody tr:hover td{background:none}.n{text-align:right;font-variant-numeric:tabular-nums}
th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}
.folds{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}.all summary{cursor:pointer;color:var(--ink2);font-size:13px;width:max-content;max-width:100%;padding:3px 0}.all summary:hover{color:var(--ink)}.all{scroll-margin-top:12px;overflow-x:auto}.rank{margin-top:6px;font-size:13px}.rank td{padding-block:6px;border-top:1px solid var(--line)}
.recon caption{text-align:left;font-size:17px;font-weight:600;letter-spacing:-.02em;margin-bottom:6px}.recon td{border-top:1px solid var(--line);padding-block:14px}.w0{max-width:360px}.w0 small{display:block;color:var(--ink3);font-size:13px;margin-top:3px}
.is .amt{font-size:17px;font-weight:600}.is>:not(.amt){display:block;margin-top:3px;font-size:13px}.ok{color:var(--green);font-size:13px}.miss{color:var(--amber);font-size:13px}
.how{margin-top:-18px}
.ledger{scroll-margin-top:12px;min-width:0}
.hist{margin-top:10px}.hist .hday th{padding:20px 0 6px;border-bottom:1px solid rgba(150,172,214,.3);font-size:13px;color:var(--ink3)}.hday th span:first-child{color:var(--ink);font-size:15px;font-weight:600;margin-right:10px;text-transform:capitalize}
.hist td{border-bottom:1px solid var(--line)}.hist th.t{width:52px}.hist th.p{width:206px}.hist th.g{width:138px}.hist th.f{width:176px}.hist th.b{width:112px}
.hist .out td,.hist .out .who,.hist .out cite,.hist .out .w b,.hist .out .amt,.hist .out .amt small{color:var(--ink3);font-weight:400}.hist .out .w>i{opacity:.45}
.days{margin-top:10px;border-top:1px solid var(--line)}.d{border-bottom:1px solid var(--line)}.d summary{display:grid;grid-template-columns:118px minmax(0,1fr) auto 14px;gap:0 14px;align-items:baseline;padding:11px 0;cursor:pointer;list-style:none}.d summary::-webkit-details-marker{display:none}.d summary::after{content:"";width:8px;height:8px;border:solid var(--ink3);border-width:0 1.5px 1.5px 0;transform:rotate(45deg) translate(-3px,-3px);justify-self:end}.d[open] summary::after{transform:rotate(-135deg)}.d summary:hover .dw b{text-decoration:underline;text-underline-offset:3px}
.dd b{font-size:19px;font-weight:600;letter-spacing:-.02em}.dd small{color:var(--ink3);font-size:12px;margin-left:6px;text-transform:capitalize}.dw b{font-weight:600}.dw small{display:block;color:var(--ink3);font-size:13px}.da{font-weight:600;font-size:15px}
.d .hist{margin:0 0 4px}.d .hist thead th{padding-top:2px}.d .hist tbody tr:last-child td{border-bottom:0}.rest{padding:6px 0 14px;color:var(--ink3);font-size:13px}.rest a{font-weight:600;margin-right:6px}.g{white-space:nowrap}.t{color:var(--ink3);font-variant-numeric:tabular-nums;width:54px}.p{width:190px}.who{color:var(--ink);font-weight:600;text-decoration:none;overflow-wrap:anywhere}.who:hover{text-decoration:underline}
.w{color:var(--ink2)}.w>i{margin-right:9px}.w>span{display:inline}.w cite,.did cite{font-style:normal;color:var(--ink)}.w b{color:var(--ink);font-weight:500}.f .amt{font-weight:600}.f>small{display:block;color:var(--ink3);font-size:12px;max-width:190px;margin-left:auto}.b{text-align:right;width:112px}.b,.b a{white-space:nowrap}
.proof{font-size:12px;font-family:var(--mono);color:var(--ink2);text-decoration:none}.proof:hover{color:var(--blue);text-decoration:underline}
.seg{border:1px solid rgba(150,172,214,.35);border-radius:5px;padding:0 5px;margin-left:3px}
.pager{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:14px;color:var(--ink3);font-size:13px}.pager a{font-weight:600}
.none{padding:18px 0;color:var(--ink2);max-width:80ch}
.now{margin:6px 0 0}.recent{margin:8px 0 0;columns:2;column-gap:44px}.recent li{break-inside:avoid}.now li,.recent li{display:flex;gap:12px;padding:8px 0;border-top:1px solid var(--line);align-items:center}.now li>span:nth-child(2),.recent li>span:nth-child(2){flex:1;min-width:0}
.now svg{flex:none;overflow:visible}.now .arc{stroke-width:3.5}.now rect{fill:var(--c);opacity:.8}.alien .arc{stroke:#5d6f94}.now small,.recent small{display:block;color:var(--ink3);font-size:12px}.now .amt{font-size:16px;font-weight:600}.now .amt small{display:inline;font-size:12px;color:var(--ink2)}.now b{font-weight:600}
.recent li{align-items:flex-start;gap:0;padding:9px 0}.recent li>i{margin-top:6px}.recent .n{padding-left:14px;font-weight:600;white-space:nowrap}.recent .amt small{display:inline;color:var(--ink2);font-weight:500}.did{color:var(--ink2)}
.chan{position:relative;height:104px}.chan svg{position:absolute;inset:0;width:100%;height:100%}.chan path{fill:var(--c);opacity:.42}.chan ol{position:relative;display:grid;grid-template-columns:repeat(var(--steps),1fr);height:100%;align-items:center}.chan li{padding-left:14px;display:grid;line-height:1.25}.chan b{font-size:24px;font-weight:600;letter-spacing:-.02em}.chan span{font-size:13px;color:#d3def2}
.broken{gap:18px}.broken svg{width:100%;height:110px}.broken path{fill:var(--etc);opacity:.35}.broken p{max-width:76ch}.broken p:last-child{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
${stackedTable(".many")}
@media (max-width:1100px){.flow{--p:170px;--k:140px;--w:150px}}
/* A line of the history and a wallet are stacked where the columns leave no room for the words. */
@media (max-width:1180px){.hist,.hist tbody{display:block}.hist thead{display:none}
.hist tr{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:1px 10px;padding:11px 0;border-bottom:1px solid var(--line)}.hist td{padding:0;border:0;width:auto;text-align:left}.hist .hday{display:block;padding:0;border:0}.hist .hday th{display:block;padding:18px 0 6px}
.hist .p{order:1;grid-column:1/3}.hist .f{order:2;text-align:right}.hist .w{order:3;grid-column:1/-1}.hist .g{order:4;font-size:12px;color:var(--ink3)}.hist .g .amt{white-space:normal;overflow-wrap:anywhere}.hist .b{order:5;text-align:right}.hist .t{order:4;font-size:12px}.f>small{max-width:240px}
${stackedTable(".recon")}}
@media (min-width:1001px) and (max-width:1180px){.moves .filters{grid-template-columns:1fr 1fr}.moves .field.grow{grid-column:1/-1}}
@media (max-width:860px){main{padding:20px 16px 32px;gap:28px}.top{grid-template-columns:minmax(0,1fr)}.sum{max-width:420px}.recent{columns:1}}
@media (max-width:640px){h1{max-width:none}.sum,.held{max-width:none}.d summary{grid-template-columns:minmax(0,1fr) auto 14px;gap:2px 10px}.dd{grid-row:1}.da{grid-row:1}.d summary::after{grid-row:1;grid-column:3}.dw{grid-column:1/-1;grid-row:2}.rest span{display:block;margin-top:4px}.stamp span{display:block}
.sift form{display:grid;grid-template-columns:1fr 1fr}.sift .grow{grid-column:1/-1}.sift input,.sift select{font-size:16px;height:42px}
.desk{margin-inline:-16px;border-radius:0;padding:18px 12px}.flow{--p:min(120px,31vw);--k:min(122px,32vw);--w:min(82px,22vw)}.roomy{display:none}.tight{display:inline}.fhead b{margin:0 5px}.fhead{font-size:12px}.fhead span:last-child{padding-left:0}.nd{font-size:12px;gap:4px;padding-inline:0 2px}.nd .amt{font-size:12px}.nd.in{padding:4px 4px 0}.fees .c-kind .nd.in{flex-direction:column;justify-content:flex-start;gap:0;line-height:17px}
.nd.dry small{display:none}.c-who em{display:none}
.end{gap:1px}.bowl{width:20px}.el{font-size:12px}.el b{font-size:13px}.el small{display:none}.el em{font-size:11px;line-height:1.2}
.strip{padding-left:28px}.cut{left:calc(28px + (100% - 28px)/var(--n)*var(--a));width:calc((100% - 28px)/var(--n)*var(--w))}.strip b{font-size:10px}.strip b small{font-size:9px}.strip .sparse b{visibility:hidden}.plot em{font-size:11px}
.strip-bar h2{width:100%}.seg-nav a{padding:6px 9px}.rank th,.rank td{padding-inline:4px}.rank tr>:last-child:nth-child(5){display:none}
.f>small{max-width:150px}.hist .g{font-size:11px}.recon .is{flex:0 0 100%;margin:0;text-align:left}.how{margin-top:-14px}.chan{height:92px}.chan li{padding-left:8px}.chan b{font-size:19px}.chan span{font-size:11px;line-height:1.2}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
@media (forced-colors:active){.lay path,.lay rect,.plot i{forced-color-adjust:none}}
.moves{display:grid;gap:14px;scroll-margin-top:12px}.moves h3{margin:0;font-size:15px;font-weight:600}.moves .panel{border-color:transparent;padding:16px 18px}.moves .panel-title{margin-bottom:8px;align-items:baseline}.moves .note{margin:0;font-size:13px}.moves .filters{margin:0}.moves .muted{font-size:13px;max-width:92ch}.moves .users td{border-top:1px solid var(--line)}.moves .empty{padding:14px 0;border:0;text-align:left}
.limits dl{margin:8px 0 0;max-width:520px;font-size:13px}.limits dl>div{display:flex;justify-content:space-between;gap:16px;padding:7px 0;border-top:1px solid var(--line)}.limits dt{color:var(--ink2)}.limits dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
`;
