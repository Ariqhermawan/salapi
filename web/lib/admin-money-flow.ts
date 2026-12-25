// The two drawings of the admin's money pages: who the money came from and where it went (flow), and when (strip).
import { html, type SafeHtml } from "./admin-html.ts";
import type { Real } from "./admin-users.ts";
import { type By, count, DAY, dayMs, type Desk, drawnMoney, type FlowKey, FLOWS, href, type Hue, int, isFiltered, money, type MoneyRow, month, msDay, nameOf, nodeMoney, onlyReal, picker, type Query, type RealRow, short, span, split, sum, tally, text, UNREAD, whoSet, whoValue } from "./admin-money-desk.ts";

// ---------- the flow ----------
export const LABEL = 21, INSIDE = 40;
export type Ribbon = { a: string; b: string; kind: string; on: boolean; rows: RealRow[]; u: bigint; t: number; y0: number; y1: number };
export type Node = { id: string; u: bigint; ribbons: Ribbon[]; t: number; h: number; band: number; y: number; at: number };
export const px = (value: number) => Math.round(value * 100) / 100;
/** Puts nodes under each other over `height`, with the air shared out between them. */
export function place(nodes: Node[], height: number): void {
  const used = nodes.reduce((total, node) => total + node.h, 0), gap = nodes.length > 1 ? Math.min(46, (height - used) / (nodes.length - 1)) : 0;
  let y = (height - used - gap * (nodes.length - 1)) / 2;
  for (const node of nodes) { node.y = y; node.at = y + node.band; y += node.h + gap; }
}
export const ribbonPath = (y0: number, y1: number, t: number) => `M0 ${px(y0)}C50 ${px(y0)} 50 ${px(y1)} 100 ${px(y1)}V${px(y1 + t)}C50 ${px(y1 + t)} 50 ${px(y0 + t)} 0 ${px(y0 + t)}Z`;
/** A wallet is the cradle under the S in Salapi's logo, turned to catch what comes in. */
export function bowl(node: Node, id: string, hue: (kind: string) => Hue): SafeHtml {
  const h = px(node.h), sag = px(Math.min(17, node.h * .16)), arc = `M4 4Q${4 + 2 * sag} ${h / 2} 4 ${h - 4}`;
  return html`<svg class="bowl" width="26" height="${h}" viewBox="0 0 26 ${h}" preserveAspectRatio="none" aria-hidden="true"><clipPath id="b-${id}"><path d="M0 4H4Q${4 + 2 * sag} ${h / 2} 4 ${h - 4}H0Z"/></clipPath><g clip-path="url(#b-${id})">${node.ribbons.map(g => html`<rect class="k-${hue(g.kind)}${g.on ? "" : " off"}" width="26" y="${px(g.y1 - node.y)}" height="${px(Math.max(g.t, .8))}"/>`)}</g><path class="arc" d="${arc}"/></svg>`;
}
/**
 * People on the left, the kind in the middle, Salapi's wallet on the right, whichever way the money goes. Thickness is the
 * amount, on one scale per drawing. `rows` are already cut to the period; `fold`: the kinds drawn by name, the others as one.
 */
export function flow(D: Desk, key: FlowKey, rows: readonly RealRow[], q: Query, { budget, top, fold }: { budget: number; top: number; fold?: readonly string[] }): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", ends = D.ends[key], total = sum(rows), set = whoSet(D, key, q.who), hit = picker(q, set), some = isFiltered({ ...q, from: "", to: "" });
  // A ratio for the drawing only, never an amount.
  const thick = (units: bigint) => total ? Number(units * 1_000_000n / total) / 1_000_000 * budget : 0;
  const kindKey = (row: MoneyRow) => fold && !fold.includes(row.kind) ? "other" : row.kind, ranked = tally(rows, row => row.pid);
  const lead = ranked.filter(([pid], i) => i < top || ranked.length === top + 1 || set && set.size <= 3 && set.has(pid)).map(([pid]) => pid);
  const rest = ranked.length - lead.length, whoKey = (row: MoneyRow) => lead.includes(row.pid) ? row.pid : "rest";
  const ribbons = (a: (row: MoneyRow) => string, b: (row: MoneyRow) => string): Ribbon[] => {
    const map = new Map<string, Ribbon>();
    for (const row of rows) {
      const on = hit(row), id = `${a(row)}|${b(row)}|${on}`, ribbon = map.get(id) ?? { a: a(row), b: b(row), kind: kindKey(row), on, rows: [], u: 0n, t: 0, y0: 0, y1: 0 };
      ribbon.rows.push(row); ribbon.u += row.u; ribbon.t = thick(ribbon.u); map.set(id, ribbon);
    }
    return [...map.values()];
  };
  const left = ribbons(whoKey, kindKey), right = ribbons(kindKey, row => row.end);
  const byKind = new Map(tally(rows, kindKey)), byEnd = new Map(tally(rows, row => row.end)), byWho = new Map(tally(rows, whoKey));
  const ever = new Set(onlyReal(D.rows[key]).map(kindKey));
  // Every way a fee can come in stays on the page, also before its first one; a refund and the acts behind gas once they happened.
  const kindOrder = Object.keys(F.kinds).filter(kind => ever.has(kind) || !gas && kind !== "cause_refund"), at = (kind: string) => kindOrder.indexOf(kind);
  const node = (id: string, u: bigint, list: Ribbon[], t: number, tall = 0): Node => {
    const h = tall ? Math.max(tall, t + 16) : t >= INSIDE ? t : LABEL + Math.max(t, u ? 1 : 9);
    return { id, u, ribbons: list, t, h, band: tall ? (h - t) / 2 : t >= INSIDE ? 0 : LABEL, y: 0, at: 0 };
  };
  const stacked = (list: Ribbon[]) => list.reduce((height, ribbon) => height + ribbon.t, 0) + 2 * Math.max(0, list.length - 1);
  const kinds = kindOrder.map(kind => node(kind, byKind.get(kind)?.u ?? 0n, [], thick(byKind.get(kind)?.u ?? 0n)));
  const who = [...lead, ...(rest ? ["rest"] : [])].map(pid => { const mine = left.filter(g => g.a === pid).sort((x, y) => at(x.b) - at(y.b)); return node(pid, byWho.get(pid)!.u, mine, stacked(mine)); });
  const wallets = Object.keys(ends).map(end => { const mine = right.filter(g => g.b === end).sort((x, y) => at(x.a) - at(y.a)); return node(end, byEnd.get(end)?.u ?? 0n, mine, stacked(mine), 64); });
  const need = (list: Node[], air: number) => list.reduce((height, item) => height + item.h, 0) + air * Math.max(0, list.length - 1);
  const H = Math.ceil(Math.max(need(who, 10), need(kinds, 12), need(wallets, 14), 120));
  for (const list of [who, kinds, wallets]) place(list, H);
  // Where each ribbon meets its two nodes: stacked in the order of the other side, so ribbons cross as little as they can.
  for (const item of who) { let y = item.at; for (const g of item.ribbons) { g.y0 = y; y += g.t + 2; } }
  for (const item of wallets) { let y = item.at; for (const g of item.ribbons) { g.y1 = y; y += g.t + 2; } }
  for (const item of kinds) {
    let y = item.at; for (const person of who) for (const g of person.ribbons) if (g.b === item.id) { g.y1 = y; y += g.t; }
    y = item.at; for (const end of wallets) for (const g of end.ribbons) if (g.a === item.id) { g.y0 = y; y += g.t; }
  }
  const hue = (kind: string) => F.kinds[kind].hue, kindName = (kind: string) => F.kinds[kind].label;
  const go = (patch: Partial<Query>) => href({ ...q, key }, patch), srcOf = (kind: string) => fold && kind === "other" ? "" : kind;
  const whoName = (pid: string) => pid === "rest" ? `${int(rest)} orang lain` : nameOf(D.people.get(pid)!);
  const layer = (name: string, body: unknown) => html`<svg class="lay ${name}" viewBox="0 0 100 ${H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${body}</svg>`;
  const path = (g: Ribbon, title: string, link: string) => html`<a href="${link}" tabindex="-1"><path class="k-${hue(g.kind)}${g.on ? "" : " off"}${g.t < 1 ? " hair" : ""}" d="${ribbonPath(g.y0, g.y1, g.t)}"><title>${title}: ${text(g.u)} ${F.unit}, ${int(count(g.rows))} transaksi</title></path></a>`;
  const bar = (g: Ribbon, y: number) => html`<rect class="k-${hue(g.kind)}${g.on ? "" : " off"}" x="0" width="100" y="${px(y)}" height="${px(g.t)}"/>`;
  const box = (item: Node, dim: boolean) => html`class="nd${item.t >= INSIDE ? " in" : ""}${item.u ? "" : " dry"}${dim ? " dim" : ""}" style="top:${px(item.y)}px;height:${px(Math.max(item.h, 24))}px"`;
  const lit = (list: readonly Ribbon[]) => !some || list.some(g => g.on), none = D.partial[key] ? UNREAD : q.from || q.to ? "tidak ada" : "belum ada";
  return html`<div class="flow ${key}" style="--h:${H}px">
    <div class="fhead"><span>${F.heads[0]}</span><b aria-hidden="true"></b><span>${F.heads[1]}</span><b aria-hidden="true"></b><span>${F.heads[2]}</span></div>
    <div class="fbody">
      <div class="col c-who">${layer("l1", who.flatMap(item => item.ribbons.map(g => bar(g, g.y0))))}
        <ul aria-label="${F.heads[0]}">${who.map(item => { const picked = set?.has(item.id);
          return html`<li><a ${box(item, !lit(item.ribbons))} href="${item.id === "rest" ? href({ ...q, key }, {}, `${key}-orang`) : go({ who: picked ? "" : whoValue(D.people.get(item.id)!) })}"${picked && html` aria-current="true"`} title="${whoName(item.id)}: ${text(item.u)} ${F.unit}"><span>${whoName(item.id)}</span>${nodeMoney(item.u)}</a></li>`; })}</ul></div>
      <div class="gap">${layer("l2", left.map(g => path(g, `${whoName(g.a)}, ${kindName(g.b)}`, go({ ...(g.a !== "rest" && srcOf(g.b) ? { who: whoValue(D.people.get(g.a)!) } : {}), src: srcOf(g.b) }))))}</div>
      <div class="col c-kind">${layer("l3", kinds.flatMap(item => [true, false].flatMap(on => right.filter(g => g.a === item.id && g.on === on).map(g => bar(g, g.y0)))))}
        <ul aria-label="${F.heads[1]}">${kinds.map(item => { const { brief: small } = F.kinds[item.id], src = srcOf(item.id);
          return html`<li><a ${box(item, !lit(right.filter(g => g.a === item.id)))} href="${go({ src: q.src === src ? "" : src })}"${q.src && q.src === src && html` aria-current="true"`} title="${kindName(item.id)}: ${item.u ? `${text(item.u)} ${F.unit}, ${int(byKind.get(item.id)!.hashes.size)} transaksi` : `${none}${D.partial[key] ? "" : " dari orang asli"}`}"><span>${small ? html`<span class="roomy">${kindName(item.id)}</span><span class="tight">${small}</span>` : kindName(item.id)}</span>${item.u ? nodeMoney(item.u) : html`<small>${none}</small>`}</a></li>`; })}</ul></div>
      <div class="gap">${layer("l4", right.map(g => path(g, `${kindName(g.a)}, ${gas ? "" : "wallet "}${ends[g.b].label}`, go({ src: srcOf(g.a), wallet: gas ? "" : g.b }))))}</div>
      <div class="col c-end"><ul aria-label="${F.heads[2]}">${wallets.map(item => { const end = ends[item.id], { held } = D.held[item.id];
        const body = html`${bowl(item, `${key}-${item.id}`, hue)}<span class="el"><b>${end.label}</b>${end.owner && html`<em>milik anggota tim</em>`}${item.u ? html`<span>${gas ? "keluar" : "masuk"} ${nodeMoney(item.u)}</span>` : html`<span>${gas && !D.partial.gas ? "tidak ada yang keluar" : none}</span>`}${!end.owner && html`<small>${held === null ? `isi ${UNREAD}` : html`isi ${drawnMoney(held, F.unit)}`}</small>`}</span>`;
        const cls = `nd end${item.u ? "" : " dry"}${lit(item.ribbons) ? "" : " dim"}`, style = `top:${px(item.y)}px;height:${px(item.h)}px`;
        return html`<li>${gas ? html`<div class="${cls}" style="${style}">${body}</div>` : html`<a class="${cls}" style="${style}" href="${go({ wallet: q.wallet === item.id ? "" : item.id })}"${q.wallet === item.id && html` aria-current="true"`}>${body}</a>`}</li>`; })}</ul></div>
    </div></div>`;
}

// ---------- the time strip ----------
export const PLOT = 112;
export type Bucket = { a: string; b: string; before: boolean };
/** The first record's day to today, in days, weeks (from Monday) or months. At least `min` columns; the ones before the first record say so. */
export function buckets(by: By, first: string, today: string): Bucket[] {
  const start = (day: string) => by === "bulan" ? `${day.slice(0, 7)}-01` : by === "minggu" ? msDay(dayMs(day) - (new Date(dayMs(day)).getUTCDay() + 6) % 7 * DAY) : day;
  const before = (day: string) => by === "bulan" ? start(msDay(dayMs(day) - DAY)) : msDay(dayMs(day) - (by === "minggu" ? 7 : 1) * DAY);
  const out: Bucket[] = [], cap = by === "hari" ? 31 : 12, min = by === "hari" ? 14 : 6;
  let a = start(today), end = today;
  while (out.length < cap && (a >= start(first) || out.length < min)) { out.unshift({ a, b: end, before: end < first }); end = msDay(dayMs(a) - DAY); a = before(a); }
  return out;
}
/** A click cuts to one column; a second click on another column stretches the cut to it; the same column again lets go. */
export function cutTo(q: Query, { a, b }: Bucket, list: readonly Bucket[]): { from: string; to: string } {
  if (!q.from && !q.to) return { from: a, to: b };
  if (q.from === a && q.to === b) return { from: "", to: "" };
  return list.some(item => item.a === q.from && item.b === q.to) ? { from: q.from < a ? q.from : a, to: q.to > b ? q.to : b } : { from: a, to: b };
}
export function ticks(max: bigint): bigint[] {
  for (let base = 1n; ; base *= 10n) for (const m of [1n, 2n, 5n]) if (base * m * 4n >= max) return Array.from({ length: Number(max / (base * m)) }, (_, i) => base * m * BigInt(i + 1));
}
export type Dated = { day: string; u: bigint };
/** [colour class, name, belongs(row)], in stacking order. */
export type Group<T> = readonly [Hue, string, (row: T) => boolean];
/** `all` sets the scale, `rows` are drawn on it. `say`: how an amount reads. `unread`: a day that is not known to be zero. */
export function strip<T extends Dated>({ rows, all, groups, q, by, today, first, say, tick, link, unread = () => false }: {
  rows: readonly Real<T>[]; all: readonly Real<T>[]; groups: readonly Group<T>[]; q: Query; by: By; today: string; first: string;
  say: (units: bigint) => string; tick: (units: bigint, full?: boolean) => string; link?: (cut: { from: string; to: string }) => string; unread?: (day: string) => boolean;
}): SafeHtml {
  const list = buckets(by, first, today), of = (set: readonly Real<T>[], { a, b }: Bucket) => set.filter(row => row.day >= a && row.day <= b);
  const totals = list.map(bucket => sum(of(all, bucket))), max = totals.reduce((most, units) => units > most ? units : most, 0n), peak = totals.indexOf(max);
  // Heights only: a ratio for the drawing, never an amount.
  const high = (units: bigint) => max ? Math.max(units ? 2 : 0, Number(units * 10_000n / max) / 10_000 * PLOT) : 0;
  const label = (bucket: Bucket) => by === "bulan" ? month(bucket.a) : span(bucket.a, bucket.b), monthOf = (day: string) => short(day).split(" ")[1], narrow = list.length > 20;
  const cut = Boolean(link && (q.from || q.to)), marks = list.map(bucket => (!q.to || bucket.a <= q.to) && (!q.from || bucket.b >= q.from)), i0 = marks.indexOf(true), i1 = marks.lastIndexOf(true);
  return html`<div class="strip" style="--n:${list.length};--plot:${PLOT}px">
    <div class="ticks" aria-hidden="true">${max > 0n && ticks(max).map(units => html`<span style="bottom:${px(high(units))}px">${tick(units)}</span>`)}</div>
    <ol>${list.map((bucket, i) => {
      const mine = of(rows, bucket), parts = groups.map(([hue, name, has]) => ({ hue, name, u: sum(mine.filter(has)) })).filter(item => item.u > 0n), u = sum(parts), dark = !bucket.before && unread(bucket.b);
      const tip = `${label(bucket)}: ${bucket.before ? "sebelum catatan pertama" : dark ? "belum terbaca, bukan nol" : !u ? "tidak ada" : `${say(u)}${parts.length > 1 ? ` (${parts.map(item => `${item.name} ${say(item.u)}`).join(", ")})` : ""}`}`;
      const tallest = parts.reduce<(typeof parts)[number] | null>((most, item) => item.u > (most?.u ?? -1n) ? item : most, null), size = (item: (typeof parts)[number]) => high(item.u) - (item === tallest ? 2 * (parts.length - 1) : 0);
      const body = html`<span class="plot">${totals[i] > u && !dark && html`<s style="height:${px(high(totals[i]))}px"></s>`}${!dark && parts.map(item => html`<i class="k-${item.hue}" style="height:${px(Math.max(2, size(item)))}px"></i>`)}${i === peak && max > 0n && !dark && u === max && html`<em style="bottom:${px(high(max))}px">${tick(max, true)}</em>`}</span>
        <b>${by === "hari" ? html`${Number(bucket.a.slice(8))}${(i === 0 || bucket.a.endsWith("-01")) && html`<small>${monthOf(bucket.a)}</small>`}` : by === "bulan" ? monthOf(bucket.a) : html`${Number(bucket.a.slice(8))}-${Number(bucket.b.slice(8))}<small>${[...new Set([bucket.a, bucket.b].map(monthOf))].join("-")}</small>`}</b>`;
      const cls = [bucket.before && "before", dark && "dark", !u && !dark && !bucket.before && "nil", cut && !marks[i] && "out", narrow && i % 5 && "sparse"].filter(Boolean).join(" ");
      return html`<li class="${cls}">${link && !bucket.before ? html`<a href="${link(cutTo(q, bucket, list))}" data-tip="${tip}" aria-label="${tip}">${body}</a>` : html`<span data-tip="${tip}" title="${tip}">${body}</span>`}</li>`; })}</ol>
    ${cut && i0 >= 0 && html`<div class="cut" style="--a:${i0};--w:${i1 - i0 + 1}" aria-hidden="true"></div>`}</div>`;
}
/** The legend's parts, in stacking order. A refund shares the colour of a withdrawal, so it is named with it once there is one. */
export const groupsOf = (key: FlowKey, rows: readonly RealRow[]): Group<MoneyRow>[] => FLOWS[key].legend.map(([hue, name]) =>
  [hue, hue === "cause" && rows.some(row => row.kind === "cause_refund") ? "Penarikan dan refund cause" : name, row => FLOWS[key].kinds[row.kind].hue === hue]);
export const legend = (groups: readonly Group<MoneyRow>[], note: string) => html`<ul class="legend">${groups.map(([hue, name]) => html`<li><i class="k-${hue}"></i>${name}</li>`)}<li class="muted">${note}</li></ul>`;
