/**
 * Owner decision 5 (10 Dec 2026): Donate's loading frame draws the cause's card at once from what the cause page just
 * showed (title, cover photo, organizer), in this tab's memory only, while the donate route reads the cause on the
 * server. Never a progress figure: those can change, so the frame keeps shimmering in their place.
 */
export type CauseCardFacts = { title: string; cover: string | null; organizer: string;
  /** The file a tapped card had its cover from (`currentSrc`), so already on this device. */
  shown?: string;
  /** How many photos (and the video) stand under the cover. */
  thumbs?: number };

const cards = new Map<string, CauseCardFacts>();
// ponytail: a tab opens few causes; past 20 the oldest goes.
const MAX_CARDS = 20;

/** The cause page at `/cause/<routeId>` (its Donate opens `/donate/<routeId>`). */
export function keepCauseCard(routeId: string, card: CauseCardFacts) {
  cards.delete(routeId);
  cards.set(routeId, card);
  if (cards.size > MAX_CARDS) cards.delete(cards.keys().next().value!);
}

export function keptCauseCard(routeId: string): CauseCardFacts | null {
  return cards.get(routeId) ?? null;
}

/** The tapped card's photo behind the cause page's cover: the two are drawn at different widths, so the cover is a new
 *  download, and without this the photo just tapped gives way to an empty box (0.8 s on slow 4G, 25 Dec 2026).
 *  `--cover-at` is where the page crops its cover (CauseSource.module.css), so the photo does not jump when that one is in. */
export function shownCover(routeId: string): { background: string } | undefined {
  const shown = cards.get(routeId)?.shown;
  return shown ? { background: `var(--cover-at, center) / cover url(${JSON.stringify(shown)})` } : undefined;
}
