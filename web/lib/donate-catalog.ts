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

export { CAUSE_CATEGORIES, causePickerCategories } from "./cause-categories.ts";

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

/** Still taking gifts: status Funding and short of its goal in on-chain units. */
export const causeTakesGifts = (cause: PrototypeCause) => cause.status === "Funding"
  && (!cause.pick || BigInt(cause.pick.netTotal) < BigInt(cause.pick.goal));

/** How much of its goal a cause has, as [raised, goal] in one unit: on-chain units when read live, else cents. */
const goalShare = (cause: PrototypeCause): [bigint, bigint] => cause.pick ? [BigInt(cause.pick.netTotal), BigInt(cause.pick.goal)]
  : [BigInt(Math.round(cause.raised)), BigInt(Math.round(cause.target))];

/** Closest to its goal first, compared exactly (cross-multiplied, no float). */
export function causesClosestFirst(causes: readonly PrototypeCause[]): PrototypeCause[] {
  return [...causes].sort((a, b) => {
    const [aRaised, aGoal] = goalShare(a), [bRaised, bGoal] = goalShare(b);
    const left = aRaised * bGoal, right = bRaised * aGoal;
    return left > right ? -1 : left < right ? 1 : 0;
  });
}

export const WEB_HIGHLIGHT_MAX = 6;
export type WebHighlightKind = HomePickKind | "closest";

/**
 * The web Causes page's Highlights (owner, Galeri v2.6 mockup, 16 Dec 2026): Trending, New and Almost there by the same
 * rules as `donatePicks`, at most six causes each, never one cause in two. Trending takes its causes first (the strongest
 * signal), then New and Almost there each open on a cause no other shows. With nothing past half its goal, the third is
 * "closest": every cause still taking gifts, closest to its goal first. `trending` and `almost` mark the cards.
 */
export function webCauseHighlights(causes: PrototypeCause[]) {
  const picks = new Map(donatePicks(causes).map(pick => [pick.kind, pick.causes]));
  const trending = picks.get("trending") ?? [], fresh = picks.get("new") ?? [], almost = picks.get("almost") ?? [];
  const near = almost.length ? almost : causesClosestFirst(causes.filter(causeTakesGifts));
  const used = new Set<string>();
  const lead = (list: PrototypeCause[]) => {
    const cause = list.find(item => !used.has(item.id));
    if (cause) used.add(cause.id);
    return cause;
  };
  const take = (list: PrototypeCause[], first: PrototypeCause | undefined) => {
    if (!first) return [];
    const taken = [first, ...list.filter(item => !used.has(item.id))].slice(0, WEB_HIGHLIGHT_MAX);
    taken.forEach(item => used.add(item.id));
    return taken;
  };
  const trendingList = take(trending, lead(trending));
  const freshLead = lead(fresh), nearLead = lead(near);
  const slots: { kind: WebHighlightKind; causes: PrototypeCause[] }[] = [
    { kind: "trending", causes: trendingList },
    { kind: "new", causes: take(fresh, freshLead) },
    { kind: almost.length ? "almost" : "closest", causes: take(near, nearLead) },
  ];
  return { slots: slots.filter(slot => slot.causes.length), trending: new Set(trending.map(cause => cause.id)),
    almost: new Set(almost.map(cause => cause.id)) };
}

/** The Causes page's picks card: only causes whose contract still takes gifts (status Funding, short of the goal in
 *  on-chain units), each tag in its own rule's order (lib/home-campaigns.ts `rankHomeCauses`). A tag nothing qualifies
 *  for is left out, so there is never an empty Trending. */
export function donatePicks(causes: PrototypeCause[]) {
  const now = causes.find(cause => cause.pick)?.pick?.now ?? String(31 * DAY);
  const open = causes.filter(causeTakesGifts);
  const ranked = homeCausePickLists(open.map(cause => {
    const days = sampleLiveDays[cause.id] ?? 31;
    return {
      id: cause.id,
      category: cause.category,
      createdAt: cause.pick?.createdAt ?? String(Number(now) - days * DAY),
      goal: cause.pick?.goal ?? String(cause.target),
      netTotal: cause.pick?.netTotal ?? String(cause.raised),
      recentDonorCount: cause.pick ? cause.pick.recentDonorCount : cause.donors * Math.min(1, 7 / Math.max(1, days)),
      recentDonors72h: cause.pick?.recentDonors72h ?? null,
      recentNetTotal: cause.pick?.recentNetTotal ?? null,
      recentDonorHeat: cause.pick?.recentDonorHeat ?? null,
      donorCount: cause.donors,
      fundingDeadline: cause.pick?.fundingDeadline ?? String(Number(now) + (cause.daysLeft ?? 0) * DAY),
      cause,
    };
  }), now);
  return DONATE_PICK_ORDER.map(kind => ({ kind, causes: ranked[kind].map(item => item.cause) }))
    .filter(pick => pick.causes.length);
}
