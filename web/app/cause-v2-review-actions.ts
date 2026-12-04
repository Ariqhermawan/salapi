"use server";

import { readCauseV2ReviewOpening, saveCauseV2Review } from "@/lib/server/causeV2Reviews";

/**
 * Add the signed-in donor's optional comment to their own confirmed Cause v2 rating (one per rating, written once).
 * The rating itself is the on-chain `rate` call in cause-v2-actions.ts; this stores only the comment.
 */
export async function causeV2SaveReview(transactionHash: unknown, text: unknown) {
  return saveCauseV2Review(transactionHash, text);
}

/** The signed-in rater's own rating of this cause that can still take a comment (within 24 hours), if any. */
export async function causeV2ReadReviewOpening(contractId: unknown, campaignId: unknown) {
  return readCauseV2ReviewOpening(contractId, campaignId);
}
