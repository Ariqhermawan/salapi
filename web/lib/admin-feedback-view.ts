import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

/** One feedback row as the admin sees it (lib/server/adminFeedback.ts). `photos` holds a signed link per report photo,
 *  or null for one that could not be signed. */
export type AdminFeedbackRow = {
  id: string; userId: string; username: string | null; kind: string; category: string; message: string;
  campaignId: string | null; createdAt: string; status: "open" | "handled"; handledAt: string | null; photos: (string | null)[];
};
export type AdminFeedbackState = "open" | "handled";
export type AdminFeedbackFilter = { state?: AdminFeedbackState; offset?: number };

const DATE = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (value: string) => Number.isFinite(Date.parse(value)) ? `${DATE.format(new Date(value))} WIB` : "";
const PAGE = 50;
const KIND: Record<string, string> = { app_feedback: "Aplikasi", campaign_feedback: "Feedback cause (D4)", campaign_report: "Laporan cause (D4)" };

/** The feedback list's own address with a filter, a page and (after a POST) a notice. */
export function adminFeedbackUrl(filter: AdminFeedbackFilter = {}, notice?: string): string {
  const params = new URLSearchParams({ section: "feedback" });
  if (filter.state) params.set("state", filter.state);
  if (filter.offset && filter.offset > 0) params.set("offset", String(filter.offset));
  if (notice) params.set("notice", notice);
  return `/?${params}`;
}

/** The filter from a query: a malformed state or offset is dropped. */
export function adminFeedbackFilter(params: URLSearchParams): AdminFeedbackFilter {
  const state = params.get("state"), offset = params.get("offset") ?? "";
  return {
    ...(state === "open" || state === "handled" ? { state } : {}),
    ...(/^\d{1,5}$/.test(offset) && Number(offset) <= 10_000 ? { offset: Number(offset) } : {}),
  };
}

/**
 * Feedback from the app's forms, newest first, 50 a page, filtered by handling state, each with "Tandai selesai" (or
 * "Buka lagi"). Each button posts back with the filter and page, so the admin stays where they were.
 */
export function renderFeedbackInbox(viewer: AdminViewer, input: {
  rows?: readonly AdminFeedbackRow[]; error?: boolean; notice?: string; more?: boolean; filter?: AdminFeedbackFilter;
}): SafeHtml {
  const rows = input.rows ?? [];
  const filter = input.filter ?? {};
  const offset = filter.offset ?? 0;
  const notice: SafeHtml = input.notice === "updated" ? html`<p class="notice" role="status">Feedback diperbarui.</p>`
    : input.notice === "unavailable" ? html`<p class="notice warn" role="status">Feedback tidak bisa diperbarui. Muat ulang dan coba lagi.</p>` : html``;
  const stateTab = (state: AdminFeedbackState | undefined, label: string) =>
    html`<a href="${adminFeedbackUrl({ state })}"${filter.state === state ? html` aria-current="page"` : ""}>${label}</a>`;
  return renderShell(viewer, "feedback", html`
    <header class="head"><div><span class="eyebrow">MASUKAN</span><h1>Feedback</h1><p>Bug, saran, rating, dan laporan dari formulir aplikasi · terbaru dulu</p></div>
      <a class="button ghost" href="${adminFeedbackUrl(filter)}">Baca ulang</a></header>
    ${notice}
    <section class="panel" aria-labelledby="feedback-title">
      <div class="panel-title"><div><span class="eyebrow">FEEDBACK</span><h2 id="feedback-title">${filter.state === "open" ? "Belum ditangani" : filter.state === "handled" ? "Selesai" : "Semua feedback"}</h2></div>
        <span class="tag">${input.error ? "Tidak tersedia" : `${rows.length} ditampilkan`}</span></div>
      <nav class="tabs report-tabs" aria-label="Filter feedback">
        ${stateTab("open", "Belum ditangani")}${stateTab("handled", "Selesai")}${stateTab(undefined, "Semua")}
      </nav>
      ${input.error ? html`<p class="empty" role="status">Feedback tidak tersedia. Tidak ada yang diubah.</p>`
        : rows.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Masuk</th><th>Jenis</th><th>Pesan</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows.map(row => html`<tr>
            <td data-label="Masuk">${when(row.createdAt)}<small><a href="/?user=${row.userId}">${row.username ? `@${row.username}` : row.userId.slice(0, 8)}</a></small></td>
            <td data-label="Jenis"><strong>${KIND[row.kind] ?? row.kind}</strong><small>${row.category}${row.campaignId
              ? html` · <a href="${viewer.appUrl}/campaigns?id=${row.campaignId}" target="_blank" rel="noopener noreferrer">Cause #${row.campaignId}</a>` : ""}</small></td>
            <td data-label="Pesan"><p class="report-details">${row.message}</p>${row.photos.length ? html`<small>${row.photos.map((url, index) => url
              ? html`<a href="${url}" target="_blank" rel="noopener noreferrer">Foto ${index + 1}</a> `
              : html`<span>Foto ${index + 1} tidak tersedia</span> `)}</small>` : ""}</td>
            <td data-label="Status"><span class="pill report-status ${row.status === "handled" ? "resolved" : "received"}">${row.status === "handled"
              ? `Selesai${row.handledAt ? ` ${when(row.handledAt)}` : ""}` : "Belum ditangani"}</span></td>
            <td data-label="Tindakan"><form method="post" action="${adminFeedbackUrl(filter)}">
              <input type="hidden" name="feedbackId" value="${row.id}">
              <button class="button${row.status === "handled" ? " ghost" : ""} small" name="handled" value="${row.status === "handled" ? "0" : "1"}">${row.status === "handled" ? "Buka lagi" : "Tandai selesai"}</button>
            </form></td>
          </tr>`)}</tbody></table></div>`
          : html`<p class="empty">${filter.state === "open" ? "Semua feedback sudah ditangani." : "Belum ada feedback."}</p>`}
      <div class="pager"><span>${input.more ? "Masih ada feedback lain." : ""}</span><span>
        ${offset > 0 ? html`<a href="${adminFeedbackUrl({ ...filter, offset: Math.max(0, offset - PAGE) })}">← Lebih baru</a>` : ""}
        ${input.more ? html`<a href="${adminFeedbackUrl({ ...filter, offset: offset + PAGE })}">Lebih lama →</a>` : ""}</span></div>
    </section>
    <footer class="foot">Foto laporan bersifat privat; tautannya berlaku 5 menit. Status hanya bisa diubah dari panel ini.</footer>`);
}
