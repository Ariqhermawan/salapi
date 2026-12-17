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
      || typeof preview.expiresAt !== "string" || Date.parse(preview.expiresAt) <= now) return null;
    return preview as T;
  } catch { return null; }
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
