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
  return {
    raisedCents,
    targetCents: goalCents ?? 0,
    raisedDisplay: estimate === null ? "Market estimate unavailable" : `≈ ${formatUsdCents(raisedCents)} USDC`,
    targetDisplay: goalCents === null
      ? BigInt(cause.goal) > 0n ? `${formatXlmDisplay(cause.goal)} XLM` : undefined
      : formatUsdCents(goalCents),
  };
}
