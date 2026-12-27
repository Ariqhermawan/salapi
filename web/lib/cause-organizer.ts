import type { CauseV1CatalogCause } from "./cause-v1-catalog";
import type { CauseV1RatingReview } from "./cause-v1-rating-reviews";
import type { RatingTotals } from "./organizer-rating";
import type { OrganizerActivityItem } from "./organizer-activity";
import type { OrganizerSocials } from "./organizer-socials";
import type { GivingSummary } from "./you-profile";
import type { YouCause } from "./you-causes";

export type OrganizerCause = Pick<CauseV1CatalogCause, "id" | "title" | "category" | "location" | "coverSrc" | "createdAt" | "state" | "paused" | "total" | "netTotal" | "goal" | "fundingDeadline" | "donorCount"> & {
  version: "v1" | "v2" | "v3" | "v4" | "v5";
  /** The deployment's token: v3 on is USDC, v1 and v2 XLM. Absent from an older server: XLM. */
  asset?: "XLM" | "USDC";
  // Null when the recorded USD goal no longer matches the on-chain goal, which
  // is the only case where a cause's goal is shown in XLM instead of USD.
  goalUsdCents: number | null;
  proofDocumented: boolean;
  ratings: RatingTotals;
  /** Each stage's on-chain funded amount (what a payout of that stage moved), for the Activity · Organizer feed. None on
   *  Cause v5, which has no stages. */
  stageFunded?: string[];
  /** Its photos and video, which the popup its card opens swipes through. Absent from an older server: the cover alone. */
  media?: CauseV1CatalogCause["media"];
};

/** One rating on the organizer profile. `text` is "" for a rating without a comment. `version`: the deployment of a
 *  Cause v2-WASM row (absent from an older server: v2). `photoUrl`: a named rater's public photo, never an Anonymous one. */
export type OrganizerReview = CauseV1RatingReview & { causeId: string; version?: "v2" | "v3" | "v4"; photoUrl?: string | null };
export type PublicCauseOrganizer = {
  handle: string | null;
  rating: { figure: string | null; count: number } | null;
  /** `reviews`: Cause v1 written reviews. `v2Reviews`: one row per app-confirmed Cause v2 or v3 rating, with its optional
   *  comment (lib/cause-v2-reviews.ts); null when they could not be read, absent from an older server. */
  /** `partial`: not every cause is shown (over the cap, or a deployment could not be read), so no overall rating.
   *  `degraded`: a deployment could not be read [C11]; the screen offers Retry and the answer is never cached. `unread`: which. */
  profile?: { partial: boolean; degraded?: boolean; unread?: OrganizerCause["version"][]; now: string; causes: OrganizerCause[]; reviews: OrganizerReview[] | null; v2Reviews?: OrganizerReview[] | null;
    /** The Activity · Organizer feed (lib/organizer-activity.ts), profile scope only; null when it could not be read. */
    activity?: OrganizerActivityItem[] | null } | null;
  /** The organizer's public profile photo (`/api/public/account-photo/<wallet>?v=…`), or null for initials. */
  photoUrl?: string | null;
  /** Profile scope only: the organizer's Instagram, TikTok, Facebook and X usernames (lib/organizer-socials.ts); null
   *  when they could not be read, absent from an older server. */
  socials?: OrganizerSocials | null;
  /** Profile scope only: the giving totals its owner made public (lib/you-profile.ts); null when off or unread. */
  giving?: GivingSummary | null;
  /** Profile scope only: the supported causes its owner chose to show (board Y6v2), with the UTC month ("2026-12") of
   *  the first gift and never an amount; [] when none, null when unread. */
  supports?: Array<{ cause: YouCause; month: string }> | null;
  /** Profile scope only: how many organizers its owner follows, a count and never who; null when unread. */
  following?: number | null;
  /** The month its owner signed up, `YYYY-MM` (never the day); null when unread. */
  joined?: string | null;
};
