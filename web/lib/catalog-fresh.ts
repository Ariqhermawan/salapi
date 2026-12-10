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

/** `&fresh=<tag>` while this tab's mark stands, else "". */
export function catalogFreshQuery(storage?: SessionStore | null, now = Date.now()): string {
  const mark = readMark(storage, now);
  return mark ? `&fresh=${mark.tag}` : "";
}

/** When this tab's own gift was confirmed, while its mark stands: a public copy read before it is not drawn. */
export function catalogFreshSince(storage?: SessionStore | null, now = Date.now()): number | null {
  return readMark(storage, now)?.at ?? null;
}
