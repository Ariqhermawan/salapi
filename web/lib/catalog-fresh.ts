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
  if (!/^\d{1,13}$/.test(atMs)) return;
  liveGift = { tag: (Number(atMs) % 2 ** 32).toString(16).padStart(8, "0"), at: now };
  freshPages.clear(); // This tab's own mark keeps its tag for 15 minutes: the pages kept under it are from before this gift.
}

/** Orchestrator's signed-in check of #489 (16 Dec 2026): on a quiet site the first visitor got a copy minutes old, since
 *  each warm layer answers with its stale copy first and refreshes after (lib/server/publicCatalogSnapshot.ts). A page
 *  read (`page.now`, ledger seconds) older than both warm windows (60 s + 60 s) came from that stale path. */
// ponytail: 120 s keeps every warm answer (measured up to ~100 s old) fast; lower it only if the owner trades speed for it.
const STALE_SECONDS = 120;
export function catalogStale(pageNow: string, now = Date.now()): boolean {
  const read = Number(pageNow);
  return Number.isSafeInteger(read) && read > 0 && now / 1000 - read > STALE_SECONDS;
}

/** A screen whose first read was stale reads once more past the warm copies, as after a gift. */
export function readPastWarmCopies(now = Date.now()) { noteLiveGift(String(now), now); }

/** `&fresh=<tag>` while this tab's mark (or a live gift's) stands, else "". */
export function catalogFreshQuery(storage?: SessionStore | null, now = Date.now()): string {
  const mark = readMark(storage, now) ?? (liveGift && liveGift.at <= now && now - liveGift.at < LIVE_MS ? liveGift : null);
  return mark ? `&fresh=${mark.tag}` : "";
}

/** The pages read past the warm copies in the last minute, by address. Home and Causes ask the very same ones, so the
 *  screen opened second draws what the first one read, or is still reading, instead of asking Stellar again (25 Dec 2026:
 *  a quiet site's first Donate tap showed placeholders for 1.6 s, though Home had just read those lists). */
const freshPages = new Map<string, { at: number; body: Promise<unknown> }>();

/** One page of a public catalog (`address`, without the fresh tag), or null when the server answers with a failure. */
export async function catalogPageBody(address: string, signal: AbortSignal): Promise<unknown> {
  const fresh = catalogFreshQuery();
  const ask = async (by: AbortSignal): Promise<unknown> => {
    const response = await fetch(address + fresh, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal: by, headers: { Accept: "application/json" },
    });
    return response.ok ? response.json() : null;
  };
  if (!fresh) return ask(signal);
  signal.throwIfAborted();
  const kept = freshPages.get(address + fresh);
  const page = kept && Date.now() - kept.at < LIVE_MS ? kept : { at: Date.now(), body: ask(AbortSignal.timeout(20_000)) };
  if (page !== kept) {
    freshPages.set(address + fresh, page);
    // Only a whole answer is kept: a failure or a short list is asked again.
    const drop = () => { if (freshPages.get(address + fresh) === page) freshPages.delete(address + fresh); };
    page.body.then(body => { if (!body || (body as { ok?: unknown }).ok !== true || (body as { partial?: unknown }).partial) drop(); }, drop);
  }
  // The screen that leaves stops waiting; the read goes on for the one that opens.
  return Promise.race([page.body, new Promise<never>((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason), { once: true }); })]);
}
