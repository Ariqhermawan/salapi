import type { YouCounts } from "@/app/you-read-actions";

export type AccountCounts = { causes: number | null; saved: number | null };

/** The counts beside You's "Your causes" and "Saved causes" (You57), read with the rest of You in one Server Action
 *  (app/you-read-actions.ts youOverview). A count shows only when it is exact and belongs to the account on screen:
 *  the server's verified owner must be the photo read's owner. Anything partial, failed or another owner's shows no
 *  number rather than a wrong one. */
export function useAccountCounts(ownerId: string | null, counts: YouCounts | null): AccountCounts {
  if (!ownerId || !counts || counts.ownerId !== ownerId) return { causes: null, saved: null };
  return { causes: counts.causes, saved: counts.saved };
}
