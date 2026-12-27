import { causeMorePhotos, causeVideo } from "./cause-collage.ts";
import { publicAccountPhotoUrl } from "./public-account-photo.ts";
import { causePickerCategories } from "./cause-categories.ts";
import { causeApiNamespace, causeHasRoom, causeRaisedUnits, type CauseV2RouteKey } from "./cause-deployment.ts";
import { catalogPageBody } from "./catalog-fresh.ts";
import { causeCatalogListing, type CauseCatalogListing, type UsdcCatalogSet } from "./cause-v2-catalog.ts";
import { causeUnitsPercent, trendingEligible, trendingScore } from "./cause-trending.ts";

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
  /** The cause's other still photos after the cover, for a pick that fits more than one (lib/cause-collage.ts), the popup's swipe
   *  and the stories; then its one video, which only the phone's popup shows. */
  morePhotos?: string[];
  video?: string;
  createdAt: string;
  fundingDeadline: string;
  goal: string;
  /** Every donation in full: the raised figure (lib/cause-deployment.ts causeRaisedUnits). */
  total: string;
  /** After the fees: only what an earlier contract closes on (causeHasRoom), never shown. */
  netTotal: string;
  /** Eligible distinct donors in the last 7 days (lib/cause-trending.ts; null: donations not read). */
  recentDonorCount: number | null;
  /** Trending inputs (lib/cause-trending.ts): eligible donors in 72 h, what they gave in 7 days and their heat. */
  recentDonors72h?: number | null;
  recentNetTotal?: string | null;
  recentDonorHeat?: number | null;
  /** All-time donors, Trending's first tie-break. */
  donorCount?: number;
  /** The contract state, when the catalog row carries it: only a Funding cause is ever a pick. */
  state?: string;
  paused?: boolean;
  recentDonors?: HomePublicDonation[];
  /** Who runs the cause, for the peek's organizer row (prototype `CauseOrganizer`): the verified creator wallet, the
   *  registry @username (null when none) and the place. Absent when the catalog row does not carry them. The rating
   *  is not taken from here: Home lists only open causes, which never carry ratings, so the peek reads each
   *  organizer's profile aggregate when it opens (lib/ui/usePublicOrganizerRatings.ts) [C1]. */
  organizer?: HomeCauseOrganizer;
};
export type HomeCauseOrganizer = { wallet: string; handle: string | null; place: string };

/** `partial`: the server could not read one of the causes on Stellar, so the list is short (lib/cause-v2-catalog.ts). */
export type HomeCauseCatalog = { causes: HomeCause[]; now: string; partial?: true };
/** One namespace's catalog as read, with its phase-only listing [C8]: Home keeps only listed `current` namespaces. */
type HomeNamespaceCatalog = HomeCauseCatalog & { listing: CauseCatalogListing };
/** Whether the Causes catalog ("See all") lists any cause at all, open or not: true or false once known, null when
 *  it could not be read. Home's picks are only the open causes; this tells "none open" apart from "none yet". */
export type HomeListedCauses = boolean | null;
export type HomePickKind = "trending" | "new" | "almost";

const DAY = 86_400n;
/** Prototype `LiveTicker`: eight causes at most, two donations each. */
export const HOME_TICKER_CAUSES = 8;
export const HOME_TICKER_PER_CAUSE = 2;
/** The web version's cause popup: the newest gifts of its one cause (Ariq, 25 Dec 2026: four, not the strip's two). */
export const CAUSE_POPUP_ROWS = 4;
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
    || typeof value.id === "string" && /^v[2-5]-[1-9]\d{0,19}$/.test(value.id))
    && typeof value.title === "string" && value.title.trim().length > 0
    && typeof value.category === "string" && value.category.trim().length > 0
    && cover(value.coverSrc) && unsigned(value.createdAt) && unsigned(value.fundingDeadline)
    && amount(value.goal) && value.goal !== "0" && amount(value.total) && amount(value.netTotal)
    && (value.recentDonorCount === null || typeof value.recentDonorCount === "number"
      && Number.isSafeInteger(value.recentDonorCount) && value.recentDonorCount >= 0);
}

/**
 * The open-only scope's own rule (lib/server/causeCampaignV2.ts `publicCauseV2Catalog`): Funding, not paused, and its
 * deadline after the page's ledger clock. Home reads the browse scope (a superset) and keeps exactly these rows.
 */
export function homeOpenRow(value: HomeCause & { state?: unknown; paused?: unknown }, now: string): boolean {
  return (value.state === undefined || value.state === "Funding") && value.paused !== true
    && BigInt(value.fundingDeadline) > BigInt(now);
}

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const heat = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** The optional Trending and state fields a row may carry, each kept only when well formed. */
function homeTrendFields(value: Record<string, unknown>): Partial<HomeCause> {
  return {
    ...(count(value.recentDonors72h) ? { recentDonors72h: value.recentDonors72h } : {}),
    ...(amount(value.recentNetTotal) ? { recentNetTotal: value.recentNetTotal } : {}),
    ...(heat(value.recentDonorHeat) ? { recentDonorHeat: value.recentDonorHeat } : {}),
    ...(count(value.donorCount) ? { donorCount: value.donorCount } : {}),
    ...(typeof value.state === "string" ? { state: value.state } : {}),
    ...(typeof value.paused === "boolean" ? { paused: value.paused } : {}),
  };
}

/** The organizer fields the catalog row carries, checked, or undefined. */
function homeOrganizer(value: Record<string, unknown>): HomeCauseOrganizer | undefined {
  const { creatorWallet: wallet, creatorUsername: handle, location: place } = value;
  return typeof wallet === "string" && /^G[A-Z2-7]{55}$/.test(wallet)
    && (handle === null || handle === undefined || typeof handle === "string" && /^[a-z0-9_]{3,32}$/.test(handle))
    && typeof place === "string" && place.length <= 60 ? { wallet, handle: handle ?? null, place } : undefined;
}

/** Home keeps only the fields it shows: whatever else a catalog row carries never reaches the screen. */
function homeCauseView(cause: HomeCause & Record<string, unknown>, now: string): HomeCause {
  const shown = publicDonations(cause.recentDonors, now);
  const organizer = homeOrganizer(cause);
  const morePhotos = causeMorePhotos(cause.coverSrc, cause.media), video = causeVideo(cause.coverSrc, cause.media);
  return { id: cause.id, title: cause.title, category: cause.category, coverSrc: cause.coverSrc, ...(morePhotos.length ? { morePhotos } : {}), ...(video ? { video } : {}), createdAt: cause.createdAt,
    fundingDeadline: cause.fundingDeadline, goal: cause.goal, total: cause.total, netTotal: cause.netTotal, recentDonorCount: cause.recentDonorCount,
    ...homeTrendFields(cause), ...(shown.length ? { recentDonors: shown } : {}), ...(organizer ? { organizer } : {}) };
}

/** Only a server-projected donation with an explicit public display mode can be shown. */
function visibleDonation(value: unknown, now: string): value is HomePublicDonation {
  if (!record(value) || typeof value.id !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(value.id)
    || !amount(value.amountStroops) || value.amountStroops === "0" || !unsigned(value.createdAt)
    || BigInt(value.createdAt) > BigInt(now) || !record(value.display)) return false;
  return value.display.kind === "anonymous" || (value.display.kind === "public_handle"
    && typeof value.display.handle === "string" && /^[a-z0-9_]{3,32}$/.test(value.display.handle));
}

/** A cause's shown donations: only the valid ones, newest first, no repeat, two at most (`rows`). Only the fields the
 *  strip prints are kept, so nothing else a server might send reaches the screen. */
function publicDonations(value: unknown, now: string, rows = HOME_TICKER_PER_CAUSE): HomePublicDonation[] {
  if (!Array.isArray(value)) return [];
  const added = new Set<string>();
  return value.filter(item => visibleDonation(item, now))
    .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt)))
    .filter(item => !added.has(item.id) && added.add(item.id))
    .slice(0, rows)
    .map(({ id, amountStroops, createdAt, display }) => {
      const photoUrl = display.kind === "public_handle" ? publicAccountPhotoUrl(display.photoUrl, display.handle) : null;
      return { id, amountStroops, createdAt, display: display.kind === "public_handle"
        ? { kind: "public_handle", handle: display.handle, ...(photoUrl ? { photoUrl } : {}) } : { kind: "anonymous" } };
    });
}

/** Follow the explicit cursor, including verified pages with no discoverable causes. */
export async function readHomeCausePages(readPage: (before: string) => Promise<unknown>): Promise<HomeNamespaceCatalog> {
  const causes = new Map<string, HomeCause>();
  let contractId: string | null = null;
  let before = "0";
  let listing: CauseCatalogListing | null = null;
  for (;;) {
    const result = await readPage(before);
    listing ??= causeCatalogListing(result, "v1");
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
    if (page.nextBefore === null) return { causes: [...causes.values()], now: page.now, listing };
    if (!unsigned(page.nextBefore) || page.nextBefore === "0" || (before !== "0" && BigInt(page.nextBefore) >= BigInt(before)))
      throw new Error("Cause catalog cursor did not advance");
    before = page.nextBefore;
  }
}

/**
 * [C8] The catalogs Home shows: every namespace is read (v1, v2, v3) and only the listed `current` ones are kept, so the
 * phase alone decides (Cause v1 and v2 while the USDC catalog is not listed, exactly as before; v3 once it is). The USDC
 * catalog failing to load only matters once it is the main list (Cause v2 then answers `archive`).
 */
export function homeListedCatalogs(v1: HomeNamespaceCatalog, v2: HomeNamespaceCatalog,
  v3: HomeNamespaceCatalog | { error: unknown }): HomeNamespaceCatalog[] {
  if ("error" in v3 && v2.listing.role === "archive") throw v3.error;
  return [v1, v2, ...("error" in v3 ? [] : [v3])].filter(catalog => catalog.listing.listed);
}

export async function readPublicHomeCauses(abort: AbortSignal) {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  // [C8] The USDC catalog first: once it answers as the listed main list, Cause v1 and v2 can only be earlier causes
  // (a listed v3 means the phase lists USDC, which makes both `archive`), and Home keeps only the main list, so they
  // are not read at all. Otherwise (the rollout off, or v3 failing) every namespace is read exactly as before.
  const v3 = await readHomeUsdcPages(signal).catch((error: unknown) => ({ error }));
  if (!("error" in v3) && v3.listing.listed && v3.listing.role === "current")
    return { causes: [...v3.causes].sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))), now: v3.now, ...shortOf([v3]) };
  const v1 = readHomeCausePages(async before => {
    const response = await fetch(`/api/public/cause-campaign-v1/catalog?before=${before}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Cause catalog unavailable");
    return response.json();
  });
  const v2 = readHomeCauseV2Pages(signal, "v2");
  return Promise.all([v1, v2]).then(([legacy, xlm]) => {
    const listed = homeListedCatalogs(legacy, xlm, v3);
    const current = listed.filter(catalog => catalog.listing.role === "current");
    return {
      causes: current.flatMap(catalog => catalog.causes).sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))),
      now: listed.reduce((latest, catalog) => BigInt(catalog.now) > BigInt(latest) ? catalog.now : latest, "0"),
      ...shortOf(current),
    };
  });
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

/** True as soon as any listed catalog's browse scope (what "See all" lists: every listed cause that is not closed and
 *  empty) has a cause, false when all have none, and an error when that cannot be told. An unlisted namespace (the USDC
 *  catalog while it is not listed) counts as none; its failure counts only once Cause v2 answers `archive` [C8].
 *  The USDC catalog is asked first: once it is the listed main list, "See all" lists only it (the earlier causes are
 *  not listed, owner decision 7 Dec 2026), so Cause v1 and v2 are not requested at all. */
export async function readHomeListedCauses(abort: AbortSignal): Promise<boolean> {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  let xlmRole: CauseCatalogListing["role"] | null = null;
  let usdcMain = false;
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
  const v2 = async (key: CauseV2RouteKey | "v5") => {
    let offset = 0;
    for (let pageNumber = 0; pageNumber < V2_MAX_PAGES; pageNumber += 1) {
      const { page, listing } = await readCatalogPageListing(`/api/public/${causeApiNamespace(key)}/catalog?offset=${offset}&scope=browse`, signal, key);
      if (key === "v2" && pageNumber === 0) xlmRole = listing.role;
      if (key === "v3" && pageNumber === 0) usdcMain = listing.listed && listing.role === "current";
      if (!listing.listed) return false;
      if ((page.causes as unknown[]).length) return true;
      if (page.nextOffset === null) return false;
      const nextOffset = Number(page.nextOffset);
      if (!unsigned(page.nextOffset) || !Number.isSafeInteger(nextOffset) || nextOffset <= offset)
        throw new Error("Cause v2 catalog cursor did not advance");
      offset = nextOffset;
    }
    throw new Error("Cause v2 catalog has more pages than can be checked");
  };
  // The USDC causes are v3, v4 (K14) and v5: one answer for all three, true as soon as one has a cause.
  const [usdc] = await Promise.allSettled([Promise.all([v2("v3"), v2("v4"), v2("v5")]).then(found => found.includes(true))]);
  if (usdcMain) {
    if (usdc.status === "rejected") throw new Error("Cause catalog unavailable");
    return usdc.value;
  }
  const results = [...await Promise.allSettled([v1(), v2("v2")]), usdc];
  // Cause v2 answering `archive` means the USDC catalog is the main list, so its failure leaves the answer unknown.
  if (usdc.status === "rejected" && xlmRole === "archive") throw new Error("Cause catalog unavailable");
  if (results.some(result => result.status === "fulfilled" && result.value)) return true;
  // The USDC catalog's failure leaves the answer unknown only once it is the main list.
  if (results.every((result, index) => result.status === "fulfilled" || index === 2 && xlmRole === "current")) return false;
  throw new Error("Cause catalog unavailable");
}

async function readCatalogPageListing(url: string, signal: AbortSignal, key: CauseV2RouteKey | "v5") {
  const response = await fetch(url, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Cause catalog unavailable");
  const result: unknown = await response.json();
  const page = record(result) && result.ok === true && record(result.page) ? result.page : null;
  // A page with nothing on it because a cause could not be read never says there is none.
  if (!page || !Array.isArray(page.causes) || !page.causes.length && record(result) && result.partial === true)
    throw new Error("Cause catalog unavailable");
  return { page, listing: causeCatalogListing(result, key) };
}

/** `partial` when any of these lists is. */
const shortOf = (lists: readonly { partial?: true }[]): { partial?: true } => lists.some(list => list.partial) ? { partial: true } : {};
const latestNow = (pages: readonly { now: string }[]) => pages.reduce((latest, page) => BigInt(page.now) > BigInt(latest) ? page.now : latest, "0");

/** The USDC causes as one namespace: v3 and v4 (K14) share the phase's listing rule, so v3's page speaks for both. v5 has
 *  its own switch, and its page is empty until that lists it. Rows keep their own prefix (`v3-5`, `v5-5`), so they never
 *  share an id. Any one failing fails them all, so a cause never drops out without a word. */
async function readHomeUsdcPages(signal: AbortSignal): Promise<HomeNamespaceCatalog> {
  const pages = await Promise.all((["v3", "v4", "v5"] as const).map(key => readHomeCauseV2Pages(signal, key)));
  return { causes: pages.flatMap(page => page.causes), now: latestNow(pages), listing: pages[0].listing, ...shortOf(pages) };
}

/** One catalog page's open causes, as Home draws them; a page with a malformed row is refused whole. */
export function homePageCauses(values: readonly unknown[], now: string, key: CauseV2RouteKey | "v5"): HomeCause[] {
  // Rows keyed by their deployment, never merged into one id space: v2-5 and v3-5 are different causes.
  const rows = values.map(value => record(value) && typeof value.id === "string" ? { ...value, id: `${key}-${value.id}` } : value);
  if (!rows.every(homeCause)) throw new Error("Cause v2 catalog unavailable");
  // The v2 catalog projects no donations (the LIVE strip reads them later, `readHomeRecentDonations`); any it
  // ever sends pass the same check as v1's.
  return rows.filter(row => homeOpenRow(row, now)).map(row => homeCauseView(row as HomeCause & Record<string, unknown>, now));
}

/** Home's catalog from the USDC lists its own HTML comes with (lib/server/causePublicRoutes.ts, firstHomeCauses): the
 *  same rows, checks and order as `readPublicHomeCauses`, so the read behind it changes nothing on screen. */
export function homeCatalogFromSets(sets: readonly UsdcCatalogSet[]): HomeCauseCatalog {
  return { causes: sets.flatMap(set => homePageCauses(set.causes, set.now, set.source))
      .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))),
    now: latestNow(sets) };
}

async function readHomeCauseV2Pages(signal: AbortSignal, key: CauseV2RouteKey | "v5"): Promise<HomeNamespaceCatalog> {
  const causes = new Map<string, HomeCause>();
  let contractId = "";
  let now = "0";
  let offset = 0;
  let partial = false;
  let listing: CauseCatalogListing | null = null;
  for (let pageNumber = 0; pageNumber < V2_MAX_PAGES; pageNumber += 1) {
    // The browse scope, the very URL the Causes page asks, so both screens share one edge copy; Home keeps the open
    // causes from it below, exactly the rows the open-only scope answers.
    // After this tab's own donation, past the warm copies (lib/catalog-fresh.ts).
    const result = await catalogPageBody(`/api/public/${causeApiNamespace(key)}/catalog?offset=${offset}&scope=browse`, signal);
    if (!result) throw new Error("Cause v2 catalog unavailable");
    listing ??= causeCatalogListing(result, key);
    // An unlisted namespace shows nothing anywhere: its (empty) page is not read further.
    if (!listing.listed && record(result) && result.ok === true) return { causes: [], now: "0", listing };
    const page = record(result) && result.ok === true && record(result.page) ? result.page : null;
    if (!page || typeof page.contractId !== "string" || !CONTRACT.test(page.contractId)
      || contractId && page.contractId !== contractId || !unsigned(page.now)
      || page.nextOffset !== null && !unsigned(page.nextOffset) || !Array.isArray(page.causes))
      throw new Error("Cause v2 catalog unavailable");
    contractId = page.contractId;
    now = page.now;
    // The pages are kept apart and may be of different ages: a cause launched between them puts one cause on both.
    for (const cause of homePageCauses(page.causes, now, key)) if (!causes.has(cause.id)) causes.set(cause.id, cause);
    partial ||= record(result) && result.partial === true;
    if (page.nextOffset === null) return { causes: [...causes.values()], now, listing, ...(partial ? { partial } : {}) };
    const nextOffset = Number(page.nextOffset);
    if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset || nextOffset % V2_PAGE_SIZE !== 0)
      throw new Error("Cause v2 catalog cursor did not advance");
    offset = nextOffset;
  }
  throw new Error("Cause v2 catalog has more pages than can be loaded safely");
}

/** The donations Home's LIVE strip shows, by Home cause id ("v2-29", "v5-4"). */
export type HomeRecentDonations = ReadonlyMap<string, HomePublicDonation[]>;

/** The causes the LIVE strip runs (prototype `Home08` `row`): Home's open causes in Home's order, eight at most. */
export function homeTickerCauses<T extends { id: string }>(causes: readonly T[]): T[] {
  return causes.slice(0, HOME_TICKER_CAUSES);
}

/** The LIVE strip's donations, two a cause: the confirmed read's (else what the catalog row carries), the newest gift
 *  first across every cause (owner, 12 Dec 2026), then round again. Only open causes are asked, so the loop holds the
 *  causes people still give to. Once the phase is `default` the strip is dollars only, so it keeps the USDC causes alone
 *  ([C8]). Empty: no strip. */
export function homeTickerDonations<T extends HomeCause>(causes: readonly T[], donations: HomeRecentDonations | null | undefined, dollarsOnly: boolean) {
  return homeTickerCauses(causes).filter(cause => !dollarsOnly || /^v[345]-/.test(cause.id))
    .flatMap(cause => (donations?.get(cause.id) ?? cause.recentDonors ?? []).slice(0, 2).map(donation => ({ cause, donation })))
    .sort((a, b) => descending(BigInt(a.donation.createdAt), BigInt(b.donation.createdAt)));
}

/** Read `/api/public/cause-campaign-v2|v3/recent-donations` strictly: only the causes asked for, only valid donations.
 *  `key` is the namespace that answered; a page that names another deployment is refused. */
export function parseHomeRecentDonations(result: unknown, requested: readonly string[], key: CauseV2RouteKey | "v5" = "v2",
  rows = HOME_TICKER_PER_CAUSE): Map<string, HomePublicDonation[]> {
  const page = record(result) && result.ok === true && record(result.page) ? result.page : null;
  if (!page || !unsigned(page.now) || !Array.isArray(page.causes) || page.deployment !== undefined && page.deployment !== key)
    throw new Error("Recent donations unavailable");
  const wanted = new Set(requested);
  const donations = new Map<string, HomePublicDonation[]>();
  for (const item of page.causes) {
    if (!record(item) || typeof item.id !== "string" || !/^[1-9]\d{0,19}$/.test(item.id)) continue;
    const id = `${key}-${item.id}`;
    if (!wanted.has(id) || donations.has(id)) continue;
    const shown = publicDonations(item.recentDonors, page.now, rows);
    if (shown.length) donations.set(id, shown);
  }
  return donations;
}

/** The LIVE strip's donations for the Cause v2 to v5 causes among the first eight open ones, one read per namespace that
 *  has any; none asked, none read. `at`: the pushed moment of a new gift, read past the edge's older copy. `rows`: more of
 *  one cause's gifts, for its popup (CAUSE_POPUP_ROWS); each `id` is then its transaction hash. */
export async function readHomeRecentDonations(openCauses: readonly { id: string }[], abort: AbortSignal, at = "",
  rows = HOME_TICKER_PER_CAUSE): Promise<HomeRecentDonations> {
  const ticker = homeTickerCauses(openCauses);
  const groups = (["v2", "v3", "v4", "v5"] as const).map(key => ({ key,
    ids: ticker.flatMap(cause => new RegExp(`^${key}-[1-9]\\d{0,19}$`).test(cause.id) ? [cause.id] : []) })).filter(group => group.ids.length);
  if (!groups.length) return new Map();
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  const pages = await Promise.all(groups.map(async ({ key, ids }) => {
    const response = await fetch(`/api/public/${causeApiNamespace(key)}/recent-donations?ids=${ids.map(id => id.slice(3)).join(",")}${/^\d{1,13}$/.test(at) ? `&at=${at}` : ""}${rows === HOME_TICKER_PER_CAUSE ? "" : `&rows=${rows}`}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Recent donations unavailable");
    return parseHomeRecentDonations(await response.json(), ids, key, rows);
  }));
  return new Map(pages.flatMap(page => [...page]));
}

export function homeCauseHref(id: string) {
  return /^v[2-5]-/.test(id) ? `/cause/${id}` : `/cause-v1/${id}`;
}

export function openHomeCauses({ causes, now }: HomeCauseCatalog): HomeCause[] {
  const time = BigInt(now);
  // Only what the contract still takes gifts for: state Funding (when the row says), not paused, before the deadline
  // and with room for more (a Cause v5 past its goal too).
  return causes.filter(cause => (cause.state === undefined || cause.state === "Funding") && cause.paused !== true
    && BigInt(cause.createdAt) <= time && BigInt(cause.fundingDeadline) > time
    && causeHasRoom(cause.id, cause.netTotal, cause.goal));
}

/** A card's cause for the popup its tap opens on Donate, Saved causes and an organizer's page (components/CausePeek.tsx):
 *  by Home's own rule only while it takes gifts, and never an earlier cause (v1 or v2), which the web version's list of open
 *  causes does not hold either: it opens its page on both. */
export function cardPeek(cause: HomeCause, now: string): { cause: HomeCause; now: string } | undefined {
  return /^v[345]-/.test(cause.id) && openHomeCauses({ causes: [cause], now }).length ? { cause, now } : undefined;
}

/** The Category picker beside "Causes": All, then every cause category (`causePickerCategories`), not only those an
 *  open cause sits in. A category with no pick shows "No picks in this category." */
export function homePickCategories(causes: HomeCause[]): string[] {
  return ["All", ...causePickerCategories(causes.map(cause => cause.category))];
}

function descending(a: bigint, b: bigint): number {
  return a > b ? -1 : a < b ? 1 : 0;
}

type PickFields = Pick<HomeCause, "id" | "category" | "createdAt" | "goal" | "total" | "recentDonorCount"
  | "recentDonors72h" | "recentNetTotal" | "recentDonorHeat" | "donorCount"> & { fundingDeadline?: string };

/** The closest to its goal first, each cause as [raised, goal] in one unit, compared exactly (cross-multiplied, no float).
 *  One that has reached its goal and still takes gifts (causeGoalMetStillOpen) comes after every cause still short of its own. */
export function byShareOfGoal(a: readonly [bigint, bigint], b: readonly [bigint, bigint]): number {
  return Number(a[0] >= a[1]) - Number(b[0] >= b[1]) || descending(a[0] * b[1], b[0] * a[1]);
}

/** Almost there's order: `byShareOfGoal` in on-chain units, ties to the one with fewer days left. */
function closestToGoalFirst<T extends PickFields>(a: T, b: T): number {
  const share = (cause: T) => [BigInt(causeRaisedUnits(cause)), BigInt(cause.goal)] as const;
  const deadline = (cause: T) => cause.fundingDeadline === undefined ? 0n : BigInt(cause.fundingDeadline);
  return byShareOfGoal(share(a), share(b)) || -descending(deadline(a), deadline(b));
}

/**
 * Each tag's rule, every cause that qualifies, best first (callers pass only causes still taking gifts):
 * - Trending: lib/cause-trending.ts (3+ eligible donors in 7 days; each donor's weight halves every 48 h, plus the
 *   damped share of the goal raised in 7 days), then more donors in all, then newest. None qualifies: no Trending.
 * - New: live within the last 14 days, newest first.
 * - Almost there: at least half of the goal and not all of it, in on-chain units; the closest to its goal first,
 *   ties to the one with fewer days left.
 */
function rankHomeCauses<T extends PickFields>(causes: T[], now: string) {
  const time = BigInt(now);
  const score = new Map(causes.map(cause => [cause, trendingScore(cause)]));
  return {
    trending: causes.filter(trendingEligible)
      .sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || (b.donorCount ?? 0) - (a.donorCount ?? 0)
        || descending(BigInt(a.createdAt), BigInt(b.createdAt))),
    new: causes.filter(cause => (time - BigInt(cause.createdAt)) / DAY <= 14n)
      .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))),
    almost: causes.filter(cause => { const raised = BigInt(causeRaisedUnits(cause)), goal = BigInt(cause.goal); return raised * 2n >= goal && raised < goal; })
      .sort(closestToGoalFirst),
  };
}

const homePickOrder: HomePickKind[] = ["trending", "new", "almost"];

const PICK_ORDERS: HomePickKind[][] = [["trending", "new", "almost"], ["trending", "almost", "new"], ["new", "trending", "almost"],
  ["new", "almost", "trending"], ["almost", "trending", "new"], ["almost", "new", "trending"]];

/** Home's three cards never repeat a cause, and fill as many of the three as they can: each order of the tags is tried
 *  (each tag taking its best cause no earlier tag took) and the first order that fills the most cards wins, starting
 *  with the owner's order (Trending, New, Almost there). So a cause that qualifies for two tags goes where it leaves
 *  no card empty. The cards are shown in the owner's order whichever order chose them. */
function firstHomePicks<T extends PickFields>(lists: Record<HomePickKind, T[]>) {
  let best: { kind: HomePickKind; cause: T }[] = [];
  for (const order of PICK_ORDERS) {
    const picks: { kind: HomePickKind; cause: T }[] = [];
    for (const kind of order) {
      const cause = lists[kind].find(candidate => !picks.some(pick => pick.cause.id === candidate.id));
      if (cause) picks.push({ kind, cause });
    }
    if (picks.length > best.length) best = picks;
  }
  return homePickOrder.flatMap(kind => best.filter(pick => pick.kind === kind));
}

export function homeCausePicks(causes: HomeCause[], category: string, now: string) {
  const pool = causes.filter(cause => category === "All" || cause.category === category);
  return firstHomePicks(rankHomeCauses(pool, now));
}

/** Every cause each tag holds, in the tag's own rule order (owner, Dec 2026: the cause closest to its goal is always
 *  Almost there's first slide, even when Home's Trending card already shows it). Home's three cards still never
 *  repeat a cause (`homeCausePicks`); the peek opens on the card's cause wherever it sits in the list. */
export function homeCausePickLists<T extends PickFields>(causes: T[], now: string) {
  return rankHomeCauses(causes, now);
}

/** The web hero's Almost there tab (owner, 16 Dec 2026): every cause still taking gifts, in Almost there's order, so one
 *  at half its goal or more comes first. Phone Home's pick and every "Almost there" label keep the half-goal rule. */
export function homeCausesClosestFirst<T extends PickFields>(causes: readonly T[]): T[] {
  return [...causes].sort(closestToGoalFirst);
}

/** The pick's progress in on-chain units, the Causes page's own figure (`causeUnitsPercent`): two decimals toward zero,
 *  never past 100, so an open cause at 99.996% reads 99.99% here too, never 100%. */
export function homeCauseProgress(cause: HomeCause): number {
  return causeUnitsPercent(causeRaisedUnits(cause), cause.goal);
}

/** Every cause one tag holds, by the same rule as its card, in the category picked on Home, in the rule's order. */
export function homeCausePickList(causes: HomeCause[], kind: HomePickKind, category: string, now: string): HomeCause[] {
  const pool = causes.filter(cause => category === "All" || cause.category === category);
  return homeCausePickLists(pool, now)[kind];
}
