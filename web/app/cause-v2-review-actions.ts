"use server";

import { saveCauseV2Review } from "@/lib/server/causeV2Reviews";

/**
 * Add the signed-in donor's optional comment to their own confirmed Cause v2 rating (one per rating, written once).
 * The rating itself is the on-chain `rate` call in cause-v2-actions.ts; this stores only the comment.
 */
export async function causeV2SaveReview(transactionHash: unknown, text: unknown) {
  return saveCauseV2Review(transactionHash, text);
}
