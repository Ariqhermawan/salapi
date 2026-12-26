// What the pages about causes share: the list of causes (lib/admin-causes-view.ts) and the queues beside it (reports, reviews
// and comments). Their frame, a notice, a time, the queue of what people wrote, and the look of their rows.
import { html, SafeHtml } from "./admin-html.ts";
import { choices } from "./admin-kit.ts";
import { causeTabs, renderShell, type AdminViewer } from "./admin-view.ts";

/** The frame of every page about causes. */
export const causeShell = (viewer: AdminViewer, current: Parameters<typeof causeTabs>[0], title: string, about: string, body: SafeHtml): SafeHtml => renderShell(viewer, current,
  html`<style>${new SafeHtml(CAUSE_STYLES)}</style><header class="head"><div><h1>${title}</h1><p>${about}</p></div></header>${causeTabs(current)}${body}`);

/** What the last form did, or what could not be read. */
export const notice = (text: string, warn = false): SafeHtml => html`<p class="notice${warn && " warn"}" role="status">${text}</p>`;

const TIME = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "26 Des 2026, 14.05 WIB"; nothing for a time nobody can read. */
export const when = (value: string | number): string => Number.isFinite(new Date(value).getTime()) ? `${TIME.format(new Date(value))} WIB` : "";
export const brief = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;

const PAGE = 50;
export type WordsFilter = { cause?: string; state?: "shown" | "hidden"; offset?: number };
/** What people wrote about causes (reviews, comments): newest first, 50 a page, one button each. Hiding only sets a flag; the
 *  app never shows a hidden one, and nobody edits the text. `button` posts back with the filter and page, so the admin stays
 *  where they were. */
export function wordsQueue({ section, noun, example, filter, url, rows, more = false, error = false, invalidCause = false, said }: {
  section: string; noun: string; example: string; filter: WordsFilter; url(filter: WordsFilter): string;
  rows: readonly { cause: SafeHtml; about: string; text: string; hiddenAt: string | null; createdAt: string; button: SafeHtml }[];
  more?: boolean; error?: boolean; invalidCause?: boolean; said?: string;
}): SafeHtml {
  const offset = filter.offset ?? 0, state = (label: string, state: WordsFilter["state"]) => ({ label, href: url({ cause: filter.cause, state }), on: filter.state === state });
  return html`${said === "updated" ? notice("Tersimpan.") : said === "unavailable" ? notice("Belum tersimpan. Muat ulang dan coba lagi.", true) : ""}
    <section class="cf" aria-label="Saringan">${choices(`Status ${noun}`, [state("Semua", undefined), state("Tampil", "shown"), state("Disembunyikan", "hidden")])}
      <form class="find" method="get" action="/" role="search" data-now><input type="hidden" name="section" value="${section}">${filter.state && html`<input type="hidden" name="state" value="${filter.state}">`}
        <input type="search" name="cause" value="${filter.cause ?? ""}" placeholder="Nomor cause, contoh ${example}" aria-label="Nomor cause" pattern="(v[1-9]-)?[1-9][0-9]{0,19}" maxlength="24"><button class="button ghost">Cari</button></form>
      ${invalidCause && notice(`Tulis nomor cause seperti ${example}.`, true)}</section>
    ${error ? html`<p class="empty" role="status">Daftar ${noun} belum terbaca. Tidak ada yang diubah.</p>`
      : rows.length ? html`<ul class="cz qz" aria-label="Daftar ${noun}">${rows.map((row, i) => html`<li style="--i:${Math.min(i, 8)}"><div class="id1"><p class="say">${row.text}</p><p>${row.cause} · ${row.about} · <span class="nb">${when(row.createdAt)}</span></p></div>
        <div class="do">${row.hiddenAt && html`<span class="ps">Disembunyikan ${when(row.hiddenAt)}</span>`}${row.button}</div></li>`)}</ul>`
      : html`<p class="empty">${filter.cause || filter.state ? `Tidak ada ${noun} dengan saringan ini.` : `Belum ada ${noun}.`}</p>`}
    ${(offset > 0 || more) && html`<div class="pager"><span></span><span>${offset > 0 && html`<a href="${url({ ...filter, offset: Math.max(0, offset - PAGE) })}">← Lebih baru</a>`}${more && html`<a href="${url({ ...filter, offset: offset + PAGE })}">Lebih lama →</a>`}</span></div>`}`;
}

const CAUSE_STYLES = `
.head p{max-width:80ch}#isi>.pick{justify-self:start;max-width:100%}.notice p{margin:0}.notice p+p{margin-top:4px}
.ch{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}.ch h2{font-size:17px;font-weight:600}
#cause-kategori .under{font:500 12px/1.2 'Geist',sans-serif;letter-spacing:0;text-transform:none}
.cf{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;justify-items:start}.cf .pick{max-width:100%}.fl{display:flex;align-items:center;justify-content:space-between;gap:10px 18px;flex-wrap:wrap;width:100%}.fl .sorts{margin:0;font-size:13px}.fl .sorts a{padding:6px 10px;white-space:nowrap}
.find{display:flex;gap:8px;flex:1 1 300px;max-width:440px}.find input[type=search]{flex:1;min-width:0;height:38px;padding:0 13px;border:0;border-radius:10px;background:var(--panel);box-shadow:inset 0 0 0 1px rgba(150,172,214,.28);color:var(--ink);font:inherit;color-scheme:dark}.find input::placeholder{color:var(--ink3)}
.cz{list-style:none;margin:0;padding:0;border-radius:18px;background:var(--panel);box-shadow:inset 0 0 0 1px var(--line)}
.cz>li{position:relative;display:grid;grid-template-columns:56px minmax(0,1fr) minmax(230px,300px);gap:4px 16px;align-items:start;padding:16px 116px 16px 18px;border-bottom:1px solid var(--line);scroll-margin-top:16px;animation:rise .35s var(--ease) both;animation-delay:calc(var(--i)*35ms)}.cz>li:last-child{border-bottom:0}
.cz>li>*{min-width:0}.cz p{margin:0;color:var(--ink2);font-size:13px;overflow-wrap:anywhere}.cz .nb{white-space:nowrap}
.cz>.held{box-shadow:inset 3px 0 0 var(--amber);background:linear-gradient(90deg,rgba(245,180,84,.09),transparent 45%)}.cz>.held:first-child{border-top-left-radius:18px}.cz>.held:last-child{border-bottom-left-radius:18px}.cz>.now{background-color:rgba(122,162,255,.07)}
.ph{display:grid;place-items:center;width:56px;height:56px;border-radius:12px;object-fit:cover;background:var(--panel2);color:var(--ink3);font-weight:600;font-size:18px}
.id1{display:grid;gap:3px}.cz .ti{color:var(--ink);font-weight:600;font-size:15px;line-height:1.35;text-decoration:none;overflow-wrap:anywhere}.ti span{color:var(--ink3);font-weight:400}a.ti:hover{color:var(--blue)}.id1 p a{color:var(--ink2)}.id1 p a:hover{color:var(--blue)}
.cz .pl{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}.ps{padding:3px 9px;border-radius:999px;background:var(--panel2);color:var(--ink2);font-size:12px;font-weight:500;white-space:nowrap}.ps.ok{background:rgba(52,211,153,.13);color:var(--green)}.ps.amber{background:rgba(245,180,84,.16);color:var(--amber)}.ps.bad,.id1 .pl a.bad{background:rgba(229,102,127,.16);color:#ffa9b8;text-decoration:none}.id1 .pl a.bad:hover{background:rgba(229,102,127,.28)}
.mo{display:grid;gap:6px;font-variant-numeric:tabular-nums}.mo b{color:var(--ink);font-size:15px;font-weight:600}.mo .pr{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px}
.pg{height:6px;border-radius:999px;background:var(--panel2);overflow:hidden}.pg i{display:block;height:100%;border-radius:inherit;background:var(--gift);transform-origin:left;animation:fill .7s var(--ease) both;animation-delay:calc(var(--i)*35ms)}@keyframes fill{from{transform:scaleX(0)}}
.cz>li>.why,.cz>li>.notice,.act{grid-column:2/-1}.cz>li>.why{margin-top:6px}.why b{color:var(--amber);font-weight:600}.why span{display:block;margin-top:2px;color:var(--ink2)}.cz>li>.notice{margin:8px 0 0;color:var(--green)}.cz>li>.notice.warn{color:var(--amber)}
.act>summary{position:absolute;top:16px;right:18px;list-style:none;min-height:34px}.act>summary::-webkit-details-marker{display:none}.act>summary::after{content:"";width:6px;height:6px;margin:-3px 2px 0 3px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);transition:transform .2s}.act[open]>summary::after{transform:translateY(3px) rotate(225deg)}.act>summary:hover{background:var(--panel2)}
.ab{display:grid;gap:14px;margin:12px -98px 0 0;padding:16px;border-radius:14px;background:var(--bg);animation:rise .25s var(--ease) both}.two{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px 32px}.two form{display:grid;gap:12px;align-content:start;justify-items:start}
.two label{display:grid;gap:5px;width:100%;color:var(--ink2);font-size:13px}.two label input{width:100%;height:40px;padding:0 12px;border:0;border-radius:10px;background:var(--panel);box-shadow:inset 0 0 0 1px rgba(150,172,214,.28);color:var(--ink);font:inherit}.two label input::placeholder{color:var(--ink3)}
.button.hold{background:var(--amber);color:#241603}.button.hold:hover{background:#ffc774}
.ice{padding-top:12px;border-top:1px solid var(--line);font-size:13px}.ice summary{cursor:pointer;width:max-content;max-width:100%;padding:4px 0;color:var(--ink2)}.ice summary:hover{color:var(--ink)}.ice p{max-width:80ch;margin-top:6px}
.mr{margin:0;display:flex;align-items:center;justify-content:center;gap:12px;font-size:13px}
.lg{display:flex;align-items:center;justify-content:space-between;gap:16px;min-width:0;padding-right:8px}.lg p{min-width:0;margin:0;color:var(--ink2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lg b{color:var(--ink);font-weight:600}.lg p span{display:block;overflow:hidden;text-overflow:ellipsis;color:var(--ink3);font-size:13px}.lg time{flex:none;color:var(--ink3);font-size:13px}
.qz>li{grid-template-columns:minmax(0,1fr) auto;padding:16px 18px;gap:6px 20px}.qz .say{color:var(--ink);font-size:15px;line-height:1.5;white-space:pre-wrap}.qz .clip{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;white-space:normal}.qz .do{display:flex;align-items:center;gap:10px;justify-content:flex-end;flex-wrap:wrap}.qz form{margin:0}.qz .button.small{min-height:34px}
@media (max-width:1180px){#isi .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}#cause-kategori .under{writing-mode:vertical-rl;justify-self:center;align-self:start}}
@media (max-width:900px){.cz>li{grid-template-columns:56px minmax(0,1fr)}.cz .mo{grid-column:2}.two{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.fl .sorts{flex-wrap:nowrap;max-width:100%}.fl .sorts,.cf .pick{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;overscroll-behavior-x:contain}.cz>li{grid-template-columns:48px minmax(0,1fr);gap:8px 12px;padding:16px}.ph{width:48px;height:48px}.cz .mo,.cz>li>.why,.cz>li>.notice,.act{grid-column:1/-1}.act>summary{position:static;display:flex;justify-content:center;min-height:44px}.ab{margin-right:0;padding:14px}
#cause-kategori{gap:2px}#cause-kategori .bar1:not(.strong) b{display:none}.lg{display:grid;gap:0}.qz>li{grid-template-columns:minmax(0,1fr)}.qz .do{justify-content:flex-start}}
`;
