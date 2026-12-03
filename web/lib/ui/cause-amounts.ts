import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { estimateUsdc, type MarketPriceResult } from "@/lib/market-prices";

/** USD cents written the way every cause surface writes them: "$22,000.00". */
export function formatUsdCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type CauseAmounts = {
  netTotal: string;
  goal: string;
  goalUsdCents: number | null;
};

/**
 * The single way a cause's raised and goal figures are written for a browsing
 * reader, so the same cause reads the same on the catalog, on an organizer
 * profile and anywhere else that lists causes. A cause's own currency is USDC,
 * not XLM; XLM only appears when a cause carries no USD goal, and then at the
 * source's two decimals rather than every stroop digit.
 *
 * Display only. The stroop figures stay untouched for donation, refund and
 * payout, and a receipt still prints the exact amount via `formatStroops`.
 */
export function causeAmountDisplay(cause: CauseAmounts, prices: MarketPriceResult | null) {
  const estimate = prices ? estimateUsdc(cause.netTotal, prices) : null;
  const raisedCents = estimate !== null && Number.isFinite(estimate * 100) ? Math.round(estimate * 100) : 0;
  // A missing or malformed goal reads as "no recorded USD goal", never as $0.00
  // or NaN: a reader may be on a build older or newer than the API they reach.
  const goalCents = typeof cause.goalUsdCents === "number" && Number.isSafeInteger(cause.goalUsdCents)
    && cause.goalUsdCents > 0 ? cause.goalUsdCents : null;
  // Raised and goal share one unit. With a USD goal and a market price both read in USDC; a cause with no
  // USD goal, or any cause while prices are unavailable, reads in on-chain XLM on both sides. Never
  // "≈ $23.30 USDC raised of 123,456.79 XLM", and never a dropped figure ("Market estimate unavailable raised of …").
  const inXlm = estimate === null || goalCents === null;
  return {
    raisedCents,
    targetCents: inXlm ? 0 : goalCents,
    raisedDisplay: inXlm ? `${formatXlmDisplay(cause.netTotal)} XLM` : `≈ ${formatUsdCents(raisedCents)} USDC`,
    targetDisplay: inXlm
      ? BigInt(cause.goal) > 0n ? `${formatXlmDisplay(cause.goal)} XLM` : undefined
      : formatUsdCents(goalCents),
  };
}
