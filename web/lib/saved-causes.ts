import { parseCauseRouteId } from "./cause-deployment.ts";

/** Saved causes: the account's private bookmarks on Cause v1/v2/v3 campaigns.
 *  Ids are the catalog's: "12" for Cause v1 (the bare id keeps that meaning [C18]), "v2-12" for Cause v2 (XLM) and
 *  "v3-12" for the USDC deployment. The database check accepts v3 once migration 20261204120000 is applied. */
export const MAX_SAVED_CAUSES = 500;
/** One import carries at most this many ids from the old browser-only list. */
export const MAX_SAVED_CAUSE_IMPORT = 100;
/** The browser-only list Salapi kept before Saved belonged to the account. The causes screen imports it once
 *  into the signed-in account and then clears it. Cause pages that still write it are imported on the next visit. */
export const LEGACY_SAVED_CAUSES_KEY = "salapi.cause-v1.saved.v1";

export function savedCauseId(value: unknown): string | null {
  // parseCauseRouteId keeps ids within u64. Cause v1 is saved by its bare id, never as "v1-N".
  const parsed = parseCauseRouteId(value);
  return parsed && ("bare" in parsed || parsed.key !== "v1") ? value as string : null;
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
