import type { WalletActivityResult } from "@/lib/wallet-activity";
import { freshHeaders } from "@/lib/ui/private-cache";

/** Private display GETs must not queue behind financial Server Actions. */
export async function readWalletActivity(cursor: string | null, signal: AbortSignal, fresh = false): Promise<WalletActivityResult> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await fetch(`/api/account/activity${query}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: freshHeaders(fresh),
  });
  if (!response.ok) throw Error("Activity unavailable");
  const result = await response.json();
  if (!result || typeof result !== "object" || typeof result.ok !== "boolean"
    || (result.ok && (typeof result.ownerId !== "string" || !Array.isArray(result.items) || result.items.length > 30))
    || (!result.ok && typeof result.code !== "string")) throw Error("Invalid activity response");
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
