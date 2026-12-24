// Server-rendered, script-free HTML for the admin host (admin.salapi.app). Pure:
// data in, document out. Links are relative to that host's "/"; appUrl is the main app.
import { html, SafeHtml } from "./admin-html.ts";
import { DEVICE_KIND_LABEL, browserLabel, osLabel, parseUserAgent, summarizeDevices, type DeviceShare, type UserDevice } from "./admin-devices.ts";
import { CHECK_LABEL, CHECK_PILL, CHECK_TONE, SETUP_STAGES, STAGE_LABEL, type DirectoryIdentity } from "./admin-identity.ts";
import { ADMIN_PAGE_SIZE, CHECK_FILTERS, DEFAULT_SEGMENT, SEGMENT_FILTERS, SEGMENT_LABEL, SORTS, accountSegment, activationFunnel, dailySignups, providerLabel, filterUsers, inMonth, inPeriod, monthlySignups, onlyReal, signupMonths, wibDay, wibMonth, withCheck, type ActivationFunnel, type AdminAccountRow, type AdminAuthUser, type AdminQuery, type AdminSegment, type AdminSegmentFilter, type AdminSort, type CheckFilter, type DailySignups, type MonthlySignups, type RealUser, type SnapshotState } from "./admin-users.ts";

export interface AdminPanelData {
  users: readonly AdminAuthUser[];
  /** Not read any more: each account carries its own wallet, so the page counts those of real people. */
  walletCount?: number | null;
  rows: readonly AdminAccountRow[];
  query: AdminQuery;
  page: number;
  pages: number;
  matches: number;
  adminIds: ReadonlySet<string>;
  viewerId: string;
  viewerEmail: string | null;
  /** null = no snapshot yet; undefined = the snapshot read failed. */
  snapshot?: SnapshotState | null;
  now: Date;
  appUrl: string;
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
const SORT_LABEL: Record<AdminSort, string> = { daftar: "Daftar terbaru", masuk: "Terakhir masuk", tx: "Tx terbanyak", lama: "Daftar terlama" };
const CHECK_FILTER_LABEL: Record<CheckFilter, string> = { ...CHECK_LABEL, none: "Belum pernah mulai" };
const number = (value: number) => value.toLocaleString("id-ID");
const stamp = (iso: string) => `${DAY.format(new Date(iso))}, ${TIME.format(new Date(iso))} WIB`;
const valid = (iso: string | null | undefined): iso is string => typeof iso === "string" && Number.isFinite(Date.parse(iso));

/**
 * Applies the directory filters as soon as they change, so nobody has to press
 * "Terapkan" (still there, and still the way, when JavaScript is off). A month
 * and a date range are alternative periods: choosing one clears the other.
 * Chromium fires "change" on every arrow key in a closed select and on every
 * typed date segment, so those wait for a short pause; a half-typed date
 * (year "0002", a cleared segment) is never sent. Search applies on Enter
 * (native), on leaving the box, and when cleared with its ✕.
 */
export const ADMIN_FILTER_SCRIPT = `(() => {
  const form = document.querySelector("form.filters");
  if (!form) return;
  const { month, from, to, q, check } = form.elements;
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => form.requestSubmit(), 800); };
  form.addEventListener("submit", () => clearTimeout(timer));
  form.addEventListener("change", event => {
    const field = event.target;
    if (field === month) { from.value = ""; to.value = ""; return later(); }
    if (field === from || field === to) {
      if (field.validity.badInput || (field.value && !/^20\\d\\d-\\d\\d-\\d\\d$/.test(field.value))) return clearTimeout(timer);
      month.value = "";
      return later();
    }
    if (field === q) form.requestSubmit();
    else if (field === check) later();
  });
  q.addEventListener("search", () => { if (!q.value) form.requestSubmit(); });
  // Back/forward can restore edited controls the list does not reflect.
  addEventListener("pageshow", event => { if (event.persisted) form.reset(); });
  const apply = form.querySelector(".filter-actions button");
  if (apply) {
    apply.hidden = true;
    if (!apply.parentElement.querySelector("a")) apply.parentElement.hidden = true;
  }
})();`;

const NONCE = /^[A-Za-z0-9+/]+={0,2}$/;

/** The admin document. Only the panel passes the CSP nonce, which adds the filter script. */
export function renderAdminDocument(title: string, body: SafeHtml, nonce?: string | null): string {
  const script = nonce && NONCE.test(nonce) ? html`<script nonce="${nonce}">${new SafeHtml(ADMIN_FILTER_SCRIPT)}</script>` : "";
  return html`<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#0a1224">
<title>${title}</title><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap">
<style>${new SafeHtml(STYLES)}</style></head><body>${body}${script}</body></html>`.value;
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

/** Pengguna. Every figure and chart above the directory is of real people; the directory's tabs hold everyone else. */
export function renderAdminPanel(data: AdminPanelData): SafeHtml {
  const real = onlyReal(data.users, accountSegment), wallets = real.every(user => user.wallet !== undefined) ? real.filter(user => user.wallet) : null;
  const months = monthlySignups(real, data.now), thisMonth = months.at(-1);
  const funnel = activationFunnel(real, data.snapshot ?? null, data.now);
  const share = (value: number) => `${Math.round(value / Math.max(1, real.length) * 100)}% dari pengguna asli`;
  const left = SEGMENT_FILTERS.map(segment => ({ segment, count: data.users.filter(user => accountSegment(user) === segment).length })).filter(({ segment, count }) => segment !== "real" && count);
  return renderShell(data, "users", html`
    <header class="head" id="overview" tabindex="-1">
      <div><h1>Pengguna</h1><p>${LONG.format(data.now)} · ${TIME.format(data.now)} WIB · Stellar Testnet</p>
        <p class="viewer-line">Masuk sebagai <b>${data.viewerEmail ?? data.viewerId}</b> · Admin</p></div>
      <a class="button" href="${adminHref(data.query, data.page)}">↻ Perbarui data</a>
    </header>
    <section class="ribbon" aria-label="Angka utama">
      ${stat("Pengguna asli", number(real.length), html`Total akun orang asli`, "blue", view({ segment: "real" }))}
      ${stat("Daftar bulan ini", number(thisMonth?.count ?? 0), html`${thisMonth ? monthLabel(thisMonth.month) : "Belum ada"}`, "green", view({ segment: "real", month: thisMonth?.month ?? "" }))}
      ${stat("Pernah bertransaksi", data.snapshot ? number(funnel.transacted) : data.snapshot === null ? "Belum ada" : "Gagal dimuat", html`${data.snapshot ? share(funnel.transacted) : "Dari snapshot harian"}`, "", view({ segment: "real", sort: "tx" }))}
      ${stat("Punya wallet", wallets ? number(wallets.length) : "Gagal dimuat", html`${wallets ? share(wallets.length) : "Wallet Stellar Testnet"}`, "violet", view({ segment: "real" }))}
    </section>
    <p class="quiet">Semua angka dan grafik di halaman ini hanya orang asli.${left.length ? html` Tidak ikut: ${left.map(({ segment, count }, i) => html`${i ? ", " : ""}<a href="${view({ segment })}">${number(count)} ${LEFT_OUT[segment]}</a>`)}.` : ""}</p>
    ${renderMonths(months, dailySignups(real, data.now))}
    ${renderActivation(data, funnel)}
    ${data.identity ? renderWallets(wallets, data.identity) : ""}
    ${renderUsers(data)}
    <footer class="foot">Salapi Admin · Waktu dalam WIB · Data akun dan username dari Supabase, transaksi dari snapshot harian Stellar Testnet</footer>`);
}

/** What no headline or chart counts, in words. */
const LEFT_OUT: Record<AdminSegmentFilter, string> = { all: "", real: "", team: "akun tim", simulation: "akun simulasi", load_test: "akun load test", qa: "akun QA" };

/** The quiet line of a page whose list holds everyone but whose figures don't. `segments`: whose each `what` is, null for an
 *  account that is gone. */
export function leftOutLine(segments: readonly (AdminSegment | null)[], what: string): SafeHtml {
  const left = [...SEGMENT_FILTERS, null].flatMap(segment => { const count = segments.filter(own => own === segment).length; return segment === "real" || !count ? [] : [`${number(count)} ${what} dari ${segment ? LEFT_OUT[segment] : "akun yang sudah dihapus"}`]; });
  return html`<p class="quiet">Angka ringkasan hanya orang asli.${left.length ? ` Tidak dihitung: ${left.join(", ")}. Daftar di bawah memuat semuanya.` : ""}</p>`;
}

export interface AdminViewer { viewerId: string; viewerEmail: string | null; appUrl: string }

/** A menu entry by its `section` ("" = Ringkasan), or "/" for a page that names none. */
export type AdminMenu = "/" | "" | "fee-wallets" | "gas-fee" | "users" | "verifications" | "ramp" | "receipts" | "cause-reports" | "cause-reviews" | "cause-comments" | "feedback";
const MONEY_MENU = html`<a href="/">Ringkasan</a><a href="/?section=fee-wallets">Fee masuk</a><a href="/?section=gas-fee">Gas fee</a>`;
const MORE_MENU = html`<a href="/?section=users">Pengguna</a><a href="/?section=verifications">Verifikasi</a><a href="/?section=ramp">Isi saldo &amp; Tarik dana</a><a href="/?section=receipts&amp;state=attention">Receipts</a><a href="/?section=cause-reports">Cause reports</a><a href="/?section=cause-reviews">Cause reviews</a><a href="/?section=cause-comments">Cause comments</a><a href="/?section=feedback&amp;state=open">Feedback</a>`;
/** The menu with this page's own entry marked. */
const markMenu = (menu: SafeHtml, current: AdminMenu) => current === "/" ? menu
  : new SafeHtml(menu.value.replace(new RegExp(`<a (?=href="/${current ? `\\?section=${current}["&]` : `"`})`), `<a aria-current="page" `));

/** Sidebar + main column of every page. `current` is the page's own menu entry. */
export function renderShell(viewer: AdminViewer, current: AdminMenu, main: SafeHtml): SafeHtml {
  const more = markMenu(MORE_MENU, current);
  return html`<a class="skip" href="#isi">Lewati menu</a><div class="shell">
  <aside class="side">
    <a class="brand" href="/"><img src="/icon.svg" alt="" width="30" height="30"><span>Salapi <b>Admin</b></span><em>Testnet</em></a>
    <nav class="main-nav" aria-label="Menu uang">${markMenu(MONEY_MENU, current)}</nav>
    <nav class="more-nav" aria-label="Menu lainnya"><p>Lainnya</p>${more}</nav>
    <details class="phone-nav"><summary>Menu</summary><nav aria-label="Menu lainnya">${more}</nav></details>
    <div class="side-foot"><span>Admin</span><strong class="viewer">${viewer.viewerEmail ?? "Tanpa email"}</strong><code title="${viewer.viewerId}">${viewer.viewerId.slice(0, 8)}</code><a href="${viewer.appUrl}" target="_blank" rel="noopener noreferrer">Buka Salapi ↗</a></div>
  </aside>
  <main id="isi" tabindex="-1">${main}</main>
</div>`;
}

/** The whole card links to the filtered directory; links inside the subtitle stay clickable above it. */
function stat(label: string, value: string, sub: SafeHtml, tone: string, href: string): SafeHtml {
  return html`<div class="stat ${tone}"><a class="stat-link" href="${href}"><span class="eyebrow">${label}</span><strong>${value}</strong><span class="cue" aria-hidden="true">↗</span></a><small>${sub}</small></div>`;
}

/** Directory link for a filter, starting from the default view (real users, page 1). */
function view(filter: Partial<AdminQuery>): string {
  return adminHref({ segment: DEFAULT_SEGMENT, q: "", month: "", page: 1, sort: "daftar", ...filter }, 1);
}

function monthLabel(month: string): string {
  return MONTH.format(new Date(`${month}-01T00:00:00Z`));
}

/** Real sign-ups, with "this month" up front: a hero card, monthly columns, the last 30 days, and a foldable table. */
function renderMonths(months: readonly MonthlySignups[], days: readonly DailySignups[]): SafeHtml {
  if (!months.length) return html`<section class="panel" aria-labelledby="months-title"><div class="panel-title"><div><span class="eyebrow">AKUISISI</span><h2 id="months-title">Pendaftaran</h2></div></div><p class="muted">Belum ada orang asli yang mendaftar.</p></section>`;
  const max = Math.max(1, ...months.map(month => month.count));
  const current = months[months.length - 1], previous = months.length > 1 ? months[months.length - 2] : null;
  const diff = previous ? current.count - previous.count : 0;
  const delta = !previous ? html`<span class="delta flat">Bulan pertama</span>`
    : diff > 0 ? html`<span class="delta up">▲ ${number(diff)} dari ${monthLabel(previous.month)}</span>`
    : diff < 0 ? html`<span class="delta down">▼ ${number(-diff)} dari ${monthLabel(previous.month)}</span>`
    : html`<span class="delta flat">Sama seperti ${monthLabel(previous.month)}</span>`;
  return html`<section class="panel acq" aria-labelledby="months-title">
    <div class="panel-title"><div><span class="eyebrow">AKUISISI</span><h2 id="months-title">Pendaftaran</h2></div></div>
    <div class="acq-grid">
      <a class="acq-hero" href="${view({ segment: "real", month: current.month })}">
        <span class="eyebrow">Bulan ini · ${monthLabel(current.month)}</span>
        <strong>${number(current.count)}</strong>
        <span class="acq-sub">pengguna asli baru</span>
        ${delta}
        <span class="acq-cta">Lihat akunnya <span aria-hidden="true">→</span></span>
      </a>
      <div class="acq-chart" role="list" aria-label="Pendaftaran per bulan">
        ${months.map(month => html`<a class="mcol${month.month === current.month ? " now" : ""}" role="listitem" href="${view({ segment: "real", month: month.month })}" aria-label="${monthLabel(month.month)}: ${number(month.count)} orang asli">
          <span class="mbars" aria-hidden="true"><i style="height:${(month.count / max * 100).toFixed(2)}%" data-v="${number(month.count)}"></i></span>
          <span class="mlabel" aria-hidden="true">${monthLabel(month.month)}</span>
        </a>`)}
      </div>
    </div>
    ${renderDaily(days)}
    <details class="acq-table"><summary>Rincian per bulan</summary>
      <table class="mini"><thead><tr><th>Bulan</th><th>Orang asli</th></tr></thead><tbody>
        ${[...months].reverse().map(month => html`<tr><td><a href="${view({ segment: "real", month: month.month })}">${monthLabel(month.month)}</a></td><td>${number(month.count)}</td></tr>`)}
      </tbody></table>
    </details>
  </section>`;
}

/**
 * Real accounts from sign-up to repeat use, folded by default (native
 * <details>, no script): the summary line carries the headline numbers.
 */
function renderActivation({ snapshot }: AdminPanelData, funnel: ActivationFunnel): SafeHtml {
  const base = Math.max(1, funnel.registered);
  const pct = (value: number, of = base) => `${Math.round(value / Math.max(1, of) * 100)}%`;
  const status = snapshot === undefined ? "Snapshot gagal dimuat" : snapshot === null ? "Belum ada snapshot"
    : `Snapshot ${stamp(snapshot.capturedAt)}`;
  const steps: { label: string; hint: string; value: number | null }[] = [
    { label: "Terdaftar", hint: "Akun asli", value: funnel.registered },
    { label: "Punya username", hint: "Sudah klaim @username", value: snapshot ? funnel.username : null },
    { label: "Pernah bertransaksi", hint: "≥1 transaksi selain klaim username", value: snapshot ? funnel.transacted : null },
    { label: "Rutin", hint: "≥3 transaksi selain klaim username", value: snapshot ? funnel.regular : null },
  ];
  return html`<details class="panel fold" id="activation">
    <summary>
      <div><span class="eyebrow">AKTIVASI · PENGGUNA ASLI</span><h2 id="funnel-title">Dari daftar ke transaksi</h2></div>
      <div class="fold-kpis">${snapshot
        ? html`<span><b>${pct(funnel.transacted)}</b> pernah bertransaksi</span><span><b>${number(funnel.regular)}</b> rutin</span>`
        : html`<span>${status}</span>`}</div>
      <span class="chev" aria-hidden="true"></span>
    </summary>
    <div class="fold-body">
      <div class="fold-meta"><span class="tag">${status}</span></div>
      <ol class="fsteps">${steps.map((step, i) => {
        const before = i ? steps[i - 1].value : null;
        return html`<li class="fstep">
          <span class="eyebrow">Langkah ${i + 1}</span>
          <b>${step.value === null ? "Belum ada" : number(step.value)}</b>
          <span class="fname">${step.label}</span><small>${step.hint}</small>
          <span class="fbar" aria-hidden="true"><i style="width:${step.value === null ? 0 : (step.value / base * 100).toFixed(1)}%"></i></span>
          <span class="fpct">${step.value === null ? "" : html`${pct(step.value)} dari terdaftar${i && before ? html` · <em>${pct(step.value, before)} dari langkah sebelumnya</em>` : ""}`}</span>
        </li>`;
      })}</ol>
      <div class="active-grid">
        <div><strong>${number(funnel.signedIn7)}</strong><span>Login 7 hari</span></div>
        <div><strong>${number(funnel.signedIn30)}</strong><span>Login 30 hari</span></div>
        <div><strong>${funnel.transacting7 === null ? "Belum ada" : number(funnel.transacting7)}</strong><span>${funnel.transacting7 === null || !snapshot?.weekAgoAt ? "Bertransaksi 7 hari (butuh 7 hari riwayat snapshot)" : `Bertransaksi 7 hari, antara snapshot ${stamp(snapshot.weekAgoAt)} dan ${stamp(snapshot.capturedAt)}`}</span></div>
      </div>
      ${snapshot && funnel.covered < funnel.registered ? html`<p class="note">${number(funnel.registered - funnel.covered)} akun asli belum ada di snapshot (daftar setelahnya atau gagal dibaca) dan akan ikut di snapshot berikutnya.</p>` : ""}
      <p class="note">Langkah on-chain diambil dari snapshot harian terakhir. Klaim username juga dihitung satu transaksi, jadi "bertransaksi" hanya menghitung transaksi di luar itu. Angka ini perkiraan karena percobaan yang gagal di ledger ikut terhitung. Login adalah kali terakhir akun itu masuk, dari Supabase Auth, dan masuk pertama saat mendaftar ikut dihitung; membuka aplikasi tanpa masuk lagi tidak tercatat.</p>
    </div>
  </details>`;
}

/** Who holds the key of each real person's wallet, and how far each move to a passkey got. Folded by default, like the activation steps. */
function renderWallets(wallets: readonly RealUser[] | null, { passkeys, setups, allowlist }: DirectoryIdentity): SafeHtml {
  const failed = html`<span class="warn">Gagal dimuat</span>`;
  const own = wallets && passkeys ? wallets.filter(user => passkeys.has(user.id.toLowerCase())).length : null;
  const passkey = own === null ? failed : number(own), salapi = own === null ? failed : number(wallets!.length - own);
  return html`<details class="panel fold" id="wallets">
    <summary>
      <div><span class="eyebrow">WALLET · PENGGUNA ASLI</span><h2>Siapa yang memegang kunci</h2></div>
      <div class="fold-kpis"><span><b>${salapi}</b> Salapi</span><span><b>${passkey}</b> passkey</span></div>
      <span class="chev" aria-hidden="true"></span>
    </summary>
    <div class="fold-body">
      <div class="active-grid">
        <div><strong>${salapi}</strong><span>Kunci dipegang Salapi</span></div>
        <div><strong>${passkey}</strong><span>Kunci dipegang pemiliknya lewat passkey</span></div>
        <div><strong>${allowlist ? "Aktif" : "Mati"}</strong><span>${allowlist ? "Daftar izin passkey: hanya akun di daftar yang bisa pindah" : "Daftar izin passkey: belum ada akun yang bisa pindah"}</span></div>
      </div>
      <p class="note"><b>Tahap pindah ke passkey, semua akun</b> ${setups ? SETUP_STAGES.map((stage, i) => html`${i ? " · " : ""}${STAGE_LABEL[stage]} <b>${number(setups[stage])}</b>`) : failed}</p>
    </div>
  </details>`;
}

/** The last 30 WIB days: a bar a day, a dot for quiet days, the busiest day called out. */
function renderDaily(days: readonly DailySignups[]): SafeHtml {
  if (!days.length) return html``;
  const max = Math.max(1, ...days.map(day => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const busiest = days.reduce((top, day) => (day.count > top.count ? day : top), days[0]);
  const label = (day: string) => DAY_SHORT.format(new Date(`${day}T00:00:00Z`));
  return html`<div class="daily">
    <div class="daily-head"><span class="eyebrow">30 hari terakhir</span>
      <span class="chips"><span class="chip-stat real"><b>${number(total)}</b> orang asli</span>${busiest.count ? html`<span class="chip-stat">Tersibuk <b>${label(busiest.day)}</b> (${number(busiest.count)})</span>` : ""}</span></div>
    <div class="day-bars" role="img" aria-label="Pendaftaran harian 30 hari terakhir: ${number(total)} orang asli">
      ${days.map((day, i) => html`<span class="day${day.count ? "" : " quiet"}${i === days.length - 1 ? " today" : ""}" title="${label(day.day)}: ${number(day.count)} orang asli"><i class="day-real" style="height:${(day.count / max * 100).toFixed(2)}%"></i></span>`)}
    </div>
    <div class="day-axis" aria-hidden="true"><span>${label(days[0].day)}</span><span>${label(days[Math.floor(days.length / 2)].day)}</span><span>Hari ini</span></div></div>`;
}

function renderUsers(data: AdminPanelData): SafeHtml {
  const { query, page, pages, matches } = data;
  // Tab counts follow the period and identity check filters, so each tab says what clicking it shows.
  const scoped = withCheck(inPeriod(data.users, query), query.check);
  const months = signupMonths(data.users, data.now).reverse();
  const today = wibDay(data.now.toISOString());
  const filtered = Boolean(query.month || query.from || query.to);
  const dayLabel = (day: string) => DAY.format(new Date(`${day}T12:00:00+07:00`));
  const range = query.from && query.to ? `${dayLabel(query.from)} sampai ${dayLabel(query.to)}` : query.from ? `sejak ${dayLabel(query.from)}` : query.to ? `sampai ${dayLabel(query.to)}` : "";
  const segments = new Map<AdminSegmentFilter, number>(SEGMENT_FILTERS.map(segment => [segment, 0]));
  for (const user of scoped) segments.set(accountSegment(user), (segments.get(accountSegment(user)) ?? 0) + 1);
  segments.set("all", scoped.length);
  // One-click "this month" list for the active segment, next to the segment tabs.
  const thisMonth = wibMonth(data.now.toISOString());
  const thisMonthCount = withCheck(inMonth(data.users, thisMonth), query.check).filter(user => query.segment === "all" || accountSegment(user) === query.segment).length;
  const onThisMonth = query.month === thisMonth && !query.from && !query.to;
  const anyPeriod = !query.month && !query.from && !query.to;
  // Period filters ride along in the URL (tabs, bookmarks, "Perbarui data"), so they must
  // never hide newer signups silently: name what falls after the period, explain empty lists.
  const allTimeQuery = { ...query, month: "", from: "", to: "" };
  // What "Tampilkan semua waktu" would list (same segment and search), newest first.
  const allTimeMatches = filterUsers(data.users, { ...allTimeQuery, sort: "daftar" }).filter(user => valid(user.created_at));
  const segmentCount = data.users.filter(user => query.segment === "all" || accountSegment(user) === query.segment).length;
  const segmentName = query.segment === "all" ? "" : ` ${query.segment === "qa" ? "QA" : SEGMENT_LABEL[query.segment].toLowerCase()}`;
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
    <div class="panel-title"><div><span class="eyebrow">DIREKTORI AKUN</span><h2 id="users-title">Pengguna</h2></div>
      <div class="title-actions"><span class="tag">${number(matches)} akun</span><a class="button ghost small" href="${adminExportHref(query)}" download>⬇ Export akun asli (Excel${filtered ? ", sesuai filter" : ""})</a></div></div>
    <div class="tools">
      <nav class="tabs" aria-label="Segmen akun">${SEGMENT_FILTERS.map(segment => html`<a href="${adminHref({ ...query, segment }, 1)}"${segment === query.segment ? html` aria-current="page"` : ""}>${SEGMENT_LABEL[segment]} <span>${number(segments.get(segment) ?? 0)}</span></a>`)}</nav>
      <nav class="tabs" aria-label="Periode daftar"><a href="${adminHref({ ...query, month: "", from: "", to: "" }, 1)}"${anyPeriod ? html` aria-current="page"` : ""}>Semua waktu</a><a href="${adminHref({ ...query, month: thisMonth, from: "", to: "" }, 1)}"${onThisMonth ? html` aria-current="page"` : ""}>Bulan ini · ${monthLabel(thisMonth)} <span>${number(thisMonthCount)}</span></a></nav>
    </div>
    <form class="filters${data.identity?.checks ? " wide" : ""}" method="get" action="/#users" novalidate autocomplete="off" role="search" aria-label="Filter pengguna">
      <input type="hidden" name="section" value="users"><input type="hidden" name="segment" value="${query.segment}">${query.sort !== "daftar" ? html`<input type="hidden" name="sort" value="${query.sort}">` : ""}
      <label class="field grow"><span>Cari</span><input type="search" name="q" value="${query.q}" maxlength="100" placeholder="Email atau User ID" autocomplete="off"></label>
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
    ${data.devices === undefined ? "" : renderDeviceReport(data.devices, onlyReal(filterUsers(data.users, { ...query, segment: "real", sort: "daftar" }), accountSegment), [
      "Akun asli", query.month ? monthLabel(query.month) : "", range, !filtered ? "semua waktu" : "", query.check ? `verifikasi: ${CHECK_FILTER_LABEL[query.check].toLowerCase()}` : "", query.q ? `cari "${query.q}"` : "",
    ].filter(Boolean).join(" · "))}
    <nav class="sorts" aria-label="Urutan"><span class="muted">Urutkan</span>${SORTS.filter(sort => sort !== "tx" || data.snapshot).map(sort => html`<a href="${adminHref({ ...query, sort }, 1)}"${sort === query.sort ? html` aria-current="page"` : ""}>${SORT_LABEL[sort]}</a>`)}</nav>
    ${data.rows.length ? html`<div class="table-wrap"><table class="users">
      <thead><tr>${sortHeader(query, query.sort === "daftar" ? "lama" : "daftar", "Daftar", query.sort === "daftar" ? "descending" : query.sort === "lama" ? "ascending" : null)}<th>Akun</th>${data.devices === undefined ? "" : html`<th>Perangkat</th>`}<th>Username</th><th>Wallet</th>${data.snapshot
        ? sortHeader(query, "tx", "Tx terkirim", query.sort === "tx" ? "descending" : null, "num") : html`<th class="num">Tx terkirim</th>`}</tr></thead>
      <tbody>${data.rows.map(row => renderRow(row, data.adminIds, data.devices))}</tbody></table></div>
      <div class="pager"><span>Menampilkan ${number(first)} sampai ${number(first + data.rows.length - 1)} dari ${number(matches)}</span>
        <span>${page > 1 ? html`<a href="${adminHref(query, page - 1)}">← Sebelumnya</a>` : ""}<b>Halaman ${number(page)} dari ${number(pages)}</b>${page < pages ? html`<a href="${adminHref(query, page + 1)}">Berikutnya →</a>` : ""}</span></div>`
      : html`<p class="empty">${empty}</p>`}
    <p class="note"><b>Tx terkirim</b> diambil dari snapshot harian terakhir${data.snapshot ? ` (${stamp(data.snapshot.capturedAt)})` : ""}, dihitung dari sequence number wallet di Stellar Testnet: jumlah transaksi yang dikirim dari wallet itu, termasuk yang gagal di ledger, tanpa dana masuk. Riwayat lengkap ada di tautan Stellar Expert. <b>Export akun asli (Excel)</b> berisi semua akun asli yang cocok dengan filter bulan dan tanggal (bukan hanya halaman ini), dengan kolom terpisah dan sheet Ringkasan berisi total tx. Filter tanggal memakai hari WIB, termasuk tanggal awal dan akhir. <b>Asli</b> berarti di luar akun tim (admin dan akun internal), simulasi, load test, akun QA (.invalid atau .test), dan akun yang ditandai tim atau tes di halaman akunnya.</p>
  </section>`;
}

/**
 * The device report for the accounts in the current filter, like an app store's device breakdown: device type, OS
 * and browser of each account's first recorded device, plus distinct devices and anything that reads as automation.
 */
/** Real people's devices, whichever segment the list below shows. */
function renderDeviceReport(devices: ReadonlyMap<string, readonly UserDevice[]> | null, users: readonly RealUser[], scope: string): SafeHtml {
  const head = html`<div class="devices-head"><div><span class="eyebrow">PERANGKAT · ${scope}</span><h3 id="devices-title">Perangkat pengguna</h3></div>`;
  if (!devices) return html`<section class="devices" aria-labelledby="devices-title">${head}</div>
    <p class="notice warn" role="status">Data perangkat belum tersedia: tabel perangkat belum ada di database atau gagal dibaca. Setelah migrasi <code>user_devices</code> diterapkan, bagian ini terisi sendiri.</p></section>`;
  const summary = summarizeDevices(users.map(user => user.id), devices);
  const breakdown = (title: string, shares: readonly DeviceShare[]) => html`<div class="dev-card"><span class="eyebrow">${title}</span>
    <ul>${shares.map(share => {
      const pct = summary.recorded ? share.count / summary.recorded * 100 : 0;
      return html`<li><span class="dev-label">${share.label}</span><span class="dev-bar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span><b>${number(share.count)}</b><small>${Math.round(pct)}%</small></li>`;
    })}</ul></div>`;
  return html`<section class="devices" aria-labelledby="devices-title">${head}
      <span class="chips"><span class="chip-stat real"><b>${number(summary.recorded)}</b> dari ${number(summary.accounts)} akun terekam</span><span class="chip-stat"><b>${number(summary.devices)}</b> perangkat unik</span><span class="chip-stat"><b>${number(summary.multiDevice)}</b> akun &gt;1 perangkat</span><span class="chip-stat${summary.bots ? " bot" : ""}"><b>${number(summary.bots)}</b> bot / otomasi</span></span></div>
    ${summary.recorded ? html`<div class="dev-grid">${breakdown("Jenis perangkat", summary.byKind)}${breakdown("Sistem operasi", summary.byOs)}${breakdown("Browser", summary.byBrowser)}</div>`
      : html`<p class="muted">Belum ada perangkat terekam untuk akun asli di filter ini.</p>`}
    <p class="note">Satu akun dihitung sekali, dari perangkat pertamanya. Perangkat dibaca dari User-Agent browser saat masuk dengan Google, atau dari sesi Supabase Auth yang masih aktif; alamat IP tidak disimpan. Chrome di Android menyembunyikan versi Android dan model ponsel, jadi versinya kadang tidak diketahui. <b>Perangkat unik</b> menghitung browser yang berbeda per akun.</p>
  </section>`;
}

/** The account's first recorded device in a directory cell, with the raw agent as its tooltip. */
function renderDeviceCell(list: readonly UserDevice[] | undefined, devices: ReadonlyMap<string, readonly UserDevice[]> | null): SafeHtml {
  if (!devices) return html`<td data-label="Perangkat"><span class="muted">Belum tersedia</span></td>`;
  if (!list?.length) return html`<td data-label="Perangkat"><span class="muted">Belum terekam</span></td>`;
  const first = parseUserAgent(list[0].userAgent);
  return html`<td data-label="Perangkat" title="${list[0].userAgent}"><span class="strong${first.kind === "bot" ? " warn" : ""}">${DEVICE_KIND_LABEL[first.kind]}</span> · ${osLabel(first)}
      <small>${browserLabel(first)}${first.model ? ` · ${first.model}` : ""}</small>${list.length > 1 ? html`<small>+${number(list.length - 1)} perangkat lain</small>` : ""}</td>`;
}

const SORT_TITLE: Record<AdminSort, string> = {
  daftar: "Urutkan dari pendaftar terbaru", lama: "Urutkan dari pendaftar terlama", tx: "Urutkan dari tx terbanyak", masuk: "Urutkan dari yang terakhir masuk",
};

/** A column header that sorts the directory; the arrow and aria-sort show the active order. */
function sortHeader(query: AdminQuery, sort: AdminSort, label: string, active: "ascending" | "descending" | null, className = ""): SafeHtml {
  const arrow = active === "descending" ? "↓" : active === "ascending" ? "↑" : "↕";
  return html`<th${className ? html` class="${className}"` : ""}${active ? html` aria-sort="${active}"` : ""}><a class="th-sort" href="${adminHref({ ...query, sort }, 1)}" title="${SORT_TITLE[sort]}">${label}<span class="th-arrow" aria-hidden="true">${arrow}</span></a></th>`;
}

function renderRow({ user, wallet, username, sentTx }: AdminAccountRow, adminIds: ReadonlySet<string>, devices?: ReadonlyMap<string, readonly UserDevice[]> | null): SafeHtml {
  const segment = accountSegment(user);
  const provider = providerLabel(user);
  const failed = html`<span class="warn">Gagal dimuat</span>`;
  return html`<tr>
    <td data-label="Daftar">${valid(user.created_at) ? html`<span class="strong">${DAY.format(new Date(user.created_at))}</span><small>${TIME.format(new Date(user.created_at))} WIB</small>` : "Tidak diketahui"}
      <small>${valid(user.last_sign_in_at) ? html`Masuk terakhir ${DAY.format(new Date(user.last_sign_in_at))}` : "Belum pernah masuk"}</small></td>
    <td data-label="Akun"><a class="strong email" href="/?user=${user.id}">${user.email || "Tanpa email"}</a>
      <small><span class="pill ${segment}">${SEGMENT_LABEL[segment]}</span>${adminIds.has(user.id.toLowerCase()) ? html`<span class="pill admin">Admin</span>` : ""}${user.check ? html`<span class="pill ${CHECK_TONE[user.check]}">${CHECK_PILL[user.check]}</span>` : ""}${provider} · <code title="${user.id}">${user.id.slice(0, 8)}</code></small></td>
    ${devices === undefined ? "" : renderDeviceCell(devices?.get(user.id.toLowerCase()), devices)}
    <td data-label="Username">${username.status === "ok" ? html`<span class="handle">@${username.value}</span>` : username.status === "none" ? html`<span class="muted">Belum dibuat</span>` : failed}</td>
    <td data-label="Wallet">${wallet.status === "ok" ? html`<a class="addr" href="https://stellar.expert/explorer/testnet/account/${wallet.value}" target="_blank" rel="noopener noreferrer">${wallet.value}</a>${user.passkey ? html`<small><span class="pill admin">Passkey</span></small>` : ""}` : wallet.status === "none" ? html`<span class="muted">Belum dibuat</span>` : failed}</td>
    <td class="num" data-label="Tx terkirim">${sentTx.status === "ok" ? html`<span class="count">${number(sentTx.value)}</span>` : sentTx.status === "none" ? html`<span class="muted">Belum aktif</span>` : sentTx.status === "later" ? html`<span class="muted">Ikut snapshot berikutnya</span>` : failed}</td>
  </tr>`;
}

/** Excel export of real accounts within the active month/date filters (search and segment don't apply). */
export function adminExportHref(query: AdminQuery): string {
  const params = new URLSearchParams({ section: "users", format: "xlsx" });
  if (query.month) params.set("month", query.month);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  return `/?${params}`;
}

/** Admin-host link that keeps the active filters. */
export function adminHref(query: AdminQuery, page: number): string {
  const params = new URLSearchParams({ section: "users" });
  if (query.segment !== DEFAULT_SEGMENT) params.set("segment", query.segment);
  if (query.month) params.set("month", query.month);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.q) params.set("q", query.q);
  if (query.check) params.set("check", query.check);
  if (query.sort !== "daftar") params.set("sort", query.sort);
  if (page > 1) params.set("page", String(page));
  return `/?${params}#users`;
}

const STYLES = `
:root{--bg:#0a1224;--panel:#101b33;--panel2:#15223f;--line:rgba(150,172,214,.14);--ink:#eef3fb;--ink2:#a9b6cc;--ink3:#7586a3;--blue:#7aa2ff;--action:#2563eb;--green:#34d399;--violet:#b9a6ff;--amber:#f5b454;--mono:'Geist Mono',ui-monospace,monospace}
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
.stat{display:grid;gap:8px;align-content:start;padding:18px 20px;border-left:1px solid var(--line);position:relative;transition:background .15s}
.stat-link{display:grid;gap:8px;color:inherit;text-decoration:none}.stat-link::after{content:"";position:absolute;inset:0}
.stat:hover{background:rgba(122,162,255,.07)}.stat:focus-within{box-shadow:inset 0 0 0 2px var(--blue)}.stat-link:focus-visible{outline:none}
.cue{position:absolute;top:16px;right:18px;font-size:13px;color:var(--ink3);transition:color .15s,transform .15s}.stat:hover .cue{color:var(--blue);transform:translate(2px,-2px)}
.stat small a{position:relative;z-index:1;color:var(--ink2);text-decoration:underline;text-decoration-color:rgba(169,182,204,.35);text-underline-offset:3px}.stat small a:hover{color:var(--blue)}.stat:first-child{border-left:0;background:linear-gradient(135deg,rgba(37,99,235,.22),transparent 70%)}
.stat strong{font:500 34px/1 var(--mono);letter-spacing:-.03em;font-variant-numeric:tabular-nums}.stat:first-child strong{font-size:44px}
.stat small{color:var(--ink3);font-size:12px}.stat.blue strong{color:#cfdcff}.stat.green strong{color:var(--green)}.stat.violet strong{color:var(--violet)}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:20px;min-width:0;scroll-margin-top:16px}
.panel-title{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:18px;flex-wrap:wrap}.panel-title h2{font-size:18px;margin-top:6px;font-weight:600}
.tag{font:500 12px var(--mono);color:var(--ink2);background:var(--panel2);padding:5px 10px;border-radius:999px}
.title-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.button.small{padding:7px 12px;font-size:12px}
.mark summary{cursor:pointer;color:var(--ink2)}.mark summary b{color:var(--ink);font-weight:600}.mark summary span{color:var(--blue);text-decoration:underline;margin-left:4px}
.mark form{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-top:10px;padding:14px 16px;border-radius:14px;background:var(--panel);border:1px solid var(--line)}.mark fieldset{display:flex;flex-wrap:wrap;gap:4px 18px;border:0;padding:0;margin:0}.mark legend{padding:0;color:var(--ink3);font-size:12px}
.mark label{display:flex;align-items:center;gap:7px;min-height:32px}.mark input{accent-color:var(--action);width:17px;height:17px;margin:0}.mark p{flex-basis:100%;margin:0;color:var(--ink3);font-size:13px;max-width:92ch}
table{width:100%;border-collapse:collapse}th{text-align:left;font:500 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3);padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:12px;border-bottom:1px solid var(--line);vertical-align:top}tbody tr:hover td{background:rgba(122,162,255,.05)}
.mini{margin-top:14px;font-variant-numeric:tabular-nums}.mini th{white-space:normal}.mini td{padding:8px 12px;color:var(--ink2)}.mini td:first-child{color:var(--ink)}.mini td a{color:inherit;text-decoration:none}.mini td a:hover{color:var(--blue);text-decoration:underline}.mini tbody tr:hover td{background:rgba(122,162,255,.05)}
.tools{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.tabs{display:flex;gap:4px;flex-wrap:wrap;background:var(--bg);padding:4px;border-radius:12px;border:1px solid var(--line)}
.tabs a{padding:6px 11px;border-radius:9px;color:var(--ink2);text-decoration:none;font-weight:500;font-size:13px}.tabs a span{font:500 11px var(--mono);color:var(--ink3);margin-left:4px}
.tabs a:hover{color:var(--ink)}.tabs a[aria-current]{background:var(--panel2);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.chip{display:inline-flex;align-items:center;gap:8px;align-self:center;padding:6px 10px;border-radius:999px;background:rgba(37,99,235,.18);color:#cfdcff;text-decoration:none;font-size:13px;font-weight:500}.chip:hover{background:rgba(37,99,235,.3)}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:12px}
.scroll-x{overflow-x:auto}.users{min-width:880px}.users code.agent{display:block;max-width:520px;white-space:normal;word-break:break-all;font-size:10px;margin-top:4px}
.users td small{display:block;color:var(--ink3);font-size:12px;margin-top:2px}.strong{font-weight:600}a.email{color:var(--ink);text-decoration:none;border-bottom:1px solid transparent}a.email:hover{color:var(--blue);border-bottom-color:currentColor}
.back{display:inline-block;margin-bottom:8px;font-size:13px;text-decoration:none}.detail-email{word-break:break-all}.facts .stat strong{font-size:22px}.facts .stat:first-child strong{font-size:26px}
.detail-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.detail-grid .panel{margin:0}.list{list-style:none;margin:0;padding:0;display:grid;gap:8px}.list li{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13px}.list li:last-child{border-bottom:0}.list small{color:var(--ink3)}
.dir-sent{color:var(--amber)}.dir-received{color:var(--green)}@media (max-width:1100px){.detail-grid{grid-template-columns:1fr}}.email{word-break:break-all}
.users code{font-size:11px;color:var(--ink3)}.handle{font-weight:600;color:var(--blue)}
.addr{font:12px/1.45 var(--mono);color:var(--ink2);word-break:break-all;display:inline-block;max-width:30ch;text-decoration:none;border-bottom:1px dashed rgba(122,162,255,.35)}.addr:hover{color:var(--blue)}
.th-sort{display:inline-flex;align-items:center;gap:6px;color:inherit;text-decoration:none}.th-sort:hover,th[aria-sort] .th-sort{color:var(--ink)}.th-arrow{opacity:.45}th[aria-sort] .th-arrow{opacity:1;color:var(--blue)}
.num{text-align:right}.count{font:500 18px var(--mono);font-variant-numeric:tabular-nums}
.pill{display:inline-block;font:500 10px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;padding:4px 6px;border-radius:6px;margin-right:6px;background:var(--panel2);color:var(--ink2)}
.pill.real,.pill.ok{background:rgba(52,211,153,.14);color:var(--green)}
.pill.fail{background:rgba(245,180,84,.14);color:var(--amber)}.pill.simulation{background:rgba(185,166,255,.14);color:var(--violet)}.pill.load_test{background:rgba(245,180,84,.14);color:var(--amber)}.pill.admin{background:rgba(37,99,235,.25);color:#cfdcff}.pill.team{background:rgba(52,211,153,.08);color:#9fe7c9;box-shadow:inset 0 0 0 1px rgba(52,211,153,.3)}
.active-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:18px}.active-grid div{display:grid;gap:4px;padding:12px 14px;background:var(--bg);border:1px solid var(--line);border-radius:12px}
.active-grid strong{font:500 22px var(--mono)}.active-grid span{font-size:12px;color:var(--ink3)}@media (max-width:640px){.active-grid{grid-template-columns:1fr}}
.filters{display:grid;grid-template-columns:minmax(200px,1.5fr) repeat(3,minmax(150px,1fr)) auto;gap:10px;align-items:end;margin:0 0 12px;padding:14px;border-radius:14px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}
.field{display:grid;gap:6px;min-width:0}.field span{font:500 10px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--ink3)}
.field input,.field select{width:100%;min-width:0;background:var(--panel);border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:9px 12px;font:inherit;color-scheme:dark}.field input::placeholder{color:var(--ink3)}.field input:focus,.field select:focus{outline:2px solid var(--blue);outline-offset:1px}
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
.acq-grid{display:grid;grid-template-columns:minmax(220px,300px) minmax(0,1fr);gap:18px;align-items:stretch}
.acq-hero{position:relative;display:flex;flex-direction:column;gap:6px;padding:20px;border-radius:16px;text-decoration:none;color:var(--ink);overflow:hidden;background:radial-gradient(120% 90% at 0% 0%,rgba(37,99,235,.35),transparent 60%),linear-gradient(160deg,#16244a,#0f1a33);box-shadow:inset 0 0 0 1px rgba(122,162,255,.22);transition:transform .15s,box-shadow .15s}
.acq-hero:hover{transform:translateY(-2px);box-shadow:inset 0 0 0 1px rgba(122,162,255,.5),0 12px 30px rgba(5,10,25,.45)}
.acq-hero strong{font:600 64px/1 var(--mono);letter-spacing:-.04em;margin-top:6px;color:#e4ecff}.acq-sub{color:var(--ink2);font-size:13px}
.delta{align-self:flex-start;margin-top:4px;padding:3px 9px;border-radius:999px;font:500 12px var(--mono)}.delta.up{background:rgba(52,211,153,.14);color:var(--green)}.delta.down{background:rgba(245,180,84,.14);color:var(--amber)}.delta.flat{background:var(--panel2);color:var(--ink2)}
.acq-cta{margin-top:auto;font-size:13px;font-weight:600;color:var(--blue)}.acq-hero:hover .acq-cta span{display:inline-block;transform:translateX(3px)}
.acq-chart{display:flex;align-items:stretch;gap:16px;min-height:250px;padding:14px 12px 10px;border-radius:16px;background:repeating-linear-gradient(to top,rgba(150,172,214,.07) 0 1px,transparent 1px 25%) 0 14px/100% calc(100% - 64px) no-repeat,var(--bg);box-shadow:inset 0 0 0 1px var(--line);overflow-x:auto}
.mcol{flex:0 0 108px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:6px 4px;border-radius:12px;text-decoration:none;color:inherit;transition:background .15s}
.mcol:hover{background:rgba(122,162,255,.08)}.mcol.now{background:rgba(37,99,235,.1);box-shadow:inset 0 0 0 1px rgba(122,162,255,.25)}
.mbars{flex:1;display:flex;align-items:flex-end;justify-content:center;gap:6px;padding-top:22px}
.mbars i{position:relative;display:block;width:44px;min-height:3px;border-radius:7px 7px 3px 3px;background:linear-gradient(180deg,#7aa2ff,var(--action));box-shadow:0 0 18px rgba(37,99,235,.35)}.mbars i::before{content:attr(data-v);position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:5px;font:600 13px var(--mono);white-space:nowrap;color:#cfdcff}
.mlabel{font:500 11px var(--mono);color:var(--ink2);white-space:nowrap}.mcol.now .mlabel{color:var(--ink)}
.daily{margin-top:18px;padding:16px;border-radius:16px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}.daily-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.devices{margin:0 0 16px;padding:16px;border-radius:16px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}.devices-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:14px}.devices h3{margin:6px 0 0;font-size:15px;letter-spacing:-.01em}.devices .notice{margin-top:4px}.devices .note{margin-top:12px}
.dev-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.dev-card{padding:14px;border-radius:12px;background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);min-width:0}
.dev-card ul{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px}.dev-card li{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(40px,1fr) auto 36px;align-items:center;gap:8px;font-size:13px}
.dev-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink)}.dev-bar{height:6px;border-radius:999px;background:var(--panel2);overflow:hidden}.dev-bar i{display:block;height:100%;border-radius:inherit;background:var(--blue)}
.dev-card b{font:600 13px var(--mono);text-align:right}.dev-card small{color:var(--ink3);font:500 11px var(--mono);text-align:right}.chip-stat.bot b{color:var(--amber)}
@media (max-width:1100px){.dev-grid{grid-template-columns:1fr}}
.chips{display:flex;gap:6px;flex-wrap:wrap}.chip-stat{padding:4px 10px;border-radius:999px;background:var(--panel2);color:var(--ink2);font-size:12px}.chip-stat b{color:var(--ink);font-weight:600}.chip-stat.real b{color:var(--blue)}
.day-bars{display:flex;align-items:flex-end;gap:4px;height:84px;padding-bottom:2px;background:repeating-linear-gradient(to top,rgba(150,172,214,.07) 0 1px,transparent 1px 33.3%)}
.day{flex:1;height:100%;display:flex;align-items:flex-end;justify-content:center;gap:2px;border-radius:4px;transition:background .15s}.day:hover{background:rgba(122,162,255,.12)}
.day-real{display:block;flex:1;max-width:13px;border-radius:3px 3px 1px 1px;background:linear-gradient(180deg,#7aa2ff,var(--action))}.day.quiet i{display:none}
.day.quiet::after{content:"";display:block;width:4px;height:4px;margin:0 auto;border-radius:50%;background:rgba(150,172,214,.25)}.day.today{box-shadow:inset 0 -2px 0 var(--green)}
.day-axis{display:flex;justify-content:space-between;margin-top:8px;font:500 11px var(--mono);color:var(--ink3)}
.acq-table{margin-top:14px}.acq-table summary,.fold summary{cursor:pointer;list-style:none}.acq-table summary::-webkit-details-marker,.fold summary::-webkit-details-marker{display:none}
.acq-table summary{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--ink2)}.acq-table summary::before{content:"▸";transition:transform .15s}.acq-table[open] summary::before{transform:rotate(90deg)}.acq-table summary:hover{color:var(--ink)}
.fold{padding:0}.fold summary{display:flex;align-items:center;gap:16px;padding:20px;border-radius:18px;transition:background .15s}.fold summary:hover{background:rgba(122,162,255,.05)}.fold summary>div:first-child{flex:1}.fold summary h2{font-size:18px;margin-top:6px;font-weight:600}
.fold-kpis{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}.fold-kpis span{padding:5px 11px;border-radius:999px;background:var(--panel2);color:var(--ink2);font-size:12px}.fold-kpis b{color:var(--ink);font:600 13px var(--mono)}
.chev{width:30px;height:30px;flex:none;border-radius:50%;box-shadow:inset 0 0 0 1px var(--line);position:relative;transition:transform .2s}.chev::before{content:"";position:absolute;left:11px;top:9px;width:7px;height:7px;border-right:2px solid var(--ink2);border-bottom:2px solid var(--ink2);transform:rotate(45deg)}.fold[open] .chev{transform:rotate(180deg)}
.fold-body{padding:0 20px 20px}.fold-meta{margin-bottom:14px}
.fsteps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.fstep{position:relative;display:flex;flex-direction:column;gap:4px;padding:16px;border-radius:14px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}
.fstep:not(:last-child)::after{content:"→";position:absolute;right:-12px;top:50%;transform:translate(50%,-50%);z-index:1;width:22px;height:22px;display:grid;place-items:center;border-radius:50%;background:var(--panel2);color:var(--ink2);font-size:12px;box-shadow:0 0 0 3px var(--panel)}
.fstep b{font:600 30px/1.1 var(--mono);color:#e4ecff}.fname{font-weight:600}.fstep small{color:var(--ink3);font-size:12px;min-height:32px}
.fbar{display:block;height:6px;margin-top:4px;background:rgba(255,255,255,.06);border-radius:999px;overflow:hidden}.fbar i{display:block;height:100%;background:linear-gradient(90deg,var(--action),#7aa2ff);border-radius:999px}
.fpct{font:500 11px var(--mono);color:var(--ink3)}.fpct em{font-style:normal;color:var(--green)}
@media (max-width:1100px){.fsteps{grid-template-columns:repeat(2,minmax(0,1fr))}.fstep:nth-child(2)::after{display:none}}
@media (max-width:760px){.acq-grid{grid-template-columns:1fr}.acq-hero strong{font-size:52px}.fold summary{flex-wrap:wrap}.fold-kpis{justify-content:flex-start;order:3;width:100%}}
@media (max-width:520px){.acq-chart{gap:10px}.mcol{flex-basis:84px}.mbars i{width:32px}.day-bars{gap:2px}.day{gap:1px}}
@media (max-width:520px){.fsteps{grid-template-columns:1fr}.fstep::after{display:none}}
@media (max-width:520px){.report-facts{grid-template-columns:1fr}.report-photos{grid-template-columns:1fr 1fr}.report-photos img{height:160px}}
@media (max-width:1100px){.ribbon{grid-template-columns:1fr 1fr}.stat:nth-child(3){border-left:0}.stat:nth-child(n+3){border-top:1px solid var(--line)}}
@media (max-width:860px){.shell{grid-template-columns:minmax(0,1fr);align-content:start}.side{position:static;height:auto;display:grid;grid-template-columns:1fr auto;align-items:center;gap:10px;padding:12px 16px 0;border-right:0;border-bottom:1px solid var(--line);overflow:visible}
.brand em{margin-left:8px}.more-nav,.side-foot{display:none!important}.side .main-nav{grid-column:1/-1;grid-row:2;display:flex;gap:18px}.side .main-nav a{padding:8px 0 10px;border-radius:0;font-size:14px;border-bottom:2px solid transparent;background:none}.side .main-nav a[aria-current]{border-color:var(--blue)}
.phone-nav{display:block;position:relative}.phone-nav summary{cursor:pointer;padding:6px 10px;color:var(--ink2);border-radius:8px;box-shadow:inset 0 0 0 1px var(--line)}.phone-nav nav{position:absolute;right:0;top:38px;z-index:5;width:220px;padding:6px;border-radius:12px;background:var(--panel2);box-shadow:0 14px 40px rgba(3,7,18,.6)}.phone-nav nav a[aria-current]{background:var(--panel)}main{padding:20px 16px 40px}.head h1{font-size:24px}}
@media (max-width:520px){.ribbon{grid-template-columns:1fr}.stat{border-left:0;border-top:1px solid var(--line)}.stat:first-child{border-top:0}.search{width:100%}.search input[type=search]{flex:1;width:auto}}
@media (max-width:640px){.table-wrap{border:0;overflow:visible}.users{min-width:0}.users thead{display:none}.users,.users tbody,.users tr,.users td{display:block;width:100%}
.users tr{border:1px solid var(--line);border-radius:12px;padding:6px 0;margin-bottom:10px;background:var(--panel2)}.users td{border:0;padding:6px 14px}.users td::before{content:attr(data-label);display:block;font:500 10px/1.6 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3)}
.users td.num{text-align:left}.addr{max-width:none}tbody tr:hover td{background:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;
