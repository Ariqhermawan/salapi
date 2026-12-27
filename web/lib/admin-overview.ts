// Ringkasan, the admin panel's first page (admin.salapi.app/): what came in, what was given and what it cost over a period,
// day by day, what Salapi's wallets hold now, and every transaction behind it. One choice of period (`periode`), or one day
// of it (`hari`), cuts the figures, the history and the drawings. Every figure and drawing counts people and the team, its
// admins included (isCounted). The history has everybody: whoever is not counted is dimmed and labelled there, never missing.
import { html, SafeHtml } from "./admin-html.ts";
import { type Bar, bars, choices, daySteps, explorer, fig, type Period, periodDays, periodOf, PERIODS, scrollRows, tiles } from "./admin-kit.ts";
import { CLEAR, CLOCK, DAY, dayFormat, dayMs, type Desk, FEE_ENDS, type FlowKey, FLOWS, GAS_NAMED, href, type Hue, inCut, int, type MoneyRow, month, msDay, noValue, onBar, onlyCounted, people, type Query, type CountedRow, rounded, short, span, sum, text, UNREAD } from "./admin-money-desk.ts";
import { flow } from "./admin-money-flow.ts";
import { checking, did, figure, forDays, heldMoney, byWhom, inRoomOf, isOut, lent, nearly, personLink, sayRunway, stamp, unfinished, wallet } from "./admin-money-view.ts";
import { accountSegment, dailySignups, onlyCounted as countedOf } from "./admin-users.ts";
import { controlKey } from "./cause-controls.ts";

const MEASURES = [["pendapatan", "Pendapatan", "USDC"], ["donasi", "Donasi", "USDC"], ["tip", "Tip", "USDC"], ["gas", "Gas fee", "XLM"]] as const;
const KINDS = [["semua", "Semua"], ["donasi", "Donasi"], ["tip", "Tip"], ["fee", "Fee masuk"], ["gas", "Gas fee"]] as const;
type Measure = (typeof MEASURES)[number][0];
type KindKey = (typeof KINDS)[number][0];
/** `day`: one WIB day, or one month ("2026-11") where the chart has a bar per month. */
type View = { period: Period; day: string; measure: Measure; kind: KindKey; who: string };
const USUAL: View = { period: "30-hari", day: "", measure: "pendapatan", kind: "semua", who: "" };
const NAMES: Record<keyof View, string> = { period: "periode", day: "hari", measure: "ukuran", kind: "jenis", who: "cari" };
const LISTED = 200, BY_MONTH = 45;

/** Whatever does not fit is dropped, never an error page. */
function viewOf(params: URLSearchParams, today: string): View {
  const get = (name: keyof View) => (params.get(NAMES[name]) ?? "").trim(), day = get("day"), first = day.length === 7 ? `${day}-01` : day;
  return {
    period: periodOf(get("period"), USUAL.period), day: /^20\d\d-\d\d(-\d\d)?$/.test(day) && Number.isFinite(dayMs(first)) && msDay(dayMs(first)) === first && first <= today ? day : "",
    measure: MEASURES.find(([id]) => id === get("measure"))?.[0] ?? USUAL.measure, kind: KINDS.find(([id]) => id === get("kind"))?.[0] ?? USUAL.kind, who: get("who").replace(/^@/, "").slice(0, 60),
  };
}
const said = (view: View) => (Object.keys(NAMES) as (keyof View)[]).filter(name => view[name] !== USUAL[name]).map(name => [NAMES[name], view[name]]);
const goTo = (view: View, patch: Partial<View> = {}) => { const params = new URLSearchParams(said({ ...view, ...patch })); return `/${params.size ? `?${params}` : ""}`; };

/** One transaction, whatever it did: a donation with a tip is one line, not a gas fee and a fee. Of somebody who counts, unless said. */
export type Act<Row extends MoneyRow = CountedRow> = { hash: string; at: number; day: string; row: Row; donated: bigint | null; tipped: bigint | null; fee: bigint | null; gas: bigint | null;
  /** What Salapi gets of this donation once the organizer withdraws. null: no donation, or a contract whose share is not known. */
  due: bigint | null };
/** What was given to one cause by whoever counts, and who they are. */
export type CauseGifts = { units: bigint; gifts: number; donors: ReadonlySet<string> };
const isTip = (row: MoneyRow) => row.kind === "tip" || row.kind === "gift_tip";
/** What everybody who counts did, newest first: all that a figure or a drawing may take. */
export const actsOf = (D: Desk): Act[] => actsIn(D, onlyCounted(D.rows.gas), onlyCounted(D.rows.fees));
function actsIn<Row extends MoneyRow>(D: Desk, gas: readonly Row[], fees: readonly Row[]): Act<Row>[] {
  const contract = new Map(D.data.ledger!.rows.flatMap(row => row.contractId ? [[row.hash, row.contractId] as const] : [])), map = new Map<string, Omit<Act<Row>, "due">>();
  for (const row of gas) map.set(row.hash, { hash: row.hash, at: row.at, day: row.day, row, gas: row.u, fee: null, donated: row.kind === "donate" ? row.value : null, tipped: row.kind === "tip" ? row.value : row.tip });
  for (const row of fees) {
    const known = map.get(row.hash);
    map.set(row.hash, { hash: row.hash, at: row.at, day: row.day, gas: known?.gas ?? null, row: known?.row.kind === "donate" ? known.row : row, fee: (known?.fee ?? 0n) + row.u, donated: known?.donated ?? row.gift, tipped: known?.tipped ?? (isTip(row) ? row.value : null) });
  }
  // An estimate, rounded down: a contract may round its share of one donation a unit differently.
  return [...map.values()].map(act => { const bps = D.data.feeBps?.get(contract.get(act.hash) ?? ""); return { ...act, due: act.donated === null || bps === undefined ? null : act.donated * BigInt(bps) / 10_000n }; }).sort((a, b) => b.at - a.at);
}
/** What was given, by cause (controlKey): the same donations as Ringkasan's "Donasi lewat Salapi", over all time. */
export function giftsByCause(D: Desk): Map<string, CauseGifts> {
  const cause = new Map(D.data.ledger!.rows.flatMap(row => row.contractId && row.campaignId !== null ? [[row.hash, controlKey(row.contractId, row.campaignId)] as const] : [])), map = new Map<string, { units: bigint; gifts: number; donors: Set<string> }>();
  for (const { hash, donated, row } of actsOf(D)) {
    const key = cause.get(hash);
    if (!donated || !key) continue;
    const at = map.get(key) ?? { units: 0n, gifts: 0, donors: new Set<string>() };
    at.units += donated; at.gifts++; at.donors.add(row.pid); map.set(key, at);
  }
  return map;
}
/** An amount in a sentence: the digits that say something, the exact one on hover. */
const about = (units: bigint, unit: string) => html`<span class="amt" title="${text(units)} ${unit}">${rounded(units)} ${unit}</span>`;
const total = (list: readonly (bigint | null)[]) => list.reduce<bigint>((all, units) => all + (units ?? 0n), 0n);

// ---------- per day ----------
type Slot = { key: string; label: string; name: string };
type Point = { day: string; u: bigint; hue: Hue };
const weekday = dayFormat({ weekday: "short" }), full = dayFormat({ weekday: "long", day: "numeric", month: "long" }), monthName = dayFormat({ month: "short" });
/** The bars of a period: its days, the last seven for one day, or months once "Semua" is long. */
function slotsOf(view: View, first: string, today: string): Slot[] {
  const from = view.period === "semua" ? first : periodDays(view.period === "30-hari" ? "30-hari" : "7-hari", today).from, days = (dayMs(today) - dayMs(from)) / DAY + 1;
  if (view.period === "semua" && days > BY_MONTH) {
    const list: Slot[] = [];
    for (let at = `${from.slice(0, 7)}-01`; at <= today; at = `${msDay(dayMs(at) + 31 * DAY).slice(0, 7)}-01`) list.push({ key: at.slice(0, 7), label: monthName(at), name: month(at) });
    return list;
  }
  const n = Math.max(7, days);
  return Array.from({ length: n }, (_, i) => { const day = msDay(dayMs(today) - (n - 1 - i) * DAY); return { key: day, label: n > 12 ? String(Number(day.slice(8))) : `${weekday(day)} ${Number(day.slice(8))}`, name: full(day) }; });
}
function perDay(D: Desk, view: View, acts: readonly Act[]): SafeHtml {
  const [, name, unit] = MEASURES.find(([id]) => id === view.measure)!, key: FlowKey = view.measure === "pendapatan" || view.measure === "tip" ? "fees" : "gas", seen = D.seen[key];
  const ofRows = (flow: FlowKey): Point[] => onlyCounted(D.rows[flow]).map(row => ({ day: row.day, u: row.u, hue: FLOWS[flow].kinds[row.kind].hue }));
  const points: Point[] = view.measure === "pendapatan" ? ofRows("fees") : view.measure === "gas" ? ofRows("gas")
    : acts.flatMap(act => { const u = view.measure === "donasi" ? act.donated : act.tipped; return u ? [{ day: act.day, u, hue: view.measure === "donasi" ? "donate" : act.row.kind === "tip" ? "tip" : "gift" }] : []; });
  const legend: readonly (readonly [Hue, string])[] = view.measure === "donasi" ? [["donate", "Donasi"]] : view.measure === "tip" ? [["tip", "Tip langsung"], ["gift", "Tip saat donasi"]] : key === "gas" ? FLOWS.gas.legend
    : [["cause", "Fee dari donasi"], ["tip", "Tip langsung"], ["gift", "Tip saat donasi"], ["etc", "Biaya tarik"]];
  // One start for every measure, so that changing the measure moves the bars and not the days.
  const first = acts.at(-1)?.day ?? D.today, slots = slotsOf(view, first, D.today), marked = view.day || (view.period === "hari-ini" || view.period === "kemarin" ? periodDays(view.period, D.today).to : "");
  const list = slots.map((slot): Bar => {
    const mine = points.filter(point => point.day.startsWith(slot.key)), u = sum(mine), parts = legend.map(([hue, label]) => ({ hue, label, value: sum(mine.filter(point => point.hue === hue)) })).filter(part => part.value > 0n);
    // The last day that was read may have been read only in part: nothing found on it is not a zero either.
    const unread = seen !== null && (slot.key > seen || !u && seen.startsWith(slot.key)), before = slot.key < first.slice(0, slot.key.length), on = marked === slot.key;
    const words = unread && !u ? "belum terbaca, bukan nol" : before ? "sebelum catatan pertama" : !u ? D.partial[key] ? "belum ada yang terbaca" : `tidak ada ${name.toLowerCase()}` : `${text(u)} ${unit}${parts.length > 1 ? ` (${parts.map(part => `${part.label} ${text(part.value)}`).join(", ")})` : ""}`;
    return { label: slot.label, name: slot.name, value: u, show: unread && !u ? "?" : onBar(u), tip: `${slot.name}: ${words}`, parts, on, faint: unread || before,
      href: goTo(view, { period: view.period === "hari-ini" || view.period === "kemarin" ? "7-hari" : view.period, day: on ? "" : slot.key }) };
  });
  const monthly = slots[0].key.length === 7, any = list.some(bar => bar.value), drawn = legend.filter(([hue]) => list.some(bar => bar.parts!.some(part => part.hue === hue)));
  const hint = marked ? `Klik ${monthly ? "bulan" : "hari"} lain untuk pindah, klik yang sama untuk melepas.` : `Klik satu batang untuk melihat ${monthly ? "bulan" : "hari"} itu saja.`;
  return html`<section class="card ov-days" aria-labelledby="ov-days"><div class="bar"><h2 id="ov-days">Per ${monthly ? "bulan" : "hari"} <small>${name} dalam ${unit}, ${span(slots[0].key.padEnd(10, "-01"), D.today)}</small></h2>
      ${choices("Ukuran grafik", MEASURES.map(([id, label]) => ({ label, href: goTo(view, { measure: id }), on: id === view.measure })))}</div>
    ${bars({ id: "ov-bars", label: `${name} per ${monthly ? "bulan" : "hari"}`, list, tall: any ? 170 : 40 })}
    <ul class="legend">${drawn.length > 1 && drawn.map(([hue, label]) => html`<li><i class="k-${hue}"></i>${label}</li>`)}<li class="${seen === null ? "muted" : "warn"}">${!any && (D.partial[key] ? `${name} ${UNREAD}. ` : `Tidak ada ${name.toLowerCase()} yang tercatat di sini. `)}${seen === null ? hint : inRoomOf(hint, `Hari sesudah ${short(seen)} belum terbaca, bukan nol.`)}</li></ul></section>`;
}

// ---------- what the wallets hold ----------
function lasting(D: Desk): SafeHtml | string {
  return sayRunway(D, left => left.days === null ? "Tidak terpakai dalam 7 hari terakhir." : html`Cukup untuk <b>${forDays(left.days)}</b>. Rata-rata ${rounded(left.perDay)} XLM terpakai per hari dalam 7 hari terakhir, oleh semua akun termasuk tes.`)
    || "Berapa hari cukupnya belum bisa dihitung, catatannya belum lengkap.";
}
function wallets(D: Desk): SafeHtml {
  const { sponsor } = D.ends.gas, gas = D.held.sponsor.held, ends = Object.entries(FEE_ENDS), own = ends.filter(([, end]) => !end.owner), all = own.some(([id]) => D.held[id].held === null) ? null : total(own.map(([id]) => D.held[id].held));
  const missing = html`<p class="ov-un">${UNREAD[0].toUpperCase() + UNREAD.slice(1)}</p>`, checked = ends.concat([["sponsor", sponsor]]).every(([id]) => D.held[id].gap === 0n), stored = D.data.ledger?.stored;
  return html`<section class="ov-hold" aria-label="Isi wallet Salapi sekarang">
    <div class="card spot ov-gas"><h2>Sisa XLM untuk gas fee</h2>${gas === null ? missing : fig("ov-sisa", rounded(gas), { unit: "XLM", title: `${text(gas)} XLM` })}<p>${lasting(D)}</p>
      <p class="ov-at">${wallet(sponsor)}</p></div>
    <div class="card ov-fees"><div class="bar"><h2>Fee yang tersimpan</h2><a class="more" href="/?section=fee-wallets#pindah">Pindahkan uang →</a></div>
      ${all === null ? missing : fig("ov-simpan", rounded(all), { unit: "USDC", title: `${text(all)} USDC` })}
      <ul>${ends.map(([id, end]) => html`<li${end.owner && html` class="alien"`}><span>${wallet(end)}${end.owner && html`<small class="own">Milik ${end.owner}, tidak ikut dijumlah.</small>`}</span>${heldMoney(D.held[id].held, "USDC")}</li>`)}</ul></div>
    ${stored ? html`<p class="ok">Isi wallet ${checking}.</p>` : checked && html`<p class="ok"><span aria-hidden="true">✓</span> Semua isi wallet cocok dengan Stellar.</p>`}</section>`;
}

// ---------- history ----------
const HAS: Record<KindKey, (act: Act<MoneyRow>) => boolean> = {
  semua: () => true, donasi: act => act.donated !== null || act.row.kind === "donate", tip: act => act.tipped !== null || isTip(act.row), fee: act => act.fee !== null, gas: act => act.gas !== null,
};
/** What they did, with what it was worth. */
function doing({ row, donated, tipped, fee }: Act<MoneyRow>): SafeHtml {
  const cause = row.cause ? html`<cite>${row.cause}</cite>` : "cause";
  if (donated) return html`Donasi <b>${text(donated)} USDC</b> ke ${cause}${tipped && html`, ditambah tip ${text(tipped)} USDC`}`;
  if (row.kind === "donate") return html`Donasi ke ${cause}, ${noValue(row.kind, fee !== null)}`;
  return row.kind === "tip" && tipped ? html`Memberi tip <b>${text(tipped)} USDC</b>${row.to && html` ke <b>${row.to}</b>`}` : did(row);
}
/** The figure at the end of a line: what the chosen kind is about, and under it what that meant for Salapi. */
function worth({ row, donated, tipped, fee, gas, due }: Act<MoneyRow>, kind: KindKey): SafeHtml {
  const none = html`<span class="muted">${noValue(row.kind, fee !== null)}</span>`, came = fee !== null && html`<b class="in">+${about(fee, "USDC")}</b>`, cost = gas !== null && html`−${about(gas, "XLM")}`, of = (units: bigint | null) => units ? html`<b>${about(units, "USDC")}</b>` : none;
  if (kind === "donasi") return html`${of(donated)}${due !== null && html`<small>perkiraan fee ${about(due, "USDC")}</small>`}`;
  if (kind === "tip") return html`${of(tipped)}${fee !== null && html`<small>fee +${about(fee, "USDC")}</small>`}`;
  return kind === "gas" || !came ? html`<b>${cost}</b>` : html`${came}${kind === "semua" && cost && html`<small>gas fee ${cost}</small>`}`;
}
/** Everybody's transactions. The search finds who did it and who it went to. */
function history(D: Desk, view: View, inTime: readonly Act<MoneyRow>[], base: Query): SafeHtml {
  const asked = view.who.toLowerCase(), mine = inTime.filter(({ row }) => !asked || row.person.username?.toLowerCase().includes(asked) || row.person.wallet.toLowerCase() === asked || row.to?.toLowerCase().includes(asked));
  const list = mine.filter(HAS[view.kind]), out = list.filter(act => isOut(act.row)), counted = list.filter(act => !isOut(act.row)), partial = D.partial.fees || D.partial.gas;
  const sums = (acts: readonly Act<MoneyRow>[]): SafeHtml => {
    const u = (of: (act: Act<MoneyRow>) => bigint | null) => total(acts.map(of)), fee = html`fee masuk ${about(u(act => act.fee), "USDC")}`, gas = html`gas fee ${about(u(act => act.gas), "XLM")}`;
    return { semua: html`${fee}, ${gas}`, donasi: html`${about(u(act => act.donated), "USDC")} didonasikan`, tip: html`tip ${about(u(act => act.tipped), "USDC")}`, fee, gas }[view.kind];
  };
  const listed = list.slice(0, LISTED), rows = listed.map(act => html`<div class="ev${isOut(act.row) && " out"}"><i class="k-${FLOWS[act.fee !== null && act.row.kind !== "donate" ? "fees" : "gas"].kinds[act.row.kind].hue}"></i><span class="ev-w">${personLink(act.row, base, act.fee === null ? "gas" : "fees")} <span class="did">${doing(act)}</span><small>${short(act.day)}, ${CLOCK.format(act.at)} WIB ${explorer("tx", act.hash)}</small></span><span class="ev-n">${worth(act, view.kind)}</span></div>`);
  return html`<section class="card ov-hist" aria-labelledby="ov-hist"><div class="bar"><h2 id="ov-hist">Riwayat transaksi</h2>
      <form method="get" action="/" data-now role="search">${said({ ...view, who: "" }).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`)}<input type="search" name="${NAMES.who}" value="${view.who}" placeholder="Cari @username" aria-label="Cari @username di riwayat" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="60"></form></div>
    ${choices("Jenis transaksi", KINDS.map(([id, label]) => { const n = mine.filter(HAS[id]).length; return { label, href: goTo(view, { kind: id }), on: id === view.kind, count: n || !partial ? int(n) : undefined }; }))}
    ${list.length ? html`<p class="ov-sum"><b>${counted.length || !partial ? byWhom(counted.map(act => act.row)) : `Yang dihitung ${UNREAD}`}</b>${counted.length > 0 && html`${partial && " atau lebih"}, ${sums(counted)}`}. ${list.length > LISTED && `Yang tampil ${LISTED} terbaru.`}${out.length > 0 && html`<span class="ov-rest">Redup, tidak dihitung: ${byWhom(out.map(act => act.row))}${partial && " atau lebih"}, ${sums(out)}.</span>`}</p>${scrollRows({ id: "ov-rows", label: "Riwayat transaksi", rows, ids: listed.map(act => `t-${act.hash}`) })}`
      : html`<p class="none">${partial ? `Transaksi yang cocok ${UNREAD}` : "Tidak ada transaksi yang cocok"}. ${(asked || view.kind !== "semua") && html`<a href="${goTo(view, { who: "", kind: "semua" })}">Tampilkan semua jenis dan orang</a>`}</p>`}
    <p class="quiet">Angka dan grafik di halaman ini menghitung orang asli dan akun tim, termasuk admin. Akun tes dan simulasi tidak. Daftar lengkapnya di <a href="${href(base, { key: "gas" })}">Gas fee</a> dan <a href="${href(base, { key: "fees" })}">Fee masuk</a>.</p></section>`;
}

export function overview(D: Desk, q: Query, params = new URLSearchParams()): SafeHtml {
  const view = viewOf(params, D.today), clear: Query = { ...q, ...CLEAR, by: "hari", page: 1 };
  const cut = !view.day ? periodDays(view.period, D.today) : view.day.length === 7 ? { from: `${view.day}-01`, to: view.day === D.today.slice(0, 7) ? D.today : msDay(Date.UTC(Number(view.day.slice(0, 4)), Number(view.day.slice(5)), 0)) } : { from: view.day, to: view.day };
  const base: Query = { ...clear, ...cut }, within = inCut(base), acts = actsOf(D), inTime = acts.filter(within), everyone = actsIn(D, D.rows.gas, D.rows.fees).filter(within), fees = onlyCounted(D.rows.fees).filter(within), gas = onlyCounted(D.rows.gas).filter(within);
  const given = inTime.filter(act => act.donated), known = given.filter(act => act.due !== null), donors = new Set(given.map(act => act.row.pid)).size;
  const from = (...kinds: string[]) => nearly(sum(fees.filter(row => kinds.includes(row.kind))), "USDC");
  // A donation leaves a trace here when Salapi paid its network fee, or when a tip came with it.
  const paidSince = D.rows.gas[0]?.day, early = given.length > 0 && paidSince && (!cut.from || cut.from < paidSince) && ` Yang tercatat: gas fee-nya dibayar Salapi (sejak ${short(paidSince)}) atau disertai tip.`;
  const signups = dailySignups(countedOf(D.accounts.users, accountSegment), D.now, 7);
  const drawing = (key: FlowKey, rows: readonly CountedRow[], title: string, how: string, options: Parameters<typeof flow>[4]) => html`<section class="card desk" aria-labelledby="ov-${key}"><div class="bar"><h2 id="ov-${key}">${title}</h2><a class="more" href="${href(base, { key })}">Buka ${FLOWS[key].name.toLowerCase()} →</a></div>
      ${rows.length ? html`<p class="quiet">${how}</p>${flow(D, key, rows, base, options)}` : html`<p class="none">${D.partial[key] ? `${FLOWS[key].name} ${UNREAD}` : `Tidak ada ${FLOWS[key].name.toLowerCase()} yang dihitung di periode ini`}.</p>`}</section>`;
  return html`<style>${new SafeHtml(LOOK)}</style><header class="top"><div><h1>Ringkasan</h1>${stamp(D, goTo(view), { rate: " 1 USDC dihitung 1 USD." })}</div>
      <div class="whens">${choices("Periode", [...PERIODS.map(([id, label]) => ({ label, href: goTo(view, { period: id, day: "" }), on: !view.day && id === view.period })), ...(view.day ? [{ label: `${view.day.length === 7 ? month(cut.from) : short(view.day)} ×`, href: goTo(view, { day: "" }), on: true }] : [])])}${cut.from && cut.from === cut.to && daySteps(cut.from, acts.at(-1)?.day ?? D.today, D.today, day => goTo(view, { day, period: view.period === "semua" ? "semua" : (["7-hari", "30-hari"] as const).find(id => (id !== "7-hari" || view.period !== "30-hari") && day >= periodDays(id, D.today).from) ?? "semua" }), short)}</div></header>
    ${(D.partial.fees || D.partial.gas) && unfinished(D, D.partial.gas ? "gas" : "fees", clear)}
    <div class="ov-figs">${tiles(cut.from ? `Angka ${span(cut.from, cut.to)}` : "Angka sejak awal", [
      figure(D, "fees", fees, { key: "ov-fee", label: "Pendapatan Salapi", unit: "USDC", tone: "green", note: html`Dari donasi ${from("cause_withdrawal", "cause_refund")}, dari tip ${from("tip", "gift_tip")}, biaya tarik ${from("withdrawal_fee")}.${lent(fees)}` }, sum(fees)),
      given.length && !known.length ? { key: "ov-due", label: "Perkiraan fee dari donasi", text: "?", unit: "USDC", note: "Persentase fee kontraknya belum diketahui." }
        : figure(D, "gas", known, { key: "ov-due", label: "Perkiraan fee dari donasi", unit: "USDC", note: `Masuk saat penggalang mencairkan, sebagian mungkin sudah masuk.${known.length < given.length ? ` ${int(given.length - known.length)} donasi belum ikut.` : ""}` }, total(known.map(act => act.due))),
      figure(D, "gas", given, { key: "ov-donasi", label: "Donasi lewat Salapi", unit: "USDC", note: given.length || D.partial.gas ? `${int(given.length)} donasi dari ${int(donors)} orang.${early || ""}` : "Tidak ada donasi di periode ini." }, total(given.map(act => act.donated))),
      figure(D, "gas", gas, { key: "ov-gas", label: "Gas fee dibayar", unit: "XLM", note: gas.length || D.partial.gas ? `${int(gas.length)} transaksi, untuk ${int(people(gas))} orang.` : "Tidak ada yang dibayar di periode ini." }, sum(gas)),
    ])}<p class="ov-new"><a href="/?section=users#baru">Pendaftar baru hari ini: ${fig("ov-baru", int(signups.at(-1)!.count))} <span>(${int(signups.reduce((n, day) => n + day.count, 0))} dalam 7 hari)</span> →</a></p></div>
    ${perDay(D, view, acts)}
    ${wallets(D)}
    ${history(D, view, everyone, clear)}
    ${drawing("fees", fees, "Dari mana fee datang", "Baca dari kiri: siapa yang membayar, lewat apa, lalu masuk ke wallet mana. Makin tebal, makin besar.", { budget: 84, top: 4 })}
    ${drawing("gas", gas, "Ke mana gas fee pergi", "Baca dari kanan: wallet gas membayar, saat orang melakukan apa, lalu untuk siapa. Makin tebal, makin besar.", { budget: 132, top: 5, fold: GAS_NAMED })}`;
}

// On top of the kit's styles (lib/admin-kit.ts) and the money pages' (lib/admin-money-view.ts).
const LOOK = `
.ov-figs{display:grid;gap:12px}.ov-new{font-size:14px;padding-left:20px}.ov-new a{color:var(--ink);font-weight:500;text-decoration:none;display:inline-block;padding:6px 0}.ov-new span span:not([class]),.ov-new a>span:last-child{color:var(--ink3);font-weight:400}.ov-new a:hover{text-decoration:underline;text-underline-offset:3px}
.ov-days,.ov-hist{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
/* The days beside the marked one leave it their room. */
.dense .bar1:has(+.strong) .under,.dense .strong+.bar1 .under{visibility:hidden}
#ov-bars:has(li:nth-child(7)) .bar1{max-width:none}
/* In a line of the history the name takes a finger upward, the hash downward. */
.ev .who::after{inset:-14px 0 0!important}.ev .ex::after{inset:0 0 -16px!important}
.ov-hold{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:12px}.ov-hold>.ok{grid-column:1/-1;padding-left:20px}
.ov-gas{position:relative;display:flex;flex-direction:column;gap:12px}.ov-gas .fig{font-size:clamp(38px,4.4vw,56px);line-height:1;font-weight:600;letter-spacing:-.04em}.ov-gas .fig small{font-size:.36em}.ov-gas p{color:var(--ink2);position:relative}.ov-gas p b{color:var(--ink)}.ov-at{margin-top:auto;padding-top:8px}
.ov-fees{display:grid;gap:12px;align-content:start}.ov-fees>.fig{font-size:28px;line-height:1.05;font-weight:600;letter-spacing:-.03em}.ov-fees li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:9px 0;border-top:1px solid var(--line)}.ov-fees li>:first-child{min-width:0}.ov-fees li b{display:inline-block;min-width:52px;font-weight:600}.ov-fees li>.amt{font-weight:600}.ov-fees li .own{display:block;color:var(--ink3);font-size:12px}.alien b,.alien>.amt{color:var(--ink2)}
.ov-hold .ov-un{font-size:22px;color:var(--amber)}
.ov-hist form{flex:0 1 240px;min-width:0}.ov-hist input[type=search]{width:100%;min-width:0;height:36px;background:var(--bg);border:1px solid rgba(150,172,214,.28);color:var(--ink);border-radius:10px;padding:0 12px;font:inherit;color-scheme:dark}.ov-hist input::placeholder{color:var(--ink3)}.ov-hist .pick{justify-self:start}.ov-sum{color:var(--ink2)}.ov-sum b{color:var(--ink);font-weight:600}
.ev{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:0 12px;align-items:center;padding:8px 10px 8px 2px}.ev>i{width:9px;height:9px;border-radius:3px;background:var(--c)}.ev-w{overflow-wrap:anywhere}.ev small{display:block;color:var(--ink3);font-size:12px}.ev-w .did b{color:var(--ink);font-weight:600}.ev-n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.ev-n b{font-weight:600}.ev-n .in{color:#6fe3bd}.ev.out :is(.who,.did,cite,b,.amt,.in){color:var(--ink3);font-weight:400}.ev.out>i{opacity:.45}.ov-rest{display:block;color:var(--ink3)}
@media (max-width:860px){.ov-hold{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.ov-days h2 small{display:block;margin:2px 0 0}.ov-hist form{flex-basis:100%}.ov-hist input[type=search]{height:42px;font-size:16px}.ov-new,.ov-hold>.ok{padding-left:2px}.ev{gap:0 9px}#ov-rows{--row:96px!important}}
`;
