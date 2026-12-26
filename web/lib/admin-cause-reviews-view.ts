import { brief, causeShell, wordsQueue, type WordsFilter } from "./admin-cause-frame.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import type { AdminViewer } from "./admin-view.ts";

/** One written Cause v2 review as moderators see it (lib/server/causeV2Reviews.ts `listCauseV2ReviewsForModerators`). */
export type AdminCauseReviewRow = {
  id: string; contractId: string; campaignId: string; stage: number; raterWallet: string; text: string;
  hiddenAt: string | null; createdAt: string;
  /** The cause's route id built from its deployment's route prefix ("v2-12", later "v3-4"); null when unknown. */
  routeId: string | null;
};
export type AdminCauseReviewFilter = WordsFilter;

/** The queue's own address with a filter, a page and (after a POST) a notice. */
export function adminCauseReviewsUrl(filter: AdminCauseReviewFilter = {}, notice?: string): string {
  const params = new URLSearchParams({ section: "cause-reviews" });
  if (filter.cause) params.set("cause", filter.cause);
  if (filter.state) params.set("state", filter.state);
  if (filter.offset && filter.offset > 0) params.set("offset", String(filter.offset));
  if (notice) params.set("notice", notice);
  return `/?${params}`;
}

/** Moderation for written Cause v2 reviews (wordsQueue in lib/admin-cause-frame.ts). */
export const renderCauseReviewsQueue = (viewer: AdminViewer, { reviews = [], filter = {}, notice, ...rest }: {
  reviews?: readonly AdminCauseReviewRow[]; error?: boolean; notice?: string; more?: boolean; filter?: AdminCauseReviewFilter; invalidCause?: boolean;
}): SafeHtml => causeShell(viewer, "cause-reviews", "Ulasan cause", "Komentar tertulis di rating donatur, dari yang terbaru. Rating di Stellar tidak bisa diubah atau disembunyikan.",
  wordsQueue({ section: "cause-reviews", noun: "ulasan", example: "v2-12", filter, url: adminCauseReviewsUrl, said: notice, ...rest, rows: reviews.map(review => ({
    ...review, about: `Tahap ${review.stage} · ${brief(review.raterWallet)} · kontrak ${brief(review.contractId)}`,
    cause: review.routeId ? html`<a href="${viewer.appUrl}/cause/${review.routeId}?tab=reviews" target="_blank" rel="noopener noreferrer">${review.routeId} ↗</a>` : html`cause ${review.campaignId}`,
    button: html`<form method="post" action="${adminCauseReviewsUrl(filter)}"><input type="hidden" name="reviewId" value="${review.id}"><button class="button ghost small" name="hidden" value="${review.hiddenAt ? "0" : "1"}">${review.hiddenAt ? "Tampilkan lagi" : "Sembunyikan"}</button></form>`,
  })) }));
