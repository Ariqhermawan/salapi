/**
 * Trending (lead decision, Dec 2026). A cause is Trending when its contract state is Funding and at least
 * `TRENDING_MIN_DONORS` distinct donors gave in the last 7 days, never counting the cause's own creator wallet.
 * Trending causes are ranked by
 *
 *   score = 2 × distinct donors in the last 72 h
 *         + distinct donors from 72 h to 7 days ago
 *         + (net raised in the last 7 days ÷ goal) × 10      (on-chain units, never a market quote)
 *
 * then by total donors, then newest. A donor who gave in both windows counts once, in the recent one. When no cause
 * qualifies, or the donation history could not be read, there is no Trending at all (never a wrong one).
 */
export const TRENDING_WINDOW_SECONDS = 7 * 24 * 60 * 60;
export const TRENDING_RECENT_SECONDS = 72 * 60 * 60;
export const TRENDING_MIN_DONORS = 3;

/** Per-campaign donor activity in the 7-day window: each donor's latest gift time and their net total in it. */
export type TrendDonations = ReadonlyMap<string, { latest: number; net: bigint }>;

/** What the catalog sends for a cause's Trending: distinct donors in 7 days and in 72 h, and the net units in 7 days,
 *  all with the creator's own gifts left out. */
export type CauseTrendStats = { donors7d: number; donors72h: number; net7d: string };

export function causeTrendStats(donations: TrendDonations | undefined, creator: string, asOf: number): CauseTrendStats {
  let donors7d = 0;
  let donors72h = 0;
  let net = 0n;
  for (const [donor, gift] of donations ?? []) {
    if (donor === creator) continue;
    donors7d += 1;
    if (gift.latest > asOf - TRENDING_RECENT_SECONDS) donors72h += 1;
    net += gift.net;
  }
  return { donors7d, donors72h, net7d: net.toString() };
}

export type TrendFields = {
  goal: string;
  /** Distinct donors in the last 7 days, creator excluded; null when the history was not read. */
  recentDonorCount: number | null;
  /** Distinct donors in the last 72 h, creator excluded. Absent: none known to be recent. */
  recentDonors72h?: number | null;
  /** Net units raised in the last 7 days, creator excluded. */
  recentNetTotal?: string | null;
};

export function trendingEligible(cause: TrendFields): boolean {
  return (cause.recentDonorCount ?? 0) >= TRENDING_MIN_DONORS;
}

export function trendingScore(cause: TrendFields): number {
  const week = cause.recentDonorCount ?? 0;
  const recent = Math.min(week, Math.max(0, cause.recentDonors72h ?? 0));
  const goal = BigInt(cause.goal);
  const net = cause.recentNetTotal && /^\d{1,39}$/.test(cause.recentNetTotal) ? BigInt(cause.recentNetTotal) : 0n;
  const share = goal > 0n ? Number(net * 1_000_000n / goal) / 1_000_000 : 0;
  return 2 * recent + (week - recent) + share * 10;
}

/**
 * A cause's progress as a percent of its goal, from on-chain units (net raised ÷ goal), never from re-pricing either
 * side at today's quote: the bar and the % agree with the chain. Two decimals, toward zero, capped at 100 (a cause can
 * be over-funded on chain; the bar never reads more than full). 0 for no goal or a malformed figure.
 */
export function causeUnitsPercent(netTotal: string, goal: string): number {
  if (!/^\d{1,39}$/.test(netTotal) || !/^\d{1,39}$/.test(goal) || BigInt(goal) === 0n) return 0;
  return Math.min(100, Number(BigInt(netTotal) * 10_000n / BigInt(goal)) / 100);
}
