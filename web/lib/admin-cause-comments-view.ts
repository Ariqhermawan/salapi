import { brief, causeShell, wordsQueue, type WordsFilter } from "./admin-cause-frame.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import type { AdminViewer } from "./admin-view.ts";

/** One donor comment as moderators see it (lib/server/causeDonorComments.ts `listCauseDonorCommentsForModerators`). */
export type AdminCauseCommentRow = {
  id: string; contractId: string; campaignId: string; donorWallet: string; text: string; hiddenAt: string | null; createdAt: string;
  /** The cause's route id ("v3-12"); null for a deployment no longer pinned. */
  routeId: string | null;
};
export type AdminCauseCommentFilter = WordsFilter;

/** The queue's own address with a filter, a page and (after a POST) a notice. */
export function adminCauseCommentsUrl(filter: AdminCauseCommentFilter = {}, notice?: string): string {
  const params = new URLSearchParams({ section: "cause-comments" });
  if (filter.cause) params.set("cause", filter.cause);
  if (filter.state) params.set("state", filter.state);
  if (filter.offset && filter.offset > 0) params.set("offset", String(filter.offset));
  if (notice) params.set("notice", notice);
  return `/?${params}`;
}

/** Moderation for donor comments on causes (wordsQueue in lib/admin-cause-frame.ts). */
export const renderCauseCommentsQueue = (viewer: AdminViewer, { comments = [], filter = {}, notice, ...rest }: {
  comments?: readonly AdminCauseCommentRow[]; error?: boolean; notice?: string; more?: boolean; filter?: AdminCauseCommentFilter; invalidCause?: boolean;
}): SafeHtml => causeShell(viewer, "cause-comments", "Komentar cause", "Komentar donatur di cause yang mereka bantu, dari yang terbaru. Yang sudah dihapus penulisnya tidak ada di sini.",
  wordsQueue({ section: "cause-comments", noun: "komentar", example: "v3-12", filter, url: adminCauseCommentsUrl, said: notice, ...rest, rows: comments.map(comment => ({
    ...comment, about: `${brief(comment.donorWallet)} · kontrak ${brief(comment.contractId)}`,
    cause: comment.routeId ? html`<a href="${viewer.appUrl}/cause/${comment.routeId}?tab=activity" target="_blank" rel="noopener noreferrer">${comment.routeId} ↗</a>` : html`cause ${comment.campaignId}`,
    button: html`<form method="post" action="${adminCauseCommentsUrl(filter)}"><input type="hidden" name="commentId" value="${comment.id}"><button class="button ghost small" name="hidden" value="${comment.hiddenAt ? "0" : "1"}">${comment.hiddenAt ? "Tampilkan lagi" : "Sembunyikan"}</button></form>`,
  })) }));
