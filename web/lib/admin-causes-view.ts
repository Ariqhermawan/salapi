// The admin panel's page about causes (admin.salapi.app/?section=causes): every cause, what it raised, and what Salapi may do
// about it.
import { CAUSE_CATEGORIES } from "./cause-categories.ts";
import { causeShell, notice as line, when } from "./admin-cause-frame.ts";
import { controlKey, type ControlAction, type ControlRow } from "./cause-controls.ts";
import type { AdminCause, AdminCausesData } from "./admin-causes.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import { bars, choices, explorer, scrollRows, tiles, type Tile } from "./admin-kit.ts";
import { brief, dated, int, onBar, rounded, SEGMENT, sum, text } from "./admin-money-desk.ts";
import { isCounted, wibDay } from "./admin-users.ts";
import type { AdminViewer } from "./admin-view.ts";

// ---------- words ----------
/** A category in one word, for a bar as narrow as a phone's. One the app does not know is written as the contract has it. */
const CATEGORY: Record<string, string> = { Community: "Komunitas", Medical: "Kesehatan", "Disaster relief": "Bencana", Education: "Pendidikan", Family: "Keluarga", "Care & meals": "Makanan", "Animal care": "Hewan",
  "Volunteer action": "Relawan", "Creator support": "Kreator", Housing: "Rumah", Environment: "Lingkungan", "Clean water": "Air bersih" };
const categoryName = (category: string) => Object.hasOwn(CATEGORY, category) ? CATEGORY[category] : category;
const hidden = (cause: AdminCause) => cause.unlisted || !!cause.control?.hidden;
type Status = { id: string; label: string; about: string; has(cause: AdminCause): boolean };
const STATUS: readonly Status[] = [
  { id: "aktif", label: "Aktif", about: "Terlihat di daftar dan menerima donasi.", has: cause => cause.state === "funding" && !cause.control?.held && !hidden(cause) },
  { id: "ditahan", label: "Ditahan", about: "Tidak ada donasi masuk dan tidak ada uang keluar sampai dibuka lagi. Refund tetap jalan.", has: cause => !!cause.control?.held },
  { id: "dijeda", label: "Dijeda penggalang", about: "Penggalang menghentikan donasi untuk sementara.", has: cause => cause.state === "paused" },
  { id: "selesai", label: "Selesai", about: "Penggalangannya berakhir, dananya sudah cair, sedang kembali ke donatur, atau kontrak lamanya tidak menerima donasi lagi.", has: cause => cause.state === "archived" || cause.state === "ended" || cause.state === "paid" || cause.state === "refunding" },
  { id: "tersembunyi", label: "Disembunyikan", about: "Tidak muncul di daftar, tetapi halamannya tetap terbuka lewat link. Yang belum berakhir masih bisa menerima donasi.", has: hidden },
  { id: "beku", label: "Dibekukan di kontrak", about: "Dihentikan permanen di Stellar. Donatur bisa mengambil kembali bagiannya.", has: cause => cause.state === "frozen" },
  { id: "semua", label: "Semua", about: "Semua cause dari semua kontrak, termasuk yang lama.", has: () => true },
];
const STATE: Record<AdminCause["state"], readonly [string, string]> = { funding: ["Menerima donasi", "ok"], paused: ["Dijeda penggalang", ""], archived: ["Arsip, donasi ditutup", ""], ended: ["Berakhir", ""], paid: ["Sudah cair", ""], refunding: ["Refund terbuka", ""], frozen: ["Dibekukan di kontrak", "bad"] };
const SORTS = [["terbaru", "Terbaru"], ["terkumpul", "Terbanyak terkumpul"], ["laporan", "Paling banyak laporan"]] as const;
const DID: Record<ControlAction, readonly [string, string]> = { hold: ["menahan", "Cause ini sekarang ditahan."], release: ["membuka lagi", "Cause ini dibuka lagi."],
  hide: ["menyembunyikan", "Cause ini tidak muncul lagi di daftar."], show: ["menampilkan lagi", "Cause ini tidak lagi disembunyikan Salapi."] };

// ---------- the address ----------
export type CauseNotice = "updated" | "same" | "changed" | "reason" | "unavailable";
type Query = { status: string; category: string; q: string; sort: string; chart: string; show: number };
const STEP = 40, USUAL: Query = { status: "aktif", category: "", q: "", sort: "terbaru", chart: "uang", show: STEP };
/** Whatever does not fit is dropped, never an error page. */
function readQuery(params: URLSearchParams): Query {
  const get = (name: string) => (params.get(name) ?? "").trim(), one = (name: string, ids: readonly string[], usual: string) => ids.includes(get(name)) ? get(name) : usual, show = get("tampil");
  return { status: one("status", STATUS.map(item => item.id), USUAL.status), category: get("kategori").slice(0, 40), q: get("q").replace(/^@/, "").slice(0, 80), sort: one("urut", SORTS.map(([id]) => id), USUAL.sort),
    chart: one("grafik", ["uang", "aktif"], USUAL.chart), show: /^\d{1,4}$/.test(show) ? Math.max(STEP, Number(show)) : STEP };
}
const NAMES = { status: "status", category: "kategori", q: "q", sort: "urut", chart: "grafik", show: "tampil" } as const;
/** The page with these filters. Any change but the length starts at the top of the list. */
function url(q: Query, patch: Partial<Query> = {}, more: Record<string, string> = {}): string {
  const next = { ...q, show: STEP, ...patch }, params = new URLSearchParams({ section: "causes" });
  for (const name of Object.keys(NAMES) as (keyof Query)[]) if (next[name] !== USUAL[name]) params.set(NAMES[name], String(next[name]));
  for (const [name, value] of Object.entries(more)) params.set(name, value);
  return `/?${params}`;
}
const anchor = (contractId: string, campaignId: string) => `c-${contractId}-${campaignId}`;
/** Back to the list as it was, at the cause that was changed. */
export function causesHref(from: URLSearchParams, { contractId, campaignId }: { contractId: string; campaignId: string }, notice?: CauseNotice): string {
  const q = readQuery(from);
  return `${url(q, { show: q.show }, { cause: controlKey(contractId, campaignId), ...(notice && { notice }) })}#${anchor(contractId, campaignId)}`;
}

// ---------- one cause ----------
function noticeOf(notice: string | null, last: ControlRow | undefined): SafeHtml | "" {
  return notice === "updated" ? line(`Tersimpan. ${last ? DID[last.action][1] : ""}`)
    : notice === "same" ? line("Tidak ada yang diubah: cause ini memang sudah begitu.")
    : notice === "changed" ? line("Belum diubah: ada tindakan lain sesudah halamanmu dibuka. Yang berlaku sekarang ada di sini.", true)
    : notice === "reason" ? line("Belum ditahan. Tulis alasannya, minimal 5 huruf.", true)
    : notice === "unavailable" ? line("Belum tersimpan. Cek statusnya sebelum mencoba lagi.", true) : "";
}
const who = ({ actorId }: ControlRow, { admins }: AdminCausesData) => admins.has(actorId.toLowerCase()) ? `@${admins.get(actorId.toLowerCase())}` : "admin";

const isV5 = ({ routeId }: AdminCause) => routeId.startsWith("v5-");
/** What the contract does while the cause is held, for the money that waits in it. */
const lapse = (cause: AdminCause) => cause.refundsAt && `mulai ${dated(wibDay(cause.refundsAt))} donatur bisa mengambil uangnya sebagai refund dan penggalang tidak bisa mencairkannya lagi${cause.refundsUnless ? `, kecuali ${cause.refundsUnless}` : ""}`;

function manage(cause: AdminCause, back: string, open: boolean): SafeHtml {
  const { control, routeId, contractId, campaignId } = cause, v5 = isV5(cause), ends = lapse(cause);
  const form = (action: ControlAction, about: string, button: SafeHtml, reason?: SafeHtml) => html`<form method="post" action="${back}"><p>${about}</p>
      <input type="hidden" name="contract" value="${contractId}"><input type="hidden" name="campaign" value="${campaignId}"><input type="hidden" name="action" value="${action}"><input type="hidden" name="step" value="${(action === "hold" || action === "release" ? control?.held : control?.hidden)?.id ?? 0}">${reason ?? html`<input type="hidden" name="reason" value="">`}${button}</form>`;
  return html`<details class="act" id="k-${routeId}"${open && html` open data-as="1"`}><summary class="button ghost small" aria-label="Kelola ${cause.title}">Kelola</summary><div class="ab">
    ${control ? html`<div class="two">${control.held
      ? form("release", "Donasi, penarikan, fee, dan tip jalan lagi begitu cause ini dibuka.", html`<button class="button">Buka lagi</button>`)
      : form("hold", "Selama ditahan, tidak ada donasi baru dan tidak ada uang keluar: penarikan, fee, dan tip berhenti. Refund ke donatur tetap jalan. Di Stellar tidak ada yang berubah, jadi cause ini bisa dibuka lagi, tetapi tenggat di kontraknya tetap berjalan" + (ends ? `: ${ends}.` : "."), html`<button class="button hold">Tahan cause</button>`,
        html`<label>Alasan, hanya untuk tim<input name="reason" required minlength="5" maxlength="300" data-keep autocomplete="off" placeholder="Contoh: fotonya milik orang lain"></label>`)}
    ${control.hidden
      ? form("show", `Disembunyikan Salapi sejak ${when(control.hidden.at)}.${cause.unlisted ? " Penggalang juga menyembunyikannya sendiri, jadi cause ini tetap tidak muncul." : " Cause ini akan muncul lagi di daftar."}`, html`<button class="button ghost">Tampilkan lagi</button>`)
      : form("hide", `Cause ini hilang dari Beranda dan daftar Donasi. Halamannya tetap terbuka lewat link${cause.state === "funding" && !control.held ? " dan donasi tetap bisa masuk" : ""}.${cause.unlisted ? " Penggalang sudah menyembunyikannya sendiri." : ""}`, html`<button class="button ghost">Sembunyikan dari daftar</button>`)}</div>`
      : html`<p>Status cause ini belum terbaca, jadi belum bisa diubah. Muat ulang halaman ini.</p>`}
    <details class="ice"><summary>Bekukan permanen di kontrak</summary>${cause.state === "frozen" ? html`<p>Cause ini sudah dibekukan di kontrak. Itu tidak bisa dibatalkan.</p>`
      : !v5 ? html`<p>Kontrak cause ini (${routeId.split("-")[0]}) tidak punya fungsi bekukan. Yang bisa dilakukan adalah menahannya di Salapi.</p>`
      : html`<p>Donasi, penarikan, dan bukti berhenti selamanya, dan donatur bisa mengambil kembali bagiannya selama satu tahun. Ini tidak bisa dibatalkan, jadi tahan dulu cause-nya kalau belum yakin. Tidak ada tombol di sini: kuncinya hanya ada di komputer pemilik, dan perintahnya dijalankan dari sana.</p>
        <p>${cause.reports?.length ? html`<a href="/?section=cause-reports&amp;report=${cause.reports[0]}#bekukan">Lihat perintahnya di halaman laporan</a>`
        : html`Belum ada laporan terbuka untuk cause ini. <a href="https://github.com/Ariqhermawan/salapi/blob/main/docs/operations/cause-v5-money-rules.md#stopping-a-cause-for-good" target="_blank" rel="noopener noreferrer">Lihat perintahnya di panduan ↗</a>`}</p>`}</details>
  </div></details>`;
}

/** `notice`: what the last form did, only on the cause it was about; null on every other. */
function causeRow(cause: AdminCause, at: number, { viewer, data, q, notice, now }: { viewer: AdminViewer; data: AdminCausesData; q: Query; notice: SafeHtml | "" | null; now: string | null }): SafeHtml {
  const { organizer, control, reports } = cause, held = control?.held;
  // A ratio for the bar only, never an amount.
  const part = cause.goal > 0n ? Number(cause.raised * 100n / cause.goal) : 0, [state, tone] = STATE[cause.state];
  // "Menerima donasi" goes without saying in the list of active ones, and is not so while the cause is held.
  const pills = [held && ["Ditahan", "amber"], !control && ["Ditahan atau tidak: belum terbaca", ""], (cause.state !== "funding" || control && !held && q.status !== "aktif") && [state, tone], control?.hidden && ["Disembunyikan Salapi", ""], cause.unlisted && ["Disembunyikan penggalang", ""]].filter(pill => !!pill);
  return html`<li id="${anchor(cause.contractId, cause.campaignId)}" class="${[held && "held", notice !== null && "now"].filter(Boolean).join(" ")}" style="--i:${Math.min(at, 8)}">
    ${cause.photo ? html`<img class="ph" src="${cause.photo}" alt="" width="56" height="56" loading="lazy" decoding="async">` : html`<span class="ph" aria-hidden="true">${categoryName(cause.category).slice(0, 1)}</span>`}
    <div class="id1"><a class="ti" href="${viewer.appUrl}/cause/${cause.routeId}" target="_blank" rel="noopener noreferrer">${cause.title}<span aria-hidden="true"> ↗</span></a>
      <p>${categoryName(cause.category)} · ${organizer.userId ? html`<a href="/?user=${organizer.userId}">${organizer.username ? `@${organizer.username}` : brief(organizer.wallet)}</a>` : explorer(organizer.wallet.startsWith("C") ? "contract" : "account", organizer.wallet)}${organizer.segment && organizer.segment !== "real" && ` (${SEGMENT[organizer.segment]})`} · <span class="nb">${cause.routeId}</span></p>
      ${(pills.length || !!reports?.length) && html`<p class="pl">${pills.map(([label, tone]) => html`<span class="ps ${tone}">${label}</span>`)}${!!reports?.length && html`<a class="ps bad" href="/?section=cause-reports${reports.length === 1 && html`&amp;report=${reports[0]}`}">${int(reports.length)} laporan terbuka →</a>`}</p>`}</div>
    <div class="mo"><p><b>${text(cause.raised)}</b> dari ${text(cause.goal)} ${cause.asset}</p><p class="pr"><span class="pg" aria-hidden="true"><i style="width:${Math.min(100, part)}%"></i></span>${int(part)}%</p>
      <p>${int(cause.donors)} donatur · ${cause.deadline ? html`<span class="nb">sampai ${dated(wibDay(cause.deadline))}</span>` : "tanpa batas"} · <span class="nb">ditarik ${text(cause.withdrawn)}</span></p></div>
    ${held && html`<p class="why"><b>Ditahan oleh ${who(held, data)}</b>, ${when(held.at)}: ${held.reason}${cause.refundsAt && html`<span>Tenggat di kontrak tetap berjalan: ${lapse(cause)}.</span>`}</p>`}
    ${notice}
    ${manage(cause, url(q, { show: q.show }), (now === "reason" || now === "unavailable") && notice !== null)}
  </li>`;
}

// ---------- the page ----------
export function renderCausesPage(viewer: AdminViewer, data: AdminCausesData, params: URLSearchParams): { title: string; status: 200 | 503; body: SafeHtml } {
  const q = readQuery(params), all = data.causes ?? [], asked = params.get("cause"), notice = params.get("notice"), keyOf = (cause: AdminCause) => controlKey(cause.contractId, cause.campaignId);
  const focus = all.find(cause => keyOf(cause) === asked), said = noticeOf(notice, data.log?.find(row => controlKey(row.contractId, row.campaignId) === asked));
  const page = (body: SafeHtml) => ({ title: "Cause · Salapi Admin", status: data.causes ? 200 : 503, body: causeShell(viewer, "causes", "Cause", "Uang dan status dari Stellar, paling lama 1 menit lalu. Laporan dan status ditahan selalu yang terbaru.",
    html`${data.problems.length > 0 && html`<div class="notice warn" role="status">${data.problems.map(line => html`<p>${line}</p>`)}<p><a href="${url(q)}">Coba lagi</a></p></div>`}${!focus && said}${body}${log(data)}`) }) as const;
  if (!data.causes) return page(html``);

  // Money is what everybody who counts gave (isCounted), to whoever's cause. A cause counts whoever it is from: donors see all of them.
  const known = all.every(cause => cause.organizer.segment !== null), gifts = data.gifts, least = data.partial ? ", sedikitnya" : "", active = STATUS[0].has, open = all.filter(active), own = open.filter(cause => isCounted(cause.organizer.segment)).length;
  const given = (list: readonly AdminCause[]) => list.flatMap(cause => gifts?.byCause.get(keyOf(cause)) ?? []), usd = (list: readonly AdminCause[]) => sum(given(list).map(({ units }) => ({ u: units })));
  // Without an admin's steps nobody can say what is held or hidden, so these three are never a number then.
  const blind = ({ id }: Status) => (id === "aktif" || id === "ditahan" || id === "tersembunyi") && all.some(cause => !cause.control);
  const lapsing = all.filter(STATUS[1].has).flatMap(cause => cause.refundsAt ?? []).sort()[0], unread = { text: "?", note: "Belum terbaca" } as const;
  const figures: Tile[] = [
    { key: "cause-aktif", label: `Aktif${least}`, href: url(USUAL), tone: "blue", ...(!blind(STATUS[0]) ? { text: int(open.length), note: !known ? "Pemiliknya belum terbaca" : own === open.length ? `${int(new Set(open.map(cause => cause.organizer.wallet)).size)} penggalang` : `${int(own)} milik orang asli dan tim, ${int(open.length - own)} akun tes` } : unread) },
    { key: "cause-tahan", label: "Ditahan", href: url(USUAL, { status: "ditahan" }), ...(data.held !== null ? { text: int(data.held), note: !data.held ? "Tidak ada yang ditahan" : lapsing ? `Paling dekat jadi refund: ${dated(wibDay(lapsing))}` : "Uangnya berhenti sampai dibuka lagi", ...(data.held && { tone: "red" as const }) } : unread) },
    { key: "cause-uang", label: `Donasi lewat Salapi${least}`, tone: "green", ...(gifts ? { text: rounded(usd(all)), unit: "USDC", title: `${text(usd(all))} USDC`, note: `${int(given(all).reduce((total, { gifts }) => total + gifts, 0))} donasi dari ${int(new Set(given(all).flatMap(({ donors }) => [...donors])).size)} orang` } : unread) },
    { key: "cause-lapor", label: "Laporan terbuka", href: "/?section=cause-reports", ...(data.reports ? { text: int(data.reports.open), note: data.reports.open ? `${int(data.reports.review)} sedang ditinjau` : "Tidak ada yang menunggu", ...(data.reports.open && { tone: "red" as const }) } : unread) },
  ];

  // Each group of buttons counts under the other filters, so a number is what a click on it shows. With causes unread it is at least that, and none is not known.
  const needle = q.q.toLowerCase(), found = all.filter(cause => !needle || (/^v\d-\d+$/.test(needle) ? cause.routeId === needle
    : [cause.title, cause.organizer.username ?? "", cause.routeId].some(value => value.toLowerCase().includes(needle)) || needle.length > 4 && cause.organizer.wallet.toLowerCase().startsWith(needle)));
  const status = STATUS.find(item => item.id === q.status)!, inCategory = (cause: AdminCause) => !q.category || cause.category === q.category, count = (has: (cause: AdminCause) => boolean) => { const n = found.filter(has).length; return !data.partial ? int(n) : n ? `${int(n)}+` : "?"; };
  const categories = [...CAUSE_CATEGORIES, ...new Set(all.map(cause => cause.category))].filter((name, i, names) => names.indexOf(name) === i && all.some(cause => cause.category === name));
  const order = (a: AdminCause, b: AdminCause) => q.sort === "laporan" ? (b.reports?.length ?? 0) - (a.reports?.length ?? 0) : q.sort === "terkumpul" ? (a.asset === b.asset ? a.raised < b.raised ? 1 : a.raised > b.raised ? -1 : 0 : a.asset === "USDC" ? -1 : 1) : 0;
  // The cause that was just changed stays in view, also when its new status no longer fits the filter.
  const list = all.filter(cause => cause === focus || found.includes(cause) && status.has(cause) && inCategory(cause)).sort(order), end = Math.max(q.show, focus ? list.indexOf(focus) + 1 : 0), more = list.length - end, near = found.filter(inCategory), others = near.length ? near : found, money = (q.chart === "uang" || blind(STATUS[0])) && !!gifts;
  return page(html`${tiles("Ringkasan cause", figures)}
    ${gifts && html`<p class="quiet">Donasi di angka dan grafik dari orang asli dan akun tim, termasuk admin, dan hanya yang tercatat: gas fee-nya dibayar Salapi${gifts.since && ` (sejak ${dated(gifts.since)})`} atau disertai tip. Dibaca ${when(gifts.readAt)}. Terkumpul di tiap cause di bawah adalah semua donasinya di Stellar, dari siapa pun.</p>`}
    ${(gifts || !blind(STATUS[0])) && categories.length > 0 && html`<section class="card" aria-labelledby="per-kategori"><div class="ch"><h2 id="per-kategori">Per kategori${least}</h2>${blind(STATUS[0]) || !gifts ? html`<span class="muted">${money ? "Donasi (USDC)" : "Cause aktif"}</span>` : choices("Ukuran grafik", [{ label: "Donasi (USDC)", href: url(q, { chart: "uang" }), on: money }, { label: "Cause aktif", href: url(q, { chart: "aktif" }), on: !money }])}</div>
      ${bars({ id: "cause-kategori", label: money ? "Donasi USDC per kategori" : "Cause aktif per kategori", tall: 130, list: categories.map(category => {
        const mine = all.filter(cause => cause.category === category), units = usd(mine), going = mine.filter(active).length, on = category === q.category, none = data.partial && !(money ? units : going);
        // The bar says it in short, what is under it on hover says it exactly.
        return { label: categoryName(category), name: categoryName(category), value: money ? units : BigInt(going), show: none ? "?" : money ? units && units < 10_000_000n ? "<1" : onBar(units) : int(going), tip: none ? `${categoryName(category)}: belum terbaca, bukan nol` : `${categoryName(category)}: ${money ? `${text(units)} USDC` : `${int(going)} cause aktif`}`, on,
          // It opens what it counts: raised is of causes in any status, active of the active ones.
          href: url(q, { category: on ? "" : category, status: money ? "semua" : "aktif" }) };
      }) })}</section>`}
    <section class="cf" aria-label="Saringan">
      ${choices("Kategori", [{ label: "Semua kategori", href: url(q, { category: "" }), on: !q.category, count: blind(status) ? "?" : count(status.has) }, ...categories.map(category => ({ label: categoryName(category), href: url(q, { category }), on: category === q.category, count: blind(status) ? "?" : count(cause => status.has(cause) && cause.category === category) }))])}
      ${choices("Status", STATUS.map(item => ({ label: item.label, href: url(q, { status: item.id }), on: item === status, count: blind(item) ? "?" : count(cause => item.has(cause) && inCategory(cause)) })))}
      <div class="fl"><form class="find" method="get" action="/" role="search" data-now><input type="hidden" name="section" value="causes">${(["status", "category", "sort", "chart"] as const).map(name => q[name] !== USUAL[name] && html`<input type="hidden" name="${NAMES[name]}" value="${q[name]}">`)}
        <input type="search" name="q" value="${q.q}" maxlength="80" placeholder="Judul, @penggalang, atau v5-12" aria-label="Cari cause"><button class="button ghost">Cari</button></form>
        <div class="sorts">${SORTS.map(([id, label]) => html`<a href="${url(q, { sort: id })}"${q.sort === id && html` aria-current="true"`}>${label}</a>`)}</div></div>
      <p class="quiet">${status.about}</p>
    </section>
    ${list.length ? html`<ul class="cz" aria-label="Daftar cause">${list.slice(0, end).map((cause, at) => causeRow(cause, at, { viewer, data, q, notice: cause === focus ? said : null, now: notice }))}</ul>`
      : html`<p class="empty">${blind(status) ? "Status ditahan dan disembunyikan belum terbaca, jadi daftar ini belum bisa disaring begitu." : html`Tidak ada cause ${data.partial && "yang terbaca "}${q.q ? `yang cocok dengan “${q.q}”` : "dengan saringan ini"}.`}${others.length > 0 && html` <a href="${url(q, { status: "semua", category: near.length ? q.category : "" })}">Lihat ${int(others.length)} cause ${near.length && q.category ? `${categoryName(q.category)} ` : ""}di semua status</a>`}</p>`}
    ${more > 0 && html`<p class="mr"><a class="button ghost" href="${url(q, { show: end + STEP })}">Tampilkan ${int(Math.min(STEP, more))} lagi</a> <span class="muted">${int(end)} dari ${int(list.length)}</span></p>`}`);
}

/** What admins did, newest first. */
function log(data: AdminCausesData): SafeHtml | "" {
  const { log: rows, causes } = data;
  if (!rows) return "";
  const titles = new Map(causes?.map(cause => [controlKey(cause.contractId, cause.campaignId), cause]));
  return html`<section class="card" aria-labelledby="riwayat"><div class="ch"><h2 id="riwayat">Riwayat tindakan</h2>${rows.length > 0 && html`<span class="muted">${int(rows.length)} terakhir</span>`}</div>
    ${rows.length ? scrollRows({ id: "riwayat-isi", label: "Riwayat tindakan", rows: rows.map(row => { const cause = titles.get(controlKey(row.contractId, row.campaignId));
      return html`<div class="lg"><p title="${row.reason}"><b>${who(row, data)}</b> ${DID[row.action][0]} <b>${cause?.title ?? `Cause #${row.campaignId}`}</b>${row.reason && html`<span>${row.reason}</span>`}</p><time datetime="${row.at}">${when(row.at)}</time></div>`; }) })
      : html`<p class="muted">Belum ada cause yang ditahan atau disembunyikan.</p>`}</section>`;
}
