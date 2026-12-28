import type { WalletActivityResult } from "@/lib/wallet-activity";
import { freshHeaders } from "@/lib/ui/private-cache";
import { ownVaultContributionSince } from "@/lib/vault-confirmed-contributions";

/** Private display GETs must not queue behind financial Server Actions. */
export async function readWalletActivity(cursor: string | null, signal: AbortSignal, fresh = false): Promise<WalletActivityResult> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await fetch(`/api/account/activity${query}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: freshHeaders(fresh),
  });
  if (!response.ok) throw Error("Activity unavailable");
  const result = await response.json();
  // No limit on rows: a page is 30 transactions, and one transaction can be several rows. A limit here hid the whole
  // history of someone who tips often (28 Dec 2026).
  if (!result || typeof result !== "object" || typeof result.ok !== "boolean"
    || (result.ok && (typeof result.ownerId !== "string" || !Array.isArray(result.items)))
    || (!result.ok && typeof result.code !== "string")) {
    const invalid = Error("Invalid activity response");
    // Our own server's answer was refused: a bug, so it goes to the error log too, not only to "Try again".
    if (typeof reportError === "function") reportError(invalid);
    throw invalid;
  }
  return result;
}

/** The signed-in wallet's totals for one calendar month (app/api/account/activity/month), as sent; null on an error
 *  status. The caller checks the shape (lib/web-activity monthTotalsFromJson). */
export async function readWalletActivityMonth(from: number, to: number, signal: AbortSignal, fresh = false): Promise<unknown> {
  const response = await fetch(`/api/account/activity/month?from=${from}&to=${to}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: freshHeaders(fresh),
  });
  return response.ok ? response.json() : null;
}

/** A Contribute whose answer was lost, looked up in the signed-in wallet's own Activity (first page, read fresh): the
 *  hash of its newest contribution to `vaultId` since `since`, or null. Never decides anything alone: Testnet must
 *  confirm the hash before the retry safeguard clears (useUnresolvedSubmission reconcile). */
export async function findOwnVaultContribution(vaultId: string, since: number): Promise<string | null> {
  const page = await readWalletActivity(null, AbortSignal.timeout(20_000), true);
  return page.ok ? ownVaultContributionSince(page.items, vaultId, since) : null;
}
