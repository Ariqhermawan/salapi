"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadCauseScreen } from "@/components/cause/CauseScreens";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import { causeMorePhotos, causeVideo } from "@/lib/cause-collage";
import type { CauseV1CatalogCause, CauseV1CatalogResult } from "@/lib/cause-v1-catalog";
import type { CauseCatalogListing, CauseV2CatalogCause, CauseV2CatalogResult, UsdcCatalogSet } from "@/lib/cause-v2-catalog";
import { CAUSE_V2_CATALOG_PAGE_SIZE, catalogBrowseDone, causeCatalogListing, shortOverWhole } from "@/lib/cause-v2-catalog";
import { causeApiNamespace, causeGoalMetStillOpen, causeRaisedUnits, causeRouteId, causeV5RouteId, isUsdcCauseRouteKey, type CauseV2RouteKey } from "@/lib/cause-deployment";
import { causeV5CatalogCause, fetchCauseV5 } from "@/lib/cause-v5-card";
import { causeBrowseStatus } from "@/lib/donate-catalog";
import { cardPeek } from "@/lib/home-campaigns";
import { catalogPageBody, catalogStale, noteLiveGift, readPastWarmCopies } from "@/lib/catalog-fresh";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import { orReload } from "@/lib/ui/or-reload";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";
import { causeCardAmounts } from "@/lib/ui/cause-amounts";
import { causeUnitsPercent } from "@/lib/cause-trending";
import { organizerRating, type RatingTotals } from "@/lib/organizer-rating";
import type { PrototypeCause } from "@/lib/prototype-causes";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { localizeSeedCause } from "@/lib/i18n/cause-seed-content";
import { forYouPicks, type ForYouPick } from "@/lib/for-you";
import { useForYouSignals } from "@/lib/ui/useForYouSignals";
import { MAX_EARLIER_SAVED_PER_DEPLOYMENT, earlierCauseIdsQuery, earlierSavedCauseIds } from "@/lib/saved-causes";

/** The computer's Causes, loaded only for the web version, as Home's is. */
const WebCauses = dynamic(() => orReload(import("@/components/web/WebCauses")));

const MAX_CATALOG_PAGES = 20;
const MAX_CAUSES = MAX_CATALOG_PAGES * 20 * 2;
const CAUSE_STATES = new Set(["Funding", "Scheduled", "AwaitingProof", "InReview", "Approved", "Refundable", "Released", "Closed"]);
/** One row of one namespace: rows are keyed `${source}-${id}`, never merged into one id space (v2-5 is not v3-5). */
type CatalogRow = { source: "v1" | CauseV2RouteKey | "v5"; role: CauseCatalogListing["role"]; cause: CauseV2CatalogCause };
/** `partial`: the server could not read one of the causes on Stellar, so the list is short (lib/cause-v2-catalog.ts). */
type NamespaceCatalog<T> = { causes: T[]; now: string; listing: CauseCatalogListing; partial?: true };
type Catalog = { causes: CatalogRow[]; now: string; partial?: true };

/** The browse list as this tab last read it (verified, public). A tab switch back to Donate draws it at once, so its cards
 *  are there as the screen enters and rise in with it, as Home's and Activity's do (owner, 10 Dec 2026); the read behind
 *  replaces it. Ten minutes, like Home's public copy (lib/home-public-copy.ts); memory only, so a reload reads again. */
let keptBrowse: { at: number; catalog: Catalog; usdcMain: boolean | null } | null = null;
const KEPT_BROWSE_MS = 10 * 60_000;
function keptBrowseCopy(savedOnly: boolean, now = Date.now()) {
  return !savedOnly && keptBrowse && keptBrowse.at <= now && now - keptBrowse.at < KEPT_BROWSE_MS ? keptBrowse : null;
}

/** The same list read ahead, once Home has settled (app/page.tsx), so the first tap on Donate draws its cards at once
 *  instead of grey rows (owner's recording, 27 Dec 2026). Nothing is read while a copy is kept. */
export async function warmBrowse(usdcPhase: boolean): Promise<void> {
  if (keptBrowseCopy(false)) return;
  let usdcMain: boolean | null = null;
  const catalog = await readCausesCatalog(AbortSignal.timeout(20_000), { archive: false, usdcPhase, onUsdcMain: value => { usdcMain = value; } });
  if (!catalog.partial) keptBrowse = { at: Date.now(), catalog, usdcMain };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function unsigned(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d{0,38})$/.test(value);
}

function validRatings(value: unknown): value is RatingTotals {
  if (!object(value) || typeof value.count !== "number" || typeof value.sum !== "number") return false;
  return Number.isSafeInteger(value.count) && Number.isSafeInteger(value.sum)
    && value.count >= 0 && value.sum >= value.count && value.sum <= value.count * 5;
}

function catalogCause(value: unknown, v2 = false): value is CauseV2CatalogCause {
  return object(value) && typeof value.id === "string" && /^[1-9]\d{0,19}$/.test(value.id)
    && typeof value.title === "string" && value.title.trim().length > 0 && value.title.length <= 90
    && typeof value.category === "string" && value.category.trim().length > 0
    && typeof value.summary === "string" && typeof value.creatorWallet === "string"
    && (value.creatorUsername === null || typeof value.creatorUsername === "string" && /^[a-z0-9_]{3,32}$/.test(value.creatorUsername))
    && typeof value.location === "string" && value.location.length <= 60
    && typeof value.coverSrc === "string" && value.coverSrc.startsWith("https:")
    && Array.isArray(value.media) && unsigned(value.createdAt) && unsigned(value.fundingDeadline)
    && unsigned(value.goal) && unsigned(value.total) && unsigned(value.netTotal)
    && (v2 && value.goalUsdCents === null
      || typeof value.goalUsdCents === "number" && Number.isSafeInteger(value.goalUsdCents) && value.goalUsdCents >= 100)
    && typeof value.donorCount === "number" && Number.isSafeInteger(value.donorCount) && value.donorCount >= 0
    && (value.recentDonorCount === null || typeof value.recentDonorCount === "number"
      && Number.isSafeInteger(value.recentDonorCount) && value.recentDonorCount >= 0)
    && (value.ratings === undefined || validRatings(value.ratings))
    && (value.recentDonors72h === undefined || value.recentDonors72h === null || typeof value.recentDonors72h === "number"
      && Number.isSafeInteger(value.recentDonors72h) && value.recentDonors72h >= 0)
    && (value.recentNetTotal === undefined || value.recentNetTotal === null || unsigned(value.recentNetTotal))
    && (value.recentDonorHeat === undefined || value.recentDonorHeat === null || typeof value.recentDonorHeat === "number"
      && Number.isFinite(value.recentDonorHeat) && value.recentDonorHeat >= 0)
    && CAUSE_STATES.has(String(value.state)) && typeof value.paused === "boolean" && typeof value.recurring === "boolean";
}

function validPage(value: unknown): value is Extract<CauseV1CatalogResult, { ok: true }>["page"] {
  return object(value) && typeof value.contractId === "string" && /^C[A-Z2-7]{55}$/.test(value.contractId)
    && unsigned(value.now) && (value.nextBefore === null || unsigned(value.nextBefore))
    && (value.trendingAsOf === null || unsigned(value.trendingAsOf))
    && Array.isArray(value.causes) && value.causes.every(cause => catalogCause(cause));
}

function validV2Page(value: unknown): value is Extract<CauseV2CatalogResult, { ok: true }>["page"] {
  return object(value) && typeof value.contractId === "string" && /^C[A-Z2-7]{55}$/.test(value.contractId)
    && unsigned(value.now) && (value.nextOffset === null || unsigned(value.nextOffset))
    && Array.isArray(value.causes) && value.causes.every(cause => catalogCause(cause, true));
}

async function readV1Catalog(signal: AbortSignal): Promise<NamespaceCatalog<CauseV1CatalogCause>> {
  const causes: CauseV1CatalogCause[] = [];
  const seen = new Set<string>();
  let contractId = "";
  let now = "0";
  let before = "0";
  let listing: CauseCatalogListing | null = null;
  for (let pageNumber = 0; pageNumber < MAX_CATALOG_PAGES; pageNumber++) {
    const response = await fetch(`/api/public/cause-campaign-v1/catalog?before=${before}&scope=browse`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("The Causes catalog is unavailable. Refresh and try again.");
    const body: unknown = await response.json();
    if (!object(body) || body.ok !== true || !validPage(body.page))
      throw new Error(object(body) && body.ok === false && typeof body.error === "string"
        ? body.error : "The Causes catalog could not be verified. Refresh and try again.");
    listing ??= causeCatalogListing(body, "v1");
    const page = body.page;
    if (contractId && page.contractId !== contractId) throw new Error("The Causes catalog changed while loading. Refresh and try again.");
    contractId = page.contractId;
    now = page.now;
    for (const cause of page.causes) {
      if (seen.has(cause.id)) throw new Error("The Causes catalog contains a duplicate cause.");
      seen.add(cause.id);
      causes.push(cause);
    }
    if (causes.length > MAX_CAUSES) throw new Error("The Causes catalog is larger than the supported page window.");
    if (page.nextBefore === null || catalogBrowseDone(page, page.nextBefore, listing)) return { causes, now, listing };
    if (page.nextBefore === "0" || (before !== "0" && BigInt(page.nextBefore) >= BigInt(before)))
      throw new Error("The Causes catalog cursor did not advance.");
    before = page.nextBefore;
  }
  throw new Error("The Causes catalog has more pages than can be loaded safely. Narrow your search and retry.");
}

/** One namespace in the Cause v2 row shape (`v2` XLM; `v3`, `v4` and `v5` USDC). An unlisted one answers an empty page that
 *  is not read further. */
async function readV2Catalog(signal: AbortSignal, key: CauseV2RouteKey | "v5"): Promise<NamespaceCatalog<CauseV2CatalogCause>> {
  const causes: CauseV2CatalogCause[] = [];
  const seen = new Set<string>();
  let contractId = "";
  let now = "0";
  let offset = 0;
  let partial = false;
  let listing: CauseCatalogListing | null = null;
  for (let pageNumber = 0; pageNumber < MAX_CATALOG_PAGES; pageNumber++) {
    // After this tab's own donation, past the warm copies (lib/catalog-fresh.ts).
    const body = await catalogPageBody(`/api/public/${causeApiNamespace(key)}/catalog?offset=${offset}&scope=browse`, signal);
    if (!body) throw new Error("The Causes catalog is unavailable. Refresh and try again.");
    listing ??= causeCatalogListing(body, key);
    if (!listing.listed && object(body) && body.ok === true) return { causes: [], now: "0", listing };
    if (!object(body) || body.ok !== true || !validV2Page(body.page))
      throw new Error(object(body) && body.ok === false && typeof body.error === "string"
        ? body.error : "The Cause v2 catalog could not be verified. Refresh and try again.");
    const page = body.page;
    if (contractId && page.contractId !== contractId) throw new Error("The Causes catalog changed while loading. Refresh and try again.");
    contractId = page.contractId;
    now = page.now;
    for (const cause of page.causes) {
      // The pages are kept apart and may be of different ages: a cause launched between them puts one cause on both.
      if (seen.has(cause.id)) continue;
      seen.add(cause.id);
      causes.push(cause);
    }
    if (causes.length > MAX_CAUSES) throw new Error("The Causes catalog is larger than the supported page window.");
    partial ||= body.partial === true;
    if (page.nextOffset === null || catalogBrowseDone(page, page.nextOffset, listing)) return { causes, now, listing, ...(partial ? { partial } : {}) };
    const nextOffset = Number(page.nextOffset);
    if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset || nextOffset % CAUSE_V2_CATALOG_PAGE_SIZE !== 0)
      throw new Error("The Cause v2 catalog cursor did not advance.");
    offset = nextOffset;
  }
  throw new Error("The Cause v2 catalog has more pages than can be loaded safely. Narrow your search and retry.");
}

type CatalogSet = NamespaceCatalog<CauseV2CatalogCause> & { source: CatalogRow["source"] };

/**
 * [C8] Every namespace (v1, v2, v3), ordered by the role each page carries: the main list (`current`) first, then the
 * earlier causes (`archive`), each newest first. While the USDC catalog is not listed, Cause v1 and v2 are one main list
 * exactly as before; in `default` the v3 causes come first. The USDC catalog failing to load only matters once it is the
 * main list (Cause v2 then answers `archive`).
 */
function catalogFromSets(sets: CatalogSet[]): Catalog {
  const causes: CatalogRow[] = sets.flatMap(set => set.causes.map(cause => ({ source: set.source, role: set.listing.role, cause })));
  const rank = (row: CatalogRow) => row.role === "current" ? 0 : 1;
  causes.sort((a, b) => rank(a) - rank(b) || (BigInt(a.cause.createdAt) > BigInt(b.cause.createdAt) ? -1
    : BigInt(a.cause.createdAt) < BigInt(b.cause.createdAt) ? 1 : 0));
  return { causes, now: sets.reduce((latest, set) => BigInt(set.now) > BigInt(latest) ? set.now : latest, "0"),
    ...(sets.some(set => set.partial) ? { partial: true } : {}) };
}

/** Whether a namespace's page shows the USDC catalog as the main list: v3 listed as `current`, or v2 answering `archive`
 *  (the phase lists USDC, which makes both earlier namespaces `archive`) [C8]. */
function usdcMain(set: { listing: CauseCatalogListing }, key: "v2" | "v3") {
  return key === "v3" ? set.listing.listed && set.listing.role === "current" : set.listing.role === "archive";
}

/** The USDC causes: the v3, v4 (K14) and v5 catalogs, read together. v3 and v4 are listed by the same phase rule, so v3's
 *  page speaks for the pair; v5 has its own switch, and its page is empty until that lists it. Any one failing fails them
 *  all, so a USDC cause never silently drops out of the main list. */
type UsdcCatalogs = { listing: CauseCatalogListing; sets: CatalogSet[] } | { error: unknown };
async function readUsdcCatalogs(signal: AbortSignal): Promise<UsdcCatalogs> {
  try {
    const [v3, v4, v5] = await Promise.all([readV2Catalog(signal, "v3"), readV2Catalog(signal, "v4"), readV2Catalog(signal, "v5")]);
    return { listing: v3.listing, sets: [{ source: "v3", ...v3 }, { source: "v4", ...v4 }, { source: "v5", ...v5 }] };
  } catch (error) { return { error }; }
}

type CatalogReadOptions = {
  /** Saved causes still read the earlier causes (Cause v1, v2), so a saved one keeps its full card; browse does not. */
  archive: boolean;
  /** The phase is `default` (useCatalogDollarsOnly, phase only [C8]). Saved then reads only the USDC catalog and, by id,
   *  the earlier causes the account saved; otherwise every namespace is read exactly as before. */
  usdcPhase?: boolean;
  /** The account's saved ids once known (null: they could not be read). Asked only when `usdcPhase`. */
  savedIds?: () => Promise<readonly string[] | null>;
  /** Told as soon as a page shows whether the USDC catalog is the main list (phase only, [C8]). */
  onUsdcMain?: (usdcMain: boolean) => void;
  onMain?: (catalog: ReturnType<typeof catalogFromSets>) => void;
};

/**
 * The Causes browse catalog. The USDC catalog is asked first: once it answers as the listed main list (rollout
 * `default`), Cause v1 and v2 are only earlier causes, which browse no longer lists (owner decision, 7 Dec 2026), so
 * they are not requested at all. Their causes stay reachable by direct link, Activity, receipts and Notifications.
 * Otherwise (rollout `off`/`preview`, or the USDC catalog failing) every namespace is read exactly as before.
 */
export async function readCausesCatalog(signal: AbortSignal, options: CatalogReadOptions) {
  if (options.archive) return options.usdcPhase && options.savedIds ? readSavedInUsdcPhase(signal, options) : readCatalogWithArchive(signal, options);
  const v3 = await readUsdcCatalogs(signal);
  if (!("error" in v3)) {
    options.onUsdcMain?.(usdcMain(v3, "v3"));
    if (usdcMain(v3, "v3")) return catalogFromSets(v3.sets);
  }
  const [v1, v2] = await Promise.all([readV1Catalog(signal), readV2Catalog(signal, "v2")]);
  if ("error" in v3) {
    options.onUsdcMain?.(usdcMain(v2, "v2"));
    // The USDC catalog failing only matters once it is the main list (Cause v2 then answers `archive`).
    if (usdcMain(v2, "v2")) throw v3.error;
  }
  return catalogFromSets([{ source: "v1" as const, ...v1 }, { source: "v2" as const, ...v2 },
    ...("error" in v3 ? [] : v3.sets)].filter(set => set.listing.listed));
}

/**
 * Saved causes: all three namespaces are asked at once. Once the USDC catalog answers as the listed main list, Cause
 * v1 and v2 can only be its earlier causes, so the main list is drawn right away (`onMain`) and the earlier causes join
 * below it when they arrive. If they then fail, the main list stays (they never hide it); before that point any
 * failure is an error, as before.
 */
async function readCatalogWithArchive(signal: AbortSignal, { onUsdcMain, onMain }: CatalogReadOptions,
  read?: UsdcCatalogs) {
  const v1Read = readV1Catalog(signal);
  const v2Read = readV2Catalog(signal, "v2");
  // Their failures are answered below; until then they must not surface as unhandled.
  v1Read.catch(() => undefined); v2Read.catch(() => undefined);
  // The USDC page Saved in `default` already read is used again, not asked twice.
  const v3 = read ?? await readUsdcCatalogs(signal);
  if (!("error" in v3)) onUsdcMain?.(usdcMain(v3, "v3"));
  const main = !("error" in v3) && usdcMain(v3, "v3") ? v3.sets : null;
  // An empty main list waits for the earlier causes, so the screen never says "none" while they load.
  if (main?.some(set => set.causes.length)) onMain?.(catalogFromSets(main));
  let earlier: [NamespaceCatalog<CauseV1CatalogCause>, NamespaceCatalog<CauseV2CatalogCause>];
  try { earlier = await Promise.all([v1Read, v2Read]); }
  catch (error) {
    if (main?.some(set => set.causes.length) && !signal.aborted) return catalogFromSets(main);
    throw error;
  }
  const [v1, v2] = earlier;
  if ("error" in v3) onUsdcMain?.(usdcMain(v2, "v2"));
  if ("error" in v3 && usdcMain(v2, "v2")) throw v3.error;
  const sets = [{ source: "v1" as const, ...v1 }, { source: "v2" as const, ...v2 }, ...("error" in v3 ? [] : v3.sets)]
    .filter(set => set.listing.listed);
  return catalogFromSets(sets);
}

/** `promise`, or the signal's reason as soon as it aborts. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(value => { signal.removeEventListener("abort", abort); resolve(value); },
      error => { signal.removeEventListener("abort", abort); reject(error); });
  });
}

/** `/api/public/earlier-causes` for these ids, checked like a catalog page: only the deployments and ids asked. */
async function readEarlierCauses(signal: AbortSignal, ids: ReturnType<typeof earlierSavedCauseIds>): Promise<CatalogSet[]> {
  const response = await fetch(`/api/public/earlier-causes?ids=${earlierCauseIdsQuery(ids)}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Earlier causes are unavailable.");
  const body: unknown = await response.json();
  if (!object(body) || body.ok !== true || !Array.isArray(body.sets)) throw new Error("Earlier causes could not be verified.");
  const seen = new Set<string>();
  return body.sets.map((set: unknown) => {
    if (!object(set) || (set.source !== "v1" && set.source !== "v2") || seen.has(set.source)
      || typeof set.contractId !== "string" || !/^C[A-Z2-7]{55}$/.test(set.contractId) || !unsigned(set.now) || set.now === "0"
      || !Array.isArray(set.causes) || !set.causes.every(cause => catalogCause(cause, set.source === "v2")
        && ids[set.source as "v1" | "v2"].includes((cause as { id: string }).id))
      || new Set(set.causes.map(cause => (cause as { id: string }).id)).size !== set.causes.length)
      throw new Error("Earlier causes could not be verified.");
    seen.add(set.source);
    // Earlier causes are the archive once the USDC catalog is the main list [C8].
    return { source: set.source, causes: set.causes as CauseV2CatalogCause[], now: set.now,
      listing: { role: "archive" as const, listed: true } };
  });
}

/** The saved Cause v5 ids, newest saved first. */
const savedV5Ids = (ids: readonly string[]) => ids.filter(id => causeV5RouteId(id)).slice(0, MAX_EARLIER_SAVED_PER_DEPLOYMENT);

/** The saved Cause v5 causes the main list does not hold, each by its id: every one while SALAPI_CAUSE_V5 is `preview`,
 *  then the ones hidden from the lists. One that cannot be read, or drawn as a card, is left out here, and Saved lists it
 *  by its title. */
async function readSavedV5(signal: AbortSignal, ids: readonly string[], main: readonly CatalogSet[]): Promise<CatalogSet> {
  const listed = new Set(main.flatMap(set => set.causes.map(cause => causeRouteId(set.source, cause.id))));
  const views = await Promise.all(savedV5Ids(ids.filter(id => !listed.has(id))).map(id => fetchCauseV5(id, signal)));
  const causes = views.flatMap(view => { const cause = view && causeV5CatalogCause(view); return catalogCause(cause, true) ? [cause] : []; });
  return { source: "v5", causes, now: "0", listing: { role: "current", listed: true } };
}

/**
 * Saved in `default` (owner request, 7 Dec 2026): the USDC catalog, then only the earlier causes this account saved,
 * read by id in one request. With none saved, Cause v1 and v2 are not requested at all. A saved earlier cause keeps its
 * full card and its page (history, refunds, receipts). If the USDC catalog does not answer as the main list, or the
 * by-id read fails, the earlier catalogs are read in full exactly as before, so a saved cause never looks gone.
 */
async function readSavedInUsdcPhase(signal: AbortSignal, options: CatalogReadOptions) {
  const v3 = await readUsdcCatalogs(signal);
  if ("error" in v3 || !usdcMain(v3, "v3")) return readCatalogWithArchive(signal, options, v3);
  options.onUsdcMain?.(true);
  const main = v3.sets;
  const saved = await untilAborted(options.savedIds!(), signal) ?? [];
  const ids = earlierSavedCauseIds(saved);
  const v5Read = readSavedV5(signal, saved, main); // never rejects
  if (!ids.v1.length && !ids.v2.length) return catalogFromSets([...main, await v5Read]);
  let earlier: CatalogSet[];
  try { earlier = await readEarlierCauses(signal, ids); }
  catch (error) {
    if (signal.aborted) throw error;
    return readCatalogWithArchive(signal, options, v3);
  }
  return catalogFromSets([...main, ...earlier, await v5Read]);
}

/** The saved ids Saved reads by id: the earlier causes and the Cause v5 ones. */
function savedReadById(ids: readonly string[]): string[] {
  const { v1, v2 } = earlierSavedCauseIds(ids);
  return [...v1, ...v2.map(id => `v2-${id}`), ...savedV5Ids(ids)];
}

function shortWallet(wallet: string) { return `${wallet.slice(0, 6)}…${wallet.slice(-4)}`; }

function toCauseView(cause: CauseV2CatalogCause, now: string, prices: MarketPriceResult | null,
  source: CatalogRow["source"], rating: { figure: string | null; count: number } | null, avatar?: string, dollarsOnly = false,
  locale = "en"): PrototypeCause {
  // A seeded example cause reads in the viewer's language (title, summary, place); any other cause as written.
  const text = localizeSeedCause({ routeId: source === "v1" ? "" : causeRouteId(source, cause.id) }, { title: cause.title, summary: cause.summary, location: cause.location, coverSrc: cause.coverSrc,
    morePhotos: causeMorePhotos(cause.coverSrc, cause.media), video: causeVideo(cause.coverSrc, cause.media) }, locale);
  // A v3 cause is USDC on its own row; an earlier XLM cause reads in dollars once the phase is `default` ([C8], phase only).
  const amounts = causeCardAmounts(isUsdcCauseRouteKey(source) ? { ...cause, asset: "USDC" } : cause, prices, dollarsOnly);
  // The bar and % come from on-chain units (all donations in full ÷ goal), capped at 100; the USDC figures stay estimates.
  const progress = causeUnitsPercent(causeRaisedUnits(cause), cause.goal);
  const remainingSeconds = BigInt(cause.fundingDeadline) - BigInt(now);
  // Whole days left; 0 while funding is still open is the prototype's "Last day", never a rounded-up "1 day left".
  const daysLeft = remainingSeconds > 0n ? Number(remainingSeconds / 86_400n) : 0;
  const status = causeBrowseStatus({ ...cause, version: source }, now);
  // Cause v1 keeps its bare catalog id (saved causes [C18]); v2 and v3 carry their route prefix.
  const id = source === "v1" ? cause.id : causeRouteId(source, cause.id);
  return {
    id,
    title: text.title,
    category: cause.category,
    image: text.coverSrc,
    // The cover, then the cause's other still photos, for a card that fits more than one (Opsi 3 Kolase).
    photos: text.coverSrc ? [text.coverSrc, ...text.morePhotos] : [],
    organizer: cause.creatorUsername ? `@${cause.creatorUsername}` : shortWallet(cause.creatorWallet),
    // The organizer's public profile photo once it is read (initials until then, or for none).
    avatar,
    place: text.location,
    organizerRating: rating?.figure,
    organizerRatingCount: rating?.count,
    pick: { createdAt: cause.createdAt, now, goal: cause.goal, total: cause.total, netTotal: cause.netTotal, recentDonorCount: cause.recentDonorCount,
      recentDonors72h: cause.recentDonors72h ?? null, recentNetTotal: cause.recentNetTotal ?? null,
      recentDonorHeat: cause.recentDonorHeat ?? null, fundingDeadline: cause.fundingDeadline },
    peek: cardPeek({ id, title: text.title, category: cause.category, coverSrc: text.coverSrc, morePhotos: text.morePhotos, video: text.video, createdAt: cause.createdAt, fundingDeadline: cause.fundingDeadline,
      goal: cause.goal, total: cause.total, netTotal: cause.netTotal, recentDonorCount: cause.recentDonorCount, state: cause.state, paused: cause.paused,
      organizer: { wallet: cause.creatorWallet, handle: cause.creatorUsername, place: text.location } }, now),
    summary: text.summary,
    raised: amounts.raisedCents,
    target: amounts.targetCents,
    raisedDisplay: amounts.raisedDisplay,
    targetDisplay: amounts.targetDisplay,
    raisedEstimate: amounts.raisedEstimate,
    ...("raisedUnavailable" in amounts && amounts.raisedUnavailable ? { raisedUnavailable: true } : {}),
    progressPercentOverride: progress,
    ...(status === "Funding" && causeGoalMetStillOpen({ ...cause, id }) ? { goalMet: true } : {}),
    donors: cause.donorCount,
    daysLeft,
    organizerFeeBps: 0,
    recurring: cause.recurring,
    // Cause v1 no longer takes new donations (its page says so), so browse never offers one as open:
    // no Funding chip and no place in Trending, Almost there or New.
    status: source === "v1" && (status === "Funding" || status === "Paused") ? "Closed" : status,
  };
}

/** Card views from the verified catalog rows at the current quote; the organizer rating sums all of an organizer's causes,
 *  and `photos` (wallet → public photo URL) puts each organizer's profile photo on their cards. */
export function catalogCauseViews(catalog: { causes: CatalogRow[]; now: string }, prices: MarketPriceResult | null,
  photos: ReadonlyMap<string, string> = new Map(), dollarsOnly = false, locale = "en"): PrototypeCause[] {
  const ratings = new Map<string, RatingTotals[]>();
  for (const { cause } of catalog.causes) {
    if (!cause.ratings) continue;
    const previous = ratings.get(cause.creatorWallet) ?? [];
    previous.push(cause.ratings);
    ratings.set(cause.creatorWallet, previous);
  }
  const figures = new Map(Array.from(ratings, ([wallet, totals]) => [wallet, organizerRating(totals)]));
  return catalog.causes.map(({ cause, source }) => toCauseView(cause, catalog.now, prices, source, figures.get(cause.creatorWallet) ?? null,
    photos.get(cause.creatorWallet), dollarsOnly, locale));
}

export default function CauseV1CausesScreen({ initialSavedOnly = false, categorySlugParam, first = null, under = false }: { initialSavedOnly?: boolean; categorySlugParam?: string;
  /** The list the page itself came with (app/causes/page.tsx); null and the screen starts from its own read. */
  first?: UsdcCatalogSet[] | null;
  /** Under the web version's Home (WebHomeDonate): the computer's layout alone. */
  under?: boolean }) {
  const web = useWebView();
  // The code of the page a tap opens, once the list has settled, so the first cause opened waits for its record only. Not
  // under Home: a cause opens its popup there, which asks for that code itself (115 KB for every visit to Home otherwise).
  useEffect(() => !under && connectionAllowsExtras() ? whenScreenSettled(() => { loadCauseScreen("v3-"); loadCauseScreen("v5-"); }) : undefined, [under]);
  // The newer of this tab's kept copy and the page's own list; the read below replaces either.
  const [kept] = useState(() => {
    const copy = keptBrowseCopy(initialSavedOnly);
    const page = first ? { catalog: catalogFromSets(first), usdcMain: true } : null;
    return copy && page ? BigInt(copy.catalog.now) >= BigInt(page.catalog.now) ? copy : page : copy ?? page;
  });
  const [catalog, setCatalog] = useState<Catalog | null>(kept?.catalog ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // [C8] Whether the USDC catalog is the main list (null until a page says). Then the earlier Testnet archive links are
  // hidden (owner decision, 7 Dec 2026); while the phase is unknown they wait, so they never flash in and out.
  const [usdcMainList, setUsdcMainList] = useState<boolean | null>(kept?.usdcMain ?? null);
  // The app's one shared quote (MarketPricesProvider), not a second request: the cards wait for its first answer so
  // a figure never switches unit under the reader, then follow it as it refreshes or ages.
  const { prices: marketPrices, loading: pricesLoading } = useMarketPrices();
  const prices = useMemo(() => {
    const checked = validateMarketPrices(marketPrices);
    return checked.status === "unavailable" ? null : checked;
  }, [marketPrices]);
  const quoteSettled = prices !== null || !pricesLoading;
  // Organizer photos are read after the catalog has drawn (cards show initials first), so they never delay it.
  const organizerWallets = useMemo(() => catalog?.causes.map(row => row.cause.creatorWallet) ?? [], [catalog]);
  const photos = usePublicAccountPhotos(organizerWallets, catalog !== null);
  // Once the phase is `default` the earlier XLM causes read in dollars (owner decision, 7 Dec 2026). Phase only [C8].
  const dollarsOnly = useCatalogDollarsOnly();
  // A USDC (v3) card reads exact USDC and never uses the quote, so it is drawn at once; a card in XLM (or in dollars
  // from XLM) still waits for the quote's first answer, so its figure never switches unit under the reader.
  const shown = useMemo(() => !catalog || quoteSettled ? catalog
    : { ...catalog, causes: catalog.causes.filter(row => isUsdcCauseRouteKey(row.source)) }, [catalog, quoteSettled]);
  const { locale } = useT();
  const causes = useMemo(() => shown ? catalogCauseViews(shown, prices, photos, dollarsOnly, locale) : [], [shown, prices, photos, dollarsOnly, locale]);
  const loading = !error && (catalog === null || !shown?.causes.length && catalog.causes.length > 0);
  // For you (owner decision 14 Dec 2026): a signed-in donor's own picks, first on the main list (never Saved or a
  // phone's category page), from their gifts and follows; the day seed is the catalog's clock in the viewer's time zone.
  const signals = useForYouSignals(!initialSavedOnly && (web || !categorySlugParam));
  const forYou = useMemo((): ForYouPick[] | null | undefined => {
    if (signals.status === "none") return undefined;
    if (signals.status === "loading" || !shown) return null;
    const follows = new Set(signals.followedWallets);
    const followed = shown.causes.filter(row => follows.has(row.cause.creatorWallet))
      .map(row => row.source === "v1" ? row.cause.id : causeRouteId(row.source, row.cause.id));
    const day = new Date(Number(shown.now) * 1000).toLocaleDateString("en-CA");
    return forYouPicks(causes, { donated: signals.donated, followed }, Number(shown.now), day);
  }, [signals, shown, causes]);

  // Saved in `default` reads the earlier causes by id, so it waits for the account's saved ids (read once, by the
  // screen's own saved list): `savedIds` holds them once known; a read started before then waits for them.
  const savedIds = useRef<{ ids: readonly string[] | null } | null>(null);
  const savedIdsWaiting = useRef<Array<(ids: readonly string[] | null) => void>>([]);
  // The ids the last read asked for by id (null: none asked yet). A later list with such an id outside them (a
  // retried or newly read saved list) reads again, so that cause gets its card.
  const askedById = useRef<Set<string> | null>(null);
  const waitSavedIds = useCallback(async () => {
    const ids = savedIds.current ? savedIds.current.ids
      : await new Promise<readonly string[] | null>(resolve => { savedIdsWaiting.current.push(resolve); });
    askedById.current = new Set(savedReadById(ids ?? []));
    return ids;
  }, []);
  const onSavedIds = useCallback((ids: readonly string[] | null) => {
    savedIds.current = { ids };
    for (const resolve of savedIdsWaiting.current.splice(0)) resolve(ids);
    const asked = askedById.current;
    if (asked && savedReadById(ids ?? []).some(id => !asked.has(id))) {
      askedById.current = null;
      setAttempt(value => value + 1);
    }
  }, []);

  const refresh = useCallback(async (signal: AbortSignal) => {
    let usdcMain: boolean | null = null;
    // A warm copy can be older than the list the page came with: the newer figures stay.
    const newer = (next: Catalog) => (current: Catalog | null) => initialSavedOnly || !current ? next : BigInt(next.now) < BigInt(current.now) ? current
      : next.partial && !current.partial ? { causes: shortOverWhole(current.causes, next.causes, row => `${row.source}-${row.cause.id}`), now: next.now } : next;
    const result = await readCausesCatalog(signal, {
      archive: initialSavedOnly,
      usdcPhase: dollarsOnly,
      savedIds: waitSavedIds,
      onUsdcMain: value => { usdcMain = value; if (!signal.aborted) setUsdcMainList(value); },
      onMain: main => {
        if (signal.aborted) return;
        setCatalog(newer(main));
        setError(null);
      },
    });
    if (signal.aborted) return;
    setCatalog(newer(result));
    setError(null);
    if (!initialSavedOnly && !result.partial) keptBrowse = { at: Date.now(), catalog: result, usdcMain };
    return result.now;
  }, [initialSavedOnly, dollarsOnly, waitSavedIds]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    const timer = window.setTimeout(() => {
      // A stale warm copy is drawn at once, then read once more past the warm copies; its totals roll (lib/catalog-fresh.ts).
      void refresh(signal).then(now => {
        if (!now || !catalogStale(now) || signal.aborted) return;
        readPastWarmCopies();
        void refresh(signal).catch(() => {}); // A failed re-read keeps the copy drawn.
      }).catch(cause => {
        // A list already drawn (kept, or come with the page) stays when its re-read fails, as after a gift.
        if (controller.signal.aborted || kept) return;
        setError(cause instanceof Error ? cause.message : "The Causes catalog is unavailable. Refresh and try again.");
      });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [attempt, refresh, kept]);
  // Under Home a failed read draws nothing, so no Retry either: the reader's next scroll asks again.
  useEffect(() => {
    const main = under && error ? document.getElementById("app-content") : null;
    if (!main) return;
    const again = () => { setError(null); setAttempt(value => value + 1); };
    main.addEventListener("scrollend", again, { once: true });
    return () => main.removeEventListener("scrollend", again);
  }, [under, error]);
  // Owner (13 Dec 2026): figures are live, as on the landing. A confirmed gift anywhere reads the list again past the warm
  // copies; the cards keep what they show until it answers (a failed read keeps them), and raised totals roll.
  const giftAt = useLiveGiftAt("causes-live");
  useEffect(() => {
    if (!giftAt) return;
    noteLiveGift(giftAt);
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void refresh(AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)])).catch(() => {}); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [giftAt, refresh]);

  const retry = () => { setCatalog(null); setError(null); setAttempt(value => value + 1); };
  const screen = <PrototypeCausesScreen live initialSavedOnly={initialSavedOnly} categorySlugParam={categorySlugParam} causes={causes}
    archiveLinks={usdcMainList === false} forYou={forYou} onSavedIds={initialSavedOnly ? onSavedIds : undefined} loading={loading} loadError={error} onRetry={retry} />;
  // The web version's Causes (components/web/WebCauses) on the main list and, with that view open, on a category's link;
  // Saved keeps the phone screen.
  return web && !initialSavedOnly
    ? <><WebCauses category={categorySlugParam} causes={causes} partial={catalog?.partial} loading={loading} error={error} onRetry={retry} archiveLinks={usdcMainList === false} forYou={forYou} giftAt={giftAt} under={under} />{under ? null : screen}</> : screen;
}
