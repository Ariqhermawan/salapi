import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

/** One written Cause v2 review as moderators see it (lib/server/causeV2Reviews.ts `listCauseV2ReviewsForModerators`). */
export type AdminCauseReviewRow = {
  id: string; contractId: string; campaignId: string; stage: number; raterWallet: string; text: string;
  hiddenAt: string | null; createdAt: string;
};

const DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (value: string) => Number.isFinite(Date.parse(value)) ? `${DATE.format(new Date(value))} WIB` : "";
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;

/**
 * Moderation for written Cause v2 reviews: the newest reviews with Hide (or Show again). Hiding only sets a flag; a
 * hidden review is never rendered in the app, and its text is never edited. Each button posts back to this section.
 */
export function renderCauseReviewsQueue(viewer: AdminViewer, input: { reviews?: readonly AdminCauseReviewRow[]; error?: boolean; notice?: string }): SafeHtml {
  const rows = input.reviews ?? [];
  const notice: SafeHtml = input.notice === "updated" ? html`<p class="notice" role="status">Review updated.</p>`
    : input.notice === "unavailable" ? html`<p class="notice warn" role="status">The review could not be updated. Reload and try again.</p>` : html``;
  return renderShell(viewer, "/", html`
    <header class="head"><div><span class="eyebrow">MODERATION</span><h1>Cause reviews</h1><p>Written comments on Cause v2 donor ratings · newest first</p></div>
      <a class="button ghost" href="/?section=cause-reviews">Refresh</a></header>
    ${notice}
    <section class="panel" aria-labelledby="cause-review-queue-title">
      <div class="panel-title"><div><span class="eyebrow">REVIEWS</span><h2 id="cause-review-queue-title">Latest reviews</h2></div>
        <span class="tag">${input.error ? "Unavailable" : `${rows.length} shown`}</span></div>
      ${input.error ? html`<p class="empty" role="status">Cause reviews are unavailable. Nothing was changed.</p>`
        : rows.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Written</th><th>Cause</th><th>Comment</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows.map(review => html`<tr>
            <td data-label="Written">${when(review.createdAt)}</td>
            <td data-label="Cause"><a href="${viewer.appUrl}/cause/v2-${review.campaignId}?tab=reviews" target="_blank" rel="noopener noreferrer"><strong>v2-${review.campaignId}</strong></a>
              <small>Stage ${review.stage} · ${short(review.raterWallet)} · ${short(review.contractId)}</small></td>
            <td data-label="Comment"><p class="report-details">${review.text}</p></td>
            <td data-label="Status"><span class="pill report-status ${review.hiddenAt ? "no_action" : "resolved"}">${review.hiddenAt ? `Hidden ${when(review.hiddenAt)}` : "Shown"}</span></td>
            <td data-label="Moderate"><form method="post" action="/?section=cause-reviews">
              <input type="hidden" name="reviewId" value="${review.id}">
              <button class="button${review.hiddenAt ? " ghost" : ""} small" name="hidden" value="${review.hiddenAt ? "0" : "1"}">${review.hiddenAt ? "Show again" : "Hide"}</button>
            </form></td>
          </tr>`)}</tbody></table></div>`
          : html`<p class="empty">No written reviews yet.</p>`}
    </section>
    <footer class="foot">A hidden review is never shown in the app. The donor's on-chain rating itself cannot be changed or hidden.</footer>`);
}
