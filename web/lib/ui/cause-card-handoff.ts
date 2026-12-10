/**
 * Owner decision 5 (10 Dec 2026): Donate's loading frame draws the cause's card at once from what the cause page just
 * showed (title, cover photo, organizer), in this tab's memory only, while the donate route reads the cause on the
 * server. Never a progress figure: those can change, so the frame keeps shimmering in their place.
 */
export type CauseCardFacts = { title: string; cover: string | null; organizer: string };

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
