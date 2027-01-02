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

/** Where the strip stood: the donation at the window's left edge, how many px into it, and when (ms). Kept for the page's
 *  life (module scope), so leaving Home and coming back finds the strip where it would be had it kept sliding. */
export type LiveTickerClock = { key: string; into: number; at: number };
let clock: LiveTickerClock | null = null;

/**
 * Px from the start of one pass where the strip stands now: the clock's donation, moved on at the strip's speed by the
 * time since, round the pass. A clock whose donation left the strip (or none: the first visit) starts at the newest.
 * Returns the place and the clock re-anchored on the donation now at the edge, so new donations arriving while it slides
 * never move the one being read; they join the loop at its start.
 * ponytail: a desktop hover pause is not counted, so a strip paused by hand jumps on its next re-measure.
 */
export function liveTickerPosition(items: readonly { key: string; left: number }[], pass: number, pxPerSecond: number,
  from: LiveTickerClock | null, now: number): { position: number; clock: LiveTickerClock } {
  const anchor = from ? items.find(item => item.key === from.key) : undefined;
  const raw = anchor && from && pass > 0 ? anchor.left + from.into + Math.max(0, now - from.at) / 1000 * pxPerSecond : 0;
  const position = pass > 0 ? ((raw % pass) + pass) % pass : 0;
  const at = items.reduce<typeof items[number] | undefined>((found, item) => item.left <= position ? item : found, undefined) ?? items[0];
  return { position, clock: { key: at?.key ?? "", into: at ? position - at.left : 0, at: now } };
}

/** The donations the strip shows as Home is drawn again, or within `ahead` px of sliding. `rooms`: the px each took when last
 *  measured, side by side. Null when one of them was never measured, or nothing was: then all of them are drawn. */
export function liveTickerInSight(keys: readonly string[], rooms: ReadonlyMap<string, number>, seconds: number | null, ahead: number,
  now = performance.now(), from = clock): Set<string> | null {
  if (!seconds || !from || !keys.every(key => rooms.has(key))) return null;
  let pass = 0;
  const items = keys.map(key => { const left = pass; pass += rooms.get(key) ?? 0; return { key, left, end: pass }; });
  const { position } = liveTickerPosition(items, pass, pass / seconds, from, now);
  return new Set(items.filter(({ left, end }) => end > position && left < position + ahead).map(({ key }) => key));
}

/** Places a measured strip: moves its slide to where the kept clock says it is now, and keeps the new clock. `seconds`
 *  is the measured loop time; the first pass's donations carry `data-live-key`, in order. With motion reduced there is
 *  no slide, so nothing moves. Returns how many px of the first pass are still to come from the window's left edge. */
export function placeLiveTicker(track: HTMLElement, seconds: number, now = performance.now()): number | null {
  const slide = typeof track.getAnimations === "function" ? track.getAnimations()[0] : undefined;
  const pass = track.scrollWidth / 2;
  if (!slide || !(pass > 0) || !(seconds > 0)) return null;
  const items = [...track.querySelectorAll<HTMLElement>("[data-live-key]")];
  const origin = items[0]?.offsetLeft ?? 0;
  const placed = liveTickerPosition(items.map(item => ({ key: item.dataset.liveKey ?? "", left: item.offsetLeft - origin })),
    pass, pass / seconds, clock, now);
  clock = placed.clock;
  slide.currentTime = placed.position / (pass / seconds) * 1000;
  return pass - placed.position;
}
