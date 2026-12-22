import { parseCauseRouteId } from "./cause-deployment.ts";

/** Saved causes: the account's private bookmarks on Cause v1/v2/v3/v4 campaigns.
 *  Ids are the catalog's: "12" for Cause v1 (the bare id keeps that meaning [C18]), "v2-12" for Cause v2 (XLM) and
 *  "v3-12" / "v4-12" for the USDC deployments. The database check accepts v3 since migration 20261204120000 and v4 once
 *  20261220120000 is applied. A Cause v5 id is refused until its lists ship: before migration 20261222100000 the database
 *  would refuse the whole import it came in. */
export const MAX_SAVED_CAUSES = 500;
/** One import carries at most this many ids from the old browser-only list. */
export const MAX_SAVED_CAUSE_IMPORT = 100;
/** The browser-only list Salapi kept before Saved belonged to the account. The causes screen imports it once
 *  into the signed-in account and then clears it. Cause pages that still write it are imported on the next visit. */
export const LEGACY_SAVED_CAUSES_KEY = "salapi.cause-v1.saved.v1";

export function savedCauseId(value: unknown): string | null {
  // parseCauseRouteId keeps ids within u64. Cause v1 is saved by its bare id, never as "v1-N".
  const parsed = parseCauseRouteId(value);
  return parsed && ("bare" in parsed || parsed.key !== "v1" && parsed.key !== "v5") ? value as string : null;
}

/** Unique, valid ids in their given order (newest first), at most `limit`. Anything else is dropped. */
export function savedCauseIds(value: unknown, limit = MAX_SAVED_CAUSES): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    const id = savedCauseId(item);
    if (id && !ids.includes(id)) ids.push(id);
    if (ids.length >= limit) break;
  }
  return ids;
}

type ReadStorage = Pick<Storage, "getItem">;
/** The old browser-only list, read defensively. Never throws. */
export function readLegacySavedCauses(storage: ReadStorage | null): string[] {
  try {
    const raw = storage?.getItem(LEGACY_SAVED_CAUSES_KEY);
    return raw ? savedCauseIds(JSON.parse(raw), MAX_SAVED_CAUSE_IMPORT) : [];
  } catch { return []; }
}

/** At most this many earlier causes of one deployment are read by id for Saved (one batched read each). */
export const MAX_EARLIER_SAVED_PER_DEPLOYMENT = 20;
export type EarlierSavedCauseIds = { v1: string[]; v2: string[] };

/**
 * The saved causes that are earlier causes (owner request, 7 Dec 2026): Cause v1 (a bare id) and Cause v2 (`v2-N`), by
 * campaign id, newest saved first, at most 20 of each. Once the USDC catalog is the main list, Saved reads just these by
 * id instead of the whole Cause v1 and v2 catalogs, so a saved earlier cause keeps its full card and its page (history,
 * refunds and receipts stay reachable). A USDC (`v3-N`) id and anything malformed are not earlier causes.
 */
export function earlierSavedCauseIds(value: unknown): EarlierSavedCauseIds {
  const ids: EarlierSavedCauseIds = { v1: [], v2: [] };
  for (const id of savedCauseIds(value)) {
    const parsed = parseCauseRouteId(id);
    const list = !parsed ? null : "bare" in parsed ? ids.v1 : parsed.key === "v2" ? ids.v2 : null;
    const campaignId = parsed && ("bare" in parsed ? parsed.bare : parsed.id).toString();
    if (list && campaignId && campaignId !== "0" && !list.includes(campaignId) && list.length < MAX_EARLIER_SAVED_PER_DEPLOYMENT)
      list.push(campaignId);
  }
  return ids;
}

/** The `ids` query of `/api/public/earlier-causes`: `12,v2-5` (a bare id is Cause v1, as Saved stores it). */
export function earlierCauseIdsQuery({ v1, v2 }: EarlierSavedCauseIds): string {
  return [...v1, ...v2.map(id => `v2-${id}`)].join(",");
}

/** Parse that query strictly: only Cause v1 and v2 ids, no repeats, 1 to 20 of each; anything else is null. */
export function parseEarlierCauseIdsQuery(value: unknown): EarlierSavedCauseIds | null {
  if (typeof value !== "string" || !value || value.length > 1_000) return null;
  const parts = value.split(",");
  const ids: EarlierSavedCauseIds = { v1: [], v2: [] };
  for (const part of parts) {
    const parsed = parseCauseRouteId(part);
    if (!parsed || "bare" in parsed && part !== parsed.bare.toString() || !("bare" in parsed) && (parsed.key !== "v2" || part !== `v2-${parsed.id}`))
      return null;
    const list = "bare" in parsed ? ids.v1 : ids.v2;
    const campaignId = ("bare" in parsed ? parsed.bare : parsed.id).toString();
    if (campaignId === "0" || list.includes(campaignId) || list.length >= MAX_EARLIER_SAVED_PER_DEPLOYMENT) return null;
    list.push(campaignId);
  }
  return ids;
}
