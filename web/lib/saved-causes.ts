/** Saved causes: the account's private bookmarks on Cause v1/v2 campaigns.
 *  Ids are the catalog's: "12" for Cause v1, "v2-12" for Cause v2. */
export const MAX_SAVED_CAUSES = 500;
/** One import carries at most this many ids from the old browser-only list. */
export const MAX_SAVED_CAUSE_IMPORT = 100;
/** The browser-only list Salapi kept before Saved belonged to the account. The causes screen imports it once
 *  into the signed-in account and then clears it. Cause pages that still write it are imported on the next visit. */
export const LEGACY_SAVED_CAUSES_KEY = "salapi.cause-v1.saved.v1";
const MAX_U64 = 18_446_744_073_709_551_615n;

export function savedCauseId(value: unknown): string | null {
  if (typeof value !== "string" || !/^(?:v2-)?[1-9]\d{0,19}$/.test(value)) return null;
  try { return BigInt(value.replace(/^v2-/, "")) <= MAX_U64 ? value : null; } catch { return null; }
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
