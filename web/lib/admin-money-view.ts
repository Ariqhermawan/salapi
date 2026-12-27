// The admin panel's money pages (admin.salapi.app): Fee masuk (?section=fee-wallets) and Gas fee (?section=gas-fee). Ringkasan is
// lib/admin-overview.ts. Pure: the stored ledger, the accounts and the query in, HTML out; it works without a script. The ledger
// is read in lib/server/feeLedger.ts, who is behind a wallet in lib/server/accountSegments.ts. Every amount is a BigInt of base units.
import { renderFeeMoves, FEE_WALLETS } from "./admin-fee-wallets.ts";
import { runwayDays, type SponsorLimits } from "./admin-gas-fee.ts";
import { html, SafeHtml } from "./admin-html.ts";
import { type Bar, bars, choices, copy, daySteps, explorer, foldCard, PERIODS, periodDays, type Tile, tiles } from "./admin-kit.ts";
import type { Person, Segment } from "./admin-money.ts";
import { brief, type By, CLEAR, CLOCK, count, DAY, type Desk, deskOf, type End, EXPLORER, FEE_ENDS, type FlowKey, FLOWS, GAS_NAMED, href, inCut, int, isFiltered, long, moment, money, type MoneyData, type MoneyRow, month, nameOf, noValue, onBar, onlyCounted, PAGE, people, picker, type Query, readQuery, type CountedRow, rounded, SEGMENT, SEGMENT_HEAD, short, span, sum, tally, text, UNREAD, whoSet, whoValue } from "./admin-money-desk.ts";
import { buckets, flow, type Group, groupsOf } from "./admin-money-flow.ts";
import { overview } from "./admin-overview.ts";
import { accountSegment, type AdminAuthUser, isCounted, MARK_MEANS } from "./admin-users.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

export { onlyCounted, type MoneyData, type MoneyRow, type CountedRow } from "./admin-money-desk.ts";
export { flow } from "./admin-money-flow.ts";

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
    case "donate": return html`Donasi ke ${cause}${row.tip && html`, ditambah tip ${text(row.tip)} USDC`}`;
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
export const isOut = (row: MoneyRow) => !isCounted(row.segment);
/** "79 transaksi (69 orang asli, 10 akun tim)": how many, and who is behind them, always in this order: the page reads itself again and its words stay put. */
export function byWhom(rows: readonly MoneyRow[]): string {
  const order = Object.keys(SEGMENT), parts = tally(rows, row => row.segment).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  return !parts.length ? "0 transaksi" : parts.length === 1 ? `${int(parts[0][1].hashes.size)} transaksi ${SEGMENT[parts[0][0]]}` : `${int(count(rows))} transaksi (${parts.map(([segment, { hashes }]) => `${int(hashes.size)} ${SEGMENT[segment]}`).join(", ")})`;
}
/** Every transaction the filters let through is here, a hundred a page, in a list that scrolls (its id is what it shows, so
 *  another page or filter starts at its top). Whoever counts is in full ink; the
 *  others are dimmed, labelled and never added to that sum. */
export function history(D: Desk, key: FlowKey, q: Query, set: ReadonlySet<string> | null): SafeHtml {
  const F = FLOWS[key], id = `${key}-riwayat`, rows = D.rows[key].filter(inCut(q)).filter(picker(q, set)), all = lines(rows), pages = Math.max(1, Math.ceil(all.length / PAGE)), page = Math.min(q.page, pages);
  const shown = Map.groupBy(all.slice((page - 1) * PAGE, page * PAGE), line => line.day), ofDay = Map.groupBy(rows, row => row.day), counted = onlyCounted(rows), out = rows.filter(isOut);
  const row = (line: Line) => html`<tr id="t-${line.hash}"${isOut(line) && html` class="out"`}><td class="t">${CLOCK.format(line.at)}</td><td class="p">${personLink(line, q, key)}</td><td class="w"><i class="k-${F.kinds[line.kind].hue}" title="${F.kinds[line.kind].label}"></i><span>${did(line)}</span></td>
          <td class="n g">${line.value ? money(line.value, "USDC") : html`<span class="muted">${noValue(line.kind, key === "fees")}</span>`}</td>
          <td class="n f">${money(line.u, F.unit)}${key === "fees" && html`<small>${line.parts.every(item => item.u === line.parts[0].u) ? `ke ${line.parts.map(item => FEE_ENDS[item.end].label).join(" dan ")}${line.parts.length > 1 ? ", sama besar" : ""}` : `ke ${line.parts.map(item => `${FEE_ENDS[item.end].label} ${text(item.u)}`).join(" + ")}`}${line.vault && ", sama besar ke Disaster Vault"}</small>`}</td><td class="b">${proof(line.hash)}</td></tr>`;
  const total = (mine: readonly CountedRow[], rest: readonly MoneyRow[]) => html`${mine.length > 0 && `${int(count(mine))} transaksi, ${text(sum(mine))} ${F.unit}`}${rest.length > 0 && `${mine.length ? ". " : ""}Tidak dihitung: ${byWhom(rest)}, ${text(sum(rest))} ${F.unit}`}`;
  return html`<section class="card ledger" id="${id}" aria-labelledby="${id}-h">
    <div class="bar"><h2 id="${id}-h">Riwayat</h2>${periods("Periode riwayat", D, q, id)}</div>
    ${!all.length ? html`<p class="none">${D.partial[key] ? `Transaksi yang cocok ${UNREAD}` : "Tidak ada transaksi yang cocok"}. <a href="${href(q, CLEAR)}">Hapus semua saringan</a></p>`
      : html`<p class="total"><b>${counted.length || !D.partial[key] ? html`${byWhom(counted)}, ${money(sum(counted), F.unit)}` : `Yang dihitung ${UNREAD}`}</b>${out.length > 0 && html` <span>Redup, tidak dihitung: ${byWhom(out)}, ${money(sum(out), F.unit)}</span>`}</p>
        <div class="scroll log" id="${id}-${[page, q.from, q.to, q.src, q.wallet, encodeURIComponent(q.who)].join("_")}" style="--heads:${new Set(all.slice((page - 1) * PAGE).slice(0, 5).map(line => line.day)).size}" tabindex="0" role="region" aria-label="Riwayat ${F.name}"><table class="hist"><thead><tr><th class="t">Jam</th><th class="p">Siapa</th><th>Melakukan apa</th><th class="n g">Nilainya</th><th class="n f">${key === "gas" ? "Dibayar Salapi" : "Fee untuk Salapi"}</th><th class="n b">Bukti</th></tr></thead>
        ${[...shown].map(([day, list]) => html`<tbody id="h-${day}"><tr class="hday"><th colspan="6" scope="rowgroup"><a href="${href(q, { from: day, to: day }, id)}">${long(day)}</a><span>${total(onlyCounted(ofDay.get(day)!), ofDay.get(day)!.filter(isOut))}</span></th></tr>${list.map(row)}</tbody>`)}</table></div>
        ${pages > 1 && html`<nav class="pager" aria-label="Halaman riwayat"><span>${int((page - 1) * PAGE + 1)} sampai ${int(Math.min(page * PAGE, all.length))} dari ${int(all.length)} transaksi</span><span>${page > 1 && html`<a href="${href(q, { page: page - 1 }, id)}">← Lebih baru</a>`}${page < pages && html`<a href="${href(q, { page: page + 1 }, id)}">Lebih lama →</a>`}</span></nav>`}`}
  </section>`;
}

// ---------- where it sits now ----------
export const wallet = (end: End) => html`<b>${end.label}</b>${end.address && html` ${explorer("account", end.address)} ${copy(end.address, `alamat wallet ${end.label}`)}`}`;
export const ok = html`<span class="ok"><span aria-hidden="true">✓</span> cocok dengan Stellar</span>`;
export const abs = (units: bigint) => units < 0n ? -units : units;
/** What was read against the live balance, to the last unit. 0 is the proof that nothing is missing. */
export const check = (gap: bigint | null) => gap === 0n ? ok : html`<span class="miss"><span aria-hidden="true">!</span> ${gap === null ? "belum bisa dicocokkan" : `${text(abs(gap))} belum terbaca`}</span>`;
/** In the place of `check` on a page drawn from the table alone, so nothing moves when the fresh one comes in. */
export const checking = html`<span class="wait" data-failed="belum bisa dicocokkan">sedang dicocokkan dengan Stellar</span>`;
/** Drawn from the table alone, with the fresh page on its way: what is missing until then is said by the stamp and the figures. */
const underway = (D: Desk) => Boolean(D.data.ledger?.stored && D.data.ledger.caughtUp);
/** `said` for now, in the room of what the fresh page will most likely say there (`later`, unseen). `failed`: when there will be none. */
export const inRoomOf = (later: SafeHtml | string, said: string, failed = said) => html`<span class="room"><span data-failed="${failed}">${said}</span><span aria-hidden="true">${later}</span></span>`;
export const heldMoney = (held: bigint | null, unit: string) => held === null ? html`<span class="muted">${UNREAD}</span>` : money(held, unit);
/** What the network holds back for each entry the sponsor opens (a wallet is two, a USDC line one), for when Stellar was not asked. */
const RESERVE = 5_000_000n;
type Runway = { free: bigint; exact: boolean; perDay: bigint; days: bigint | null };
/** What the gas wallet may still spend before the sponsor stops, and how many days that lasts at the last seven days' pace:
 *  everyone's, because every kind of account spends it, deposits of new wallets included. `exact`: its balance was read from
 *  Stellar. Until then both are worked out from the ledger, so a stored page says what the fresh one behind it will say.
 *  Null when a figure behind it is not known. `guess`: all the same, for the room it will take. */
export function runway(D: Desk, guess = false): Runway | null {
  const { held } = D.held.sponsor, { limits } = D.data, account = limits?.account, rows = D.rows.gas;
  if (!limits || held === null || account === "missing" || D.partial.gas && !guess) return null;
  const reserve = account?.baseReserveStroops ?? RESERVE, deposits = (list: typeof rows) => list.reduce((n, row) => n + (row.kind === "open_account" ? 2n : row.kind === "trustline" ? 1n : 0n), 0n) * reserve;
  const week = rows.filter(row => row.at >= D.now.getTime() - 7 * DAY), used = sum(week) + deposits(week);
  // Two reserves are the wallet's own.
  const free = (account?.availableStroops ?? held - deposits(rows) - 2n * reserve) - limits.floorStroops;
  return { free, exact: Boolean(account), perDay: used / 7n, days: runwayDays(free, used) };
}
/** `say` of the runway, or "" when it is not known. While the days since are still being read: that, in the room of the answer. */
export function sayRunway(D: Desk, say: (left: Runway) => SafeHtml | string): SafeHtml | string {
  const left = runway(D), guess = left || !underway(D) ? null : runway(D, true);
  return left ? say(left) : !guess ? "" : inRoomOf(say({ ...guess, exact: true }), "Sedang dihitung.", "Berapa hari cukupnya belum bisa dihitung.");
}
export const forDays = (days: bigint) => days > 365n ? "lebih dari setahun" : `sekitar ${int(days)} hari`;
/** What each wallet's contents are made of, the rows no chart counts too: both together are what it holds. */
export function contents(D: Desk, key: FlowKey): SafeHtml {
  const rows = D.rows[key], cell = (label: string, u: bigint, gap: bigint | null) => html`<td class="n" data-l="${label}">${u ? money(u) : html`<span class="muted">${gap === 0n ? 0 : UNREAD}</span>`}</td>`;
  // Drawn from the table alone, Stellar was not asked: no tick yet, and its room is kept.
  const live = (gap: bigint | null) => D.data.ledger?.stored ? checking : check(gap);
  if (key === "gas") {
    const { sponsor } = D.held, by = new Map(tally(rows, row => row.segment)), account = D.data.limits?.account;
    const segments = (Object.keys(SEGMENT_HEAD) as Segment[]).filter(segment => segment === "real" || by.has(segment)), locked = account && account !== "missing" ? BigInt(account.sponsoring) * account.baseReserveStroops : 0n;
    return html`<table class="recon${segments.length > 4 && " many"}"><thead><tr><th>Wallet</th><th class="n">Diisi</th>${segments.map(segment => html`<th class="n">${SEGMENT_HEAD[segment]}</th>`)}<th class="n">Isi sekarang</th></tr></thead>
      <tbody><tr><td class="w0">${wallet(D.ends.gas.sponsor)}<small>${D.ends.gas.sponsor.about}${locked > 0n && ` ${text(locked)} XLM di antaranya terkunci sebagai deposit wallet pengguna.`}</small></td>
        ${cell("Diisi", sponsor.other, sponsor.gap)}${segments.map(segment => cell(SEGMENT_HEAD[segment], -(by.get(segment)?.u ?? 0n), sponsor.gap))}<td class="n is" data-l="Isi sekarang">${heldMoney(sponsor.held, "XLM")}${live(sponsor.gap)}</td></tr></tbody></table>`;
  }
  return html`<table class="recon"><thead><tr><th>Wallet</th><th class="n">Fee masuk</th><th class="n">Fee tidak dihitung</th><th class="n">Uang lain</th><th class="n">Isi sekarang</th></tr></thead>
    <tbody>${Object.entries(FEE_ENDS).map(([id, end]) => { const { held, gap, other } = D.held[id], mine = rows.filter(row => row.end === id);
      return html`<tr><td class="w0">${wallet(end)}<small>${end.about}</small></td>${cell("Fee masuk", sum(onlyCounted(mine)), gap)}${cell("Fee tidak dihitung", sum(mine.filter(isOut)), gap)}${cell("Uang lain", other, gap)}
        <td class="n is" data-l="Isi sekarang">${heldMoney(held, "USDC")}${live(gap)}${D.data.moves && !end.owner && held !== 0n && html`<a href="#pindah">Pindahkan ↓</a>`}</td></tr>`; })}</tbody></table>`;
}
/** Everyone, or every act, behind the drawing's "lain" line, the biggest first. A link to the table opens the fold around it. */
export function ranking(key: FlowKey, rows: readonly CountedRow[], q: Query, by: "orang" | "jenis"): SafeHtml {
  const F = FLOWS[key], total = sum(rows), list = tally(rows, row => by === "orang" ? row.pid : row.kind), first = new Map(rows.map(row => [row.pid, row]));
  return html`<details class="all" id="${key}-${by}"><summary>Semua ${int(list.length)} ${by}, dari yang paling ${by === "jenis" ? "besar" : key === "gas" ? "banyak dibayari" : "banyak membayar"}</summary>
    <table class="rank" id="${key}-${by}-semua"><thead><tr><th>${by === "orang" ? "Siapa" : F.heads[1]}</th><th class="n">${F.unit}</th><th class="n">Bagian</th><th class="n">Transaksi</th><th class="n">Terakhir</th></tr></thead><tbody>${list.map(([id, item]) => html`<tr><td>${by === "orang" ? personLink(first.get(id)!, q, key) : html`<a class="who" href="${href(q, { src: id })}">${F.kinds[id].label}</a>`}</td><td class="n">${money(item.u)}</td><td class="n">${total ? `${(Number(item.u * 1000n / total) / 10).toLocaleString("id-ID")}%` : ""}</td><td class="n">${int(item.hashes.size)}</td><td class="n">${short(item.last)}</td></tr>`)}</tbody></table></details>`;
}

// ---------- the days ----------
/** Bars of the period: its days, weeks or months. One chosen day stays among the others, in full colour. */
export function days(D: Desk, key: FlowKey, rows: readonly CountedRow[], q: Query): SafeHtml {
  const F = FLOWS[key], groups = groupsOf(key, rows), first = D.rows[key][0].day, seen = D.seen[key], by = q.by, small = (day: string, i: number) => by === "bulan" ? month(day).split(" ")[0] : by === "minggu" || list.length <= 12 || !i || day.endsWith("-01") ? short(day) : String(Number(day.slice(8)));
  // The last day that was read may have been read only in part: nothing found on it is not a zero either.
  const unread = (day: string, u: bigint) => seen !== null && (day > seen || !u && day === seen);
  let list = buckets(by, first, D.today);
  if (q.to && q.to < list[0].a) list = buckets(by, first, q.to);
  const isCut = ({ a, b }: (typeof list)[number]) => a === q.from && b === q.to;
  let chosen = list.find(isCut);
  const start = !chosen && q.from > first ? q.from : first;
  // A week or a month at the edge of the period counts the period's days only, so the bars add up to the figure above them.
  if (!chosen && (q.from || q.to)) list = buckets(by, start, q.to && q.to < D.today ? q.to : D.today).map(({ a, b }) => ({ a: a < q.from ? q.from : a, b }));
  // Such a part of a week, clicked on its own, is that bar chosen.
  chosen ??= list.find(isCut);
  // The bars are the newest ones when there are more: said, or they read as all of it.
  const newest = list.length > 0 && list[0].a > start && `, ${int(list.length)} ${by} terakhir saja`;
  const bar = (bucket: (typeof list)[number], i: number): Bar => {
    const { a, b } = bucket, mine = rows.filter(row => row.day >= a && row.day <= b), value = sum(mine), name = by === "bulan" ? month(a) : span(a, b), dark = !value && unread(b, value), on = bucket === chosen;
    const parts = groups.map(([hue, label, has]) => ({ hue, label, value: sum(mine.filter(has)) })).filter(item => item.value > 0n);
    return { label: small(a, i), name, value, show: dark ? "?" : onBar(value), parts, on, href: href(q, on ? { from: "", to: "" } : { from: a, to: b }),
      tip: `${name}: ${dark ? "belum terbaca, bukan nol" : !value ? "tidak ada" : `${text(value)} ${F.unit}${parts.length > 1 ? ` (${parts.map(item => `${item.label} ${text(item.value)}`).join(", ")})` : ""}`}` };
  };
  const used = groups.filter(([, , has]) => rows.some(has)), wide = [["hari", "Per hari"], ["minggu", "Per minggu"], ["bulan", "Per bulan"]] as const;
  const hint = chosen ? list.length > 1 ? `Klik ${by} lain untuk pindah, klik yang sama untuk melepas.` : "Klik batangnya untuk melepas." : `Klik satu batang untuk melihat ${by} itu saja.`;
  return html`<section class="card desk" aria-labelledby="${key}-hari-h"><div class="bar"><h2 id="${key}-hari-h">${F.name} per ${by} <small>${F.unit}${newest}</small></h2>${choices("Lebar batang", wide.map(([id, label]) => ({ label, href: href(q, { by: id }), on: by === id })))}</div>
    ${bars({ id: `${key}-hari`, label: `${F.name} per ${by}`, list: list.map(bar), tall: 160 })}
    <ul class="legend">${used.length > 1 && used.map(([hue, name]) => html`<li><i class="k-${hue}"></i>${name}</li>`)}${seen && list.some(({ b }) => b > seen) ? html`<li class="miss">${inRoomOf(hint, `Sesudah ${short(seen)} belum terbaca, bukan nol.`)}</li>` : html`<li class="muted">${hint}</li>`}</ul>
    ${numbers(rows, key, by, list, groups, unread)}</section>`;
}
function numbers(rows: readonly CountedRow[], key: FlowKey, by: By, list: ReturnType<typeof buckets>, groups: readonly Group<MoneyRow>[], unread: (day: string, u: bigint) => boolean): SafeHtml {
  return html`<details class="all" id="${key}-angka"><summary>Angkanya per ${by}</summary><table class="rank"><thead><tr><th>${by === "hari" ? "Hari" : by === "minggu" ? "Minggu" : "Bulan"}</th>${groups.map(([, name]) => html`<th class="n">${name}</th>`)}<th class="n">Jumlah ${FLOWS[key].unit}</th></tr></thead>
    <tbody>${list.toReversed().map(({ a, b }) => { const mine = rows.filter(row => row.day >= a && row.day <= b), show = (list: readonly CountedRow[]) => html`<td class="n">${unread(b, sum(mine)) ? html`<span class="muted">belum terbaca</span>` : money(sum(list))}</td>`;
      return html`<tr><td>${by === "bulan" ? month(a) : span(a, b)}</td>${groups.map(([, , has]) => show(mine.filter(has)))}${show(mine)}</tr>`; })}</tbody></table></details>`;
}

// ---------- the filters ----------
export const when = (q: Query) => q.from && q.to ? span(q.from, q.to) : q.from ? `sejak ${short(q.from)}` : q.to ? `sampai ${short(q.to)}` : "sejak awal";
const isPeriod = (D: Desk, q: Query) => PERIODS.some(([id]) => { const { from, to } = periodDays(id, D.today); return q.from === from && q.to === to; });
/** The panel's period buttons on this page's own `from` and `to`. */
export const periods = (label: string, D: Desk, q: Query, anchor = "") => choices(label, PERIODS.map(([id, name]) => { const cut = periodDays(id, D.today); return { label: name, href: href(q, cut, anchor), on: q.from === cut.from && q.to === cut.to }; }));
/** One row on a computer, folded on a phone. Its fields apply by themselves (form.filters); what is on is under it, to take off. */
export function filters(D: Desk, key: FlowKey, q: Query, one: Person | null): SafeHtml {
  const F = FLOWS[key], names = [...new Set(D.rows[key].flatMap(row => row.person.username ?? []))].sort(), pick = (name: string, label: string, now: string, list: readonly (readonly [string, string])[]) => html`<label class="field"><span>${label}</span><select name="${name}"><option value="">Semua</option>${list.map(([value, text]) => html`<option value="${value}"${now === value && html` selected`}>${text}</option>`)}</select></label>`;
  const on = ([[q.who && (one ? nameOf(one) : `“${q.who}”`), { who: "" }], [q.src && F.kinds[q.src].label, { src: "" }], [q.wallet && `Wallet ${FEE_ENDS[q.wallet].label}`, { wallet: "" }], [!isPeriod(D, q) && when(q), { from: "", to: "" }]] as [string | false, Partial<Query>][]).filter(([label]) => label);
  return html`<div class="sifts"><details class="sift" id="${key}-saring"><summary>Saring</summary><form class="filters${key === "fees" && " wide"}" method="get" action="/"><input type="hidden" name="section" value="${F.section}">${q.by !== "hari" && html`<input type="hidden" name="by" value="${q.by}">`}
    <label class="field grow"><span>Siapa</span><input name="who" list="${key}-names" value="${q.who}" placeholder="@username atau alamat wallet" autocapitalize="off" spellcheck="false" maxlength="60"></label><datalist id="${key}-names">${names.map(name => html`<option value="${name}">`)}</datalist>
    ${pick("src", key === "gas" ? "Saat apa" : "Lewat apa", q.src, Object.entries(F.kinds).map(([kind, { label }]) => [kind, label]))}${key === "fees" && pick("wallet", "Wallet", q.wallet, Object.entries(FEE_ENDS).map(([id, { label }]) => [id, label]))}
    <label class="field"><span>Dari tanggal</span><input type="date" name="from" value="${q.from}" max="${D.today}"></label><label class="field"><span>Sampai</span><input type="date" name="to" value="${q.to}" max="${D.today}"></label>
    <div class="filter-actions"><button class="button" type="submit">Terapkan</button></div></form></details>
    ${on.length > 0 && html`<p class="active-filters">${on.map(([label, patch]) => html`<a class="chip" href="${href(q, patch)}" aria-label="Lepas saringan ${label}">${label} <span aria-hidden="true">×</span></a>`)}${on.length > 1 && html`<a class="chip off" href="${href(q, CLEAR)}">Hapus semua</a>`}</p>`}</div>`;
}

// ---------- the figures ----------
/** Rounded in a sentence, exact under the pointer. */
export const nearly = (units: bigint, unit: string) => html`<span class="amt" title="${text(units)} ${unit}">${rounded(units)}</span>`;
/** What of these fees went into a team member's own wallet: income, but not in Salapi's hands. */
export function lent(rows: readonly CountedRow[]): SafeHtml | string {
  const theirs = Object.entries(FEE_ENDS).flatMap(([id, { owner, label }]) => { const units = owner ? sum(rows.filter(row => row.end === id)) : 0n; return units ? [html` Termasuk ${nearly(units, "USDC")} USDC di wallet ${label} milik ${owner}.`] : []; });
  return theirs.length ? html`${theirs}` : "";
}
/** A figure of whoever counts. Nothing found while the ledger is not complete is not a zero, and what was found is the least it can be.
 *  With the fresh page on its way both keep the room of its words: `note` is what a page that found something says. */
export const figure = (D: Desk, key: FlowKey, rows: readonly unknown[], item: Omit<Tile, "text">, units: bigint): Tile => D.partial[key] && !rows.length ? { ...item, text: "?", note: underway(D) ? inRoomOf(item.note ?? "", "Belum terbaca.", "Belum terbaca, bukan nol.") : "Belum terbaca, bukan nol." }
  : { ...item, text: item.unit ? rounded(units) : int(units), title: item.unit && `${text(units)} ${item.unit}`, note: html`${D.partial[key] && (underway(D) ? html`<span data-failed="Sedikitnya. "></span>` : "Sedikitnya. ")}${item.note}` };
/** What the page opens with. Gas fee: the XLM Salapi has left, and in which wallet. Fee masuk: what came in, from what, and what its wallets hold. */
export function figures(D: Desk, key: FlowKey, hit: readonly CountedRow[], all: readonly CountedRow[], q: Query): SafeHtml {
  const F = FLOWS[key], n = `${int(count(hit))} transaksi, ${when(q)}.`, contents = (held: bigint | null, unit: string) => held === null ? { text: "?" } : { text: rounded(held), title: `${text(held)} ${unit}` };
  if (key === "gas") {
    const { limits } = D.data, account = limits?.account && limits.account !== "missing" ? limits.account : null, held = D.held.sponsor.held ?? account?.nativeStroops ?? null, today = all.filter(row => row.day === D.today), yesterday = periodDays("kemarin", D.today).to, before = sum(all.filter(row => row.day === yesterday)), some = hit.length ? hit : all;
    return html`<div class="figs gas-figs">${tiles("Angka utama", [
      { key: "gas-sisa", label: "Sisa XLM untuk gas fee", unit: "XLM", tone: "blue", ...contents(held, "XLM"), note: html`${held === null && html`<span class="ln">Isi wallet ${UNREAD}, bukan nol.</span>`}<span class="ln">${sayRunway(D, left => `${left.days === null ? "Tidak terpakai dalam 7 hari terakhir." : `Cukup untuk ${forDays(left.days)} dengan pemakaian semua akun, termasuk tes, 7 hari terakhir.`}${left.free > 0n ? ` ${left.exact ? "" : "Kira-kira "}${rounded(left.free)} XLM lagi sampai sponsor berhenti.` : ""}`)}</span><span class="ln at">${wallet(D.ends.gas.sponsor)}</span>` },
      figure(D, key, hit, { key: "gas-bayar", label: "Gas fee dibayar", unit: "XLM", note: n }, sum(hit)),
      figure(D, key, today, { key: "gas-hari-ini", label: "Hari ini", unit: "XLM", note: `Kemarin ${!before && D.seen.gas && yesterday >= D.seen.gas ? UNREAD : `${rounded(before)} XLM`}.` }, sum(today)),
      figure(D, key, hit, { key: "gas-orang", label: "Orang yang dibantu", note: hit.length || D.partial.gas ? `Rata-rata ${rounded(sum(some) / BigInt(people(some) || 1))} XLM per orang.` : "" }, BigInt(people(hit)))])}</div>`;
  }
  const of = (...kinds: string[]) => sum(hit.filter(row => kinds.includes(row.kind))), ends = Object.entries(FEE_ENDS), own = ends.filter(([, end]) => !end.owner).map(([id]) => D.held[id].held), out = of("withdrawal_fee");
  return html`<div class="figs fee-figs">${tiles("Angka utama", [
    figure(D, key, hit, { key: "fees-total", label: "Total masuk", unit: F.unit, tone: "green", note: html`${n.slice(0, -1)}, dari ${int(people(hit))} orang.${out > 0n && ` Termasuk biaya tarik ${text(out)}.`}${lent(hit)}` }, sum(hit)),
    figure(D, key, hit, { key: "fees-donasi", label: "Dari donasi", unit: F.unit, note: "Masuk saat penggalang mencairkan dana." }, of("cause_withdrawal", "cause_refund")),
    figure(D, key, hit, { key: "fees-tip", label: "Dari tip", unit: F.unit, note: html`Tip langsung ${nearly(of("tip"), F.unit)}, tip saat donasi ${nearly(of("gift_tip"), F.unit)}.` }, of("tip", "gift_tip")),
    { key: "fees-isi", label: "Isi wallet Salapi sekarang", unit: F.unit, tone: "blue", ...contents(own.some(held => held === null) ? null : own.reduce<bigint>((total, held) => total + held!, 0n), F.unit),
      note: html`${ends.map(([id, end]) => html`<span class="ln at${end.owner && " alien"}"><span>${wallet(end)}${end.owner && html`<small>Milik ${end.owner}, tidak ikut dijumlah.</small>`}</span>${heldMoney(D.held[id].held, F.unit)}</span>`)}` }])}</div>`;
}

// ---------- pages ----------
/** The panel's mark on an account, as lib/server/accountSegments.ts stores it. */
export function markOf(user: AdminAuthUser): { by: string; at: string } | null {
  const mark = user.app_metadata?.salapi_segment as { by?: unknown; at?: unknown } | null | undefined;
  return typeof mark?.by === "string" && typeof mark.at === "string" && Number.isFinite(Date.parse(mark.at)) ? { by: mark.by, at: mark.at } : null;
}
/** What an account is, and with that whether it counts, is changed here, on the person, and holds for every chart and total. Accounts a rule decides cannot be changed. */
export function markForm(D: Desk, person: Person): SafeHtml {
  const user = D.accounts.users.find(item => item.id === person.userId);
  if (person.segment === "salapi") return html`<p class="lead">Ini wallet Salapi sendiri, jadi tidak dihitung sebagai orang.</p>`;
  if (!user) return html`<p class="lead">Wallet ini tidak punya akun Salapi sekarang, jadi tidak dihitung.</p>`;
  const unmarked = accountSegment({ ...user, app_metadata: { ...user.app_metadata, salapi_segment: null } });
  if (unmarked !== "real") return html`<p class="lead">${nameOf(person)} adalah ${SEGMENT[person.segment]} ${unmarked === "team" ? "dari setelan server" : "menurut data akunnya"}, jadi ${isCounted(unmarked) ? "ikut dihitung," : "tidak dihitung,"} dan tidak bisa diubah di sini.</p>`;
  const mark = markOf(user), by = mark && [...D.people.values()].find(item => item.userId === mark.by);
  return html`<details class="mark" id="mark-${user.id}"><summary>Dihitung sebagai <b>${SEGMENT[person.segment]}</b>. <span>Ubah</span></summary><form method="post" action="/?section=users"><input type="hidden" name="userId" value="${user.id}">
      <fieldset><legend>${nameOf(person)} adalah</legend>${([["real", "Orang asli"], ["team", "Akun tim"], ["qa", "Akun tes"]] as const).map(([value, label]) => html`<label><input type="radio" name="as" value="${value}"${person.segment === value && html` checked`}> ${label}</label>`)}</fieldset>
      <button class="button" type="submit">Simpan</button><p>${mark && `Ditandai ${by ? nameOf(by) : `admin ${mark.by.slice(0, 8)}`} pada ${moment(mark.at)}. `}${MARK_MEANS}</p></form></details>`;
}
/** The same page, with what is new copied from Stellar first. */
export const fresh = (link: string) => `${link}${link.includes("?") ? "&" : "?"}fresh=1`;
const stampLine = (read: SafeHtml | string, link: string, rate = "", holes = false) => html`<p class="stamp"${holes && html` data-partial`}>${read}. Stellar Testnet.${rate} <a href="${fresh(link)}">Baca ulang</a></p>`;
/** Read now, but not all of it answered: the script keeps a whole page over this one (scripts/admin-panel/client.ts). */
const holes = ({ data: { ledger, moves } }: Desk) => !ledger!.stored && (!ledger!.caughtUp || ledger!.accounts.some(({ held, gap }) => held === null || gap === null) || moves?.moves === "unavailable");
/** When the figures were read. Stored ones are being read again behind the page; when that fails the script writes data-failed. `missed`:
 *  something only this page asks for did not answer. */
export const stamp = (D: Desk, link: string, { rate = "", missed = false } = {}) => stampLine(D.data.ledger?.stored ? html`<span data-failed="Angka tersimpan, ${D.data.ledger.accounts.some(({ gap }) => gap === null) ? "belum lengkap" : `lengkap sampai ${moment(D.readAt)}`}">Angka tersimpan, disegarkan</span>` : `Dibaca ${moment(D.readAt)}`, link, rate, missed || holes(D));
/** What a page opens without and its script brings a moment later (app/admin/route.ts). */
const coming = (what: string) => html`<p class="card none" data-failed="${what} belum bisa dibaca. Klik Baca ulang.">${what} sedang dibaca…</p>`;
/** Why every total on this page is a lower bound. Not while the fresh page is on its way: the stamp says that, and the figures do. */
export const unfinished = (D: Desk, flow: FlowKey, q: Query) => D.partial[flow] && !underway(D) && html`<p class="notice" role="status"><b><span aria-hidden="true">!</span> Belum lengkap.</b> ${
  D.seen[flow] ? `Catatan tersimpan baru sampai ${short(D.seen[flow])}. Hari sesudahnya belum terbaca dari Stellar` : `Catatan ${FLOWS[flow].name.toLowerCase()} belum selesai dicocokkan dengan Stellar`}, jadi angka di halaman ini adalah batas bawah. <a href="${fresh(href(q, { page: q.page }))}">Baca lagi</a></p>`;
/** No figure at all: a broken pipe, not a zero. */
export function broken(q: Query, { now, noTable }: MoneyData): SafeHtml {
  const name = q.key ? FLOWS[q.key].name : "Ringkasan";
  return html`<header class="top"><div><h1>${name} belum ${noTable ? "disiapkan" : "bisa dibaca"}.</h1>${stampLine(`Dicoba ${moment(now.toISOString())}`, href(q, { page: q.page }))}</div></header>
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
export const limitsList = ({ mode, capStroops, dailyLimit, floorStroops, signupFloorStroops, unlanded }: SponsorLimits) => html`<dl class="limits">${[
  ["Sponsor", { on: "Menyala", off: "Mati", unavailable: "Kuncinya tidak bisa dipakai" }[mode]],
  ["Paling banyak per transaksi", capStroops === null ? "Belum diketahui" : xlm(capStroops)], ["Per wallet dalam 24 jam", `${int(dailyLimit)} transaksi`],
  ["Berhenti membayar saat sisanya", xlm(floorStroops)], ["Pendaftaran baru berhenti saat sisanya", xlm(signupFloorStroops)],
  ["Tercatat tetapi tidak pernah sampai ke Stellar", unlanded === null ? "Belum diketahui" : `${int(unlanded)} transaksi, tanpa biaya`],
].map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>`;

/** Fee masuk or Gas fee: the figures, the days, the drawing, the history, and what the wallets hold. */
export function moneyPage(D: Desk, key: FlowKey, q: Query, folded?: ReadonlySet<string>): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", known = D.rows[key], { ledger, limits, moves, asked } = D.data, alert = gas && limits ? sponsorAlert(limits) : "", here = href(q, { page: q.page });
  const set = whoSet(D, key, q.who), all = onlyCounted(known).filter(picker(q, set)), period = onlyCounted(known).filter(inCut(q)), hit = period.filter(picker(q, set)), out = known.filter(isOut).filter(inCut(q)).filter(picker(q, set));
  const one = set?.size === 1 ? D.people.get([...set][0])! : null, gaps = Object.keys(D.ends[key]).map(id => D.held[id].gap), miss = gaps.reduce<bigint>((total, gap) => total + abs(gap ?? 0n), 0n);
  const after = !gas && !moves ? ledger?.stored && coming("Pemindahan uang") : moves && !gas && renderFeeMoves(moves, address => ledger?.accounts.find(account => account.address === address)?.held ?? null, asked);
  const top = html`<header class="top"><div><h1>${F.name}</h1>${stamp(D, here, { missed: gas && !ledger!.stored && !limits?.account })}</div>${known.length > 0 && html`<div class="whens">${periods("Periode", D, q)}${q.from && q.from === q.to && daySteps(q.from, known[0].day, D.today, day => href(q, { from: day, to: day }), short)}</div>`}</header>
    ${unfinished(D, key, q)}${alert && html`<p class="notice" role="status">${alert}</p>`}${figures(D, key, hit, all, q)}`;
  if (!known.length) return html`${top}<p class="card none">Belum pernah ada ${gas ? "gas fee yang dibayar Salapi. Biaya pertama muncul di sini begitu ada pengguna yang memakai Salapi." : "fee yang masuk. Fee pertama muncul di sini begitu ada tip, penarikan cause, atau penarikan USDC."}</p>${gas && limits && foldCard(folded, { id: "gas-batas", title: "Batas sponsor gas fee" }, limitsList(limits))}${after}`;
  return html`${top}
    <p class="quiet whole">Angka dan gambar menghitung orang asli dan akun tim, termasuk admin.${out.length > 0 && ` Tidak ikut: ${byWhom(out)}, ${text(sum(out))} ${F.unit}.`} ${!isFiltered(q) && html`<span>Isi wallet ${ledger?.stored ? checking : check(miss || (D.partial[key] ? null : 0n))}</span>`}</p>
    ${filters(D, key, q, one)}
    ${one && html`<div class="card person">${markForm(D, one)}${one.userId && html`<p><a href="/?user=${encodeURIComponent(one.userId)}">Buka akun ${nameOf(one)} →</a></p>`}</div>`}
    ${(!one || isCounted(one.segment)) && html`${days(D, key, all, q)}
    <section class="card desk" id="${key}-arus" aria-labelledby="${key}-arus-h"><div class="bar"><h2 id="${key}-arus-h">${gas ? "Ke mana gas fee pergi" : "Dari mana fee datang"}</h2></div>
      ${period.length ? html`<p class="quiet">${gas ? "Baca dari kanan: wallet gas membayar, saat orang melakukan apa, lalu untuk siapa." : "Baca dari kiri: siapa yang membayar, lewat apa, lalu masuk ke wallet mana."} Makin tebal, makin besar. Klik untuk menyaring.</p>
        ${flow(D, key, period, q, gas ? { budget: 150, fold: GAS_NAMED } : { budget: 116 })}<div class="folds">${ranking(key, period, q, "orang")}${ranking(key, period, q, "jenis")}</div>`
        : html`<p class="none">${D.partial[key] ? `Aliran ${UNREAD}` : "Tidak ada aliran yang dihitung"}${(q.from || q.to) && html`, ${when(q)}. <a href="${href(q, { from: "", to: "" })}">Tampilkan semua waktu</a>`}</p>`}</section>`}
    ${history(D, key, q, set)}
    ${(!one || isCounted(one.segment)) && foldCard(folded, { id: `${key}-isi`, title: gas ? "Rincian wallet gas" : "Rincian isi wallet" }, html`${contents(D, key)}${gas ? limits ? html`<h3>Batas sponsor</h3>${limitsList(limits)}` : ""
      : html`<p class="quiet">Salapi mengambil 2%, dibagi rata ke dua wallet. Pada tip sebelum 25 Des 2026 dan cause lama, separuhnya masuk ke Disaster Vault, jadi di sini yang dihitung hanya 1%.${!D.partial.fees && known.every(row => row.kind !== "withdrawal_fee") && " Biaya tarik 0,25 USDC belum pernah masuk."} Di luar tiga wallet ini ada satu fee lama, 0,003 XLM pada 1 Des 2026, di wallet arsip GCVW…MAA4.</p>`}`)}${after}`;
}
/** The whole answer to `/`, `?section=fee-wallets` and `?section=gas-fee`: a 503 and no figure when the ledger or the accounts could not be read. */
export function renderMoneyPage(viewer: AdminViewer, data: MoneyData, params: URLSearchParams): { title: string; status: 200 | 503; body: SafeHtml } {
  const q = readQuery(params), D = data.ledger && data.accounts && deskOf(data, data.ledger, data.accounts);
  // Nothing stored and nothing readable now is not "never happened".
  const readable = D && (["fees", "gas"] as const).every(flow => D.rows[flow].length || !D.partial[flow] || q.key && q.key !== flow);
  // Moving a wallet's contents has its own table and reads the balance itself, so it stays on Fee masuk without the ledger.
  const main = !D || !readable ? html`${broken(q, data)}${q.key === "fees" && data.moves && renderFeeMoves(data.moves, () => null, data.asked)}` : q.key ? moneyPage(D, q.key, q, viewer.folded) : overview(D, q, params);
  return { title: `${q.key ? FLOWS[q.key].name : "Ringkasan"} · Salapi Admin`, status: D && readable ? 200 : 503, body: renderShell(viewer, q.key ? FLOWS[q.key].section : "", html`<style>${new SafeHtml(STYLES)}</style>${main}`,
    // Drawn from the table alone: the script gets the same page read fresh.
    data.ledger?.stored ? `/?${new URLSearchParams([...params].filter(([name]) => name !== "fresh").concat([["fresh", "1"]]))}` : "") };
}

// ---------- look ----------
// On top of the panel's own styles (lib/admin-view.ts, lib/admin-kit.ts), and only on the money pages: this stands inside their <main>.
/** A wallet's figures under its name, each with its own label, for a table whose columns do not fit. */
export const stackedTable = (table: string) => `${table},${table} tbody{display:block}${table} thead{display:none}${table} tr{display:flex;flex-wrap:wrap;gap:4px 16px;padding:14px 0;border-top:1px solid var(--line)}${table} td{min-width:min(110px,33% - 16px);border:0;padding:0;text-align:left}${table} .w0{flex:0 0 100%;max-width:none}${table} .is{margin-left:auto;text-align:right}${table} td[data-l]::before{content:attr(data-l);display:block;font-size:12px;color:var(--ink3)}`;
/** A name under the pointer, or with the keyboard on it, leaves only its own streams in full colour. */
const FOLLOW = [["w", ".g1 .rb"], ["k", ".rb"], ["e", ".g2 .rb"]].flatMap(([side, streams]) => Array.from({ length: 7 }, (_, i) => `.flow:has([data-n=${side}${i}]:is(:hover,:focus-visible)) ${streams}:not([data-f~=${side}${i}]) path`)).join();
export const STYLES = `
h1,h2,h3,p,ul,ol{margin:0;padding:0}ul,ol{list-style:none}h2{font-size:17px;font-weight:600}h3{font-size:15px;font-weight:600}h2 small{margin-left:8px;color:var(--ink3);font-size:13px;font-weight:400;letter-spacing:0}
.amt{white-space:nowrap;font-variant-numeric:tabular-nums}.amt i{font-style:normal;color:var(--ink3)}.amt small{font-size:.8em;color:var(--ink2);font-weight:500}
main{padding:26px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:minmax(0,1fr);gap:22px;align-content:start;min-width:0;max-width:1240px;overflow-x:clip}
.top{display:flex;flex-wrap:wrap;gap:14px 24px;align-items:end;justify-content:space-between}h1{font-size:26px;line-height:1.2;font-weight:600;letter-spacing:-.03em}.stamp{margin-top:4px;color:var(--ink3);font-size:13px}
/* Usernames and cause titles are typed by people: one long word breaks instead of pushing the page wide. */
.w,.did,.mark,.lead,.moves strong,.chip,.nm{overflow-wrap:anywhere}
.lead{color:var(--ink2)}.whole{max-width:none}.notice{padding:12px 14px;border-radius:12px;border-color:transparent;background:rgba(245,180,84,.1);color:#f8d49a;max-width:92ch}.notice b{color:var(--amber)}.notice a{color:inherit;font-weight:600}
/* What the page is about stands first and biggest. */
.gas-figs .tiles{grid-template-columns:minmax(0,1.9fr) repeat(3,minmax(0,1fr))}.fee-figs .tiles{grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.9fr)}
.gas-figs .tile:first-child .fig{font-size:clamp(38px,4.4vw,56px);line-height:1;letter-spacing:-.04em}.gas-figs .tile:first-child .fig small{font-size:.36em}
.ln{display:block}.room{display:grid}.room>*{grid-area:1/1}.room>:last-child{visibility:hidden}.at{margin-top:8px;color:var(--ink2)}.at b{display:inline-block;margin-right:4px;color:var(--ink);font-weight:600}.fee-figs .at{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0;padding:6px 0;border-top:1px solid var(--line)}.fee-figs .at b{min-width:48px}.fee-figs .at small{display:block;color:var(--ink3);font-size:12px}.at .amt{color:var(--ink);font-weight:600}.at .amt small{display:inline;color:var(--ink2)}.alien b,.alien .amt{color:var(--ink2)}.tile p button{pointer-events:auto}
.sifts{display:grid;gap:10px;min-width:0}.sift summary{cursor:pointer;color:var(--ink2);width:max-content;padding:8px 0}.sift .filters{margin:0}.sift :is(input,select){height:40px}.sifts .active-filters{margin:0}.chip.off{background:none;color:var(--ink2)}
@supports selector(details::details-content){@media(min-width:861px){.sift summary{display:none}.sift::details-content{display:block;content-visibility:visible}}}
.person{display:flex;flex-wrap:wrap;gap:10px 24px;justify-content:space-between;align-items:baseline}
.mark summary{cursor:pointer;width:max-content;max-width:100%;color:var(--ink2)}.mark form{border:0;padding:12px 0 0;margin:0;background:none}
/* A long label under a narrow bar does not widen it. */
.bar1{grid-template-columns:minmax(0,1fr)}.bar1 .under{display:flex;justify-content:center}
.desk{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}.bar{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap}.bar h2{margin-right:auto}.more{text-decoration:none;font-weight:500}.more:hover{text-decoration:underline}
/* The flow: five columns that share one height, so a ribbon drawn by the server lines up at any width. */
.flow{--p:216px;--k:186px;--w:150px}.fhead,.fbody{display:grid;grid-template-columns:var(--p) minmax(0,1fr) var(--k) minmax(0,1fr) var(--w)}
.fhead{color:var(--ink3);font-size:13px;margin-bottom:12px}.fhead b{position:relative;align-self:center;height:1.5px;margin:0 12px;background:rgba(169,182,204,.45)}.fhead b::after{content:"";position:absolute;right:0;top:-3px;width:7px;height:7px;border:solid var(--ink2);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}.gas .fhead b::after{right:auto;left:0;transform:rotate(-135deg)}.fhead span:last-child{padding-left:34px}
.fbody{position:relative;height:var(--h)}.col,.gap{position:relative;height:var(--h);min-width:0}.lay{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;-webkit-mask:var(--fade);mask:var(--fade)}
/* Pale where the money starts, full where it arrives. */
.fees{--a:.42;--b:.48;--c1:.54;--d:.6;--e:.7}.gas{--a:.64;--b:.62;--c1:.58;--d:.52;--e:.44}
.l1{--fade:linear-gradient(90deg,rgb(0 0 0/var(--a)),rgb(0 0 0/var(--b)))}.l2{--fade:linear-gradient(90deg,rgb(0 0 0/var(--b)),rgb(0 0 0/var(--c1)))}.l3{--fade:linear-gradient(90deg,rgb(0 0 0/var(--c1)),rgb(0 0 0/var(--d)))}.l4{--fade:linear-gradient(90deg,rgb(0 0 0/var(--d)),rgb(0 0 0/var(--e)))}
.lay path,.lay rect,.bowl rect{fill:var(--c)}.hair path{stroke:var(--c);stroke-width:1px;vector-effect:non-scaling-stroke}.lay .off,.off .lay{opacity:.16}
/* The streams run in once, the way the money goes. */
.gap{animation:run .7s var(--ease) backwards}.fees .g2,.gas .g1{animation-delay:.35s}.gas .gap{animation-name:run-back}
@keyframes run{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}@keyframes run-back{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0)}}
/* Only the stream itself takes the pointer, not the box around it, and what it says stands over its middle. */
.rb{position:absolute;inset:0;pointer-events:none}.rb .lay{width:calc(100% + .3px)}.rb path{pointer-events:visiblePainted;cursor:pointer;transition:opacity .15s,fill .15s}.hair path{opacity:.6}.rb:hover{z-index:4}.rb:hover path{opacity:1;fill:color-mix(in srgb,var(--c) 70%,#fff);stroke:color-mix(in srgb,var(--c) 70%,#fff)}.rb[data-tip]::after{bottom:auto;top:calc(var(--y) - 8px);transform:translate(-50%,-90%)}.rb[data-tip]:hover::after{transform:translate(-50%,-100%)}
${FOLLOW}{opacity:.14}
.nd{position:absolute;left:0;right:0;z-index:1;color:var(--ink);text-decoration:none;font-size:14px;line-height:20px;border-radius:6px}.nd:is(:hover,:focus-visible){z-index:5}.lb{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;height:var(--b);padding:0 8px 2px 2px}.nm{min-width:0;font-weight:500}.nd .amt{color:var(--ink2);font-weight:500}
.nd.in .lb{height:auto;align-items:flex-start;padding:8px 10px 0}.nd.in .amt{color:inherit}a.nd:hover :is(.nm,b){text-decoration:underline;text-underline-offset:3px}.nd[aria-current]{box-shadow:inset 0 0 0 1.5px var(--ink2);background:rgba(238,243,251,.06)}.nd.dim,.nd.dim :is(.amt,b,em,span){color:var(--ink3)}
.nd[data-tip]::after{left:0;transform:translateY(4px);overflow-wrap:anywhere}.nd[data-tip]:is(:hover,:focus-visible)::after{transform:none}.nd.end[data-tip]::after{left:auto;right:0}
.end{display:flex;align-items:center;gap:8px}.bowl{flex:none;overflow:visible}.bowl rect{opacity:.72}.bowl rect.off{opacity:.16}.arc{fill:none;stroke:var(--ink);stroke-width:5;stroke-linecap:round}.dim .arc{stroke:#4d5f83}.el{display:grid;line-height:1.35;font-size:13px;color:var(--ink2)}.el b{color:var(--ink);font-size:15px;font-weight:600}.el em{font-style:normal;font-size:11px}.el .amt{color:var(--ink)}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--ink2)}.legend i,.w>i{display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--c);margin-right:7px;flex:none}
th{font:500 12px/1.5 'Geist',system-ui,sans-serif;letter-spacing:0;text-transform:none;white-space:normal;padding:8px 10px;border-bottom:0}td{padding:10px;border-bottom:0}tbody tr:hover td{background:none}.n{text-align:right;font-variant-numeric:tabular-nums}th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}
.folds{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}.all{scroll-margin-top:12px;overflow-x:auto}.all summary{cursor:pointer;color:var(--ink2);font-size:13px;width:max-content;max-width:100%;padding:6px 0}.all summary:hover{color:var(--ink)}.rank{font-size:13px;scroll-margin-top:48px}.rank td{padding-block:6px;border-top:1px solid var(--line)}
.recon td{border-top:1px solid var(--line);padding-block:14px}.w0{max-width:380px}.w0 small{display:block;color:var(--ink3);font-size:13px;margin-top:3px}.is .amt{font-size:17px;font-weight:600}.is>:not(.amt){display:block;margin-top:3px;font-size:13px}.ok{color:var(--green);font-size:13px}.miss{color:var(--amber);font-size:13px}.wait{color:var(--ink3);font-size:13px}.fb .quiet,.fb h3{margin-top:14px}
.limits{margin:6px 0 0;max-width:560px;font-size:13px}.limits>div{display:flex;justify-content:space-between;gap:16px;padding:7px 0;border-top:1px solid var(--line)}.limits dt{color:var(--ink2)}.limits dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.ledger{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}.total{display:flex;flex-wrap:wrap;gap:4px 18px;align-items:baseline}.total b{font-weight:600}.total>span{color:var(--ink3);font-size:13px}.total>span .amt,.total>span .amt small{color:inherit;font-size:inherit}
/* Five transactions in view with the lines that name their days, the rest a scroll away. */
.log{--rows:5;--row:43px;--over:calc(36px + var(--heads)*44px);max-height:calc(var(--rows)*var(--row) + var(--over));padding-right:10px;border-radius:0}#fees-riwayat .log{--row:61px}.hist th{position:sticky;top:0;z-index:2;background:var(--panel)}.hist .hday th{top:34px;z-index:1;padding:14px 0 7px;color:var(--ink3);font-size:13px}.hday a{margin-right:10px;color:var(--ink);font-size:15px;font-weight:600;text-transform:capitalize;text-decoration:none}.hday a:hover{text-decoration:underline;text-underline-offset:3px}
.hist td{border-top:1px solid var(--line)}.hist th.t{width:52px}.hist th.p{width:184px}.hist th.g{width:134px}.hist th.f{width:214px}.hist th.b{width:112px}
.hist .out td,.hist .out .who,.hist .out cite,.hist .out .w b,.hist .out .amt,.hist .out .amt small{color:var(--ink3);font-weight:400}.hist .out .w>i{opacity:.45}
.g{white-space:nowrap}.t{color:var(--ink3);font-variant-numeric:tabular-nums}.who{color:var(--ink);font-weight:600;text-decoration:none;overflow-wrap:anywhere}.who:hover{text-decoration:underline}.w,.did{color:var(--ink2)}.w>i{margin-right:9px}.w cite,.did cite{font-style:normal;color:var(--ink)}.w b{color:var(--ink);font-weight:500}.f .amt{font-weight:600}.f>small{display:block;color:var(--ink3);font-size:12px;margin-left:auto}.b{text-align:right}.b,.b a{white-space:nowrap}
.proof{font-size:12px;font-family:var(--mono);color:var(--ink2);text-decoration:none}.proof:hover{color:var(--blue);text-decoration:underline}.seg{border:1px solid rgba(150,172,214,.35);border-radius:5px;padding:0 5px;margin-left:3px;font-style:normal;font-weight:500;font-size:11px;color:var(--ink2)}
/* A finger needs more than a line of text. */
main :is(.ex,.copy,.who,.proof,.stamp a,.notice a,.quiet a,.hday a,.pager a,.is>a){position:relative}main :is(.ex,.copy,.who,.proof,.stamp a,.notice a,.quiet a,.hday a,.pager a,.is>a)::after{content:"";position:absolute;inset:-8px 0}
.pager{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin:4px 0 0;color:var(--ink3);font-size:13px}.pager a{font-weight:600}.none{padding:18px 0;color:var(--ink2);max-width:80ch}.card.none{padding:20px;max-width:none}
.broken{background:var(--panel);border-radius:18px;padding:20px 22px;gap:18px}.broken svg{width:100%;height:110px}.broken path{fill:var(--etc);opacity:.35}.broken p{max-width:76ch}.broken p:last-child{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
.moves{display:grid;gap:14px;scroll-margin-top:12px}.moves .panel{border-color:transparent;padding:16px 18px}.moves .panel-title{margin-bottom:8px;align-items:baseline}.moves .note{margin:0;font-size:13px}.moves .filters{margin:0}.moves label:has(>[type=checkbox]){display:flex;align-items:center;gap:8px;min-height:40px}.moves .muted{font-size:13px;max-width:92ch}.moves .users td{border-top:1px solid var(--line)}.moves .empty{padding:14px 0;border:0;text-align:left}
${stackedTable(".many")}
/* A line of the history and a wallet are stacked where the columns leave no room for the words. */
@media (max-width:1180px){.gas-figs .tiles,.fee-figs .tiles{grid-template-columns:repeat(3,minmax(0,1fr))}.gas-figs .tile:first-child,.fee-figs .tile:last-child{grid-column:1/-1}.flow{--p:176px;--k:150px;--w:130px}
.log{--over:calc(var(--heads)*62px);--row:88px}#fees-riwayat .log{--row:106px}.hist,.hist tbody{display:block}.hist thead{display:none}.hist tr{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:1px 10px;padding:11px 0;border-top:1px solid var(--line)}.hist td{padding:0;border:0;width:auto;text-align:left}.hist .hday{display:block;position:sticky;top:0;z-index:1;padding:0;border:0;background:var(--panel)}.hist .hday th{display:block;position:static;padding:14px 0 6px}
.hist .p{order:1;grid-column:1/3}.hist .f{order:2;text-align:right}.hist .w{order:3;grid-column:1/-1}.hist .g{order:4;font-size:12px;color:var(--ink3)}.hist .g .amt{white-space:normal;overflow-wrap:anywhere}.hist .b{order:5;text-align:right}.hist .t{order:4;font-size:12px}
${stackedTable(".recon")}}
@media (min-width:1001px) and (max-width:1180px){.moves .filters{grid-template-columns:1fr 1fr}.moves .field.grow{grid-column:1/-1}}
@media (max-width:860px){main{padding:20px 16px 32px}}
/* On its own line, so its words can change without another line. */
@media (max-width:640px){.whole>span{display:block}main{gap:18px}.dense :is(.strong+li,li:has(+.strong)) .under{visibility:hidden}.card:not(.fcard){padding:16px}:is(.top,.ledger) .pick,.whens{width:100%}:is(.top,.ledger) .pick a{flex:1 1 auto;text-align:center;padding-inline:6px}.gas-figs .tiles,.fee-figs .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.gas-figs .tile:last-child,.fee-figs .tile:first-child{grid-column:1/-1}
.sift .filters{grid-template-columns:1fr 1fr}.sift .grow{grid-column:1/-1}.sift :is(input,select){font-size:16px}.chip{padding-block:8px}
.flow{--p:100px;--k:98px;--w:74px}.roomy{display:none}.fhead b{margin:0 5px}.fhead{font-size:12px}.fhead span:last-child{padding-left:0}.nd{font-size:12px;line-height:16px}.lb{flex-direction:column;align-items:flex-start;justify-content:flex-end;gap:0;padding-right:0}.nd.in .lb{padding:6px 6px 0}.end{gap:1px}.bowl{width:20px}.el{font-size:12px}.el b{font-size:13px;line-height:1.2}.el em{line-height:1.2}
.rank :is(th,td){padding-inline:4px}.rank tr>:last-child:nth-child(5){display:none}.f>small{max-width:200px}.hist .g{font-size:11px}.log{padding-right:4px}.recon .is{flex:0 0 100%;margin:0;text-align:left}}
@media (forced-colors:active){.lay path,.lay rect,.stack i{forced-color-adjust:none}}
`;
