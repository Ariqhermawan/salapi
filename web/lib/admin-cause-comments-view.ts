import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

/** One donor comment as moderators see it (lib/server/causeDonorComments.ts `listCauseDonorCommentsForModerators`). */
export type AdminCauseCommentRow = {
  id: string; contractId: string; campaignId: string; donorWallet: string; text: string; hiddenAt: string | null; createdAt: string;
  /** The cause's route id ("v3-12"); null for a deployment no longer pinned. */
  routeId: string | null;
};
export type AdminCauseCommentFilter = { cause?: string; state?: "shown" | "hidden"; offset?: number };

const DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (value: string) => Number.isFinite(Date.parse(value)) ? `${DATE.format(new Date(value))} WIB` : "";
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
const PAGE = 50;

/** The queue's own address with a filter, a page and (after a POST) a notice. */
export function adminCauseCommentsUrl(filter: AdminCauseCommentFilter = {}, notice?: string): string {
  const params = new URLSearchParams({ section: "cause-comments" });
  if (filter.cause) params.set("cause", filter.cause);
  if (filter.state) params.set("state", filter.state);
  if (filter.offset && filter.offset > 0) params.set("offset", String(filter.offset));
  if (notice) params.set("notice", notice);
  return `/?${params}`;
}

/**
 * Moderation for donor comments on causes, the same queue as Cause reviews (lib/admin-cause-reviews-view.ts): newest
 * first, 50 a page, filtered by cause and state, each with Hide (or Show again). Hiding only sets a flag; a hidden
 * comment is never shown in the app and its text is never edited. Comments their author removed are not listed.
 */
export function renderCauseCommentsQueue(viewer: AdminViewer, input: {
  comments?: readonly AdminCauseCommentRow[]; error?: boolean; notice?: string; more?: boolean; filter?: AdminCauseCommentFilter; invalidCause?: boolean;
}): SafeHtml {
  const rows = input.comments ?? [];
  const filter = input.filter ?? {};
  const offset = filter.offset ?? 0;
  const notice: SafeHtml = input.notice === "updated" ? html`<p class="notice" role="status">Comment updated.</p>`
    : input.notice === "unavailable" ? html`<p class="notice warn" role="status">The comment could not be updated. Reload and try again.</p>` : html``;
  const stateTab = (state: AdminCauseCommentFilter["state"], label: string) =>
    html`<a href="${adminCauseCommentsUrl({ cause: filter.cause, state })}"${filter.state === state ? html` aria-current="page"` : ""}>${label}</a>`;
  return renderShell(viewer, "cause-comments", html`
    <header class="head"><div><span class="eyebrow">MODERATION</span><h1>Cause comments</h1><p>Comments donors wrote on causes they gave to · newest first</p></div>
      <a class="button ghost" href="${adminCauseCommentsUrl(filter)}">Refresh</a></header>
    ${notice}
    <section class="panel" aria-labelledby="cause-comment-queue-title">
      <div class="panel-title"><div><span class="eyebrow">COMMENTS</span><h2 id="cause-comment-queue-title">${filter.cause ? `Comments on ${filter.cause}` : "Latest comments"}</h2></div>
        <span class="tag">${input.error ? "Unavailable" : `${rows.length} shown`}</span></div>
      <form class="filters" method="get" action="/" role="search">
        <input type="hidden" name="section" value="cause-comments">
        ${filter.state ? html`<input type="hidden" name="state" value="${filter.state}">` : ""}
        <label>Cause <input type="search" name="cause" value="${filter.cause ?? ""}" placeholder="v3-12" pattern="(v[1-9]-)?[1-9][0-9]{0,19}" maxlength="24"></label>
        <button class="button small">Find</button>
        ${filter.cause ? html`<a class="button ghost small" href="${adminCauseCommentsUrl({ state: filter.state })}">All causes</a>` : ""}
      </form>
      ${input.invalidCause ? html`<p class="notice warn" role="status">Enter a cause id such as v3-12.</p>` : ""}
      <nav class="tabs report-tabs" aria-label="Filter comments">
        ${stateTab(undefined, "All")}${stateTab("shown", "Shown")}${stateTab("hidden", "Hidden")}
      </nav>
      ${input.error ? html`<p class="empty" role="status">Cause comments are unavailable. Nothing was changed.</p>`
        : rows.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Written</th><th>Cause</th><th>Comment</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows.map(comment => html`<tr>
            <td data-label="Written">${when(comment.createdAt)}</td>
            <td data-label="Cause">${comment.routeId
              ? html`<a href="${viewer.appUrl}/cause/${comment.routeId}?tab=activity" target="_blank" rel="noopener noreferrer"><strong>${comment.routeId}</strong></a>`
              : html`<strong>${comment.campaignId}</strong>`}
              <small>${short(comment.donorWallet)} · ${short(comment.contractId)}</small></td>
            <td data-label="Comment"><p class="report-details">${comment.text}</p></td>
            <td data-label="Status"><span class="pill report-status ${comment.hiddenAt ? "no_action" : "resolved"}">${comment.hiddenAt ? `Hidden ${when(comment.hiddenAt)}` : "Shown"}</span></td>
            <td data-label="Moderate"><form method="post" action="${adminCauseCommentsUrl(filter)}">
              <input type="hidden" name="commentId" value="${comment.id}">
              <button class="button${comment.hiddenAt ? " ghost" : ""} small" name="hidden" value="${comment.hiddenAt ? "0" : "1"}">${comment.hiddenAt ? "Show again" : "Hide"}</button>
            </form></td>
          </tr>`)}</tbody></table></div>`
          : html`<p class="empty">No comments ${filter.cause || filter.state ? "match this filter" : "yet"}.</p>`}
      <div class="pager"><span>${input.more ? "More comments are available." : ""}</span><span>
        ${offset > 0 ? html`<a href="${adminCauseCommentsUrl({ ...filter, offset: Math.max(0, offset - PAGE) })}">← Newer</a>` : ""}
        ${input.more ? html`<a href="${adminCauseCommentsUrl({ ...filter, offset: offset + PAGE })}">Older →</a>` : ""}</span></div>
    </section>
    <footer class="foot">A hidden comment is never shown in the app. Comments their author removed are not listed.</footer>`);
}
