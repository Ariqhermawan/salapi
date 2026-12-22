import { useCallback, useEffect, useRef } from "react";

/** A Review's saved transaction, on this device's clock from when it was asked for: CONFIRMATION_INTENT_TTL_SECONDS
 *  (lib/confirmation-intent.ts, a server file). The server starts counting later, so a Review never outlives its own. */
export const REVIEW_TTL_MS = 120_000;
/** Prepared again this long before its end, and no longer sent this long before it: the first is over by the second. */
const REFRESH_LEAD_MS = 30_000, SEND_LEAD_MS = 15_000;
/** Refreshes in a row while nobody touches the screen, so a tab left open stops asking. */
const MAX_REFRESHES = 10;

/** Too near its end to be sent: it is prepared again first, and the person confirms the new one. */
export const reviewStale = (askedAt: number): boolean => Date.now() >= askedAt + REVIEW_TTL_MS - SEND_LEAD_MS;

/**
 * Prepares an open Review again shortly before it runs out, so reading it for longer than 2 minutes never ends in "This
 * confirmation expired". `askedAt` is null while no Review waits on the person. `refresh` prepares the very same
 * transfer and swaps it in with a new `askedAt`; one that fails changes nothing and is not tried again until the tab
 * comes back. A hidden tab waits: it is refreshed when it shows again. Returns the same refresh for a tap on a stale
 * Review: one already running is joined, so two never race.
 */
export function useReviewRefresh<T>(askedAt: number | null, refresh: () => Promise<T>): () => Promise<T> {
  const latest = useRef(refresh);
  const running = useRef<Promise<T> | null>(null);
  const used = useRef(0);
  useEffect(() => { latest.current = refresh; });
  const renew = useCallback(() => running.current ??= latest.current().finally(() => { running.current = null; }), []);
  useEffect(() => {
    if (askedAt === null) { used.current = 0; return; }
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden" || used.current >= MAX_REFRESHES) return;
      timer = window.setTimeout(() => { used.current++; void renew(); }, Math.max(0, askedAt + REVIEW_TTL_MS - REFRESH_LEAD_MS - Date.now()));
    };
    const onVisibility = () => { used.current = 0; arm(); };
    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [askedAt, renew]);
  return renew;
}
