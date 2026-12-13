/**
 * Trending (lead decision, Dec 2026; owner revision 13 Dec 2026). A cause is Trending when its contract state is
 * Funding and at least `TRENDING_MIN_DONORS` eligible donors gave in the last 7 days. An eligible donor is never the
 * cause's own creator wallet, gave at least `TRENDING_MIN_DONOR_GROSS` there in the window, and only gifts made once
 * their account was `TRENDING_MIN_ACCOUNT_AGE_SECONDS` old count (the reader applies that; on 13 Dec 2026, 76 of
 * 109 weekly gifts came from accounts under a day old, and every one of them gets 100 free Testnet USDC). Trending
 * causes are ranked by
 *
 *   score = 2 × Σ over eligible donors of 2^(−hours since their latest gift ÷ 48)     (a donor halves every 48 h)
 *         + 10 × net raised in the last 7 days ÷ (goal + `TRENDING_GOAL_PRIOR`)       (on-chain units)
 *
 * then by total donors, then newest. The prior keeps one gift from making a small goal look hot. When no cause
 * qualifies, or the donations could not be read, there is no Trending at all (never a wrong one).
 */
export const TRENDING_WINDOW_SECONDS = 7 * 24 * 60 * 60;
export const TRENDING_RECENT_SECONDS = 72 * 60 * 60;
export const TRENDING_MIN_DONORS = 3;
export const TRENDING_HALF_LIFE_SECONDS = 48 * 60 * 60;
// ponytail: one unit of the cause's asset (7 decimals): 1 USDC on v3; XLM causes (archived) get the same unit count.
export const TRENDING_MIN_DONOR_GROSS = 10_000_000n;
export const TRENDING_MIN_ACCOUNT_AGE_SECONDS = 24 * 60 * 60;
export const TRENDING_GOAL_PRIOR = 1_000_000_000n;

/** Per-campaign donor activity in the 7-day window: each donor's latest gift time, their net total in it, and the
 *  gross they gave (absent where only the net is known; the net stands in). */
export type TrendDonations = ReadonlyMap<string, { latest: number; net: bigint; gross?: bigint }>;

/** What the catalog sends for a cause's Trending, eligible donors only: their count in 7 days and in 72 h, their net
 *  units in 7 days, and their heat (each donor 2^(−hours since their latest gift ÷ 48), four decimals). */
export type CauseTrendStats = { donors7d: number; donors72h: number; net7d: string; heat: number };

export function causeTrendStats(donations: TrendDonations | undefined, creator: string, asOf: number): CauseTrendStats {
  let donors7d = 0;
  let donors72h = 0;
  let net = 0n;
  let heat = 0;
  for (const [donor, gift] of donations ?? []) {
    if (donor === creator || (gift.gross ?? gift.net) < TRENDING_MIN_DONOR_GROSS) continue;
    donors7d += 1;
    if (gift.latest > asOf - TRENDING_RECENT_SECONDS) donors72h += 1;
    net += gift.net;
    heat += 2 ** (-Math.max(0, asOf - gift.latest) / TRENDING_HALF_LIFE_SECONDS);
  }
  return { donors7d, donors72h, net7d: net.toString(), heat: Math.round(heat * 10_000) / 10_000 };
}

/** One confirmed donation the app stored (cause_campaign_v2_operations), as Trending reads it. */
export type StoredTrendGift = { ownerId: string; wallet: string; campaignId: string; gross: string | null; net: string | null;
  confirmedAt: string };

/** Trending's 7-day window per campaign from stored donations. A gift counts only when its donor's account
 *  (`accountBirth`, seconds, by owner id) was `TRENDING_MIN_ACCOUNT_AGE_SECONDS` old when it was made; a donor with no
 *  known account, or a row without a readable net, counts nothing. */
export function storedTrendDonations(gifts: readonly StoredTrendGift[], accountBirth: ReadonlyMap<string, number>,
  asOf: number): Map<string, TrendDonations> {
  const window = new Map<string, Map<string, { latest: number; net: bigint; gross: bigint }>>();
  for (const gift of gifts) {
    const at = Math.floor(Date.parse(gift.confirmedAt) / 1_000);
    const born = accountBirth.get(gift.ownerId);
    if (!Number.isSafeInteger(at) || at <= asOf - TRENDING_WINDOW_SECONDS || born === undefined
      || at - born < TRENDING_MIN_ACCOUNT_AGE_SECONDS || !gift.net || !/^\d{1,39}$/.test(gift.net)) continue;
    const net = BigInt(gift.net);
    const gross = gift.gross && /^\d{1,39}$/.test(gift.gross) ? BigInt(gift.gross) : net;
    const donors = window.get(gift.campaignId) ?? new Map<string, { latest: number; net: bigint; gross: bigint }>();
    const seen = donors.get(gift.wallet);
    donors.set(gift.wallet, { latest: Math.max(seen?.latest ?? 0, at), net: (seen?.net ?? 0n) + net, gross: (seen?.gross ?? 0n) + gross });
    window.set(gift.campaignId, donors);
  }
  return window;
}

export type TrendFields = {
  goal: string;
  /** Eligible distinct donors in the last 7 days (`causeTrendStats`); null when the donations were not read. */
  recentDonorCount: number | null;
  /** Distinct donors in the last 72 h, creator excluded. Absent: none known to be recent. */
  recentDonors72h?: number | null;
  /** Net units raised in the last 7 days, creator excluded. */
  recentNetTotal?: string | null;
  /** Eligible donors' heat (`causeTrendStats`). Absent on a catalog read before 13 Dec 2026's rule, and in fixtures:
   *  the donor part is then 2 × 72 h donors + older donors, as it was. */
  recentDonorHeat?: number | null;
};

export function trendingEligible(cause: TrendFields): boolean {
  return (cause.recentDonorCount ?? 0) >= TRENDING_MIN_DONORS;
}

export function trendingScore(cause: TrendFields): number {
  const week = cause.recentDonorCount ?? 0;
  const recent = Math.min(week, Math.max(0, cause.recentDonors72h ?? 0));
  const heat = cause.recentDonorHeat;
  const donors = typeof heat === "number" && Number.isFinite(heat) && heat >= 0 ? 2 * heat : 2 * recent + (week - recent);
  const goal = /^\d{1,39}$/.test(cause.goal) ? BigInt(cause.goal) : 0n;
  const net = cause.recentNetTotal && /^\d{1,39}$/.test(cause.recentNetTotal) ? BigInt(cause.recentNetTotal) : 0n;
  const share = goal > 0n ? Number(net * 1_000_000n / (goal + TRENDING_GOAL_PRIOR)) / 1_000_000 : 0;
  return donors + share * 10;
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
