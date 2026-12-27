// The drawing of the admin's money pages: who the money came from, through what, and where it went (flow). And the days, weeks
// or months the bars above it stand for (buckets), with the colours both share (groupsOf).
import { html, SafeHtml } from "./admin-html.ts";
import { type By, count, DAY, dayMs, type Desk, type FlowKey, FLOWS, href, type Hue, int, isFiltered, type MoneyRow, msDay, nameOf, picker, type Query, type CountedRow, rounded, sum, tally, text, whoSet, whoValue } from "./admin-money-desk.ts";

// ---------- the flow ----------
/** What a name and its amount take above their stream: under each other on a phone, side by side with air on a computer.
 *  `LINE`: one more line of a long name. A stream at least `ROOM` thicker than that carries them itself: the first of a person's streams, all of a kind's. */
export const LABEL = 34, LINE = 15, ROOM = 4;
/** Thinner than this a stream is a hair that says nothing: its node's tip has the amount. */
const HAIR = .6;
export type Ribbon = { a: string; b: string; kind: string; on: boolean; rows: CountedRow[]; u: bigint; t: number; y0: number; y1: number };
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
 * amount, on one scale per drawing. `rows` are already cut to the period. A side has `top` names at most and one line for the
 * rest, nothing for what did not happen; `fold`: the kinds drawn by name instead of the biggest. Every stream says its amount
 * on hover, and every name lists the amounts of its streams on hover and focus, so the keyboard needs no stop per stream.
 */
export function flow(D: Desk, key: FlowKey, rows: readonly CountedRow[], q: Query, { budget, top = 5, fold }: { budget: number; top?: number; fold?: readonly string[] }): SafeHtml {
  if (!rows.length) return html``;
  const F = FLOWS[key], gas = key === "gas", ends = D.ends[key], total = sum(rows), set = whoSet(D, key, q.who), hit = picker(q, set), some = isFiltered({ ...q, from: "", to: "" });
  // A ratio for the drawing only, never an amount.
  const thick = (units: bigint) => total ? Number(units * 1_000_000n / total) / 1_000_000 * budget : 0;
  /** The biggest `top` and whatever the filter asks for; one more than that is no rest of one. */
  const biggest = (keyOf: (row: MoneyRow) => string, asked: (id: string) => boolean) => { const all = tally(rows, keyOf).map(([id]) => id); return { all, lead: all.filter((id, i) => i < top || all.length === top + 1 || asked(id)) }; };
  const kindsOf = biggest(row => row.kind, kind => kind === q.src), named = [...new Set([...(fold ?? kindsOf.lead), ...kindsOf.all.filter(kind => kind === q.src)])].filter(kind => kind !== "other"), others = kindsOf.all.filter(kind => !named.includes(kind));
  const kindKey = (row: MoneyRow) => named.includes(row.kind) ? row.kind : "other";
  const { all: persons, lead } = biggest(row => row.pid, pid => Boolean(set && set.size <= 3 && set.has(pid))), rest = persons.length - lead.length, whoKey = (row: MoneyRow) => lead.includes(row.pid) ? row.pid : "rest";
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
  const kindOrder = [...Object.keys(F.kinds).filter(kind => kind !== "other"), "other"].filter(kind => byKind.has(kind)), at = (kind: string) => kindOrder.indexOf(kind);
  const whoName = (pid: string) => pid === "rest" ? `${int(rest)} orang lain` : nameOf(D.people.get(pid)!), kindName = (kind: string) => F.kinds[kind].label;
  const node = (id: string, name: string, u: bigint, list: Ribbon[], t: number, tall = 0, solid = t): Node => {
    // About 13 letters fit a line beside each other on a phone.
    const label = LABEL + LINE * (Math.ceil(name.length / 15) - 1), fits = solid >= label + ROOM, h = tall ? Math.max(tall, t + 16) : fits ? t : label + Math.max(t, 1);
    return { id, u, ribbons: list, t, h, band: tall ? (h - t) / 2 : fits ? 0 : label, y: 0, at: 0 };
  };
  const stacked = (list: Ribbon[]) => list.reduce((height, ribbon) => height + ribbon.t, 0) + 2 * Math.max(0, list.length - 1);
  const drawn = (list: Ribbon[]) => { const most = list.reduce((big, g) => g.u > big.u ? g : big); return list.filter(g => g.t >= HAIR || g === most || some && g.on); };
  const kinds = kindOrder.map(kind => node(kind, kindName(kind), byKind.get(kind)!.u, [], thick(byKind.get(kind)!.u)));
  const who = [...lead, ...(rest ? ["rest"] : [])].map(pid => { const mine = drawn(left.filter(g => g.a === pid)).sort((x, y) => at(x.b) - at(y.b)); return node(pid, whoName(pid), byWho.get(pid)!.u, mine, stacked(mine), 0, mine[0].t); });
  const wallets = Object.keys(ends).filter(end => byEnd.has(end)).map(end => { const mine = right.filter(g => g.b === end).sort((x, y) => at(x.a) - at(y.a)); return node(end, "", byEnd.get(end)!.u, mine, stacked(mine), 64); });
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
  const hue = (kind: string) => F.kinds[kind].hue, /** From a thousand up no decimals: a phone has no room for them, and the tip has them all. */
    amount = (units: bigint) => html`<span class="amt">${units >= 10_000_000_000n ? int((units + 5_000_000n) / 10_000_000n) : rounded(units)}</span>`;
  const go = (patch: Partial<Query>) => href({ ...q, key }, patch), srcOf = (kind: string) => kind === "other" && others.length > 1 ? "" : kind === "other" ? others[0] : kind;
  /** The whole list under the drawing: on its own page the browser opens the fold around a table a link points to. */
  const whole = (list: "orang" | "jenis") => `${key}-${list}${q.key && "-semua"}`;
  /** "Donasi 0,3, Username 0,05": what a name's streams carry, the hairs that are not drawn too. */
  const inside = (list: readonly Ribbon[], nameIt: (g: Ribbon) => string) => { const by = new Map<string, bigint>(); for (const g of list) by.set(nameIt(g), (by.get(nameIt(g)) ?? 0n) + g.u); return by.size > 1 ? `. ${[...by].sort(([, a], [, b]) => a < b ? 1 : a > b ? -1 : 0).map(([name, u]) => `${name} ${text(u)}`).join(", ")}` : ""; };
  const layer = (name: string, body: unknown) => html`<svg class="lay ${name}" viewBox="0 0 100 ${H}" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`;
  const stream = (g: Ribbon, layerName: string, from: string, names: string, link: string) => html`<a class="rb k-${hue(g.kind)}${g.on ? "" : " off"}${g.t < 1.5 ? " hair" : ""}" href="${link}" tabindex="-1" aria-hidden="true" data-f="${from}" data-tip="${names}: ${text(g.u)} ${F.unit}, ${int(count(g.rows))} transaksi" style="--y:${px(Math.max(34, (g.y0 + g.y1 + g.t) / 2))}px">${layer(layerName, html`<path d="${ribbonPath(g.y0, g.y1, g.t)}"/>`)}</a>`;
  const bar = (g: Ribbon, y: number) => html`<rect class="k-${hue(g.kind)}${g.on ? "" : " off"}" x="0" width="100" y="${px(y)}" height="${px(Math.max(g.t, 1))}"/>`;
  const lit = (list: readonly Ribbon[]) => !some || list.some(g => g.on), ways = (list: readonly Node[], id: string, side: string) => `${side}${list.findIndex(item => item.id === id)}`;
  /** A name with its amount: a link that filters, and says its streams. */
  /** What a filter lit of it stands beside its name: the whole is in the tip. */
  const litPart = (list: readonly Ribbon[], whole: bigint) => some ? list.reduce((total, g) => g.on ? total + g.u : total, 0n) || whole : whole;
  const label = (item: Node, id: string, name: string, link: string, on: boolean, dim: boolean, tip: string, u: bigint) => html`<li><a class="nd${item.band ? "" : " in"}${dim ? " dim" : ""}" data-n="${id}" href="${link}"${on && html` aria-current="true"`} data-tip="${tip}" aria-label="${tip}" style="top:${px(item.y)}px;height:${px(item.h)}px;--b:${item.band}px"><span class="lb"><span class="nm">${name}</span>${amount(u)}</span></a></li>`;
  return html`<div class="flow ${key}" style="--h:${H}px">
    <div class="fhead"><span>${F.heads[0]}</span><b aria-hidden="true"></b><span>${F.heads[1]}</span><b aria-hidden="true"></b><span>${F.heads[2]}</span></div>
    <div class="fbody">
      <div class="col c-who">${layer("l1", who.flatMap(item => item.ribbons.map(g => bar(g, g.y0))))}
        <ul aria-label="${F.heads[0]}">${who.map((item, i) => { const picked = Boolean(set?.has(item.id)), mine = left.filter(g => g.a === item.id);
          return label(item, `w${i}`, whoName(item.id), item.id === "rest" ? href({ ...q, key }, {}, whole("orang")) : go({ who: picked ? "" : whoValue(D.people.get(item.id)!) }), picked, !lit(mine), `${whoName(item.id)}: ${text(item.u)} ${F.unit}${inside(mine, g => kindName(g.b))}`, litPart(mine, item.u)); })}</ul></div>
      <div class="gap g1">${who.flatMap(item => item.ribbons).map(g => stream(g, "l2", `${ways(who, g.a, "w")} ${ways(kinds, g.b, "k")}`, `${whoName(g.a)}, ${kindName(g.b)}`, go({ ...(g.a !== "rest" && srcOf(g.b) ? { who: whoValue(D.people.get(g.a)!) } : {}), src: srcOf(g.b) })))}</div>
      <div class="col c-kind">${layer("l3", kinds.flatMap(item => [true, false].flatMap(on => right.filter(g => g.a === item.id && g.on === on).map(g => bar(g, g.y0)))))}
        <ul aria-label="${F.heads[1]}">${kinds.map((item, i) => { const src = srcOf(item.id), mine = right.filter(g => g.a === item.id), on = Boolean(q.src) && q.src === src;
          const parts = item.id === "other" && others.length > 1 ? `. ${tally(rows.filter(row => others.includes(row.kind)), row => row.kind).map(([kind, { u }]) => `${kindName(kind)} ${text(u)}`).join(", ")}` : inside(mine, g => ends[g.b].label);
          return label(item, `k${i}`, kindName(item.id), src ? go({ src: on ? "" : src }) : href({ ...q, key }, {}, whole("jenis")), on, !lit(mine), `${kindName(item.id)}: ${text(item.u)} ${F.unit}, ${int(byKind.get(item.id)!.hashes.size)} transaksi${parts}`, litPart(mine, item.u)); })}</ul></div>
      <div class="gap g2">${right.map(g => stream(g, "l4", `${ways(kinds, g.a, "k")} ${ways(wallets, g.b, "e")}`, `${kindName(g.a)}, ${gas ? "" : "wallet "}${ends[g.b].label}`, go({ src: srcOf(g.a), wallet: gas ? "" : g.b })))}</div>
      <div class="col c-end"><ul aria-label="${F.heads[2]}">${wallets.map((item, i) => { const end = ends[item.id], tip = `${end.label}: ${text(item.u)} ${F.unit} ${gas ? "keluar" : "masuk"}${inside(item.ribbons, g => kindName(g.a))}`;
        const body = html`${bowl(item, `${key}-${item.id}`, hue)}<span class="el"><b>${end.label}</b>${end.owner && html`<em>milik anggota tim</em>`}<span><span class="roomy">${gas ? "keluar" : "masuk"} </span>${amount(litPart(item.ribbons, item.u))}</span></span>`;
        const at = html`class="nd end${lit(item.ribbons) ? "" : " dim"}" data-n="e${i}" data-tip="${tip}" style="top:${px(item.y)}px;height:${px(item.h)}px"`;
        return html`<li>${gas ? html`<div ${at}>${body}</div>` : html`<a ${at} aria-label="${tip}" href="${go({ wallet: q.wallet === item.id ? "" : item.id })}"${q.wallet === item.id && html` aria-current="true"`}>${body}</a>`}</li>`; })}</ul></div>
    </div></div>`;
}

// ---------- the days ----------
export type Bucket = { a: string; b: string };
/** The days, weeks (from Monday) or months from `first` to `last`: the newest 31 or 12 of them. */
export function buckets(by: By, first: string, last: string): Bucket[] {
  const start = (day: string) => by === "bulan" ? `${day.slice(0, 7)}-01` : by === "minggu" ? msDay(dayMs(day) - (new Date(dayMs(day)).getUTCDay() + 6) % 7 * DAY) : day, out: Bucket[] = [];
  for (let a = start(last), b = last; out.length < (by === "hari" ? 31 : 12) && a >= start(first); b = msDay(dayMs(a) - DAY), a = start(b)) out.unshift({ a, b });
  return out;
}
/** [colour class, name, belongs(row)], in stacking order. */
export type Group<T> = readonly [Hue, string, (row: T) => boolean];
/** The legend's parts, in stacking order. A refund shares the colour of a withdrawal, so it is named with it once there is one. */
export const groupsOf = (key: FlowKey, rows: readonly CountedRow[]): Group<MoneyRow>[] => FLOWS[key].legend.map(([hue, name]) =>
  [hue, hue === "cause" && rows.some(row => row.kind === "cause_refund") ? "Fee dari donasi dan refund" : name, row => FLOWS[key].kinds[row.kind].hue === hue]);
