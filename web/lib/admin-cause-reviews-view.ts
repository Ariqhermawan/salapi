import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

/** One written Cause v2 review as moderators see it (lib/server/causeV2Reviews.ts `listCauseV2ReviewsForModerators`). */
export type AdminCauseReviewRow = {
  id: string; contractId: string; campaignId: string; stage: number; raterWallet: string; text: string;
  hiddenAt: string | null; createdAt: string;
  /** The cause's route id built from its deployment's route prefix ("v2-12", later "v3-4"); null when unknown. */
  routeId: string | null;
};
export type AdminCauseReviewFilter = { cause?: string; state?: "shown" | "hidden"; offset?: number };

const DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (value: string) => Number.isFinite(Date.parse(value)) ? `${DATE.format(new Date(value))} WIB` : "";
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
const PAGE = 50;

/** The queue's own address with a filter, a page and (after a POST) a notice. */
export function adminCauseReviewsUrl(filter: AdminCauseReviewFilter = {}, notice?: string): string {
  const params = new URLSearchParams({ section: "cause-reviews" });
  if (filter.cause) params.set("cause", filter.cause);
  if (filter.state) params.set("state", filter.state);
  if (filter.offset && filter.offset > 0) params.set("offset", String(filter.offset));
  if (notice) params.set("notice", notice);
  return `/?${params}`;
}

/**
 * Moderation for written Cause v2 reviews: newest first, 50 a page, filtered by cause ("v2-12") and by state, each
 * with Hide (or Show again). Hiding only sets a flag; a hidden review is never rendered in the app, and its text is
 * never edited. Each button posts back with the filter and page, so the moderator stays where they were.
 */
export function renderCauseReviewsQueue(viewer: AdminViewer, input: {
  reviews?: readonly AdminCauseReviewRow[]; error?: boolean; notice?: string; more?: boolean; filter?: AdminCauseReviewFilter; invalidCause?: boolean;
}): SafeHtml {
  const rows = input.reviews ?? [];
  const filter = input.filter ?? {};
  const offset = filter.offset ?? 0;
  const notice: SafeHtml = input.notice === "updated" ? html`<p class="notice" role="status">Review updated.</p>`
    : input.notice === "unavailable" ? html`<p class="notice warn" role="status">The review could not be updated. Reload and try again.</p>` : html``;
  const stateTab = (state: AdminCauseReviewFilter["state"], label: string) =>
    html`<a href="${adminCauseReviewsUrl({ cause: filter.cause, state })}"${filter.state === state ? html` aria-current="page"` : ""}>${label}</a>`;
  return renderShell(viewer, "cause-reviews", html`
    <header class="head"><div><span class="eyebrow">MODERATION</span><h1>Cause reviews</h1><p>Written comments on Cause v2 donor ratings · newest first</p></div>
      <a class="button ghost" href="${adminCauseReviewsUrl(filter)}">Refresh</a></header>
    ${notice}
    <section class="panel" aria-labelledby="cause-review-queue-title">
      <div class="panel-title"><div><span class="eyebrow">REVIEWS</span><h2 id="cause-review-queue-title">${filter.cause ? `Reviews of ${filter.cause}` : "Latest reviews"}</h2></div>
        <span class="tag">${input.error ? "Unavailable" : `${rows.length} shown`}</span></div>
      <form class="filters" method="get" action="/" role="search">
        <input type="hidden" name="section" value="cause-reviews">
        ${filter.state ? html`<input type="hidden" name="state" value="${filter.state}">` : ""}
        <label>Cause <input type="search" name="cause" value="${filter.cause ?? ""}" placeholder="v2-12" pattern="(v[1-9]-)?[1-9][0-9]{0,19}" maxlength="24"></label>
        <button class="button small">Find</button>
        ${filter.cause ? html`<a class="button ghost small" href="${adminCauseReviewsUrl({ state: filter.state })}">All causes</a>` : ""}
      </form>
      ${input.invalidCause ? html`<p class="notice warn" role="status">Enter a cause id such as v2-12.</p>` : ""}
      <nav class="tabs report-tabs" aria-label="Filter reviews">
        ${stateTab(undefined, "All")}${stateTab("shown", "Shown")}${stateTab("hidden", "Hidden")}
      </nav>
      ${input.error ? html`<p class="empty" role="status">Cause reviews are unavailable. Nothing was changed.</p>`
        : rows.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Written</th><th>Cause</th><th>Comment</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows.map(review => html`<tr>
            <td data-label="Written">${when(review.createdAt)}</td>
            <td data-label="Cause">${review.routeId
              ? html`<a href="${viewer.appUrl}/cause/${review.routeId}?tab=reviews" target="_blank" rel="noopener noreferrer"><strong>${review.routeId}</strong></a>`
              : html`<strong>${review.campaignId}</strong>`}
              <small>Stage ${review.stage} · ${short(review.raterWallet)} · ${short(review.contractId)}</small></td>
            <td data-label="Comment"><p class="report-details">${review.text}</p></td>
            <td data-label="Status"><span class="pill report-status ${review.hiddenAt ? "no_action" : "resolved"}">${review.hiddenAt ? `Hidden ${when(review.hiddenAt)}` : "Shown"}</span></td>
            <td data-label="Moderate"><form method="post" action="${adminCauseReviewsUrl(filter)}">
              <input type="hidden" name="reviewId" value="${review.id}">
              <button class="button${review.hiddenAt ? " ghost" : ""} small" name="hidden" value="${review.hiddenAt ? "0" : "1"}">${review.hiddenAt ? "Show again" : "Hide"}</button>
            </form></td>
          </tr>`)}</tbody></table></div>`
          : html`<p class="empty">No written reviews ${filter.cause || filter.state ? "match this filter" : "yet"}.</p>`}
      <div class="pager"><span>${input.more ? "More reviews are available." : ""}</span><span>
        ${offset > 0 ? html`<a href="${adminCauseReviewsUrl({ ...filter, offset: Math.max(0, offset - PAGE) })}">← Newer</a>` : ""}
        ${input.more ? html`<a href="${adminCauseReviewsUrl({ ...filter, offset: offset + PAGE })}">Older →</a>` : ""}</span></div>
    </section>
    <footer class="foot">A hidden review is never shown in the app. The donor's on-chain rating itself cannot be changed or hidden.</footer>`);
}
