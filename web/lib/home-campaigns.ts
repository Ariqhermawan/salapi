import { publicAccountPhotoUrl } from "./public-account-photo.ts";
import { organizerRating, type RatingTotals } from "./organizer-rating.ts";
import { causePickerCategories } from "./cause-categories.ts";

/** The projection used by Home from the verified Cause catalogs. */
export type HomePublicDonation = {
  id: string;
  amountStroops: string;
  createdAt: string;
  /** A donor shown by @username may carry their public profile photo (lib/public-account-photo.ts); Anonymous never. */
  display: { kind: "anonymous" } | { kind: "public_handle"; handle: string; photoUrl?: string };
};

export type HomeCause = {
  id: string;
  title: string;
  category: string;
  coverSrc: string | null;
  createdAt: string;
  fundingDeadline: string;
  goal: string;
  netTotal: string;
  recentDonorCount: number | null;
  recentDonors?: HomePublicDonation[];
  /** Who runs the cause, for the peek's organizer row (prototype `CauseOrganizer`): the verified creator wallet, the
   *  registry @username (null when none), the place and, once Home has the whole catalog, the organizer's rating over
   *  all of their causes (as Causes cards show it). Absent when the catalog row does not carry them. */
  organizer?: HomeCauseOrganizer;
};
export type HomeCauseOrganizer = {
  wallet: string; handle: string | null; place: string;
  /** This cause's own rating totals, summed per organizer into `rating` (`withOrganizerRatings`). */
  ratings?: RatingTotals;
  rating?: { figure: string | null; count: number };
};

export type HomeCauseCatalog = { causes: HomeCause[]; now: string };
/** Whether the Causes catalog ("See all") lists any cause at all, open or not: true or false once known, null when
 *  it could not be read. Home's picks are only the open causes; this tells "none open" apart from "none yet". */
export type HomeListedCauses = boolean | null;
export type HomePickKind = "trending" | "new" | "almost";

const DAY = 86_400n;
/** Prototype `LiveTicker`: eight causes at most, two donations each. */
export const HOME_TICKER_CAUSES = 8;
export const HOME_TICKER_PER_CAUSE = 2;
const UNSIGNED = /^(?:0|[1-9]\d{0,19})$/;
const AMOUNT = /^(?:0|[1-9]\d{0,38})$/;
const CONTRACT = /^C[A-Z2-7]{55}$/;
const V2_PAGE_SIZE = 20;
const V2_MAX_PAGES = 20;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function unsigned(value: unknown): value is string {
  return typeof value === "string" && UNSIGNED.test(value) && BigInt(value) <= 18_446_744_073_709_551_615n;
}

function amount(value: unknown): value is string {
  return typeof value === "string" && AMOUNT.test(value);
}

function cover(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string") return false;
  try {
    if (value.startsWith("/")) {
      const origin = "https://salapi.invalid";
      return new URL(value, origin).origin === origin;
    }
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

function homeCause(value: unknown): value is HomeCause {
  return record(value) && (unsigned(value.id) && value.id !== "0"
    || typeof value.id === "string" && /^v2-[1-9]\d{0,19}$/.test(value.id))
    && typeof value.title === "string" && value.title.trim().length > 0
    && typeof value.category === "string" && value.category.trim().length > 0
    && cover(value.coverSrc) && unsigned(value.createdAt) && unsigned(value.fundingDeadline)
    && amount(value.goal) && value.goal !== "0" && amount(value.netTotal)
    && (value.recentDonorCount === null || typeof value.recentDonorCount === "number"
      && Number.isSafeInteger(value.recentDonorCount) && value.recentDonorCount >= 0);
}

function ratingTotals(value: unknown): RatingTotals | undefined {
  return record(value) && Number.isSafeInteger(value.count) && Number.isSafeInteger(value.sum)
    && (value.count as number) >= 0 && (value.sum as number) >= 0 ? { count: value.count as number, sum: value.sum as number } : undefined;
}

/** The organizer fields the catalog row carries, checked, or undefined. */
function homeOrganizer(value: Record<string, unknown>): HomeCauseOrganizer | undefined {
  const { creatorWallet: wallet, creatorUsername: handle, location: place } = value;
  const ratings = ratingTotals(value.ratings);
  return typeof wallet === "string" && /^G[A-Z2-7]{55}$/.test(wallet)
    && (handle === null || handle === undefined || typeof handle === "string" && /^[a-z0-9_]{3,32}$/.test(handle))
    && typeof place === "string" && place.length <= 60 ? { wallet, handle: handle ?? null, place, ...(ratings ? { ratings } : {}) } : undefined;
}

/** Each organizer's rating over all of their causes in the catalog (the Causes cards' rule, `catalogCauseViews`). */
export function withOrganizerRatings(causes: HomeCause[]): HomeCause[] {
  const totals = new Map<string, RatingTotals[]>();
  for (const cause of causes) if (cause.organizer?.ratings) {
    totals.set(cause.organizer.wallet, [...totals.get(cause.organizer.wallet) ?? [], cause.organizer.ratings]);
  }
  return causes.map(cause => {
    if (!cause.organizer) return cause;
    const { wallet, handle, place } = cause.organizer;
    const organizer = { wallet, handle, place };
    const all = totals.get(wallet);
    return { ...cause, organizer: all ? { ...organizer, rating: organizerRating(all) } : organizer };
  });
}

/** Home keeps only the fields it shows: whatever else a catalog row carries never reaches the screen. */
function homeCauseView(cause: HomeCause & Record<string, unknown>, now: string): HomeCause {
  const shown = publicDonations(cause.recentDonors, now);
  const organizer = homeOrganizer(cause);
  return { id: cause.id, title: cause.title, category: cause.category, coverSrc: cause.coverSrc, createdAt: cause.createdAt,
    fundingDeadline: cause.fundingDeadline, goal: cause.goal, netTotal: cause.netTotal, recentDonorCount: cause.recentDonorCount,
    ...(shown.length ? { recentDonors: shown } : {}), ...(organizer ? { organizer } : {}) };
}

/** Only a server-projected donation with an explicit public display mode can be shown. */
function visibleDonation(value: unknown, now: string): value is HomePublicDonation {
  if (!record(value) || typeof value.id !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(value.id)
    || !amount(value.amountStroops) || value.amountStroops === "0" || !unsigned(value.createdAt)
    || BigInt(value.createdAt) > BigInt(now) || !record(value.display)) return false;
  return value.display.kind === "anonymous" || (value.display.kind === "public_handle"
    && typeof value.display.handle === "string" && /^[a-z0-9_]{3,32}$/.test(value.display.handle));
}

/** A cause's shown donations: only the valid ones, newest first, no repeat, two at most. Only the fields the strip
 *  prints are kept, so nothing else a server might send reaches the screen. */
function publicDonations(value: unknown, now: string): HomePublicDonation[] {
  if (!Array.isArray(value)) return [];
  const added = new Set<string>();
  return value.filter(item => visibleDonation(item, now))
    .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt)))
    .filter(item => !added.has(item.id) && added.add(item.id))
    .slice(0, HOME_TICKER_PER_CAUSE)
    .map(({ id, amountStroops, createdAt, display }) => {
      const photoUrl = display.kind === "public_handle" ? publicAccountPhotoUrl(display.photoUrl, display.handle) : null;
      return { id, amountStroops, createdAt, display: display.kind === "public_handle"
        ? { kind: "public_handle", handle: display.handle, ...(photoUrl ? { photoUrl } : {}) } : { kind: "anonymous" } };
    });
}

/** Follow the explicit cursor, including verified pages with no discoverable causes. */
export async function readHomeCausePages(readPage: (before: string) => Promise<unknown>): Promise<HomeCauseCatalog> {
  const causes = new Map<string, HomeCause>();
  let contractId: string | null = null;
  let before = "0";
  for (;;) {
    const result = await readPage(before);
    const page = record(result) && result.ok === true ? result.page : null;
    if (!record(page) || typeof page.contractId !== "string" || !CONTRACT.test(page.contractId)
      || (contractId !== null && page.contractId !== contractId) || !unsigned(page.now)
      || !Array.isArray(page.causes) || !page.causes.every(homeCause)) {
      throw new Error("Cause catalog unavailable");
    }
    contractId = page.contractId;
    for (const cause of page.causes) {
      if (causes.has(cause.id)) continue;
      causes.set(cause.id, homeCauseView(cause as HomeCause & Record<string, unknown>, page.now as string));
    }
    if (page.nextBefore === null) return { causes: [...causes.values()], now: page.now };
    if (!unsigned(page.nextBefore) || page.nextBefore === "0" || (before !== "0" && BigInt(page.nextBefore) >= BigInt(before)))
      throw new Error("Cause catalog cursor did not advance");
    before = page.nextBefore;
  }
}

export function readPublicHomeCauses(abort: AbortSignal) {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  const v1 = readHomeCausePages(async before => {
    const response = await fetch(`/api/public/cause-campaign-v1/catalog?before=${before}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Cause catalog unavailable");
    return response.json();
  });
  const v2 = readHomeCauseV2Pages(signal);
  return Promise.all([v1, v2]).then(([legacy, current]) => ({
    causes: withOrganizerRatings([...legacy.causes, ...current.causes])
      .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))),
    now: BigInt(legacy.now) >= BigInt(current.now) ? legacy.now : current.now,
  }));
}

async function readCatalogPage(url: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Cause catalog unavailable");
  const result: unknown = await response.json();
  const page = record(result) && result.ok === true && record(result.page) ? result.page : null;
  if (!page || !Array.isArray(page.causes)) throw new Error("Cause catalog unavailable");
  return page;
}

/** True as soon as either catalog's browse scope (what "See all" lists: every listed cause that is not closed and
 *  empty) has a cause, false when both have none, and an error when that cannot be told. */
export async function readHomeListedCauses(abort: AbortSignal): Promise<boolean> {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  const v1 = async () => {
    let before = "0";
    for (let pageNumber = 0; pageNumber < V2_MAX_PAGES; pageNumber += 1) {
      const page = await readCatalogPage(`/api/public/cause-campaign-v1/catalog?before=${before}&scope=browse`, signal);
      if ((page.causes as unknown[]).length) return true;
      if (page.nextBefore === null) return false;
      if (!unsigned(page.nextBefore) || page.nextBefore === "0" || (before !== "0" && BigInt(page.nextBefore) >= BigInt(before)))
        throw new Error("Cause catalog cursor did not advance");
      before = page.nextBefore;
    }
    throw new Error("Cause catalog has more pages than can be checked");
  };
  const v2 = async () => {
    let offset = 0;
    for (let pageNumber = 0; pageNumber < V2_MAX_PAGES; pageNumber += 1) {
      const page = await readCatalogPage(`/api/public/cause-campaign-v2/catalog?offset=${offset}&scope=browse`, signal);
      if ((page.causes as unknown[]).length) return true;
      if (page.nextOffset === null) return false;
      const nextOffset = Number(page.nextOffset);
      if (!unsigned(page.nextOffset) || !Number.isSafeInteger(nextOffset) || nextOffset <= offset)
        throw new Error("Cause v2 catalog cursor did not advance");
      offset = nextOffset;
    }
    throw new Error("Cause v2 catalog has more pages than can be checked");
  };
  const results = await Promise.allSettled([v1(), v2()]);
  if (results.some(result => result.status === "fulfilled" && result.value)) return true;
  if (results.every(result => result.status === "fulfilled")) return false;
  throw new Error("Cause catalog unavailable");
}

async function readHomeCauseV2Pages(signal: AbortSignal): Promise<HomeCauseCatalog> {
  const causes = new Map<string, HomeCause>();
  let contractId = "";
  let now = "0";
  let offset = 0;
  for (let pageNumber = 0; pageNumber < V2_MAX_PAGES; pageNumber += 1) {
    const response = await fetch(`/api/public/cause-campaign-v2/catalog?offset=${offset}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Cause v2 catalog unavailable");
    const result: unknown = await response.json();
    const page = record(result) && result.ok === true && record(result.page) ? result.page : null;
    if (!page || typeof page.contractId !== "string" || !CONTRACT.test(page.contractId)
      || contractId && page.contractId !== contractId || !unsigned(page.now)
      || page.nextOffset !== null && !unsigned(page.nextOffset) || !Array.isArray(page.causes))
      throw new Error("Cause v2 catalog unavailable");
    contractId = page.contractId;
    now = page.now;
    const rows = page.causes.map(value => record(value) && typeof value.id === "string"
      ? { ...value, id: `v2-${value.id}` } : value);
    if (!rows.every(homeCause)) throw new Error("Cause v2 catalog unavailable");
    for (const cause of rows) {
      if (causes.has(cause.id)) throw new Error("Cause v2 catalog contains a duplicate cause");
      // The v2 catalog projects no donations (the LIVE strip reads them later, `readHomeRecentDonations`); any it
      // ever sends pass the same check as v1's.
      causes.set(cause.id, homeCauseView(cause as HomeCause & Record<string, unknown>, now));
    }
    if (page.nextOffset === null) return { causes: [...causes.values()], now };
    const nextOffset = Number(page.nextOffset);
    if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset || nextOffset % V2_PAGE_SIZE !== 0)
      throw new Error("Cause v2 catalog cursor did not advance");
    offset = nextOffset;
  }
  throw new Error("Cause v2 catalog has more pages than can be loaded safely");
}

/** The Cause v2 donations Home's LIVE strip shows, by Home cause id ("v2-29"). */
export type HomeRecentDonations = ReadonlyMap<string, HomePublicDonation[]>;

/** The causes the LIVE strip runs (prototype `Home08` `row`): Home's open causes in Home's order, eight at most. */
export function homeTickerCauses<T extends { id: string }>(causes: readonly T[]): T[] {
  return causes.slice(0, HOME_TICKER_CAUSES);
}

/** Read `/api/public/cause-campaign-v2/recent-donations` strictly: only the causes asked for, only valid donations. */
export function parseHomeRecentDonations(result: unknown, requested: readonly string[]): Map<string, HomePublicDonation[]> {
  const page = record(result) && result.ok === true && record(result.page) ? result.page : null;
  if (!page || !unsigned(page.now) || !Array.isArray(page.causes)) throw new Error("Recent donations unavailable");
  const wanted = new Set(requested);
  const donations = new Map<string, HomePublicDonation[]>();
  for (const item of page.causes) {
    if (!record(item) || typeof item.id !== "string" || !/^[1-9]\d{0,19}$/.test(item.id)) continue;
    const id = `v2-${item.id}`;
    if (!wanted.has(id) || donations.has(id)) continue;
    const shown = publicDonations(item.recentDonors, page.now);
    if (shown.length) donations.set(id, shown);
  }
  return donations;
}

/** The LIVE strip's donations for the Cause v2 causes among the first eight open ones; none asked, none read. */
export async function readHomeRecentDonations(openCauses: readonly HomeCause[], abort: AbortSignal): Promise<HomeRecentDonations> {
  const ids = homeTickerCauses(openCauses).flatMap(cause => /^v2-[1-9]\d{0,19}$/.test(cause.id) ? [cause.id] : []);
  if (!ids.length) return new Map();
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  const response = await fetch(`/api/public/cause-campaign-v2/recent-donations?ids=${ids.map(id => id.slice(3)).join(",")}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Recent donations unavailable");
  return parseHomeRecentDonations(await response.json(), ids);
}

export function homeCauseHref(id: string) {
  return id.startsWith("v2-") ? `/cause/${id}` : `/cause-v1/${id}`;
}

export function openHomeCauses({ causes, now }: HomeCauseCatalog): HomeCause[] {
  const time = BigInt(now);
  return causes.filter(cause => BigInt(cause.createdAt) <= time && BigInt(cause.fundingDeadline) > time
    && BigInt(cause.netTotal) < BigInt(cause.goal));
}

/** The Category picker beside "Causes": All, then every cause category (`causePickerCategories`), not only those an
 *  open cause sits in. A category with no pick shows "No picks in this category." */
export function homePickCategories(causes: HomeCause[]): string[] {
  return ["All", ...causePickerCategories(causes.map(cause => cause.category))];
}

function descending(a: bigint, b: bigint): number {
  return a > b ? -1 : a < b ? 1 : 0;
}

type PickFields = Pick<HomeCause, "id" | "category" | "createdAt" | "goal" | "netTotal" | "recentDonorCount">;

function rankHomeCauses<T extends PickFields>(causes: T[], now: string) {
  const time = BigInt(now);
  return {
    trending: causes.filter(cause => (cause.recentDonorCount ?? 0) > 0)
      .sort((a, b) => (b.recentDonorCount ?? 0) - (a.recentDonorCount ?? 0) || descending(BigInt(a.netTotal), BigInt(b.netTotal))),
    new: causes.filter(cause => (time - BigInt(cause.createdAt)) / DAY <= 14n)
      .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))),
    almost: causes.filter(cause => BigInt(cause.netTotal) * 2n >= BigInt(cause.goal) && BigInt(cause.netTotal) < BigInt(cause.goal))
      .sort((a, b) => descending(BigInt(a.netTotal) * BigInt(b.goal), BigInt(b.netTotal) * BigInt(a.goal))),
  };
}

const homePickOrder: HomePickKind[] = ["trending", "new", "almost"];

function firstHomePicks<T extends PickFields>(lists: Record<HomePickKind, T[]>) {
  const picks: { kind: HomePickKind; cause: T }[] = [];
  for (const kind of homePickOrder) {
    const cause = lists[kind].find(candidate => !picks.some(pick => pick.cause.id === candidate.id));
    if (cause) picks.push({ kind, cause });
  }
  return picks;
}

export function homeCausePicks(causes: HomeCause[], category: string, now: string) {
  const pool = causes.filter(cause => category === "All" || cause.category === category);
  return firstHomePicks(rankHomeCauses(pool, now));
}

export function homeCausePickLists<T extends PickFields>(causes: T[], now: string) {
  const ranked = rankHomeCauses(causes, now);
  for (const { kind, cause } of firstHomePicks(ranked)) {
    ranked[kind] = [cause, ...ranked[kind].filter(item => item.id !== cause.id)];
  }
  return ranked;
}

export function homeCauseProgress(cause: HomeCause): number {
  const goal = BigInt(cause.goal);
  return Number((BigInt(cause.netTotal) * 10_000n + goal / 2n) / goal) / 100;
}

/** Every cause one tag holds, by the same rule as its card, in the category picked on Home (source
 *  `homePickList`): the card's own cause first, since the popup opens on it, then the rest in the rule's order. */
export function homeCausePickList(causes: HomeCause[], kind: HomePickKind, category: string, now: string): HomeCause[] {
  const pool = causes.filter(cause => category === "All" || cause.category === category);
  return homeCausePickLists(pool, now)[kind];
}
