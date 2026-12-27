// The admin "Verifikasi" section (admin.salapi.app/?section=verifications): who started an identity check with Didit, how
// it went, and whether Didit itself is well. Pure: data in, HTML out. lib/server/adminIdentity.ts loads the data; the
// admin route checks the gate before either. No ID data and no link to a person's check ever reaches this page.
import { html, type SafeHtml } from "./admin-html.ts";
import {
  CHECK_LABEL, CHECK_STATUSES, CHECK_TONE, KIND_LABEL, type CheckKind, type CheckMode, type CheckStatus, type IdentityCheck,
} from "./admin-identity.ts";
import { onlyCounted, SEGMENT_LABEL, type AdminSegment, type Counted } from "./admin-users.ts";
import { leftOutLine, renderShell, type AdminViewer } from "./admin-view.ts";

/** `segment`: null when the account is gone. */
export interface AccountName { username: string | null; email: string | null; segment: AdminSegment | null }
export interface VerificationsData {
  /** The mode the app runs in now. */
  mode: CheckMode;
  /** A check can be started and read back. */
  connected: boolean;
  /** Names of the settings that are missing or don't fit. */
  missing: readonly string[];
  /** Every check in both modes, newest change first; null when they could not be read. */
  checks: readonly IdentityCheck[] | null;
  names: ReadonlyMap<string, AccountName>;
  /** False: the accounts could not be read, so nobody can say whose check counts. */
  accounts: boolean;
  /** Checks that did not open in the last 7 days; null when the error log could not be read. */
  refused: number | null;
  /** Organizers that count, with a published cause, and how many of them passed a check in this mode. */
  organizers: { launched: number; verified: number } | null;
}
export interface VerificationsFilter { mode?: CheckMode; status?: CheckStatus; q?: string; offset?: number }

const PAGE = 50;
const STAMP = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (iso: string | null) => Number.isFinite(Date.parse(iso ?? "")) ? `${STAMP.format(new Date(iso as string))} WIB` : "Tidak diketahui";
const number = (value: number) => value.toLocaleString("id-ID");
const MODE_LABEL: Record<CheckMode, string> = { live: "Live", sandbox: "Sandbox" };

/** The filter from a query: anything malformed is dropped; the search text is kept (trimmed, 100 at most). */
export function verificationsFilter(params: URLSearchParams): VerificationsFilter {
  const mode = params.get("mode"), status = CHECK_STATUSES.find(known => known === params.get("status"));
  const offset = params.get("offset") ?? "", q = (params.get("q") ?? "").trim().slice(0, 100);
  return {
    ...(mode === "live" || mode === "sandbox" ? { mode } : {}), ...(status ? { status } : {}), ...(q ? { q } : {}),
    ...(/^\d{1,5}$/.test(offset) ? { offset: Number(offset) } : {}),
  };
}

export function verificationsUrl(filter: VerificationsFilter = {}): string {
  const params = new URLSearchParams({ section: "verifications" });
  if (filter.mode) params.set("mode", filter.mode);
  if (filter.status) params.set("status", filter.status);
  if (filter.q) params.set("q", filter.q);
  if (filter.offset) params.set("offset", String(filter.offset));
  return `/?${params}`;
}

/** A table of checks, for the section (with the account) and for one account's page (without it). */
export function checkTable(checks: readonly IdentityCheck[], names?: ReadonlyMap<string, AccountName>): SafeHtml {
  return html`<div class="table-wrap"><table class="users report-table">
    <thead><tr>${names ? html`<th>Akun</th>` : ""}<th>Jenis</th><th>Status</th><th>Pertama mulai</th><th>Perubahan terakhir</th><th>Mode</th><th>Sesi</th></tr></thead>
    <tbody>${checks.map(check => html`<tr>
      ${names ? html`<td data-label="Akun">${account(check.ownerId, names.get(check.ownerId))}</td>` : ""}
      <td data-label="Jenis">${KIND_LABEL[check.kind]}</td>
      <td data-label="Status"><span class="pill ${CHECK_TONE[check.status]}">${CHECK_LABEL[check.status]}</span>${check.waiting ? html`<span class="pill fail">Menunggu lebih dari 24 jam</span>` : ""}
        ${check.diditStatus ? html`<small>Status di Didit: ${check.diditStatus}</small>` : ""}${check.approvedAt && check.status !== "approved" ? html`<small>Pernah lolos ${when(check.approvedAt)}</small>` : ""}</td>
      <td data-label="Pertama mulai">${when(check.startedAt)}</td>
      <td data-label="Perubahan terakhir">${when(check.changedAt)}</td>
      <td data-label="Mode">${MODE_LABEL[check.mode]}</td>
      <td data-label="Sesi">${check.session ? html`<code class="session">…${check.session}</code>` : html`<span class="muted">Belum ada</span>`}</td>
    </tr>`)}</tbody></table></div>`;
}

function account(id: string, name: AccountName | undefined): SafeHtml {
  const label = name?.username ? `@${name.username}` : name?.email ?? id.slice(0, 8);
  return html`<a class="strong email" href="/?user=${id}">${label}</a><small>${name?.segment && name.segment !== "real"
    ? html`<span class="pill ${name.segment}">${SEGMENT_LABEL[name.segment]}</span>` : ""}${name?.username && name.email ? name.email : ""}</small>`;
}

const bar = (label: string, count: number, total: number) => html`<li><span class="dev-label">${label}</span><span class="dev-bar" aria-hidden="true"><i style="width:${(total ? count / total * 100 : 0).toFixed(1)}%"></i></span><b>${number(count)}</b><small>${total ? Math.round(count / total * 100) : 0}%</small></li>`;

function totals(kind: CheckKind, checks: readonly Counted<IdentityCheck>[]): SafeHtml {
  const own = checks.filter(check => check.kind === kind);
  return html`<div class="dev-card"><span class="eyebrow">${KIND_LABEL[kind]} · ${number(own.length)}</span>
    <ul>${CHECK_STATUSES.map(status => bar(CHECK_LABEL[status], own.filter(check => check.status === status).length, own.length))}</ul></div>`;
}

/** Whether Didit is connected, when it was last heard from, and what needs someone. */
function health(data: VerificationsData): SafeHtml {
  const inMode = data.checks?.filter(check => check.mode === data.mode) ?? [];
  // The list is newest first. A check that is not finished has no result yet.
  const heard = inMode.find(check => check.status !== "not_started")?.changedAt;
  const waiting = inMode.filter(check => check.waiting).length;
  const settings = html`${data.missing.map((name, i) => html`${i ? ", " : ""}<code>${name}</code>`)}`;
  return html`${!data.connected
    ? html`<p class="notice warn" role="status">Didit belum terhubung (mode ${data.mode}), jadi cek identitas belum bisa dimulai. Setelan yang belum ada atau tidak cocok: ${settings}.</p>`
    : data.missing.length ? html`<p class="notice warn" role="status">Didit terhubung (mode ${data.mode}), tapi webhook-nya belum aktif: hasil baru masuk saat orangnya membuka Salapi lagi. Setelan yang belum ada: ${settings}.</p>`
    : html`<p class="notice" role="status">Didit terhubung (mode ${data.mode}). ${!data.checks ? "" : heard ? `Hasil terakhir masuk ${when(heard)}.` : "Belum ada hasil yang masuk."}</p>`}
    ${waiting ? html`<p class="notice warn" role="status">${number(waiting)} cek menunggu lebih dari 24 jam. Buka konsol Didit untuk memutuskannya. <a href="${verificationsUrl({ status: "pending" })}">Lihat ceknya</a></p>` : ""}
    ${data.refused ? html`<p class="notice warn" role="status">${number(data.refused)} cek gagal dibuka di Didit dalam 7 hari terakhir (log error aplikasi). Cek kredit dan status akun di konsol Didit.</p>`
      : data.refused === null ? html`<p class="notice warn" role="status">Log error aplikasi gagal dimuat, jadi cek yang ditolak Didit tidak terhitung.</p>` : ""}`;
}

export function renderVerificationsPanel(viewer: AdminViewer, data: VerificationsData, filter: VerificationsFilter = {}): SafeHtml {
  const mode = filter.mode ?? data.mode, other: CheckMode = data.mode === "live" ? "sandbox" : "live";
  const all = data.checks ?? [], inMode = all.filter(check => check.mode === mode);
  const segmentOf = (check: IdentityCheck) => data.names.get(check.ownerId)?.segment ?? null, counted = onlyCounted(inMode, check => segmentOf(check) ?? "");
  const elsewhere = all.filter(check => check.mode === other).length;
  const needle = (filter.q ?? "").toLowerCase().replace(/^@/, "");
  const found = inMode.filter(check => {
    if (filter.status && check.status !== filter.status) return false;
    const name = data.names.get(check.ownerId);
    return !needle || [name?.username, name?.email, check.ownerId, check.session].some(value => value?.toLowerCase().includes(needle));
  });
  // An offset past the end (a stale link) shows the last page, never an empty list.
  const offset = found.length ? Math.min(filter.offset ?? 0, Math.floor((found.length - 1) / PAGE) * PAGE) : 0;
  const page = found.slice(offset, offset + PAGE);
  const tab = (status: CheckStatus | undefined, label: string, count: number) =>
    html`<a href="${verificationsUrl({ ...filter, status, offset: undefined })}"${filter.status === status ? html` aria-current="page"` : ""}>${label} <span>${number(count)}</span></a>`;
  const modeTab = (value: CheckMode, count: number) =>
    html`<a href="${verificationsUrl({ ...filter, mode: value === data.mode ? undefined : value, offset: undefined })}"${mode === value ? html` aria-current="page"` : ""}>${MODE_LABEL[value]} <span>${number(count)}</span></a>`;
  return renderShell(viewer, "verifications", html`
    <header class="head"><div><span class="eyebrow">DIDIT</span><h1>Verifikasi</h1>
      <p>Cek identitas penggalang, dari catatan Salapi · hanya baca</p></div>
      <a class="button" href="${verificationsUrl({ ...filter, offset })}">↻ Baca ulang</a></header>
    ${health(data)}
    ${!data.checks ? html`<section class="panel"><p class="empty" role="status">Data verifikasi gagal dimuat. Muat ulang dan coba lagi.</p></section>` : html`
    <section class="panel" aria-labelledby="totals-title">
      <div class="panel-title"><div><span class="eyebrow">RINGKASAN · MODE ${mode}</span><h2 id="totals-title">Hasil cek</h2></div>${data.accounts ? html`<span class="tag">${number(counted.length)} cek</span>` : ""}</div>
      <div class="dev-grid">${data.accounts ? html`${totals("individual", counted)}${totals("company", counted)}` : html`<p class="warn">Data akun gagal dimuat, jadi cek akun tes tidak bisa dipisahkan dan belum ada yang dihitung.</p>`}
        <div class="dev-card"><span class="eyebrow">Penggalang${data.organizers ? ` · ${number(data.organizers.launched)}` : ""}</span>${data.organizers
          ? html`<ul>${bar("Terverifikasi", data.organizers.verified, data.organizers.launched)}${bar("Belum", data.organizers.launched - data.organizers.verified, data.organizers.launched)}</ul>
            <p class="note">Orang asli dan akun tim yang pernah meluncurkan cause, terverifikasi di mode ${data.mode}. Cause lama dibuat sebelum cek identitas wajib.</p>`
          : html`<p class="warn">Gagal dimuat</p>`}</div></div>
      ${data.accounts ? leftOutLine(inMode.map(segmentOf), "cek") : ""}
    </section>
    <section class="panel" aria-labelledby="checks-title">
      <div class="panel-title"><div><span class="eyebrow">DAFTAR CEK</span><h2 id="checks-title">${filter.status ? CHECK_LABEL[filter.status] : "Semua cek"}</h2></div><span class="tag">${number(found.length)} cek</span></div>
      <div class="tools"><nav class="tabs" aria-label="Status cek">${tab(undefined, "Semua", inMode.length)}${CHECK_STATUSES.map(status =>
        tab(status, CHECK_LABEL[status], inMode.filter(check => check.status === status).length))}</nav>
        ${elsewhere || mode === other ? html`<nav class="tabs" aria-label="Mode cek">${modeTab(data.mode, all.length - elsewhere)}${modeTab(other, elsewhere)}</nav>` : ""}</div>
      <form class="filters" method="get" action="/" role="search" aria-label="Cari cek">
        <input type="hidden" name="section" value="verifications">${filter.mode ? html`<input type="hidden" name="mode" value="${filter.mode}">` : ""}${filter.status ? html`<input type="hidden" name="status" value="${filter.status}">` : ""}
        <label class="field grow"><span>Cari</span><input type="search" name="q" value="${filter.q ?? ""}" maxlength="100" placeholder="@username, email, atau akhir ID sesi" autocomplete="off"></label>
        <button class="button" type="submit">Cari</button>${filter.q ? html` <a class="button ghost" href="${verificationsUrl({ ...filter, q: undefined, offset: undefined })}">Hapus</a>` : ""}
      </form>
      ${page.length ? checkTable(page, data.names)
        : html`<p class="empty">${filter.q ? "Tidak ada cek yang cocok." : filter.status ? "Tidak ada cek dengan status ini." : "Belum ada cek di mode ini."}</p>`}
      <div class="pager"><span>${page.length ? `Menampilkan ${number(offset + 1)} sampai ${number(offset + page.length)} dari ${number(found.length)}` : ""}</span><span>
        ${offset > 0 ? html`<a href="${verificationsUrl({ ...filter, offset: offset - PAGE })}">← Lebih baru</a>` : ""}
        ${offset + PAGE < found.length ? html`<a href="${verificationsUrl({ ...filter, offset: offset + PAGE })}">Lebih lama →</a>` : ""}</span></div>
    </section>`}
    <footer class="foot">Hanya status yang disimpan Salapi. Foto KTP, selfie dan data identitas ada di Didit dan tidak pernah dibaca panel ini.</footer>`);
}
