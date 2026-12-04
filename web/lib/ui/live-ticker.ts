/**
 * How fast Home's LIVE strip slides (components/HomeDonationTicker.tsx). It moves at one reading speed whatever it
 * holds: the loop's time comes from the measured width of one pass of the donations, not from how many there are.
 * It was four seconds a donation, twelve at least (the prototype's `LiveTicker`), so two long donations raced past in
 * twelve seconds (owner, 4 Dec 2026: "feels like a drag race").
 */

/** CSS pixels a second: a comfortable reading speed for one line of words and pictures. */
export const LIVE_TICKER_PX_PER_SECOND = 32;
/** A short strip still takes this long to come round, so one or two short donations never flick past. */
export const LIVE_TICKER_MIN_SECONDS = 12;

/** Seconds for one loop, in tenths: the track slides by one pass of the donations (half the doubled track) at the
 *  reading speed, and never in less than the minimum. Null while there is no width to go by (not laid out yet). */
export function liveTickerSeconds(passWidth: number): number | null {
  if (!Number.isFinite(passWidth) || passWidth <= 0) return null;
  return Math.max(LIVE_TICKER_MIN_SECONDS, Math.round(passWidth / LIVE_TICKER_PX_PER_SECOND * 10) / 10);
}

type Track = Pick<HTMLElement, "scrollWidth">;
type Observer = { observe(target: Track): void; disconnect(): void };
type ObserverClass = new (callback: () => void) => Observer;

/**
 * Measures the doubled track now and again whenever its size changes (other donations, their words in another
 * language, a font that loads late, a short phone's smaller type) and reports the loop's seconds. Returns the cleanup.
 * The observer is passed in so the isolated tests can drive it; without one the first measure stands.
 */
export function watchLiveTicker(track: Track, report: (seconds: number | null) => void,
  ResizeObserverClass: ObserverClass | undefined = globalThis.ResizeObserver as ObserverClass | undefined): () => void {
  const measure = () => report(liveTickerSeconds(track.scrollWidth / 2));
  measure();
  if (typeof ResizeObserverClass !== "function") return () => {};
  const observer = new ResizeObserverClass(measure);
  observer.observe(track);
  return () => observer.disconnect();
}
