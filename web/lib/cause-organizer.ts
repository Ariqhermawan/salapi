import type { CauseV1CatalogCause } from "./cause-v1-catalog";
import type { CauseV1RatingReview } from "./cause-v1-rating-reviews";
import type { RatingTotals } from "./organizer-rating";

export type OrganizerCause = Pick<CauseV1CatalogCause, "id" | "title" | "category" | "location" | "coverSrc" | "createdAt" | "state" | "paused" | "netTotal" | "goal" | "fundingDeadline" | "donorCount"> & {
  version: "v1" | "v2";
  // Null when the recorded USD goal no longer matches the on-chain goal, which
  // is the only case where a cause's goal is shown in XLM instead of USD.
  goalUsdCents: number | null;
  proofDocumented: boolean;
  ratings: RatingTotals;
};

export type OrganizerReview = CauseV1RatingReview & { causeId: string };
export type PublicCauseOrganizer = {
  handle: string | null;
  rating: { figure: string | null; count: number } | null;
  /** `reviews`: Cause v1 written reviews. `v2Reviews`: one row per app-confirmed Cause v2 rating, with its optional
   *  comment (lib/cause-v2-reviews.ts); null when they could not be read, absent from an older server. */
  profile?: { partial: boolean; now: string; causes: OrganizerCause[]; reviews: OrganizerReview[] | null; v2Reviews?: OrganizerReview[] | null } | null;
  /** The organizer's public profile photo (`/api/public/account-photo/<wallet>?v=…`), or null for initials. */
  photoUrl?: string | null;
};
