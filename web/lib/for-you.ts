import { trendingScore, type TrendFields } from "./cause-trending.ts";

/**
 * "For you" on Causes (owner decision 14 Dec 2026; docs/product/research-for-you-2026-12-14.md): a row of open causes
 * ordered for one viewer, from their own confirmed gifts and the organizers they follow, with room left for causes they
 * did not pick. Rules borrowed from the big feeds, sized for a catalog of tens:
 * - Personal share grows with the viewer's gifts (none: no row, the general order; 1-2: about 40%; 3+: about 70%).
 * - Every fourth card is a cause few have helped yet (fewest donors, newest), shuffled once a day per viewer.
 * - A category already shown counts less each time (X's author discount: 1, 0.625, 0.44 … floor 0.25), and two
 *   neighbours never share a category when another card can swap in (TikTok's no-repeat rule).
 * - A cause the viewer gave to is never offered as "for you" again; it stays in the category rows.
 * Every card says why it is there. Computed on the viewer's device from their own data; nothing is stored.
 */

export type ForYouSignals = {
  /** The viewer's confirmed gifts: cause route id and confirmation time (seconds). */
  donated: readonly { id: string; at: number }[];
  /** Ids of the causes whose organizer the viewer follows. */
  followed: readonly string[];
};
export type ForYouCause = {
  id: string; title: string; category: string; place?: string; donors: number; status: string;
  pick?: TrendFields & { createdAt: string };
};
export type ForYouReason = { kind: "gave"; title: string } | { kind: "follow" } | { kind: "fresh" } | { kind: "popular" };
export type ForYouPick = { id: string; reason: ForYouReason };

export const FOR_YOU_SIZE = 8;
const DAY = 86_400;
const HALF_LIFE_DAYS = 30;
const FOLLOW_WEIGHT = 0.8;
const COUNTRY_WEIGHT = 0.1;
const FRESH_POOL = 4;

const country = (place?: string) => place?.split(",").pop()?.trim().toLowerCase() || null;
const created = (cause: ForYouCause) => Number(cause.pick?.createdAt ?? 0);
const trend = (cause: ForYouCause) => cause.pick ? trendingScore(cause.pick) : 0;
/** X's author diversity discount, applied per category already in the row. */
const repeatDiscount = (shown: number) => 0.75 * 0.5 ** shown + 0.25;

/** FNV-1a then mulberry32: the same viewer sees the same order all day, a new one the next. */
function seeded(text: string) {
  let seed = 2166136261;
  for (const char of text) seed = Math.imul(seed ^ char.codePointAt(0)!, 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Up to eight picks for the viewer, best first; empty when they have given to no cause in this catalog. `day` is the
 *  viewer's calendar day (YYYY-MM-DD), which seeds the fresh cards' order. */
export function forYouPicks(causes: readonly ForYouCause[], signals: ForYouSignals, now: number, day: string): ForYouPick[] {
  const byId = new Map(causes.map(cause => [cause.id, cause]));
  // ponytail: a gift to a cause the catalog no longer lists adds nothing; it has no category here to learn from.
  const gifts = signals.donated.filter(gift => byId.has(gift.id));
  if (!gifts.length) return [];
  const given = new Set(gifts.map(gift => gift.id));
  const followed = new Set(signals.followed);
  const weight = new Map<string, number>();
  const latest = new Map<string, { at: number; title: string }>();
  const lands = new Set<string>();
  for (const gift of gifts) {
    const cause = byId.get(gift.id)!;
    weight.set(cause.category, (weight.get(cause.category) ?? 0) + 0.5 ** (Math.max(0, now - gift.at) / DAY / HALF_LIFE_DAYS));
    if ((latest.get(cause.category)?.at ?? -Infinity) < gift.at) latest.set(cause.category, { at: gift.at, title: cause.title });
    const land = country(cause.place);
    if (land) lands.add(land);
  }

  // A cause the viewer gave to is never offered here, popular or not; it stays in its category row.
  const open = causes.filter(cause => cause.status === "Funding" && !given.has(cause.id));
  const affinity = (cause: ForYouCause) => (weight.get(cause.category) ?? 0) + (followed.has(cause.id) ? FOLLOW_WEIGHT : 0);
  const personal = open.filter(cause => affinity(cause) > 0)
    .map(cause => ({ cause, score: affinity(cause) + (lands.has(country(cause.place) ?? "") ? COUNTRY_WEIGHT : 0) }));
  const popular = [...open].sort((a, b) => trend(b) - trend(a) || b.donors - a.donors || created(b) - created(a));
  // The fewest-helped few are shuffled once a day per viewer; the rest follow, so a fresh slot is never left empty.
  const fewest = [...open].sort((a, b) => a.donors - b.donors || created(b) - created(a));
  const fresh = [...shuffled(fewest.slice(0, FRESH_POOL), seeded(`${day}|${[...given].sort()}`)), ...fewest.slice(FRESH_POOL)];

  const share = gifts.length >= 3 ? 0.7 : 0.4;
  const used = new Set<string>();
  const shown = new Map<string, number>();
  // A personal reason wins wherever it is true (a followed organizer first); a fresh slot keeps its own label.
  const personalReason = (cause: ForYouCause): ForYouReason | null => followed.has(cause.id) ? { kind: "follow" }
    : weight.has(cause.category) ? { kind: "gave", title: latest.get(cause.category)!.title } : null;
  const take = (kind: "personal" | "popular" | "fresh"): ForYouPick | null => {
    if (kind === "personal") {
      let best: { cause: ForYouCause; score: number } | null = null;
      for (const entry of personal) {
        if (used.has(entry.cause.id)) continue;
        const score = entry.score * repeatDiscount(shown.get(entry.cause.category) ?? 0);
        if (!best || score > best.score) best = { cause: entry.cause, score };
      }
      return best ? { id: best.cause.id, reason: personalReason(best.cause)! } : null;
    }
    const cause = (kind === "popular" ? popular : fresh).find(candidate => !used.has(candidate.id));
    if (!cause) return null;
    return { id: cause.id, reason: kind === "popular" ? personalReason(cause) ?? { kind } : { kind } };
  };

  const picks: ForYouPick[] = [];
  let mixed = 0;
  for (let slot = 0; slot < Math.min(FOR_YOU_SIZE, open.length); slot++) {
    let kind: "personal" | "popular" | "fresh" = "fresh";
    if (slot % 4 !== 3) {
      kind = Math.ceil((mixed + 1) * share) > Math.ceil(mixed * share) ? "personal" : "popular";
      mixed += 1;
    }
    const pick = take(kind) ?? take("popular") ?? take("personal") ?? take("fresh");
    if (!pick) break;
    used.add(pick.id);
    const category = byId.get(pick.id)!.category;
    shown.set(category, (shown.get(category) ?? 0) + 1);
    picks.push(pick);
  }

  // No two neighbours from one category where a later card can swap in.
  const category = (pick: ForYouPick) => byId.get(pick.id)!.category;
  for (let i = 1; i < picks.length; i++) {
    if (category(picks[i]) !== category(picks[i - 1])) continue;
    const j = picks.findIndex((pick, index) => index > i && category(pick) !== category(picks[i - 1]));
    if (j > i) [picks[i], picks[j]] = [picks[j], picks[i]];
  }
  return picks;
}
