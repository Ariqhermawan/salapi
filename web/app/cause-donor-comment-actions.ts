"use server";

import { readCauseDonorCommentState, readCauseDonorComments, removeCauseDonorComment, saveCauseDonorComment } from "@/lib/server/causeDonorComments";

/** One page of a cause's donor comments (public), newest first; `before` is the last shown comment's createdAt. */
export async function causeDonorComments(routeId: unknown, before: unknown = null) {
  return readCauseDonorComments(routeId, before);
}

/** Whether the signed-in viewer may comment on this cause (on `transactionHash`, from Done), and which shown comments are theirs. */
export async function causeDonorCommentState(routeId: unknown, transactionHash: unknown = null) {
  return readCauseDonorCommentState(routeId, transactionHash);
}

/** Post the signed-in donor's comment on a cause they gave to (one per confirmed donation, never edited): on the donation
 * Done just confirmed (`transactionHash`), or from the cause page on their newest donation without one. */
export async function causeDonorCommentSave(routeId: unknown, text: unknown, transactionHash: unknown = null) {
  return saveCauseDonorComment(routeId, text, transactionHash);
}

/** Remove the signed-in author's own comment. */
export async function causeDonorCommentRemove(commentId: unknown) {
  return removeCauseDonorComment(commentId);
}
