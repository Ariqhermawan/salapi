import { homeCausePickLists, type HomePickKind } from "./home-campaigns.ts";
import type { CauseV1CatalogCause } from "./cause-v1-catalog.ts";
import type { PrototypeCause } from "./prototype-causes.ts";

export const ALL = "All";
export const DONATE_PICK_ORDER: HomePickKind[] = ["trending", "almost", "new"];
// Status filter choices. As in the prototype (`statusFilter`), Paused folds into Funding and Proof approved into
// In review. Scheduled, Refund available and Closed are live contract states the prototype has no cause in.
const statuses = ["Funding", "Scheduled", "Awaiting proof", "In review", "Refund available", "Released", "Closed"];
const DAY = 86_400;
const sampleLiveDays: Record<string, number> = {
  mei: 12, bantayan: 5, "jakarta-kitchen": 11, "bohol-library": 6, "tita-ana": 3,
  "baybayin-zines": 30, "water-point": 18, "river-cleanup": 15, "ramos-home": 9, "foster-dogs": 0,
};

/** Every category a cause can be filed under, in the order the create wizard offers them. A category page
 *  exists for each one whether or not the catalog currently holds a cause in it, so `/causes/medical` is a
 *  real, possibly empty page rather than a bounce back to the full list. Mirrors the list offered by
 *  `PrototypeCreateCauseScreen` and accepted by `lib/server/causeV1Drafts`. */
export const CAUSE_CATEGORIES = ["Community", "Medical", "Disaster relief", "Education", "Family",
  "Care & meals", "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"];

export const causeCategories = (cause: PrototypeCause) => [cause.category, ...(cause.alsoIn ?? [])];
export const categorySlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const categoryPath = (name: string) => `/causes/${categorySlug(name)}`;
export const browseCategories = (causes: PrototypeCause[]) => [...new Set(causes.flatMap(causeCategories))];
export const causeStatusFilter = (cause: PrototypeCause) => cause.status === "Paused" ? "Funding"
  : cause.status === "Proof approved" ? "In review" : cause.status;
export const browseStatuses = (causes: PrototypeCause[]) => [ALL, ...statuses.filter(status => causes.some(cause => causeStatusFilter(cause) === status))];

export function causeBrowseStatus(cause: Pick<CauseV1CatalogCause, "state" | "fundingDeadline" | "paused">, now: string): PrototypeCause["status"] {
  switch (cause.state) {
    case "Funding":
      if (BigInt(cause.fundingDeadline) <= BigInt(now)) return "Awaiting proof";
      return cause.paused ? "Paused" : "Funding";
    case "AwaitingProof": return "Awaiting proof";
    case "InReview": return "In review";
    case "Approved": return "Proof approved";
    case "Refundable": return "Refund available";
    default: return cause.state;
  }
}

export function filterBrowseCauses(causes: PrototypeCause[], category: string, status: string, query = "") {
  const words = query.trim().toLocaleLowerCase();
  return causes.filter(cause => (category === ALL || causeCategories(cause).includes(category))
    && (status === ALL || causeStatusFilter(cause) === status)
    && (!words || [cause.title, cause.organizer, cause.place, cause.summary, ...causeCategories(cause), cause.status]
      .join(" ").toLocaleLowerCase().includes(words)));
}

export function browseCauseRows(causes: PrototypeCause[], categories: string[]) {
  return categories.map(category => ({ category, causes: filterBrowseCauses(causes, category, ALL) }))
    .filter(row => row.causes.length);
}

export function donatePicks(causes: PrototypeCause[]) {
  const now = causes.find(cause => cause.pick)?.pick?.now ?? String(31 * DAY);
  const open = causes.filter(cause => cause.status === "Funding"
    && (!cause.pick || BigInt(cause.pick.netTotal) < BigInt(cause.pick.goal)));
  const ranked = homeCausePickLists(open.map(cause => {
    const days = sampleLiveDays[cause.id] ?? 31;
    return {
      id: cause.id,
      category: cause.category,
      createdAt: cause.pick?.createdAt ?? String(Number(now) - days * DAY),
      goal: cause.pick?.goal ?? String(cause.target),
      netTotal: cause.pick?.netTotal ?? String(cause.raised),
      recentDonorCount: cause.pick ? cause.pick.recentDonorCount : cause.donors * Math.min(1, 7 / Math.max(1, days)),
      cause,
    };
  }), now);
  return DONATE_PICK_ORDER.map(kind => ({ kind, causes: ranked[kind].map(item => item.cause) }))
    .filter(pick => pick.causes.length);
}
