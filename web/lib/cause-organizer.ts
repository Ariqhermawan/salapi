import type { CauseV1CatalogCause } from "./cause-v1-catalog";
import type { CauseV1RatingReview } from "./cause-v1-rating-reviews";
import type { RatingTotals } from "./organizer-rating";

export type OrganizerCause = Pick<CauseV1CatalogCause, "id" | "title" | "category" | "location" | "coverSrc" | "createdAt" | "state" | "paused" | "netTotal" | "goal" | "fundingDeadline" | "donorCount"> & {
  version: "v1" | "v2";
  proofDocumented: boolean;
  ratings: RatingTotals;
};

export type OrganizerReview = CauseV1RatingReview & { causeId: string };
export type PublicCauseOrganizer = {
  handle: string | null;
  rating: { figure: string | null; count: number } | null;
  profile?: { partial: boolean; now: string; causes: OrganizerCause[]; reviews: OrganizerReview[] | null } | null;
};
