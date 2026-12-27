// Server-rendered, script-free HTML for the admin host (admin.salapi.app). Pure:
// data in, document out. Links are relative to that host's "/"; appUrl is the main app.
import { html, SafeHtml } from "./admin-html.ts";
import { KIT_STYLES, bars, choices, explorer, fig, foldCard, periodDays, scrollRows, tiles } from "./admin-kit.ts";
import { ADMIN_SCRIPT } from "./admin-script.ts";
import { DEVICE_KIND_LABEL, browserLabel, lastSeen, osLabel, parseUserAgent, summarizeDevices, type DeviceShare, type UserDevice } from "./admin-devices.ts";
import { CHECK_LABEL, CHECK_PILL, CHECK_TONE, SETUP_STAGES, STAGE_LABEL, type DirectoryIdentity } from "./admin-identity.ts";
import { ACTIVE_TABS, ADMIN_PAGE_SIZE, CHECK_FILTERS, DEFAULT_SEGMENT, NEW_TABS, SEGMENT_FILTERS, SEGMENT_LABEL, SEGMENT_WORDS, SORTS, accountSegment, activationFunnel, dailySignups, providerLabel, filterUsers, inMonth, inPeriod, inSegment, isCounted, matchesUser, monthlySignups, onlyCounted, signupMonths, storedRows, transactedBy, wibDay, wibMonth, withCheck, type ActivationFunnel, type ActiveTab, type AdminAccountRow, type AdminAuthUser, type AdminQuery, type AdminSegment, type AdminSegmentFilter, type AdminSort, type CheckFilter, type DailySignups, type MonthlySignups, type NewTab, type CountedUser, type SnapshotState } from "./admin-users.ts";

export interface AdminPanelData extends AdminViewer {
  users: readonly AdminAuthUser[];
  rows: readonly AdminAccountRow[];
  query: AdminQuery;
  page: number;
  pages: number;
  matches: number;
  adminIds: ReadonlySet<string>;
  /** null = no snapshot yet; undefined = the snapshot read failed. */
  snapshot?: SnapshotState | null;
  now: Date;
  /** Recorded devices by lowercase user id; null = the device table could not be read; absent = no device report. */
  devices?: ReadonlyMap<string, readonly UserDevice[]> | null;
  /** Identity checks and wallet custody (the users carry their own marks, see markIdentity); absent = not shown. */
  identity?: DirectoryIdentity;
}
export type AdminGate = { status: "signin" } | { status: "denied"; userId: string; email: string | null } | { status: "unavailable" };

const TZ = "Asia/Jakarta";
const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, ...options });
const DAY = fmt({ day: "numeric", month: "short", year: "numeric" });
const TIME = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const LONG = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });
const DAY_SHORT = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const SORT_LABEL: Record<AdminSort, string> = { daftar: "Daftar terbaru", masuk: "Terakhir masuk", tx: "Transaksi terbanyak", lama: "Daftar terlama" };
const CHECK_FILTER_LABEL: Record<CheckFilter, string> = { ...CHECK_LABEL, none: "Belum pernah mulai" };
const number = (value: number) => value.toLocaleString("id-ID");
const stamp = (iso: string) => `${DAY.format(new Date(iso))}, ${TIME.format(new Date(iso))} WIB`;
const valid = (iso: string | null | undefined): iso is string => typeof iso === "string" && Number.isFinite(Date.parse(iso));

const NONCE = /^[A-Za-z0-9+/]+={0,2}$/;

/** The admin document. With the request's CSP nonce it carries the panel's script (scripts/admin-panel/client.ts), without
 *  which every page still works. */
export function renderAdminDocument(title: string, body: SafeHtml, nonce?: string | null): string {
  const script = nonce && NONCE.test(nonce) ? html`<script nonce="${nonce}" src="${ADMIN_SCRIPT}" defer></script>` : "";
  return html`<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#0a1224">
<title>${title}</title><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap">
<style>${new SafeHtml(STYLES + KIT_STYLES)}</style>${script}</head><body>${body}</body></html>`.value;
}

export function renderAdminGate(gate: AdminGate, appUrl: string): SafeHtml {
  const card = (eyebrow: string, title: string, content: SafeHtml) => html`<main class="gate"><section class="gate-card">
    <img src="/icon.svg" alt="" width="44" height="44"><span class="eyebrow">${eyebrow}</span><h1>${title}</h1>${content}</section></main>`;
  if (gate.status === "signin") return card("SALAPI ADMIN", "Masuk sebagai admin", html`
    <p>Panel ini hanya untuk akun admin Salapi. Masuk dulu, lalu kamu akan kembali ke sini.</p>
    <a class="button" href="/signin?next=%2F">Masuk</a>`);
  if (gate.status === "denied") return card("AKSES DITOLAK", "Akun ini bukan admin", html`
    <p>${gate.email ? html`Kamu masuk sebagai <strong>${gate.email}</strong>, ` : ""}tapi akun ini belum terdaftar sebagai admin.</p>
    <p class="muted">User ID akun ini:</p><code class="id">${gate.userId}</code>
    <p class="muted">Untuk memberi akses, tambahkan User ID di atas ke <code>SALAPI_ADMIN_USER_IDS</code> di Vercel, lalu deploy ulang.</p>
    <div class="gate-actions"><a class="button" href="/signin?next=%2F">Masuk dengan akun lain</a><a class="button ghost" href="${appUrl}">Kembali ke Salapi</a></div>`);
  return card("SALAPI ADMIN", "Panel belum bisa dimuat", html`
    <p>Layanan login atau data akun sedang tidak tersedia. Tidak ada data yang ditampilkan.</p>
    <a class="button" href="/">Coba lagi</a>`);
}

/** Pengguna. Every figure and chart above the directory is of people and the team (isCounted); the directory's tabs, and the accounts seen in the
 *  last 48 hours, hold everyone else. */
export function renderAdminPanel(data: AdminPanelData): SafeHtml {
  const { query, snapshot, now } = data, counted = onlyCounted(data.users, accountSegment), wallets = counted.every(user => user.wallet !== undefined) ? counted.filter(user => user.wallet) : null;
  const months = monthlySignups(counted, now), days = dailySignups(counted, now), funnel = activationFunnel(counted, snapshot ?? null, now), before = months.at(-2);
  const kinds = SEGMENT_FILTERS.map(segment => ({ segment, count: data.users.filter(user => accountSegment(user) === segment).length })).filter(({ count }) => count);
  const say = (list: typeof kinds) => list.map(({ segment, count }, i) => html`${i ? ", " : ""}<a href="${view(query, { segment })}">${number(count)} ${SAID[segment]}</a>`), left = kinds.filter(({ segment }) => !isCounted(segment));
  return renderShell(data, "users", html`<style>${new SafeHtml(USERS_STYLES)}</style>
    <header class="head" id="overview" tabindex="-1">
      <div><h1>Pengguna</h1><p>${LONG.format(now)} · ${TIME.format(now)} WIB · Stellar Testnet</p></div>
      <div class="title-actions"><a class="button ghost" href="#users">Daftar akun ↓</a><a class="button" href="${adminHref(query, data.page, "")}">↻ Baca ulang</a></div>
    </header>
    ${tiles("Pendaftaran", [
      { key: "daftar-hari", label: "Pendaftaran hari ini", text: number(days.at(-1)!.count), tone: "blue", href: adminHref({ ...query, baru: undefined }, 1, "#baru"), note: `Sejak 00.00 WIB · ${number(total(days.slice(-7)))} dalam 7 hari` },
      { key: "daftar-kemarin", label: "Kemarin", text: number(days.at(-2)!.count), href: adminHref({ ...query, baru: "kemarin" }, 1, "#baru"), note: dayName(days.at(-2)!.day) },
      { key: "daftar-bulan", label: "Bulan ini", text: number(months.at(-1)?.count ?? 0), tone: "green", href: view(query, { month: wibMonth(now.toISOString()) }), note: before ? `${monthLabel(before.month)}: ${number(before.count)}` : monthLabel(wibMonth(now.toISOString())) },
      { key: "total", label: "Total pengguna", text: number(counted.length), href: view(query, {}), note: `${wallets ? `${number(wallets.length)} punya wallet` : "Wallet gagal dimuat"} · ${snapshot ? `${number(funnel.transacted)} pernah bertransaksi` : SNAPSHOT_GONE(snapshot)}` },
    ])}
    <p class="quiet">Angka dan grafik di halaman ini menghitung orang asli dan akun tim, termasuk admin${counted.length > 0 && html`: ${say(kinds.filter(({ segment }) => isCounted(segment)))}`}.${left.length > 0 && html` Tidak ikut: ${say(left)}.`}</p>
    ${renderNew(data, counted)}
    ${renderActive(data)}
    ${renderMonths(data, months, days)}
    ${renderActivation(data, funnel)}
    ${data.identity ? renderWallets(data, wallets, data.identity) : ""}
    ${data.devices === undefined ? "" : renderDeviceReport(data, data.devices)}
    ${renderUsers(data)}
    <footer class="foot">Salapi Admin · Waktu dalam WIB · Data akun dan username dari Supabase, transaksi dari catatan harian Stellar Testnet</footer>`);
}
const SNAPSHOT_GONE = (snapshot: null | undefined) => snapshot === null ? "belum ada catatan harian" : "catatan harian gagal dimuat";
const total = (list: readonly { count: number }[]) => list.reduce((sum, item) => sum + item.count, 0);

/** The kinds of account in a sentence. */
const SAID: Record<AdminSegmentFilter, string> = { ...SEGMENT_WORDS, all: "", counted: "" };

/** The quiet line of a page whose list holds everyone but whose figures don't. `segments`: whose each `what` is, null for an
 *  account that is gone. */
export function leftOutLine(segments: readonly (AdminSegment | null)[], what: string): SafeHtml {
  const left = [...SEGMENT_FILTERS, null].flatMap(segment => { const count = segments.filter(own => own === segment).length; return segment && isCounted(segment) || !count ? [] : [`${number(count)} ${what} dari ${segment ? SAID[segment] : "akun yang sudah dihapus"}`]; });
  return html`<p class="quiet">Angka ringkasan menghitung orang asli dan akun tim, termasuk admin.${left.length ? ` Tidak dihitung: ${left.join(", ")}. Daftar di bawah memuat semuanya.` : ""}</p>`;
}

/** `folded`: the cards this admin minimised (lib/server/adminFolds.ts). */
export interface AdminViewer { viewerId: string; viewerEmail: string | null; appUrl: string; folded?: ReadonlySet<string> }

/** A menu entry by its `section` ("" = Ringkasan). */
export type AdminMenu = "" | "causes" | "users" | "fee-wallets" | "gas-fee" | "verifications" | "ramp" | "receipts" | "cause-reports" | "cause-reviews" | "cause-comments" | "feedback";
const MAIN_MENU = html`<a href="/">Ringkasan</a><a href="/?section=causes">Cause</a><a href="/?section=users">Pengguna</a><a href="/?section=fee-wallets">Fee masuk</a><a href="/?section=gas-fee">Gas fee</a>`;
const MORE_MENU = html`<a href="/?section=verifications">Verifikasi</a><a href="/?section=ramp">Isi saldo &amp; Tarik dana</a><a href="/?section=receipts&amp;state=attention">Receipts</a><a href="/?section=feedback&amp;state=open">Feedback</a>`;
/** The pages about causes: one menu entry, with these on top of each. */
const CAUSE_MENU = html`<a href="/?section=causes">Semua cause</a><a href="/?section=cause-reports">Laporan</a><a href="/?section=cause-reviews">Ulasan</a><a href="/?section=cause-comments">Komentar</a>`;
export const causeTabs = (current: "causes" | "cause-reports" | "cause-reviews" | "cause-comments"): SafeHtml => html`<nav class="pick" aria-label="Halaman cause">${markMenu(CAUSE_MENU, current)}</nav>`;
/** The menu with this page's own entry marked. */
const markMenu = (menu: SafeHtml, current: AdminMenu) => new SafeHtml(menu.value.replace(new RegExp(`<a (?=href="/${current ? `\\?section=${current}["&]` : `"`})`), `<a aria-current="page" `));

/** Sidebar + main column of every page. `current` is the page's own menu entry. `live`: this page came from what was stored;
 *  that address has the same page read fresh, and the script goes and gets it. */
export function renderShell(viewer: AdminViewer, current: AdminMenu, main: SafeHtml, live = ""): SafeHtml {
  const own = current.startsWith("cause-") ? "causes" : current, more = markMenu(MORE_MENU, own);
  return html`<a class="skip" href="#isi">Lewati menu</a><div class="shell">
  <aside class="side">
    <a class="brand" href="/"><img src="/icon.svg" alt="" width="30" height="30"><span>Salapi <b>Admin</b></span><em>Testnet</em></a>
    <nav class="main-nav" aria-label="Menu utama">${markMenu(MAIN_MENU, own)}</nav>
    <nav class="more-nav" aria-label="Menu lainnya"><p>Lainnya</p>${more}</nav>
    <details class="phone-nav"><summary>Menu</summary><nav aria-label="Menu lainnya">${more}</nav></details>
    <div class="side-foot"><span>Admin</span><strong class="viewer">${viewer.viewerEmail ?? "Tanpa email"}</strong><code title="${viewer.viewerId}">${viewer.viewerId.slice(0, 8)}</code><a href="${viewer.appUrl}" target="_blank" rel="noopener noreferrer">Buka Salapi ↗</a></div>
  </aside>
  <main id="isi" tabindex="-1"${live && html` data-live="${live}"`}>${live && html`<noscript><p class="notice">Angka di bawah adalah catatan terakhir. <a href="${live}">Baca yang terbaru</a></p></noscript>`}${main}</main>
</div>`;
}

/** Directory link for a filter, starting from the default view (whoever counts, page 1). The two cards above keep their tabs. */
function view({ baru, aktif, cari }: AdminQuery, filter: Partial<AdminQuery>, at = "#users"): string {
  return adminHref({ segment: DEFAULT_SEGMENT, q: "", month: "", page: 1, sort: "daftar", baru, aktif, cari, ...filter }, 1, at);
}

function monthLabel(month: string): string {
  return MONTH.format(new Date(`${month}-01T00:00:00Z`));
}
const dayName = (day: string) => DAY_SHORT.format(new Date(`${day}T00:00:00Z`));

/** "3 jam lalu". Something dated in the future (a clock that runs ahead) is now. */
export function ago(at: number, now: Date): string {
  const minutes = Math.floor((now.getTime() - at) / 60_000);
  return minutes < 1 ? "baru saja" : minutes < 60 ? `${minutes} menit lalu` : minutes < 1_440 ? `${Math.floor(minutes / 60)} jam lalu` : `${number(Math.floor(minutes / 1_440))} hari lalu`;
}

const failed = html`<span class="warn">Gagal dimuat</span>`;
/** Of an account that is newer than the last daily count. */
const LATER = "Ikut catatan berikutnya";
/** What a card says of itself while it is minimised, one figure. */
const shut = (figure: string, words: string) => html`<span class="shut"><b>${figure}</b> ${words}</span>`;
/** A list on the page is for a look; the directory has all of it. */
const MOST = 100;
/** How a figure was made, for who asks. `id` keeps it open on the next page. */
const how = (id: string, text: SafeHtml) => html`<details class="how" id="${id}"><summary>Dari mana angkanya</summary><p>${text}</p></details>`;

const NEW_LABEL: Record<NewTab, [tab: string, words: string]> = { "hari-ini": ["Hari ini", "hari ini"], kemarin: ["Kemarin", "kemarin"], "7-hari": ["7 hari", "dalam 7 hari terakhir"] };
/** Who signed up today, yesterday or this week, the newest first. */
function renderNew({ query, snapshot, devices, now, folded }: AdminPanelData, counts: readonly CountedUser[]): SafeHtml {
  const tab = query.baru ?? NEW_TABS[0], today = wibDay(now.toISOString()), newest = filterUsers(counts, { segment: "all", q: "", page: 1, month: "", sort: "daftar" });
  const lists = new Map(NEW_TABS.map(id => [id, inPeriod(newest, { month: "", ...periodDays(id, today) })])), list = lists.get(tab)!, last = newest.find(user => valid(user.created_at));
  // Whoever signed up after the last daily count is not in it yet: when that is everyone here, nothing is asked of it.
  const newcomers = list.slice(0, MOST), counted = newcomers.some(user => transactedBy(user, snapshot) !== null);
  const rows = storedRows(newcomers, snapshot).map(({ user, username }) => {
    const did = transactedBy(user, snapshot), seen = devices?.get(user.id.toLowerCase())?.[0], device = seen && parseUserAgent(seen.userAgent);
    return html`<div class="new"><span><a class="strong email" href="/?user=${user.id}">${username.status === "ok" ? `@${username.value}` : user.email || "Tanpa email"}</a><small>${username.status === "ok" ? user.email || "Tanpa email" : username.status === "none" ? "Belum punya username" : "Username gagal dimuat"}</small></span>
      <span class="at">${ago(Date.parse(user.created_at), now)}<small>${dayName(wibDay(user.created_at))}, ${TIME.format(new Date(user.created_at))} WIB</small></span>
      <span>${providerLabel(user)}<small>Cara masuk</small></span>
      ${counted && html`<span class="tx1${did && " yes"}">${did ? "Sudah" : did === false ? "Belum" : snapshot ? LATER : "Belum diketahui"}<small>Transaksi pertama</small></span>`}
      ${devices !== undefined && html`<span class="dv${!device && " un"}">${device ? DEVICE_KIND_LABEL[device.kind] : devices ? "Belum terekam" : "Gagal dimuat"}<small>${device ? osLabel(device) : "Perangkat"}</small></span>`}</div>`;
  });
  return foldCard(folded, { id: "baru", title: "Pengguna baru", aside: shut(number(lists.get("hari-ini")!.length), "hari ini") }, html`
    <div class="tools">${choices("Periode pengguna baru", NEW_TABS.map(id => ({ label: NEW_LABEL[id][0], href: adminHref({ ...query, baru: id }, 1, ""), on: id === tab, count: number(lists.get(id)!.length) })))}
      ${list.length > 0 && html`<a class="more" href="${view(query, periodDays(tab, today))}">${list.length > MOST ? `${MOST} terbaru, lihat semua di daftar akun` : "Lihat di daftar akun"} →</a>`}</div>
    ${rows.length ? html`${scrollRows({ id: "baru-daftar", label: "Pengguna baru", rows })}<p class="quiet">${rows.length > 5 && `Gulir untuk ${number(rows.length - 5)} lainnya. `}${snapshot ? `Transaksi pertama dibaca dari catatan harian ${stamp(snapshot.capturedAt)}. ${counted ? "Akun yang lebih baru ikut di catatan berikutnya." : "Semua akun ini lebih baru, jadi ikut di catatan berikutnya."}` : `Transaksi pertama belum diketahui: ${SNAPSHOT_GONE(snapshot)}.`}</p>` : html`<p class="empty">Belum ada yang mendaftar ${NEW_LABEL[tab][1]}.${last && html` Yang terakhir ${stamp(last.created_at)}, ${ago(Date.parse(last.created_at), now)}.`}</p>`}`);
}

const ACTIVE_LABEL: Record<ActiveTab, string> = { semua: "Semua akun", dihitung: "Orang asli dan tim", lain: "Tes dan simulasi" };
/** Every account that was seen in the last 48 hours, the latest first, by what the page has read already: its last sign-in and
 *  the sessions Supabase Auth renewed (lib/admin-devices.ts lastSeen). */
function renderActive({ users, query, snapshot, devices, now, folded, adminIds }: AdminPanelData): SafeHtml {
  const own = (user: AdminAuthUser) => devices?.get(user.id.toLowerCase());
  const active = users.map(user => ({ user, at: lastSeen(user.last_sign_in_at, own(user)) })).filter((item): item is { user: AdminAuthUser; at: number } => item.at !== null && now.getTime() - item.at <= 48 * 3_600_000).sort((a, b) => b.at - a.at);
  const counted = active.filter(item => inSegment(item.user, "counted")), groups: Record<ActiveTab, typeof active> = { semua: active, dihitung: counted, lain: active.filter(item => !counted.includes(item)) };
  const tab = query.aktif ?? ACTIVE_TABS[0], typed = query.cari ?? "", found = groups[tab].filter(item => matchesUser(item.user, typed)), rows = storedRows(found.slice(0, MOST).map(item => item.user), snapshot);
  const figure = (key: string, id: ActiveTab, words: string) => html`<div${id === "dihitung" && html` class="lead"`}>${fig(key, number(groups[id].length))}<span>${words}</span></div>`;
  return foldCard(folded, { id: "aktif", title: "Aktif dalam 48 jam", aside: shut(number(counted.length), "orang asli dan tim") }, html`
    <div class="trio few">${figure("aktif-semua", "semua", "Semua akun aktif")}${figure("aktif-dihitung", "dihitung", "Orang asli dan akun tim")}${figure("aktif-lain", "lain", "Akun tes dan simulasi")}</div>
    <div class="tools">${choices("Kelompok akun aktif", (["semua", "dihitung", "lain"] as const).map(id => ({ label: ACTIVE_LABEL[id], href: adminHref({ ...query, aktif: id }, 1, ""), on: id === tab })))}
      <form class="find" method="get" action="/" data-now role="search" aria-label="Cari akun aktif" autocomplete="off">${carried(query, ["cari"])}<input type="search" name="cari" value="${typed}" maxlength="100" placeholder="Cari email atau username" aria-label="Cari akun aktif"><button class="button ghost small" type="submit">Cari</button></form></div>
    ${rows.length ? html`<div class="table-wrap tall" style="--tall:372px"${rows.length > 5 && html` tabindex="0" role="region" aria-label="Akun aktif dalam 48 jam"`}><table class="users seen">
      <thead><tr><th>Pengguna</th><th>Status akun</th><th>Aktivitas terakhir</th><th class="num">Transaksi terkirim</th>${devices !== undefined && html`<th>Perangkat</th>`}</tr></thead>
      <tbody>${rows.map(({ user, username, sentTx }, i) => { const { at } = found[i], latest = [...own(user) ?? []].sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt)); return html`<tr>
        <td data-label="Pengguna"><a class="strong email" href="/?user=${user.id}">${username.status === "ok" ? `@${username.value}` : user.email || "Tanpa email"}</a>${username.status === "ok" && html`<small class="email">${user.email || "Tanpa email"}</small>`}</td>
        <td data-label="Status akun">${pills(user, adminIds)}</td>
        <td data-label="Aktivitas terakhir"><span class="strong">${ago(at, now)}</span><small>${dayName(wibDay(new Date(at).toISOString()))}, ${TIME.format(at)} WIB</small></td>
        <td class="num" data-label="Transaksi terkirim">${sentCell(sentTx)}</td>${devices !== undefined && renderDeviceCell(latest, devices)}</tr>`; })}</tbody></table></div>`
      : html`<p class="empty">${typed && groups[tab].length ? html`Tidak ada akun aktif yang cocok dengan "${typed}". <a href="${adminHref({ ...query, cari: undefined }, 1, "")}">Hapus pencarian</a>` : `Belum ada ${{ semua: "akun", dihitung: "orang asli atau akun tim", lain: "akun tes atau simulasi" }[tab]} yang aktif dalam 48 jam terakhir.`}</p>`}
    <p class="quiet">${devices ? "Aktivitas terakhir adalah kali terakhir masuk atau sesinya diperpanjang di Supabase Auth. Sesi disalin setiap kali panel ini dibuka dan sekali sehari, jadi yang paling baru bisa menyusul." : devices === undefined ? "Aktivitas terakhir adalah kali terakhir masuk, dari Supabase Auth." : html`<span class="warn">Data perangkat gagal dimuat,</span> jadi aktivitas terakhir hanya kali terakhir masuk. Membuka aplikasi tanpa masuk lagi tidak terlihat di sini.`}${found.length > MOST && ` Yang tampil ${MOST} terbaru dari ${number(found.length)}.`}</p>`);
}

/** Sign-ups a month and a day: a click lists those accounts. */
function renderMonths({ query, now, folded }: AdminPanelData, months: readonly MonthlySignups[], days: readonly DailySignups[]): SafeHtml {
  const current = months.at(-1), busiest = days.reduce((top, day) => day.count > top.count ? day : top), say = (name: string, count: number) => ({ name, value: BigInt(count), show: number(count), tip: `${name}: ${number(count)} pendaftar`, parts: [{ hue: "user", value: BigInt(count) }] });
  return foldCard(folded, { id: "pendaftaran", title: "Pendaftaran", aside: shut(number(current?.count ?? 0), `bulan ini, ${monthLabel(current?.month ?? wibMonth(now.toISOString()))}`) }, !current ? html`<p class="empty">Belum ada yang mendaftar.</p>` : html`
    <div class="duo">
      <section><div class="ch"><h3>Per bulan</h3><span>${months.length > 1 ? `${monthLabel(months[0].month)} sampai ${monthLabel(current.month)}` : monthLabel(current.month)}</span></div>
        ${bars({ id: "per-bulan", label: "Pendaftaran per bulan", list: months.map(({ month, count }) => ({ ...say(monthLabel(month), count), label: monthLabel(month).split(" ")[0], href: view(query, { month }), on: query.month === month })) })}</section>
      <section><div class="ch"><h3>30 hari terakhir</h3><span>${number(total(days))} pendaftar${busiest.count > 0 && `, tersibuk ${dayName(busiest.day)}`}</span></div>
        ${bars({ id: "per-hari", label: `Pendaftaran harian 30 hari terakhir: ${number(total(days))} pendaftar`, list: days.map(({ day, count }) => ({ ...say(dayName(day), count), label: String(Number(day.slice(8))), href: view(query, { from: day, to: day }), on: query.from === day && query.to === day })) })}</section>
    </div>`);
}

/** Accounts from sign-up to repeat use. */
function renderActivation({ snapshot, folded }: AdminPanelData, funnel: ActivationFunnel): SafeHtml {
  const base = Math.max(1, funnel.registered);
  const pct = (value: number, of = base) => `${Math.round(value / Math.max(1, of) * 100)}%`;
  const unread = snapshot === undefined ? failed : "Belum ada", status = snapshot === undefined ? "Catatan harian gagal dimuat" : snapshot === null ? "Belum ada catatan harian"
    : `Catatan harian ${stamp(snapshot.capturedAt)}`;
  const steps: { label: string; hint: string; value: number | null }[] = [
    { label: "Terdaftar", hint: "Orang asli dan akun tim", value: funnel.registered },
    { label: "Punya username", hint: "Sudah klaim @username", value: snapshot ? funnel.username : null },
    { label: "Pernah bertransaksi", hint: "≥1 transaksi selain klaim username", value: snapshot ? funnel.transacted : null },
    { label: "Rutin", hint: "≥3 transaksi selain klaim username", value: snapshot ? funnel.regular : null },
  ];
  return foldCard(folded, { id: "aktivasi", title: "Dari daftar ke transaksi", aside: snapshot ? shut(pct(funnel.transacted), "pernah bertransaksi") : html`<span class="warn">${status}</span>` }, html`
    <ol class="fsteps">${steps.map((step, i) => {
      const before = i ? steps[i - 1].value : null;
      return html`<li class="fstep">
        <b>${step.value === null ? unread : fig(`langkah-${i}`, number(step.value))}</b>
        <span class="fname">${step.label}</span><small>${step.hint}</small>
        <span class="fbar" aria-hidden="true"><i style="width:${step.value === null ? 0 : (step.value / base * 100).toFixed(1)}%"></i></span>
        <span class="fpct">${step.value === null ? "" : html`${pct(step.value)} dari terdaftar${i && before && step.value <= before ? html` · <em>${pct(step.value, before)} dari langkah sebelumnya</em>` : ""}`}</span>
      </li>`;
    })}</ol>
    <div class="trio">
      <div>${fig("login-7", number(funnel.signedIn7))}<span>Login 7 hari</span></div>
      <div>${fig("login-30", number(funnel.signedIn30))}<span>Login 30 hari</span></div>
      <div>${funnel.transacting7 === null ? html`<span class="fig">${unread}</span>` : fig("transaksi-7", number(funnel.transacting7))}<span>${funnel.transacting7 === null || !snapshot?.weekAgoAt ? `Bertransaksi 7 hari${snapshot === undefined ? "" : " (butuh 7 hari catatan harian)"}` : `Bertransaksi 7 hari, antara catatan ${stamp(snapshot.weekAgoAt)} dan ${stamp(snapshot.capturedAt)}`}</span></div>
    </div>
    ${snapshot && funnel.covered < funnel.registered ? html`<p class="quiet">${number(funnel.registered - funnel.covered)} akun belum ada di catatan harian (daftar setelahnya atau gagal dibaca) dan akan ikut di catatan berikutnya.</p>` : ""}
    ${how("aktivasi-asal", html`${status}. Langkah on-chain diambil dari catatan harian terakhir. Klaim username juga dihitung satu transaksi, jadi "bertransaksi" hanya menghitung transaksi di luar itu. Angka ini perkiraan karena percobaan yang gagal di ledger ikut terhitung. Login adalah kali terakhir akun itu masuk, dari Supabase Auth, dan masuk pertama saat mendaftar ikut dihitung; membuka aplikasi tanpa masuk lagi tidak tercatat.`)}`);
}

/** Who holds the key of each wallet that counts, and how far each move to a passkey got. */
function renderWallets({ folded }: AdminPanelData, wallets: readonly CountedUser[] | null, { passkeys, setups, allowlist }: DirectoryIdentity): SafeHtml {
  const own = wallets && passkeys ? wallets.filter(user => passkeys.has(user.id.toLowerCase())).length : null;
  return foldCard(folded, { id: "wallet", title: "Siapa yang memegang kunci wallet", aside: own === null ? failed : shut(number(own), "dengan passkey") }, html`
    <div class="trio">
      <div>${own === null ? failed : fig("kunci-salapi", number(wallets!.length - own))}<span>Kunci dipegang Salapi</span></div>
      <div>${own === null ? failed : fig("kunci-passkey", number(own))}<span>Kunci dipegang pemiliknya lewat passkey</span></div>
      <div><span class="fig">${allowlist ? "Aktif" : "Mati"}</span><span>${allowlist ? "Daftar izin passkey: hanya akun di daftar yang bisa pindah" : "Daftar izin passkey: belum ada akun yang bisa pindah"}</span></div>
    </div>
    <p class="quiet">Tahap pindah ke passkey, semua akun: ${setups ? SETUP_STAGES.map((stage, i) => html`${i ? " · " : ""}${STAGE_LABEL[stage]} <b>${number(setups[stage])}</b>`) : failed}</p>`);
}

const dayLabel = (day: string) => DAY.format(new Date(`${day}T12:00:00+07:00`));
const dayRange = ({ from, to }: AdminQuery) => from && to ? from === to ? `pada ${dayLabel(from)}` : `${dayLabel(from)} sampai ${dayLabel(to)}` : from ? `sejak ${dayLabel(from)}` : to ? `sampai ${dayLabel(to)}` : "";

function renderUsers(data: AdminPanelData): SafeHtml {
  const { query, page, pages, matches } = data;
  // Tab counts follow the period and identity check filters, so each tab says what clicking it shows.
  const scoped = withCheck(inPeriod(data.users, query), query.check);
  const months = signupMonths(data.users, data.now).reverse();
  const today = wibDay(data.now.toISOString());
  const filtered = Boolean(query.month || query.from || query.to);
  const range = dayRange(query);
  // One-click "this month" list for the active segment, next to the segment tabs.
  const thisMonth = wibMonth(data.now.toISOString());
  const thisMonthCount = withCheck(inMonth(data.users, thisMonth), query.check).filter(user => inSegment(user, query.segment)).length;
  const onThisMonth = query.month === thisMonth && !query.from && !query.to;
  const anyPeriod = !query.month && !query.from && !query.to;
  // Period filters ride along in the URL (tabs, bookmarks, "Baca ulang"), so they must
  // never hide newer signups silently: name what falls after the period, explain empty lists.
  const allTimeQuery = { ...query, month: "", from: "", to: "" };
  // What "Tampilkan semua waktu" would list (same segment and search), newest first.
  const allTimeMatches = filterUsers(data.users, { ...allTimeQuery, sort: "daftar" }).filter(user => valid(user.created_at));
  const segmentCount = data.users.filter(user => inSegment(user, query.segment)).length;
  const segmentName = query.segment === "all" ? "" : ` ${SEGMENT_LABEL[query.segment].toLowerCase()}`;
  const overlaps = !query.month || ((!query.to || query.to >= `${query.month}-01`) && (!query.from || query.from <= `${query.month}-31`));
  // "YYYY-MM-31" sorts after every real day of that month, so it works as the month's end.
  const periodEnd = [query.to, query.month && `${query.month}-31`].filter((day): day is string => Boolean(day)).sort()[0];
  const after = periodEnd && overlaps ? allTimeMatches.filter(user => wibDay(user.created_at) > periodEnd) : [];
  const allTime = adminHref(allTimeQuery, 1);
  const anyFilter = filtered || Boolean(query.q || query.check);
  const reset = adminHref({ ...allTimeQuery, q: "", check: undefined }, 1);
  const elsewhere = query.q && query.segment !== "all" ? filterUsers(data.users, { ...allTimeQuery, segment: "all" }).length : 0;
  const signedAt = (user: AdminAuthUser) => `${DAY.format(new Date(user.created_at))} ${TIME.format(new Date(user.created_at))} WIB`;
  const empty = !overlaps ? html`Bulan ${monthLabel(query.month)} dan tanggal daftar ${range} tidak beririsan, jadi tidak ada akun yang bisa tampil. <a href="${reset}">Hapus semua filter</a>`
    : !segmentCount ? html`Belum ada akun di segmen ${SEGMENT_LABEL[query.segment]}.`
    : query.q ? html`Tidak ada akun${segmentName} yang cocok dengan pencarian "${query.q}"${filtered ? " di periode ini" : ""}.${elsewhere
      ? html` ${number(elsewhere)} akun cocok di segmen lain. <a href="${adminHref({ ...allTimeQuery, segment: "all" }, 1)}">Cari di semua segmen</a>`
      : html` <a href="${reset}">Hapus semua filter</a>`}`
    : query.check ? html`Tidak ada akun${segmentName} dengan status verifikasi "${CHECK_FILTER_LABEL[query.check]}"${filtered ? " di periode ini" : ""}. <a href="${reset}">Hapus semua filter</a>`
    // With the after-period notice above, the empty list needs no second pointer.
    : filtered ? html`Belum ada akun${segmentName} yang daftar di periode ini.${after.length || !allTimeMatches[0] ? "" : html` Pendaftar${segmentName} terakhir ${signedAt(allTimeMatches[0])}. <a href="${allTime}">Tampilkan semua waktu</a>`}`
    : html`Tidak ada akun yang cocok.`;
  const first = matches ? (page - 1) * ADMIN_PAGE_SIZE + 1 : 0;
  return html`<section class="panel" id="users" aria-labelledby="users-title" tabindex="-1">
    <div class="panel-title"><h2 id="users-title">Daftar akun</h2>
      <div class="title-actions"><span class="tag">${number(matches)} akun</span><a class="button ghost small" href="${adminExportHref(query)}" download>⬇ Unduh akun asli dan tim (Excel${filtered ? ", sesuai filter" : ""})</a></div></div>
    <div class="tools">
      ${choices("Segmen akun", SEGMENT_FILTERS.map(segment => ({ label: SEGMENT_LABEL[segment], href: adminHref({ ...query, segment }, 1), on: segment === query.segment, count: number(scoped.filter(user => inSegment(user, segment)).length) })))}
      ${choices("Periode daftar", [{ label: "Semua waktu", href: adminHref({ ...query, month: "", from: "", to: "" }, 1), on: anyPeriod },
        { label: `Bulan ini · ${monthLabel(thisMonth)}`, href: adminHref({ ...query, month: thisMonth, from: "", to: "" }, 1), on: onThisMonth, count: number(thisMonthCount) }])}
    </div>
    <form class="filters${data.identity?.checks ? " wide" : ""}" method="get" action="/#users" novalidate autocomplete="off" role="search" aria-label="Filter pengguna">
      ${carried(query, ["q", "month", "from", "to", "check"])}
      <label class="field grow"><span>Cari</span><input type="search" name="q" value="${query.q}" maxlength="100" placeholder="Email, username, atau User ID" autocomplete="off"></label>
      <label class="field"><span>Bulan daftar</span><select name="month"><option value="">Semua bulan</option>${months.map(month => html`<option value="${month}"${month === query.month ? html` selected` : ""}>${monthLabel(month)}${month === months[0] ? " · bulan ini" : ""}</option>`)}</select></label>
      <label class="field"><span>Dari tanggal</span><input type="date" name="from" value="${query.from ?? ""}" max="${today}"></label>
      <label class="field"><span>Sampai tanggal</span><input type="date" name="to" value="${query.to ?? ""}" max="${today}"></label>
      ${data.identity?.checks ? html`<label class="field"><span>Verifikasi</span><select name="check"><option value="">Semua</option>${CHECK_FILTERS.map(status => html`<option value="${status}"${status === query.check ? html` selected` : ""}>${CHECK_FILTER_LABEL[status]}</option>`)}</select></label>` : ""}
      <div class="filter-actions"><button class="button" type="submit">Terapkan</button>${anyFilter ? html`<a class="clear" href="${adminHref({ ...query, q: "", month: "", from: "", to: "", check: undefined }, 1)}">Reset</a>` : ""}</div>
    </form>
    ${data.identity && !data.identity.checks ? html`<p class="notice warn users-notice" role="status">Data verifikasi gagal dimuat, jadi label dan filter Verifikasi tidak ditampilkan.</p>` : ""}
    ${anyFilter ? html`<div class="active-filters" aria-label="Filter aktif">
      ${query.month ? html`<a class="chip" href="${adminHref({ ...query, month: "" }, 1)}" aria-label="Hapus filter bulan ${monthLabel(query.month)}">Bulan ${monthLabel(query.month)} <span aria-hidden="true">✕</span></a>` : ""}
      ${range ? html`<a class="chip" href="${adminHref({ ...query, from: "", to: "" }, 1)}" aria-label="Hapus filter tanggal">Daftar ${range} <span aria-hidden="true">✕</span></a>` : ""}
      ${query.q ? html`<a class="chip" href="${adminHref({ ...query, q: "" }, 1)}" aria-label="Hapus pencarian">Cari "${query.q}" <span aria-hidden="true">✕</span></a>` : ""}
      ${query.check ? html`<a class="chip" href="${adminHref({ ...query, check: undefined }, 1)}" aria-label="Hapus filter verifikasi">Verifikasi: ${CHECK_FILTER_LABEL[query.check]} <span aria-hidden="true">✕</span></a>` : ""}
    </div>` : ""}
    ${after.length ? html`<p class="notice warn users-notice" role="status">${number(after.length)} akun${segmentName} yang daftar setelah periode ini tidak tampil, terbaru ${signedAt(after[0])}. <a href="${allTime}">Tampilkan semua waktu</a></p>` : ""}
    <nav class="sorts" aria-label="Urutan"><span class="muted">Urutkan</span>${SORTS.filter(sort => sort !== "tx" || data.snapshot).map(sort => html`<a href="${adminHref({ ...query, sort }, 1)}"${sort === query.sort ? html` aria-current="page"` : ""}>${SORT_LABEL[sort]}</a>`)}</nav>
    ${data.rows.length ? html`<div class="table-wrap tall" tabindex="0" role="region" aria-label="Daftar akun"><table class="users">
      <thead><tr>${sortHeader(query, query.sort === "daftar" ? "lama" : "daftar", "Daftar", query.sort === "daftar" ? "descending" : query.sort === "lama" ? "ascending" : null)}<th>Akun</th>${data.devices === undefined ? "" : html`<th>Perangkat</th>`}<th>Username</th><th>Wallet</th>${data.snapshot
        ? sortHeader(query, "tx", "Transaksi terkirim", query.sort === "tx" ? "descending" : null, "num") : html`<th class="num">Transaksi terkirim</th>`}</tr></thead>
      <tbody>${data.rows.map(row => renderRow(row, data.adminIds, data.devices))}</tbody></table></div>
      <div class="pager"><span>Menampilkan ${number(first)} sampai ${number(first + data.rows.length - 1)} dari ${number(matches)}</span>
        <span>${page > 1 ? html`<a href="${adminHref(query, page - 1)}">← Sebelumnya</a>` : ""}<b>Halaman ${number(page)} dari ${number(pages)}</b>${page < pages ? html`<a href="${adminHref(query, page + 1)}">Berikutnya →</a>` : ""}</span></div>`
      : html`<p class="empty">${empty}</p>`}
    ${how("daftar-asal", html`<b>Transaksi terkirim</b> diambil dari catatan harian terakhir${data.snapshot ? ` (${stamp(data.snapshot.capturedAt)})` : ""}, dihitung dari sequence number wallet di Stellar Testnet: jumlah transaksi yang dikirim dari wallet itu, termasuk yang gagal di ledger, tanpa dana masuk. Riwayat lengkap ada di tautan Stellar Expert. <b>Unduh akun asli dan tim (Excel)</b> berisi semua orang asli dan akun tim yang cocok dengan filter bulan dan tanggal (bukan hanya halaman ini), dengan kolom terpisah dan sheet Ringkasan berisi total transaksi. Filter tanggal memakai hari WIB, termasuk tanggal awal dan akhir. <b>Tim</b> adalah admin, akun internal, dan akun yang ditandai tim di halaman akunnya. <b>Asli</b> berarti di luar tim, simulasi, uji beban, dan akun tes (.invalid, .test, atau yang ditandai tes).`)}
  </section>`;
}

/** The devices of whoever counts in the directory's filter, like an app store's device breakdown: device type, OS and
 *  browser of each account's first recorded device, plus distinct devices and anything that reads as automation. */
function renderDeviceReport({ users, query, folded }: AdminPanelData, devices: ReadonlyMap<string, readonly UserDevice[]> | null): SafeHtml {
  const title = "Perangkat pengguna", scope = ["Orang asli dan akun tim", query.month && monthLabel(query.month), dayRange(query), !query.month && !query.from && !query.to && "semua waktu",
    query.check && `verifikasi: ${CHECK_FILTER_LABEL[query.check].toLowerCase()}`, query.q && `cari "${query.q}"`].filter(Boolean).join(" · ");
  if (!devices) return foldCard(folded, { id: "perangkat", title, eyebrow: scope, aside: html`<span class="warn">Belum tersedia</span>` }, html`<p class="notice warn" role="status">Data perangkat belum tersedia: tabel perangkat belum ada di database atau gagal dibaca. Setelah migrasi <code>user_devices</code> diterapkan, bagian ini terisi sendiri.</p>`);
  const summary = summarizeDevices(onlyCounted(filterUsers(users, { ...query, segment: "counted", sort: "daftar" }), accountSegment).map(user => user.id), devices), pct = (count: number) => summary.recorded ? count / summary.recorded * 100 : 0, most = summary.byKind[0];
  const breakdown = (title: string, shares: readonly DeviceShare[]) => html`<section><h3>${title}</h3><ul>${shares.map(share =>
    html`<li><span class="dev-label">${share.label}</span><span class="dev-bar" aria-hidden="true"><i style="width:${pct(share.count).toFixed(1)}%"></i></span><b>${number(share.count)}</b><small>${Math.round(pct(share.count))}%</small></li>`)}</ul></section>`;
  return foldCard(folded, { id: "perangkat", title, eyebrow: scope, aside: most ? shut(`${Math.round(pct(most.count))}%`, most.label.toLowerCase()) : shut("0", "akun terekam") }, html`
    <div class="trio">
      <div>${fig("alat-terekam", number(summary.recorded))}<span>dari ${number(summary.accounts)} akun terekam</span></div>
      <div>${fig("alat-unik", number(summary.devices))}<span>perangkat unik</span></div>
      <div>${fig("alat-lebih", number(summary.multiDevice))}<span>akun dengan lebih dari 1 perangkat</span></div>
      <div${summary.bots > 0 && html` class="warn"`}>${fig("alat-bot", number(summary.bots))}<span>bot atau otomasi</span></div>
    </div>
    ${summary.recorded ? html`<div class="kinds">${breakdown("Jenis perangkat", summary.byKind)}${breakdown("Sistem operasi", summary.byOs)}${breakdown("Browser", summary.byBrowser)}</div>`
      : html`<p class="empty">Belum ada perangkat terekam untuk akun di filter ini.</p>`}
    ${how("perangkat-asal", html`Mengikuti filter di daftar akun. Satu akun dihitung sekali, dari perangkat pertamanya. Perangkat dibaca dari User-Agent browser saat masuk dengan Google, atau dari sesi Supabase Auth yang masih aktif; alamat IP tidak disimpan. Chrome di Android menyembunyikan versi Android dan model ponsel, jadi versinya kadang tidak diketahui. <b>Perangkat unik</b> menghitung browser yang berbeda per akun.`)}`);
}

/** The first device of the list in a table cell, with the raw agent as its tooltip. */
function renderDeviceCell(list: readonly UserDevice[] | undefined, devices: ReadonlyMap<string, readonly UserDevice[]> | null): SafeHtml {
  if (!devices) return html`<td data-label="Perangkat"><span class="muted">Belum tersedia</span></td>`;
  if (!list?.length) return html`<td data-label="Perangkat"><span class="muted">Belum terekam</span></td>`;
  const first = parseUserAgent(list[0].userAgent);
  return html`<td data-label="Perangkat" title="${list[0].userAgent}"><span class="strong${first.kind === "bot" ? " warn" : ""}">${DEVICE_KIND_LABEL[first.kind]}</span> · ${osLabel(first)}
      <small>${browserLabel(first)}${first.model ? ` · ${first.model}` : ""}</small>${list.length > 1 ? html`<small>+${number(list.length - 1)} perangkat lain</small>` : ""}</td>`;
}

const SORT_TITLE: Record<AdminSort, string> = {
  daftar: "Urutkan dari pendaftar terbaru", lama: "Urutkan dari pendaftar terlama", tx: "Urutkan dari transaksi terbanyak", masuk: "Urutkan dari yang terakhir masuk",
};

/** A column header that sorts the directory; the arrow and aria-sort show the active order. */
function sortHeader(query: AdminQuery, sort: AdminSort, label: string, active: "ascending" | "descending" | null, className = ""): SafeHtml {
  const arrow = active === "descending" ? "↓" : active === "ascending" ? "↑" : "↕";
  return html`<th${className ? html` class="${className}"` : ""}${active ? html` aria-sort="${active}"` : ""}><a class="th-sort" href="${adminHref({ ...query, sort }, 1)}" title="${SORT_TITLE[sort]}">${label}<span class="th-arrow" aria-hidden="true">${arrow}</span></a></th>`;
}

/** What an account is, wherever it is listed. */
const pills = (user: AdminAuthUser, adminIds: ReadonlySet<string>) => { const segment = accountSegment(user); return html`<span class="pill ${segment}">${SEGMENT_LABEL[segment]}</span>${adminIds.has(user.id.toLowerCase()) ? html`<span class="pill admin">Admin</span>` : ""}${user.check ? html`<span class="pill ${CHECK_TONE[user.check]}">${CHECK_PILL[user.check]}</span>` : ""}`; };
const sentCell = (sent: AdminAccountRow["sentTx"]) => sent.status === "ok" ? html`<span class="count">${number(sent.value)}</span>` : sent.status === "none" ? html`<span class="muted">Belum aktif</span>` : sent.status === "later" ? html`<span class="muted">${LATER}</span>` : failed;

function renderRow({ user, wallet, username, sentTx }: AdminAccountRow, adminIds: ReadonlySet<string>, devices?: ReadonlyMap<string, readonly UserDevice[]> | null): SafeHtml {
  return html`<tr>
    <td data-label="Daftar">${valid(user.created_at) ? html`<span class="strong">${DAY.format(new Date(user.created_at))}</span><small>${TIME.format(new Date(user.created_at))} WIB</small>` : "Tidak diketahui"}
      <small>${valid(user.last_sign_in_at) ? html`Masuk terakhir ${DAY.format(new Date(user.last_sign_in_at))}` : "Belum pernah masuk"}</small></td>
    <td data-label="Akun"><a class="strong email" href="/?user=${user.id}">${user.email || "Tanpa email"}</a>
      <small>${pills(user, adminIds)}${providerLabel(user)} · <code title="${user.id}">${user.id.slice(0, 8)}</code></small></td>
    ${devices === undefined ? "" : renderDeviceCell(devices?.get(user.id.toLowerCase()), devices)}
    <td data-label="Username">${username.status === "ok" ? html`<span class="handle">@${username.value}</span>` : username.status === "none" ? html`<span class="muted">Belum dibuat</span>` : failed}</td>
    <td data-label="Wallet">${wallet.status === "ok" ? html`${explorer("account", wallet.value)}${user.passkey ? html`<small><span class="pill admin">Passkey</span></small>` : ""}` : wallet.status === "none" ? html`<span class="muted">Belum dibuat</span>` : failed}</td>
    <td class="num" data-label="Transaksi terkirim">${sentCell(sentTx)}</td>
  </tr>`;
}

/** Excel export of whoever counts within the active month/date filters (search and segment don't apply). */
export function adminExportHref(query: AdminQuery): string {
  const params = new URLSearchParams({ section: "users", format: "xlsx" });
  if (query.month) params.set("month", query.month);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  return `/?${params}`;
}

/** The address of this page with everything that was chosen on it. */
function chosen(query: AdminQuery, page: number): URLSearchParams {
  const params = new URLSearchParams({ section: "users" });
  if (query.segment !== DEFAULT_SEGMENT) params.set("segment", query.segment);
  for (const name of ["month", "from", "to", "q", "check"] as const) if (query[name]) params.set(name, query[name]);
  if (query.sort !== "daftar") params.set("sort", query.sort);
  for (const name of ["baru", "aktif", "cari"] as const) if (query[name]) params.set(name, query[name]);
  if (page > 1) params.set("page", String(page));
  return params;
}
/** Admin-host link that keeps the active filters, opened at a card of the page ("" = where the reader already is). */
export const adminHref = (query: AdminQuery, page: number, at = "#users"): string => `/?${chosen(query, page)}${at}`;
/** The same for a form that asks for the fields named in `asks` itself. */
const carried = (query: AdminQuery, asks: readonly string[]) => [...chosen(query, 1)].filter(([name]) => !asks.includes(name)).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`);

/** Only on Pengguna. */
const USERS_STYLES = `
.shut b{color:var(--ink);font-weight:600}.fcard[open]>summary .shut{display:none}.fcard .tools{align-items:center;margin-bottom:10px}.fcard .empty{margin:0;padding:22px}.more{font-size:13px;font-weight:500;text-decoration:none}.more:hover{text-decoration:underline}
.trio{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:16px 28px;margin-bottom:20px}.trio.few{grid-template-columns:repeat(3,minmax(0,1fr))}.trio>div{display:grid;gap:5px;align-content:start}.trio .fig,.trio .warn{font-size:26px;line-height:1.24;font-weight:600;letter-spacing:-.03em}.trio>div>span:last-child{font-size:13px;color:var(--ink2);max-width:34ch}.trio .lead .fig{color:#b9ccff}.trio .warn .fig{color:var(--amber)}.trio>.warn{font:inherit;letter-spacing:0}
.new{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1.1fr) minmax(0,.7fr) minmax(0,1.1fr) minmax(0,.9fr);gap:4px 18px;padding:10px 12px 10px 2px;font-size:14px}.new>span{min-width:0;overflow-wrap:anywhere}.new small{display:block;margin-top:2px;color:var(--ink3);font-size:12px}.new .yes{color:var(--green)}
.find{display:flex;gap:8px;flex:0 1 330px}.find input{flex:1;min-width:0;padding:8px 12px;border:0;border-radius:10px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line);color:var(--ink);font:inherit;color-scheme:dark}.find input::placeholder{color:var(--ink3)}
.tall{max-height:var(--tall,min(76vh,820px));overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--panel2) transparent}.tall th{position:sticky;top:0;z-index:2;background:var(--panel);border-bottom:0;box-shadow:inset 0 -1px 0 var(--line)}.tall tbody tr:last-child td{border-bottom:0}.tall .num{white-space:nowrap}#users td:first-child>*{white-space:nowrap}.seen{min-width:660px}.seen td{padding-block:9px}.scroll+.quiet,.table-wrap+.quiet{margin-top:12px}
.duo{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:24px 40px}.duo section{min-width:0}.duo .bar1{max-width:none;grid-template-columns:minmax(0,1fr)}.ch{display:flex;justify-content:space-between;align-items:baseline;gap:2px 12px;flex-wrap:wrap;color:var(--ink2);font-size:13px}.ch h3,.kinds h3{margin:0;color:var(--ink);font-size:14px;font-weight:600}
.fsteps{list-style:none;margin:0 0 22px;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px 28px}.fstep{display:flex;flex-direction:column;gap:4px;min-width:0}.fstep b{font-size:26px;line-height:1.1;font-weight:600;letter-spacing:-.03em}.fname{font-weight:600}.fstep small{color:var(--ink3);font-size:12px}
.fbar{display:block;height:6px;margin-top:4px;background:var(--panel2);border-radius:999px;overflow:hidden}.fbar i{display:block;height:100%;background:var(--user);border-radius:999px}.fpct{font-size:12px;color:var(--ink3)}.fpct em{font-style:normal;color:var(--ink2)}
.kinds{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px 36px}.kinds ul{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:9px}.kinds li{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(40px,1fr) auto 36px;align-items:center;gap:8px;font-size:13px}.kinds b{font-weight:600;font-variant-numeric:tabular-nums;text-align:right}.kinds small{color:var(--ink3);font-size:12px;text-align:right}.kinds .dev-bar i{background:var(--user)}
.how{margin-top:14px;font-size:13px;color:var(--ink3)}.how summary{width:max-content;padding:7px 0;cursor:pointer;color:var(--ink2)}.how summary:hover{color:var(--ink)}.how p{margin:4px 0 0;max-width:100ch}.how b{color:var(--ink2);font-weight:600}
/* A finger needs 32px: the link is taller than its text, and the text stays where it was. */
.new a,.tall td a,.more,.pager a,.clear,.quiet a{display:inline-block;padding-block:8px;margin-block:-8px}.th-sort{padding-block:9px;margin-block:-9px}.sorts a{padding-block:7px}
@media (max-width:1100px){.kinds{grid-template-columns:1fr}.duo{grid-template-columns:minmax(0,1fr)}}
@media (min-width:761px){.new:not(:has(.tx1)){grid-template-columns:minmax(0,1.7fr) minmax(0,1.1fr) minmax(0,.7fr) minmax(0,.9fr)}}
@media (min-width:641px){.tiles{grid-template-columns:repeat(4,minmax(0,1fr))}#users [data-label=Akun]{min-width:200px}#users [data-label=Username]{min-width:110px;max-width:200px;overflow-wrap:anywhere}}
@media (max-width:1180px){.seen,#users .users{min-width:0}.tall td,.tall th{padding-inline:8px}.tall th{letter-spacing:.03em}.tall td.num,#users td:first-child small{white-space:normal}}
@media (min-width:1181px){#users td:first-child small:nth-child(2){display:inline;margin-left:6px}}
@media (max-width:640px){.trio>div:last-child:nth-child(odd):not(.few>div){grid-column:1/-1}#users .tall{max-height:none}.tall tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;margin:0;padding:11px 2px;border:0;border-bottom:1px solid var(--line);border-radius:0;background:none}.tall td{padding:0;width:auto}.tall td::before{content:none}.seen td:nth-child(3){grid-area:1/2;text-align:right}.seen td:nth-child(2){grid-area:2/2;text-align:right}.seen .pill{margin:4px 0 0 4px}.seen td.num{color:var(--ink3);font-size:12px}.seen td.num .count{font:inherit;color:var(--ink2)}.seen td.num .count::after{content:" transaksi terkirim"}.seen td:nth-child(5){font-size:12px;color:var(--ink3)}.seen td:nth-child(5) small{display:none}.seen td:nth-child(5) .strong{font-weight:400}
#users tr{display:flex;flex-wrap:wrap;gap:3px 14px}#users td{order:3;font-size:12px;color:var(--ink3)}#users td:nth-child(2){order:1;flex:1 1 60%;min-width:0}#users td:nth-child(2) .email{font-size:14px}#users td:nth-child(1){order:2;text-align:right}#users td:nth-child(1) small:last-child,#users [data-label=Perangkat] small{display:none}#users td .strong:not(.email){font-weight:500;color:var(--ink2)}#users td .count{font:inherit;color:var(--ink2)}#users td .count::after{content:" transaksi"}
.tall [data-label=Username] .muted::before{content:"Username: "}.tall [data-label=Wallet] .muted::before{content:"Wallet: "}.tall .num :is(.muted,.warn)::before{content:"Transaksi: "}.tall [data-label=Perangkat] .muted::before,.new .un::before{content:"Perangkat: "}
#baru-daftar{max-height:458px}.new>:is(.tx1,.dv){font-size:12px;color:var(--ink3)}.new>:is(.tx1,.dv) small{display:none}.tx1::before{content:"Transaksi: "}.tx1+.dv{text-align:right}}
@media (max-width:760px){.fsteps{grid-template-columns:repeat(2,minmax(0,1fr))}.new{grid-template-columns:minmax(0,1fr) auto;padding-block:12px}.new .at{text-align:right}.new>span:nth-child(3){display:none}.find{flex-basis:100%}}
`;

const STYLES = `
:root{--bg:#0a1224;--panel:#101b33;--panel2:#15223f;--line:rgba(150,172,214,.14);--ink:#eef3fb;--ink2:#a9b6cc;--ink3:#8596b4;--blue:#7aa2ff;--action:#2563eb;--green:#34d399;--violet:#b9a6ff;--amber:#f5b454;--mono:'Geist Mono',ui-monospace,monospace}
*{box-sizing:border-box}[hidden]{display:none!important}html,body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 'Geist',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--blue)}:focus-visible{outline:2px solid var(--blue);outline-offset:2px;border-radius:6px}
h1,h2{margin:0;letter-spacing:-.02em}code{font-family:var(--mono)}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.eyebrow{font:500 11px/1 var(--mono);letter-spacing:.12em;color:var(--ink3);text-transform:uppercase}
.muted{color:var(--ink3)}.warn{color:var(--amber)}.quiet{margin:0;color:var(--ink3);font-size:13px;max-width:92ch}.quiet a{color:var(--ink2)}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;z-index:9;padding:8px 12px;background:var(--panel2)}
.button{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:10px;padding:9px 14px;background:var(--action);color:#fff;font:600 13px 'Geist',sans-serif;text-decoration:none;cursor:pointer;transition:background .15s,transform .15s}
.button:hover{background:#1d4ed8}.button:active{transform:translateY(1px)}.button.ghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.shell{display:grid;grid-template-columns:236px minmax(0,1fr);min-height:100vh}
.side{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;gap:22px;padding:22px 14px;border-right:1px solid var(--line);background:linear-gradient(180deg,#0d1730,#0a1224);overflow-y:auto}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font-weight:600;font-size:15px}.brand span{white-space:nowrap}.brand b{color:var(--blue);font-weight:600}
.brand em{margin-left:auto;font:500 10px var(--mono);font-style:normal;letter-spacing:.08em;color:var(--green);border:1px solid rgba(52,211,153,.35);padding:2px 6px;border-radius:999px}
.side nav{display:grid;gap:2px}.side nav a{padding:7px 10px;border-radius:8px;color:var(--ink2);text-decoration:none;font-weight:500}.side nav a:hover,.side nav a[aria-current]{background:var(--panel2);color:var(--ink)}
.main-nav a{font-size:15px}.side nav a[aria-current]{font-weight:600}.more-nav p{margin:0;padding:0 10px 4px;color:var(--ink3);font-size:12px}.side .more-nav a{padding-block:5px;font-size:13px}.phone-nav{display:none}
.side-foot{margin-top:auto;display:grid;gap:4px;font-size:12px;color:var(--ink3)}.side-foot code{color:var(--ink2)}.side-foot a{margin-top:6px;text-decoration:none}
main{padding:28px clamp(16px,3vw,40px) 48px;display:grid;gap:20px;align-content:start;min-width:0}main:focus{outline:none}
.head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap}.head h1{font-size:30px;font-weight:650}.head p{margin:4px 0 0;color:var(--ink3)}.head .viewer-line{margin-top:2px;font-size:13px}.viewer-line b{color:var(--ink2);font-weight:600}
.viewer{color:var(--ink);font-weight:600;word-break:break-all}
.ribbon{display:grid;grid-template-columns:1.35fr repeat(3,1fr);border:1px solid var(--line);border-radius:18px;overflow:hidden;background:var(--panel)}
.stat{display:grid;gap:8px;align-content:start;padding:18px 20px;border-left:1px solid var(--line);position:relative}
.stat:first-child{border-left:0;background:linear-gradient(135deg,rgba(37,99,235,.22),transparent 70%)}
.stat strong{font:500 34px/1 var(--mono);letter-spacing:-.03em;font-variant-numeric:tabular-nums}.stat:first-child strong{font-size:44px}
.stat small{color:var(--ink3);font-size:12px}.stat.blue strong{color:#cfdcff}.stat.green strong{color:var(--green)}.stat.violet strong{color:var(--violet)}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:20px;min-width:0;scroll-margin-top:16px}
.panel-title{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:18px;flex-wrap:wrap}.panel-title h2{font-size:18px;margin-top:6px;font-weight:600}
.tag{font:500 12px var(--mono);color:var(--ink2);background:var(--panel2);padding:5px 10px;border-radius:999px}
.title-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.button.small{padding:8px 12px;font-size:12px}
.mark summary{cursor:pointer;color:var(--ink2)}.mark summary b{color:var(--ink);font-weight:600}.mark summary span{color:var(--blue);text-decoration:underline;margin-left:4px}
.mark form{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-top:10px;padding:14px 16px;border-radius:14px;background:var(--panel);border:1px solid var(--line)}.mark fieldset{display:flex;flex-wrap:wrap;gap:4px 18px;border:0;padding:0;margin:0}.mark legend{padding:0;color:var(--ink3);font-size:12px}
.mark label{display:flex;align-items:center;gap:7px;min-height:32px}.mark input{accent-color:var(--action);width:17px;height:17px;margin:0}.mark p{flex-basis:100%;margin:0;color:var(--ink3);font-size:13px;max-width:92ch}
table{width:100%;border-collapse:collapse}th{text-align:left;font:500 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3);padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:12px;border-bottom:1px solid var(--line);vertical-align:top}tbody tr:hover td{background:rgba(122,162,255,.05)}
.tools{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.tabs{display:flex;gap:4px;flex-wrap:wrap;background:var(--bg);padding:4px;border-radius:12px;border:1px solid var(--line)}
.tabs a{padding:6px 11px;border-radius:9px;color:var(--ink2);text-decoration:none;font-weight:500;font-size:13px}.tabs a span{font:500 11px var(--mono);color:var(--ink3);margin-left:4px}
.tabs a:hover{color:var(--ink)}.tabs a[aria-current]{background:var(--panel2);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.chip{display:inline-flex;align-items:center;gap:8px;align-self:center;padding:6px 10px;border-radius:999px;background:rgba(37,99,235,.18);color:#cfdcff;text-decoration:none;font-size:13px;font-weight:500}.chip:hover{background:rgba(37,99,235,.3)}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:12px}
.users{min-width:880px}.users code.agent{display:block;max-width:520px;white-space:normal;word-break:break-all;font-size:10px;margin-top:4px}
.users td small{display:block;color:var(--ink3);font-size:12px;margin-top:2px}.strong{font-weight:600}a.email{color:var(--ink);text-decoration:none;border-bottom:1px solid transparent}a.email:hover{color:var(--blue);border-bottom-color:currentColor}
.back{display:inline-block;margin-bottom:8px;font-size:13px;text-decoration:none}.detail-email{word-break:break-all}.facts .stat strong{font-size:22px}.facts .stat:first-child strong{font-size:26px}
.detail-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.detail-grid .panel{margin:0}.list{list-style:none;margin:0;padding:0;display:grid;gap:8px}.list li{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13px}.list li:last-child{border-bottom:0}.list small{color:var(--ink3)}
.dir-sent{color:var(--amber)}.dir-received{color:var(--green)}@media (max-width:1100px){.detail-grid{grid-template-columns:1fr}}.email{word-break:break-all}
.users code{font-size:11px;color:var(--ink3)}.handle{font-weight:600;color:var(--blue)}
.addr{font:12px/1.45 var(--mono);color:var(--ink2);word-break:break-all;display:inline-block;max-width:30ch;text-decoration:none;border-bottom:1px dashed rgba(122,162,255,.35)}.addr:hover{color:var(--blue)}
.th-sort{display:inline-flex;align-items:center;gap:6px;color:inherit;text-decoration:none}.th-sort:hover,th[aria-sort] .th-sort{color:var(--ink)}.th-arrow{color:var(--ink3)}th[aria-sort] .th-arrow{color:var(--blue)}
.num{text-align:right}.count{font:500 18px var(--mono);font-variant-numeric:tabular-nums}
.pill{display:inline-block;font:500 10px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;padding:4px 6px;border-radius:6px;margin-right:6px;background:var(--panel2);color:var(--ink2)}
.pill.real,.pill.ok{background:rgba(52,211,153,.14);color:var(--green)}
.pill.fail{background:rgba(245,180,84,.14);color:var(--amber)}.pill.simulation{background:rgba(185,166,255,.14);color:var(--violet)}.pill.load_test{background:rgba(245,180,84,.14);color:var(--amber)}.pill.admin{background:rgba(37,99,235,.25);color:#cfdcff}.pill.team{background:rgba(52,211,153,.08);color:#9fe7c9;box-shadow:inset 0 0 0 1px rgba(52,211,153,.3)}
.filters{display:grid;grid-template-columns:minmax(200px,1.5fr) repeat(3,minmax(150px,1fr)) auto;gap:10px;align-items:end;margin:0 0 12px;padding:14px;border-radius:14px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}
.field{display:grid;gap:6px;min-width:0}.field span{font:500 10px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--ink3)}
.field input,.field select{width:100%;height:42px;min-width:0;background:var(--panel);border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:9px 12px;font:inherit;color-scheme:dark}.field input::placeholder{color:var(--ink3)}.field input:focus,.field select:focus{outline:2px solid var(--blue);outline-offset:1px}
.filter-actions{display:flex;align-items:center;gap:10px}.active-filters{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
@media (min-width:1001px){.filters.wide{grid-template-columns:repeat(3,minmax(0,1fr))}}@media (min-width:1180px){.filters.wide{grid-template-columns:minmax(160px,1.3fr) repeat(4,minmax(120px,1fr)) auto}}
@media (max-width:1000px){.filters{grid-template-columns:1fr 1fr}.field.grow{grid-column:1/-1}}@media (max-width:520px){.filters{grid-template-columns:1fr}}
.sorts{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin:-4px 0 12px;font-size:12px}.sorts .muted{margin-right:6px}.sorts a{padding:4px 9px;border-radius:999px;color:var(--ink2);text-decoration:none}.sorts a:hover{color:var(--ink)}.sorts a[aria-current]{background:var(--panel2);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.pager{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px;font-size:13px;color:var(--ink3)}.pager span:last-child{display:flex;gap:14px;align-items:center}.pager b{color:var(--ink2);font-weight:500}.pager a{text-decoration:none}
.empty{padding:28px;text-align:center;color:var(--ink3);border:1px dashed var(--line);border-radius:12px}
.note{margin:14px 0 0;font-size:12px;color:var(--ink3);max-width:110ch}.note b{color:var(--ink2);font-weight:600}
.foot{font-size:12px;color:var(--ink3);text-align:center}
.notice{margin:0;padding:12px 14px;border:1px solid rgba(52,211,153,.25);border-radius:12px;background:rgba(52,211,153,.08);color:var(--green)}
.notice.warn{border-color:rgba(245,180,84,.3);background:rgba(245,180,84,.08);color:var(--amber)}
.users-notice{margin:0 0 12px}.notice a{color:inherit;font-weight:600}.empty a{font-weight:600}
.report-tabs{margin-bottom:16px}.report-table{min-width:760px}.report-status,.session{white-space:nowrap}
.report-status.received{color:var(--blue);background:rgba(37,99,235,.15)}.report-status.under_review{color:var(--amber);background:rgba(245,180,84,.12)}
.report-status.resolved,.report-status.no_action{color:var(--green);background:rgba(52,211,153,.12)}
.report-detail h3{margin:20px 0 8px;font-size:14px}.report-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0;padding:16px;border-radius:12px;background:var(--bg)}
.report-facts div{min-width:0}.report-facts dt{color:var(--ink3);font-size:12px}.report-facts dd{margin:4px 0 0;overflow-wrap:anywhere}.report-details{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink2)}
.report-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}.report-photos a{display:block;overflow:hidden;border:1px solid var(--line);border-radius:12px;background:var(--bg)}.report-photos img{display:block;width:100%;height:220px;object-fit:contain}
.report-actions{margin-top:22px;padding-top:16px;border-top:1px solid var(--line)}.report-actions h3{margin-top:0}.report-actions p{margin:0 0 12px}.report-buttons{display:flex;gap:8px;flex-wrap:wrap}.report-buttons form{margin:0}
.gate{min-height:100vh;display:grid;place-content:center;grid-template-columns:min(440px,100%);padding:16px;background:radial-gradient(60% 50% at 50% 0%,rgba(37,99,235,.18),transparent)}
.gate-card{display:grid;gap:12px;justify-items:start;background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:28px}
.gate-card h1{font-size:24px}.gate-actions{display:flex;flex-wrap:wrap;gap:8px}.gate-card p{margin:0;color:var(--ink2)}.gate-card .muted{color:var(--ink3);font-size:13px}.gate-card .button{margin-top:8px}
.id{display:block;width:100%;padding:10px 12px;background:var(--bg);border:1px solid var(--line);border-radius:10px;font-size:13px;word-break:break-all;user-select:all}
.dev-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.dev-card{padding:14px;border-radius:12px;background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);min-width:0}
.dev-card ul{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px}.dev-card li{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(40px,1fr) auto 36px;align-items:center;gap:8px;font-size:13px}
.dev-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink)}.dev-bar{height:6px;border-radius:999px;background:var(--panel2);overflow:hidden}.dev-bar i{display:block;height:100%;border-radius:inherit;background:var(--blue)}
.dev-card b{font:600 13px var(--mono);text-align:right}.dev-card small{color:var(--ink3);font:500 11px var(--mono);text-align:right}
@media (max-width:1100px){.dev-grid{grid-template-columns:1fr}}
@media (max-width:520px){.report-facts{grid-template-columns:1fr}.report-photos{grid-template-columns:1fr 1fr}.report-photos img{height:160px}}
@media (max-width:1100px){.ribbon{grid-template-columns:1fr 1fr}.stat:nth-child(3){border-left:0}.stat:nth-child(n+3){border-top:1px solid var(--line)}}
@media (max-width:860px){.shell{grid-template-columns:minmax(0,1fr);align-content:start}.side{position:static;height:auto;display:grid;grid-template-columns:1fr auto;align-items:center;gap:10px;padding:12px 16px 0;border-right:0;border-bottom:1px solid var(--line);overflow:visible}
.brand em{margin-left:8px}.more-nav,.side-foot{display:none!important}.side .main-nav{grid-column:1/-1;grid-row:2;display:flex;gap:18px;overflow-x:auto;scrollbar-width:none}.side .main-nav a{white-space:nowrap;padding:8px 0 10px;border-radius:0;font-size:14px;border-bottom:2px solid transparent;background:none}.side .main-nav a[aria-current]{border-color:var(--blue)}
.phone-nav{display:block;position:relative}.phone-nav summary{cursor:pointer;padding:6px 10px;color:var(--ink2);border-radius:8px;box-shadow:inset 0 0 0 1px var(--line)}.phone-nav nav{position:absolute;right:0;top:38px;z-index:5;width:220px;padding:6px;border-radius:12px;background:var(--panel2);box-shadow:0 14px 40px rgba(3,7,18,.6)}.phone-nav nav a[aria-current]{background:var(--panel)}main{padding:20px 16px 40px}.head h1{font-size:24px}}
@media (max-width:520px){.ribbon{grid-template-columns:1fr}.stat{border-left:0;border-top:1px solid var(--line)}.stat:first-child{border-top:0}}
@media (max-width:640px){.table-wrap{border:0;overflow:visible;max-height:none}.users{min-width:0}.users thead{display:none}.users,.users tbody,.users tr,.users td{display:block;width:100%}
.users tr{border:1px solid var(--line);border-radius:12px;padding:6px 0;margin-bottom:10px;background:var(--panel2)}.users td{border:0;padding:6px 14px}.users td::before{content:attr(data-label);display:block;font:500 10px/1.6 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3)}
.users td.num{text-align:left}.addr{max-width:none}tbody tr:hover td{background:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;
