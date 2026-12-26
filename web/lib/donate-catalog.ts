import { causeHasRoom, causeRaisedUnits } from "./cause-deployment.ts";
import { byShareOfGoal, homeCausePickLists, type HomePickKind } from "./home-campaigns.ts";
import type { CauseV1CatalogCause } from "./cause-v1-catalog.ts";
import type { PrototypeCause } from "./prototype-causes.ts";

export const ALL = "All";
export const DONATE_PICK_ORDER: HomePickKind[] = ["trending", "almost", "new"];
// Status filter choices. As in the prototype (`statusFilter`), Paused folds into Funding and Proof approved into
// In review. Scheduled, Refunds open and Closed are live contract states the prototype has no cause in.
const statuses = ["Funding", "Scheduled", "Awaiting proof", "In review", "Refunds open", "Released", "Closed"];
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

/** `version`: the deployment of the cause. Past its deadline a Cause v5 is closed to gifts and waits for no proof. */
export function causeBrowseStatus(cause: Pick<CauseV1CatalogCause, "state" | "fundingDeadline" | "paused"> & { version?: string }, now: string): PrototypeCause["status"] {
  switch (cause.state) {
    case "Funding":
      if (BigInt(cause.fundingDeadline) <= BigInt(now)) return cause.version === "v5" ? "Closed" : "Awaiting proof";
      return cause.paused ? "Paused" : "Funding";
    case "AwaitingProof": return "Awaiting proof";
    case "InReview": return "In review";
    case "Approved": return "Proof approved";
    case "Refundable": return "Refunds open";
    default: return cause.state;
  }
}

/** What matches, with the causes still taking gifts first: a finished one used to lead its section when it was newer. */
export function filterBrowseCauses(causes: PrototypeCause[], category: string, status: string, query = "") {
  const words = query.trim().toLocaleLowerCase();
  return causes.filter(cause => (category === ALL || causeCategories(cause).includes(category))
    && (status === ALL || causeStatusFilter(cause) === status)
    && (!words || [cause.title, cause.organizer, cause.place, cause.summary, ...causeCategories(cause), cause.status]
      .join(" ").toLocaleLowerCase().includes(words)))
    .sort((a, b) => Number(causeTakesGifts(b)) - Number(causeTakesGifts(a)));
}

/** One row per category that has a cause; a category with only finished causes comes after the others. */
export function browseCauseRows(causes: PrototypeCause[], categories: string[]) {
  return categories.map(category => ({ category, causes: filterBrowseCauses(causes, category, ALL) }))
    .filter(row => row.causes.length)
    .sort((a, b) => Number(causeTakesGifts(b.causes[0])) - Number(causeTakesGifts(a.causes[0])));
}

/** Still taking gifts: status Funding and room for more in on-chain units (a Cause v5 past its goal too). */
export const causeTakesGifts = (cause: PrototypeCause) => cause.status === "Funding"
  && (!cause.pick || causeHasRoom(cause.id, cause.pick.netTotal, cause.pick.goal));

/** How much of its goal a cause has, as [raised, goal] in one unit: on-chain units when read live, else cents. */
const goalShare = (cause: PrototypeCause): [bigint, bigint] => cause.pick ? [BigInt(causeRaisedUnits(cause.pick)), BigInt(cause.pick.goal)]
  : [BigInt(Math.round(cause.raised)), BigInt(Math.round(cause.target))];

/** Closest to its goal first, by Home's own rule (lib/home-campaigns.ts `byShareOfGoal`). */
export function causesClosestFirst(causes: readonly PrototypeCause[]): PrototypeCause[] {
  return [...causes].sort((a, b) => byShareOfGoal(goalShare(a), goalShare(b)));
}

export type WebHighlightKind = HomePickKind | "closest";
/** What the web Causes page lists as its highlights: Trending, New and Closest to goal. */
export type WebHighlightSlot = Exclude<WebHighlightKind, "almost">;

/**
 * The web Causes page's highlights: Trending and New by the same rules as `donatePicks`, and Closest to goal: every
 * cause still taking gifts, closest to its goal first (owner, 17 Dec 2026: Closest to goal, not Almost there, so the
 * chapter, its Browse row and its page read the same; a cause past half still wears its Almost there pill). Each holds
 * all of its causes, as Home's hero tabs do (a cause can sit under two). `trending` and `almost` mark the cards.
 */
export function webCauseHighlights(causes: PrototypeCause[]) {
  const picks = new Map(donatePicks(causes).map(pick => [pick.kind, pick.causes]));
  const trending = picks.get("trending") ?? [], almost = picks.get("almost") ?? [];
  const slots: { kind: WebHighlightSlot; causes: PrototypeCause[] }[] = [
    { kind: "trending", causes: trending },
    { kind: "new", causes: picks.get("new") ?? [] },
    { kind: "closest", causes: causesClosestFirst(causes.filter(causeTakesGifts)) },
  ];
  return { slots: slots.filter(slot => slot.causes.length), trending: new Set(trending.map(cause => cause.id)),
    almost: new Set(almost.map(cause => cause.id)) };
}

/** The Causes page's picks card: only causes whose contract still takes gifts (`causeTakesGifts`), each tag in its own rule's order (lib/home-campaigns.ts `rankHomeCauses`). A tag nothing qualifies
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
      total: cause.pick?.total ?? String(cause.raised),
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

/** How long the web Donate page holds its loading shape for a signed-in donor's For you picks once the causes are in,
 *  so a slow read never holds the page (the picks then come in late, as before). */
export const FOR_YOU_WAIT_MS = 1500;

/** The web Donate page keeps its loading shape until the causes are in and, for a signed-in donor, their For you picks
 *  are known (`forYou` null while they load; undefined for a guest): drawn later, the rail's For you row and its
 *  chapter pushed what stood under them 46 px down (signed in on Production, 17 Dec 2026). A failed catalog read
 *  shows its error at once; past FOR_YOU_WAIT_MS (`waitedOut`) the page shows without the picks. */
export function webCausesWaiting({ loading, causes, error, forYou, waitedOut }: {
  loading: boolean; causes: number; error: string | null; forYou: unknown; waitedOut: boolean;
}): boolean {
  if (error) return false;
  return (loading && causes === 0) || (forYou === null && !waitedOut);
}
