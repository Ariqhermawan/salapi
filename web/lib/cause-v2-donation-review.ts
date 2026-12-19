import { causeStorageId } from "./cause-deployment.ts";

/**
 * The donate flow's saved Review (sessionStorage), client-safe. Amount stores the prepared review here and Review
 * restores it before Confirm, so these rules decide which review a page may ever confirm [C2].
 */
export type CauseV2SavedReview = {
  ok: true; intentId: string; campaignId: string; amountUsd: string; amountStroops: string; netStroops: string;
  vaultFeeStroops: string; salapiFeeStroops: string; organizerFeeStroops: string; feeStroops: string; expiresAt: string;
  /** Set by every review prepared since route ids (`v2-5`, `v3-5`); absent on a review an older page saved. */
  routeId?: string; contractId?: string;
  /** This device's clock when Prepare was asked, kept with the Review this tab saved (see reviewDeadline). */
  askedAt?: number;
};

/** The saved Review of one cause, keyed by causeStorageId: Cause v2 keeps `….<n>.v1`, v3 uses `….v3-<n>.v1`. */
export function causeV2ReviewKey(routeId: string) {
  return `salapi.cause-v2-donation-review.${causeStorageId(routeId)}.v1`;
}

/**
 * A saved Review is restored only on its own cause: the campaign number, the route id and the contract must all match
 * the page. A Review saved before route ids existed carries neither and is accepted on Cause v2 only (its key never
 * names v3), so an open tab keeps working while a v2-5 Review can never be confirmed from `/donate/v3-5/review`.
 */
export function readCauseV2Review<T extends CauseV2SavedReview>(value: string | null,
  page: { campaignId: string; routeId: string; contractId: string }, now = Date.now()): T | null {
  if (!value) return null;
  try {
    const row: unknown = JSON.parse(value);
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const preview = row as Partial<CauseV2SavedReview>;
    const legacy = preview.routeId === undefined && preview.contractId === undefined;
    if (legacy ? !page.routeId.startsWith("v2-") : preview.routeId !== page.routeId || preview.contractId !== page.contractId) return null;
    if (preview.ok !== true || preview.campaignId !== page.campaignId || typeof preview.intentId !== "string"
      || typeof preview.amountUsd !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(preview.amountUsd)
      || ![preview.amountStroops, preview.netStroops, preview.vaultFeeStroops, preview.salapiFeeStroops,
        preview.organizerFeeStroops, preview.feeStroops].every(amount => typeof amount === "string" && /^\d{1,20}$/.test(amount))
      || typeof preview.expiresAt !== "string" || reviewDeadline(preview as CauseV2SavedReview) <= now) return null;
    return preview as T;
  } catch { return null; }
}

/** The intent's life, CONFIRMATION_INTENT_TTL_SECONDS in lib/confirmation-intent.ts (a server file this one cannot import). */
export const REVIEW_TTL_MS = 120_000;
/** Review prepares the donation again this long before its intent and transaction expire. */
export const REVIEW_REFRESH_LEAD_MS = 15_000;
/** Automatic refreshes per Review, so an idle tab stops preparing; the tab coming back or Confirm refreshes it after that. */
export const REVIEW_AUTO_REFRESHES = 10;
/** consumeConfirmationIntent's answer for an intent past its expiry (lib/server/confirmationIntent.ts): nothing was sent. */
export const EXPIRED_INTENT = /expired or was already used/;

/**
 * When a Review runs out, on this device's clock: 120 s from when Prepare was asked. The server makes the intent and the
 * transaction after that, so this is never later than they are, and a device clock ahead of or behind the server's
 * moves nothing (its expiresAt read on such a clock would). A Review saved without askedAt has only expiresAt.
 */
export function reviewDeadline(review: Pick<CauseV2SavedReview, "expiresAt" | "askedAt">): number {
  return typeof review.askedAt === "number" && Number.isFinite(review.askedAt) ? review.askedAt + REVIEW_TTL_MS : Date.parse(review.expiresAt);
}

/**
 * Testers #13, #20 and #28 (19 Dec 2026) read Review for over 2 minutes and Confirm sent them back to Amount. Ms until
 * Review prepares the same amount again (0 means now), or null when no automatic refresh may run: the tab is hidden or
 * this Review used its refreshes up. Without `auto` it answers for the donor's own act (the tab back, Confirm).
 */
export function reviewRefreshDelay(deadline: number, now: number, auto?: { visible: boolean; refreshes: number }): number | null {
  if (auto && (!auto.visible || auto.refreshes >= REVIEW_AUTO_REFRESHES)) return null;
  const left = deadline - REVIEW_REFRESH_LEAD_MS - now;
  return left > 0 ? left : 0;
}

/**
 * The receipt Confirm returned (confirmed on Stellar before it answered), kept for the Success step this tab opens next
 * so Thank you shows at once instead of waiting for the status read. Keyed by the transaction; one read, then removed.
 */
export function causeV2ReceiptKey(transactionHash: string) {
  return `salapi.cause-v2-donation-receipt.${transactionHash}.v1`;
}

/** A kept receipt counts only for the account and the cause that confirmed it; anything else falls back to the status read. */
export function readCauseV2SavedReceipt(value: string | null, page: { ownerId: string | null; routeId: string }) {
  if (!value || !page.ownerId) return null;
  try {
    const row: unknown = JSON.parse(value);
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const saved = row as { ownerId?: unknown; routeId?: unknown; handle?: unknown; receipt?: unknown; anonymous?: unknown };
    if (saved.ownerId !== page.ownerId || saved.routeId !== page.routeId) return null;
    return { receipt: saved.receipt, handle: typeof saved.handle === "string" && saved.handle ? saved.handle : null,
      // How the donor chose to appear (Done's comment sheet says so); unknown for a receipt saved before it was kept.
      anonymous: typeof saved.anonymous === "boolean" ? saved.anonymous : null };
  } catch { return null; }
}
