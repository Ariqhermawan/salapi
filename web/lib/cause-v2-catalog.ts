import type { CauseV1CatalogCause } from "./cause-v1-catalog";

export const CAUSE_V2_CATALOG_PAGE_SIZE = 20;

export type CauseV2CatalogCause = Omit<CauseV1CatalogCause, "goalUsdCents"> & { goalUsdCents: number | null };

export type CauseV2CatalogResult = {
  ok: true;
  page: {
    contractId: string;
    now: string;
    nextOffset: string | null;
    causes: CauseV2CatalogCause[];
  };
  /** A cause on this page could not be read on Stellar, so the list is short: never kept, cached or added up. */
  partial?: true;
} | { ok: false; error: string };

/** A whole list whose new read came back short (`partial`): every cause that was read is new, the one it misses stays as
 *  drawn. So a donor's gift shows while another cause cannot be read. */
export function shortOverWhole<T>(drawn: readonly T[], short: readonly T[], keyOf: (row: T) => string): T[] {
  const read = new Map(short.map(row => [keyOf(row), row]));
  return drawn.map(row => read.get(keyOf(row)) ?? row);
}

/**
 * [C8] What every public catalog page (`/api/public/cause-campaign-v1|v2|v3/catalog`) says about its namespace, from the
 * rollout phase only: `listed` false means the namespace is not shown anywhere (its page is empty), and `role` puts it
 * in the main list (`current`, the only one Home shows) or under the earlier causes (`archive`).
 */
export type CauseCatalogListing = { role: "current" | "archive"; listed: boolean };

/** One USDC namespace's list as `/causes` draws it in its HTML (lib/server/causePublicRoutes.ts, firstCausesList). */
export type UsdcCatalogSet = { source: "v3" | "v4" | "v5"; listing: CauseCatalogListing; causes: CauseV2CatalogCause[]; now: string };

/**
 * A Cause v1 or v2 page without the fields (a server from before them, or a fixture) is a listed main-list page, as it
 * always was. A USDC (v3, v4, v5) catalog is listed only when its page says so, so nothing but an explicit `listed: true`
 * from the server ever shows it.
 */
export function causeCatalogListing(body: unknown, key: "v1" | "v2" | "v3" | "v4" | "v5"): CauseCatalogListing {
  const value = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const usdc = key === "v3" || key === "v4" || key === "v5";
  return { role: value.role === "archive" ? "archive" : "current", listed: usdc ? value.listed === true : value.listed !== false };
}

/**
 * Whether the Causes browse reader stops after this page. The cursor's end always stops it. An archive namespace
 * (Cause v1 or v2 once the USDC catalog is the main list) takes no new causes, and its pages run newest first, so a page
 * with nothing to show (every cause on it unlisted, or closed with nothing raised) ends that list too: on Production the
 * pages after it held only more hidden causes, each one a wasted cold read. The main list always follows its cursor.
 */
export function catalogBrowseDone(page: { causes: readonly unknown[] }, nextCursor: string | null,
  listing: CauseCatalogListing): boolean {
  return nextCursor === null || listing.role === "archive" && page.causes.length === 0;
}
