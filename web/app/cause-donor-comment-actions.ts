"use server";

import { readCauseDonorCommentState, readCauseDonorComments, removeCauseDonorComment, saveCauseDonorComment } from "@/lib/server/causeDonorComments";

/** One page of a cause's donor comments (public), newest first; `before` is the last shown comment's createdAt. */
export async function causeDonorComments(routeId: unknown, before: unknown = null) {
  return readCauseDonorComments(routeId, before);
}

/** Whether the signed-in viewer may comment on this cause, and which shown comments are theirs. */
export async function causeDonorCommentState(routeId: unknown) {
  return readCauseDonorCommentState(routeId);
}

/** Post the signed-in donor's comment on a cause they gave to (one per confirmed donation, never edited). */
export async function causeDonorCommentSave(routeId: unknown, text: unknown) {
  return saveCauseDonorComment(routeId, text);
}

/** Remove the signed-in author's own comment. */
export async function causeDonorCommentRemove(commentId: unknown) {
  return removeCauseDonorComment(commentId);
}
