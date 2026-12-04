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

/** A USD-cents figure the way the prototype's cards write it: grouped, two decimals, no "$" ("1,540.00"). */
function cardFigure(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * The raised and goal figures on a browse card (catalog rows, category pages, Saved, the picks card), written
 * exactly as the v4.2 prototype's cards write them (`usdc(raised)` and `raised of ${usd(goal).slice(1)}`):
 * "862.07 USDC" and "1,540.00", with "0 USDC" for nothing raised. The unit sits on the raised figure only and
 * the goal reads in the same unit. Without a USD goal or a market price both read in on-chain XLM instead
 * ("50.00 XLM", "100.00"), never a mix of units and never a dropped figure.
 *
 * A live cause holds XLM, so its USDC figure is a market estimate. The prototype's card has no "≈", and the owner
 * chose its look (3 Dec 2026), so the card states the estimate to assistive technology instead (`raisedEstimate`).
 * Display only: stroops stay untouched for donation, refund and payout.
 */
export function causeCardAmounts(cause: CauseAmounts, prices: MarketPriceResult | null) {
  const amounts = causeAmountDisplay(cause, prices);
  const inUsdc = amounts.targetCents > 0;
  const raisedNothing = BigInt(cause.netTotal) === 0n;
  return {
    raisedCents: amounts.raisedCents,
    targetCents: amounts.targetCents,
    raisedDisplay: inUsdc
      ? raisedNothing || amounts.raisedCents === 0 ? "0 USDC" : `${cardFigure(amounts.raisedCents)} USDC`
      : raisedNothing ? "0 XLM" : `${formatXlmDisplay(cause.netTotal)} XLM`,
    targetDisplay: inUsdc ? cardFigure(amounts.targetCents)
      : BigInt(cause.goal) > 0n ? formatXlmDisplay(cause.goal) : undefined,
    raisedEstimate: inUsdc && !raisedNothing,
  };
}

/**
 * A donation's figure on Home's LIVE strip. The prototype writes it `usdShort`: "$5" for whole dollars, "$5.25"
 * otherwise. A live gift is XLM, so the dollars are the USDC market estimate, by the cards' rule above: shown only
 * while the shared quote is usable, never as "≈", and stated to assistive technology (`estimate`). Without a quote
 * the strip says what was given on-chain ("12.50 XLM"). Display only: the stroops are untouched.
 */
export function causeTickerAmount(stroops: string, prices: MarketPriceResult | null): { text: string; estimate: boolean } {
  const estimate = prices ? estimateUsdc(stroops, prices) : null;
  const cents = estimate !== null && Number.isFinite(estimate * 100) ? Math.round(estimate * 100) : 0;
  if (cents > 0) return { estimate: true, text: cents % 100 === 0
    ? `$${(cents / 100).toLocaleString("en-US")}` : formatUsdCents(cents) };
  return { estimate: false, text: `${formatXlmDisplay(stroops)} XLM` };
}
