import { SEED_CIRCLES } from "./circles/seed";

/** Cover only for an active catalog association already verified by the server.
 * Never infer an association from a numeric campaign ID or user-authored title,
 * and never present a fictional organizer as the owner of a Testnet wallet.
 */
export function vaultCircleCover(circleId: string | undefined): string | null {
  if (!circleId) return null;
  return SEED_CIRCLES.find(circle => circle.id === circleId)?.coverImage ?? null;
}

type DonationCoverContext = { type: string; circleId?: string; causeVersion?: 1 | 2 | 3 | 4 | 5; coverSrc?: string } | null | undefined;

/** A cover URL safe to draw: a site path or an https URL with no credentials and nothing that could leave an attribute. */
function drawableCover(src: unknown): string | null {
  if (typeof src !== "string" || src.length > 2048 || /["'()\\\s<>]/.test(src)) return null;
  if (/^\/[a-z0-9]/i.test(src) && !src.startsWith("//")) return src;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && !url.username && !url.password ? src : null;
  } catch { return null; }
}

/** The photo behind a donation's Activity row and receipt card (source `ActivityCard`: "a gift to a cause sits on the
 *  cause's cover"). Donations only: a Cause v1/v2/v3 gift uses the cover the server verified for that campaign
 *  (`context.coverSrc`), a legacy D4 gift the Circles cover of its verified mapping (`circleId`). Never a title match,
 *  placeholder or stock photo: anything else, and every other kind of row, stays plain (null). */
export function donationRowCover(context: DonationCoverContext): string | null {
  if (context?.type !== "campaign-donation") return null;
  if (context.causeVersion) return drawableCover(context.coverSrc);
  return vaultCircleCover(context.circleId);
}
