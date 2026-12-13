/**
 * Owner decision 4 (10 Dec 2026): after this tab's own confirmed donation, its catalog reads (Causes and Home) ask past
 * the edge's and the server's warm copies for 15 minutes, with `&fresh=<first 8 hex of the transaction hash>`, so the
 * list shows the new total instead of a copy from before the gift. The catalog route accepts only that shape and never
 * keeps the answer it reads for it (lib/server/causePublicRoutes.ts).
 */
type SessionStore = Pick<Storage, "getItem" | "setItem">;

export const CATALOG_FRESH_KEY = "salapi.catalog-fresh.v1";
export const CATALOG_FRESH_MS = 15 * 60_000;
const TAG = /^[a-f0-9]{8}$/;

/** Success read the confirmed receipt for `transactionHash`. */
export function markCatalogFresh(storage: SessionStore, transactionHash: string, now: number) {
  if (!/^[a-f0-9]{64}$/.test(transactionHash)) return;
  try { storage.setItem(CATALOG_FRESH_KEY, JSON.stringify({ tag: transactionHash.slice(0, 8), at: now })); }
  catch { /* Storage blocked: the warm copy refreshes within a minute or two. */ }
}

/** This tab's mark while it is under 15 minutes old, else null (no mark, storage blocked, or the server). */
function readMark(storage: SessionStore | null | undefined, now: number): { tag: string; at: number } | null {
  try {
    const store = storage === undefined ? globalThis.sessionStorage : storage;
    const row: unknown = JSON.parse(store?.getItem(CATALOG_FRESH_KEY) ?? "null");
    if (!row || typeof row !== "object") return null;
    const { tag, at } = row as Record<string, unknown>;
    return typeof tag === "string" && TAG.test(tag) && typeof at === "number" && at <= now && now - at < CATALOG_FRESH_MS
      ? { tag, at } : null;
  } catch { return null; }
}

/** Owner (13 Dec 2026): figures are live, as on the landing. After a confirmed gift anywhere (lib/ui/useLiveGiftAt.ts)
 *  this tab's catalog reads ask past the warm copies too for a minute (the server copy's own fresh time), tagged with
 *  the gift's time in the same 8-hex shape, so the totals they bring are the new ones. */
// ponytail: every open Home and Causes tab reads the catalog uncached once per gift (fine at Testnet traffic); let the
// edge share a live tag's answer (one URL for every tab) if gifts and open tabs grow.
const LIVE_MS = 60_000;
let liveGift: { tag: string; at: number } | null = null;
export function noteLiveGift(atMs: string, now = Date.now()) {
  if (/^\d{1,13}$/.test(atMs)) liveGift = { tag: (Number(atMs) % 2 ** 32).toString(16).padStart(8, "0"), at: now };
}

/** `&fresh=<tag>` while this tab's mark (or a live gift's) stands, else "". */
export function catalogFreshQuery(storage?: SessionStore | null, now = Date.now()): string {
  const mark = readMark(storage, now) ?? (liveGift && liveGift.at <= now && now - liveGift.at < LIVE_MS ? liveGift : null);
  return mark ? `&fresh=${mark.tag}` : "";
}
