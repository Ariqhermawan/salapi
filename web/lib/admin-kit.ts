// The parts every page of the admin panel (admin.salapi.app) is built from: figures, tiles, bars, period buttons, cards that
// remember being minimised, and lists that scroll. Pure: data in, HTML out. Everything works without a script; with it
// (scripts/admin-panel/client.ts) figures roll, bars move to their new height, and pages change without a reload.
import { html, type SafeHtml } from "./admin-html.ts";

/** A figure as it is written in Indonesian ("9.987,94"). `key` names it: the same key on the next page rolls from the old
 *  value to the new one. The text is the answer; the script only draws it. Exact amounts go in `title`. */
export const fig = (key: string, text: string, { unit = "", title = "" } = {}): SafeHtml =>
  html`<span class="fig"${title && html` title="${title}"`}><span class="nf" data-n="${key}">${text}</span>${unit && html` <small>${unit}</small>`}</span>`;

export type Tone = "blue" | "green" | "red" | "violet" | "plain";
export type Tile = { key: string; label: string; text: string; unit?: string; title?: string; note?: SafeHtml | string; tone?: Tone; href?: string };
/** The figures a page opens with, side by side. Four at most: more is a table. */
export const tiles = (label: string, list: readonly Tile[]): SafeHtml => html`<section class="tiles" aria-label="${label}">${list.map((item, i) => html`<div class="tile spot t-${item.tone ?? "plain"}" style="--i:${i}">
    <span class="tl">${item.href ? html`<a href="${item.href}">${item.label}</a>` : item.label}</span>${fig(item.key, item.text, { unit: item.unit, title: item.title })}${item.note && html`<p>${item.note}</p>`}</div>`)}</section>`;

export type Choice = { label: string; href: string; on: boolean; count?: string };
/** Buttons of which one is on: a period, a kind, a measure. */
export const choices = (label: string, list: readonly Choice[]): SafeHtml => html`<nav class="pick" aria-label="${label}">${list.map(item =>
  html`<a href="${item.href}"${item.on && html` aria-current="true"`}>${item.label}${item.count !== undefined && html` <span>${item.count}</span>`}</a>`)}</nav>`;

export const PERIODS = [["hari-ini", "Hari ini"], ["kemarin", "Kemarin"], ["7-hari", "7 hari"], ["30-hari", "30 hari"], ["semua", "Semua"]] as const;
export type Period = (typeof PERIODS)[number][0];
/** The first and last WIB day (YYYY-MM-DD) of a period, both included. "" is no limit. */
export function periodDays(period: Period, today: string): { from: string; to: string } {
  const ago = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  return period === "semua" ? { from: "", to: "" } : period === "kemarin" ? { from: ago(1), to: ago(1) } : { from: period === "hari-ini" ? today : ago(period === "7-hari" ? 6 : 29), to: today };
}
/** One day back and one on, beside a day that was chosen: for a finger, a bar of thirty is too narrow. None past the ends. */
export function daySteps(day: string, first: string, today: string, to: (day: string) => string, name: (day: string) => string): SafeHtml {
  const by = (days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10), before = by(-1), after = by(1);
  const step = (day: string, words: string, arrow: string) => html`<a href="${to(day)}" aria-label="${words}, ${name(day)}">${arrow}</a>`;
  return html`${(before >= first || after <= today) && html`<nav class="pick" aria-label="Geser hari">${before >= first && step(before, "Hari sebelumnya", "←")}${after <= today && step(after, "Hari berikutnya", "→")}</nav>`}`;
}
export const periodOf = (value: string | null | undefined, usual: Period): Period => PERIODS.find(([id]) => id === value)?.[0] ?? usual;

/** `hue`: a colour class of the money pages (k-tip, k-gift, k-donate …). `value` is only ever drawn; `show` is what is read. */
export type BarPart = { hue: string; value: bigint };
export type Bar = { label: string; name: string; value: bigint; show: string; tip?: string; href?: string; on?: boolean; parts?: readonly BarPart[]; faint?: boolean };
/** Bars beside each other as Catatu draws its weekdays: they share the width, the value stands on top, the tallest (or the
 *  chosen one) is in full colour. Past twelve only the tallest and the chosen say their value; the others say it on hover. */
export function bars({ id, label, list, tall = 150 }: { id: string; label: string; list: readonly Bar[]; tall?: number }): SafeHtml {
  const max = list.reduce((most, bar) => bar.value > most ? bar.value : most, 0n), peak = list.findIndex(bar => max > 0n && bar.value === max), chosen = list.some(bar => bar.on);
  // A ratio for the drawing only, never an amount.
  const share = (value: bigint) => max ? Number(value * 10_000n / max) / 100 : 0, dense = list.length > 12, every = Math.max(1, Math.ceil(list.length / 8));
  // On a phone seven amounts of this length do not fit beside each other: only the tallest or the chosen one stays.
  const long = list.some(bar => bar.show.length > 6);
  return html`<ol class="bars${dense && " dense"}${long && " long"}" id="${id}" aria-label="${label}" style="--tall:${tall}px;--n:${list.length}">${list.map((bar, i) => {
    const strong = chosen ? bar.on : i === peak, tip = bar.tip ?? `${bar.name}: ${bar.show}`;
    const body = html`<b>${bar.value || !dense ? bar.show : ""}</b><span class="stack" style="height:${share(bar.value)}%">${(bar.parts ?? [{ hue: "tip", value: bar.value }]).filter(item => item.value > 0n)
      .map(item => html`<i class="k-${item.hue}" style="flex:${bar.value ? Number(item.value * 10_000n / bar.value) : 0}"></i>`)}</span>`;
    const cls = ["bar1", strong && "strong", !bar.value && "zero", bar.faint && "faint", dense && !strong && "hush", dense && (list.length - 1 - i) % every && "sparse"].filter(Boolean).join(" ");
    return html`<li class="${cls}" style="--i:${i}">${bar.href ? html`<a href="${bar.href}" data-tip="${tip}" aria-label="${tip}"${bar.on && html` aria-current="true"`}>${body}</a>` : html`<span class="col1" data-tip="${tip}" title="${tip}">${body}</span>`}<span class="under" aria-hidden="true">${bar.label}</span></li>`;
  })}</ol>`;
}

/** Cards that are minimised with one click and stay so for this admin, on every device: the server keeps the ids
 *  (lib/server/adminFolds.ts). `folded` comes with the viewer. */
export function foldCard(folded: ReadonlySet<string> | undefined, { id, title, eyebrow = "", aside, tint = "" }: { id: string; title: string; eyebrow?: string; aside?: SafeHtml | string; tint?: string }, body: SafeHtml): SafeHtml {
  const open = !folded?.has(id);
  return html`<details class="card fcard ${tint}" id="${id}" data-fold="${id}"${open && html` open`}><summary><span class="ft">${eyebrow && html`<span class="eyebrow">${eyebrow}</span>`}<span class="h">${title}</span></span>${aside && html`<span class="fa">${aside}</span>`}<span class="mini1"><span class="w-open">Tutup</span><span class="w-shut">Buka</span></span></summary>
    <div class="fb">${body}</div></details>`;
}

/** Rows of one height, `visible` of them in view and the rest a scroll away. The keyboard can scroll it too. */
export const scrollRows = ({ id, label, rows, ids, visible = 5, height = 64 }: { id: string; label: string; rows: readonly SafeHtml[]; ids?: readonly string[]; visible?: number; height?: number }): SafeHtml =>
  html`<div class="scroll" id="${id}" style="--rows:${visible};--row:${height}px"${rows.length > visible && html` tabindex="0" role="region" aria-label="${label}"`}><ul class="rows">${rows.map((row, i) => html`<li${ids && html` id="${ids[i]}"`} style="--i:${Math.min(i, 8)}">${row}</li>`)}</ul></div>`;

/** Copies `value` (an address, a command) with one click. Hidden without a script. */
export const copy = (value: string, what: string): SafeHtml => html`<button type="button" class="copy" data-copy="${value}" aria-label="Salin ${what}" hidden>Salin</button>`;
export const explorer = (kind: "account" | "tx" | "contract", value: string): SafeHtml =>
  html`<a class="ex" href="https://stellar.expert/explorer/testnet/${kind}/${value}" target="_blank" rel="noopener noreferrer" aria-label="Buka ${value.slice(0, 6)}…${value.slice(-4)} di Stellar Expert">${value.slice(0, 4)}…${value.slice(-4)} ↗</a>`;

export const KIT_STYLES = `
:root{--tip:#5b8cff;--gift:#2eb599;--cause:#b42c92;--donate:#e5667f;--user:#a462f0;--etc:#7f8fae;--spring:cubic-bezier(.34,1.3,.64,1);--ease:cubic-bezier(.22,1,.36,1)}
.k-tip{--c:var(--tip)}.k-gift{--c:var(--gift)}.k-cause{--c:var(--cause)}.k-donate{--c:var(--donate)}.k-user{--c:var(--user)}.k-etc{--c:var(--etc)}
.fig{white-space:nowrap;font-variant-numeric:tabular-nums}.fig small{font-size:.5em;font-weight:500;color:var(--ink2);letter-spacing:0}number-flow{--number-flow-mask-height:.12em;margin-block:-.25em;line-height:1}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.tile{position:relative;container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-content:start;padding:18px 20px;border-radius:18px;background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden;min-width:0;animation:rise .5s var(--ease) both;animation-delay:calc(var(--i)*50ms)}
.tile .tl{font-size:13px;color:var(--ink2);font-weight:500}.tile .tl a{color:inherit;text-decoration:none}.tile .tl a::after{content:"";position:absolute;inset:0;border-radius:18px}.tile:has(.tl a:hover){box-shadow:inset 0 0 0 1px rgba(122,162,255,.45)}
/* As large as the card has room for: "12.345,67 USDC" is never cut. */
.tile .fig{white-space:normal;font-size:clamp(18px,14cqi,36px);line-height:1.05;font-weight:600;letter-spacing:-.03em}.tile .nf{white-space:nowrap}.tile p{margin:0;font-size:13px;color:var(--ink3);position:relative;z-index:1;pointer-events:none}.tile p :is(a,button,[title]){pointer-events:auto}
.t-blue .fig{color:#b9ccff}.t-green .fig{color:#6fe3bd}.t-red .fig{color:#ffa9b8}.t-violet .fig{color:#cdbcff}
.spot::before{content:"";position:absolute;inset:0;border-radius:inherit;background:radial-gradient(260px circle at var(--mx,50%) var(--my,0%),rgba(122,162,255,.14),transparent 70%);opacity:0;transition:opacity .25s;pointer-events:none}.spot:hover::before{opacity:1}
.whens{display:flex;flex-wrap:wrap;gap:8px}.pick{display:inline-flex;flex-wrap:wrap;gap:2px;padding:4px;border-radius:12px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}
.pick a{padding:6px 12px;border-radius:9px;color:var(--ink2);text-decoration:none;font-size:13px;font-weight:500;white-space:nowrap;transition:background .15s,color .15s}.pick a:hover{color:var(--ink)}.pick a[aria-current]{background:var(--action);color:#fff}.pick a span{font:500 11px var(--mono)}
.bars{display:flex;gap:clamp(3px,.8vw,10px);margin:0;padding:0;list-style:none}.bars.dense{gap:3px}
.bar1{flex:1 1 0;min-width:0;max-width:120px;display:grid;grid-template-rows:var(--tall) auto;gap:8px;text-align:center}.dense .bar1{max-width:none}
.bar1>a,.bar1>.col1{position:relative;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;gap:6px;min-width:0;padding-top:20px;color:inherit;text-decoration:none;border-radius:8px}.bar1>a:hover,.bar1>.col1:hover{background:rgba(122,162,255,.07)}
/* The value stands in the room above the bar and takes nothing from it: a bar's height is its amount alone. One wider than its bar leans away from the card's edge. */
.bar1 b{flex:none;min-width:100%;align-self:center;position:relative;z-index:1;font:600 13px/1 var(--mono);color:var(--ink2);white-space:nowrap}.bar1.strong b{color:var(--ink)}.hush b{display:none}.bars li:first-child b,.dense li:nth-child(-n+3) b{align-self:flex-start}.bars li:last-child b,.dense li:nth-last-child(-n+3) b{align-self:flex-end}
.stack{flex:none;display:flex;flex-direction:column-reverse;min-height:3px;border-radius:5px 5px 0 0;overflow:hidden;opacity:.42;transform-origin:bottom;transition:opacity .2s;animation:grow .6s var(--spring) both;animation-delay:calc(var(--i)*min(90ms,900ms/var(--n)))}
.stack i{display:block;background:var(--c);min-height:1px}.strong .stack{opacity:1}a:hover .stack,.col1:hover .stack{opacity:.8}.strong a:hover .stack{opacity:1}.zero .stack{background:var(--line);opacity:1}.faint .stack{opacity:.35}
.under{font:500 11px/1.2 var(--mono);color:var(--ink3);text-transform:uppercase;letter-spacing:.04em;white-space:nowrap}.strong .under{color:var(--ink)}.sparse:not(.strong) .under{visibility:hidden}.dense .under{display:flex;justify-content:center;font-size:10px}
[data-tip]::after{content:attr(data-tip);position:absolute;z-index:6;left:50%;bottom:calc(100% + 4px);transform:translate(-50%,4px);width:max-content;max-width:240px;padding:7px 10px;border-radius:9px;background:#26365e;color:var(--ink);font:500 12px/1.4 'Geist',sans-serif;letter-spacing:0;text-transform:none;white-space:normal;text-align:left;box-shadow:0 10px 30px rgba(3,7,18,.5);opacity:0;pointer-events:none;transition:opacity .12s,transform .12s}[data-tip]:hover::after,[data-tip]:focus-visible::after{opacity:1;transform:translate(-50%,0)}
.bars li:nth-child(-n+3) [data-tip]::after{left:0;transform:translate(0,4px)}.bars li:nth-child(-n+3) [data-tip]:hover::after{transform:none}.bars li:nth-last-child(-n+3):not(:nth-child(-n+3)) [data-tip]::after{left:auto;right:0;transform:translate(0,4px)}
/* A finger that opened a day does not leave its words standing over the page. */
@media (hover:none){[data-tip]:not(:focus-visible)::after{display:none}}
/* Thirty bars are narrow: a day's words open away from the nearer edge. */
.dense li:nth-child(-n+11) [data-tip]::after,.dense li:nth-child(-n+11) [data-tip]:is(:hover,:focus-visible)::after{left:0;transform:none}.dense li:nth-last-child(-n+11) [data-tip]::after,.dense li:nth-last-child(-n+11) [data-tip]:is(:hover,:focus-visible)::after{left:auto;right:0;transform:none}
.card{background:var(--panel);border-radius:18px;box-shadow:inset 0 0 0 1px var(--line);padding:20px;min-width:0;scroll-margin-top:16px}
.fcard{padding:0}.fcard>summary{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:16px 20px;cursor:pointer;list-style:none;border-radius:18px;transition:background .15s}.fcard>summary::-webkit-details-marker{display:none}.fcard>summary:hover{background:rgba(122,162,255,.05)}
.ft{display:grid;gap:6px;margin-right:auto}.fcard .h{font-size:17px;font-weight:600;letter-spacing:-.02em}.fa{display:flex;flex-wrap:wrap;gap:6px;color:var(--ink2);font-size:13px}.mini1{padding:5px 11px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line);color:var(--ink2);font-size:12px;font-weight:500}.fcard>summary:hover .mini1{color:var(--ink)}.fcard[open] .w-shut,.fcard:not([open]) .w-open{display:none}
.fb{padding:0 20px 20px}.fcard[open]>.fb{animation:rise .35s var(--ease) both}
.scroll{max-height:calc(var(--rows)*var(--row) + 14px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--panel2) transparent;border-radius:12px}
.rows{margin:0;padding:0;list-style:none}.rows>li{min-height:var(--row);display:grid;align-items:center;border-bottom:1px solid var(--line);animation:rise .35s var(--ease) both;animation-delay:calc(var(--i)*35ms)}.rows>li:last-child{border-bottom:0}
/* React Bits' AnimatedList: a row grows into the list as it is scrolled in, and out of it again. */
@supports (animation-timeline:view()){.scroll .rows>li>*{animation:row linear both;animation-timeline:view()}}
@keyframes row{entry 0%{opacity:.2;scale:.96}entry 80%{opacity:1;scale:1}exit 20%{opacity:1;scale:1}exit 100%{opacity:.2;scale:.96}}
.copy{border:0;padding:3px 9px;border-radius:999px;background:var(--panel2);color:var(--ink2);font:500 12px 'Geist',sans-serif;cursor:pointer}.copy:hover{color:var(--ink)}.ex{font:500 12px var(--mono);text-decoration:none;white-space:nowrap}.ex:hover{text-decoration:underline}
/* Small links take a finger's height without taking the room. */
main :is(.ex,.copy,.more,.who,.stamp a,.quiet a,.notice a){position:relative}main :is(.ex,.copy,.more,.who,.stamp a,.quiet a,.notice a)::after{content:"";position:absolute;inset:-8px 0}
#loading{position:fixed;inset:0 0 auto;height:2px;z-index:20;background:linear-gradient(90deg,transparent,var(--blue),transparent) 0 0/40% 100% no-repeat;opacity:0;pointer-events:none}.busy #loading{opacity:1;animation:slide 1s linear infinite}
#said.on{position:fixed;z-index:20;inset:auto 16px 20px;width:fit-content;margin:0 auto;padding:10px 16px;border-radius:12px;background:#26365e;color:var(--ink);font-size:13px;box-shadow:0 10px 30px rgba(3,7,18,.5);animation:rise .3s var(--ease)}#said:empty{visibility:hidden}
@keyframes grow{from{transform:scaleY(0)}}@keyframes rise{from{opacity:0;transform:translateY(8px)}}@keyframes slide{from{background-position:-60% 0}to{background-position:160% 0}}
::view-transition{pointer-events:none}::view-transition-old(root){animation-duration:.12s}::view-transition-new(root){animation-duration:.22s}
@media (max-width:1180px){.tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.tile{padding:14px}.fcard>summary{display:grid;grid-template-columns:minmax(0,1fr) auto}.mini1{grid-area:1/2}.fa{grid-area:2/1/auto/-1}.tile .fig{font-size:clamp(18px,14cqi,24px)}.bar1 b{font-size:11px}.long .bar1:not(.strong) b{display:none}.button{min-height:44px;justify-content:center}.fcard>summary{padding:14px 16px}.fb{padding:0 16px 16px}.pick a{padding:8px 11px}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;
