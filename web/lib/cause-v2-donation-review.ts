/**
 * What the donate flow keeps in sessionStorage, client-safe. Since K2 (19 Dec 2026) Donate prepares and confirms in one
 * tap, so no Review is kept between pages; only Confirm's receipt is, for the Thank you step it opens [C2].
 */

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
