import { causeRaisedUnits } from "@/lib/cause-deployment";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { estimateUsdc, type MarketPriceResult } from "@/lib/market-prices";
import { formatUsdcList, usdcUnitsToCents } from "@/lib/usdc-money";

/** USD cents written the way every cause surface writes them: "$22,000.00". */
export function formatUsdCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The token a cause's figures are in: its deployment's asset. Left out, a cause is XLM (every cause before USDC). */
export type CauseAsset = "XLM" | "USDC";

export type CauseAmounts = {
  /** Every donation in full: what the raised figure is (`causeRaisedUnits`). */
  total: string;
  goal: string;
  goalUsdCents: number | null;
  /** The deployment's token. A USDC cause's figures are exact dollars and never read the market quote. */
  asset?: CauseAsset;
};

const UNITS = /^(?:0|[1-9]\d{0,38})$/;
/** USDC units as a figure: the units when they are a valid amount, else 0 (a malformed figure never becomes NaN). */
const usdcUnits = (value: string): bigint => typeof value === "string" && UNITS.test(value) ? BigInt(value) : 0n;
/** Whole cents of USDC units, rounded toward zero (never more than raised or set), as the number a progress bar or a
 *  card figure needs: $99.995 raised is 9,999 cents, so it never fills a $100.00 bar. Display only. */
const usdcCents = (value: string): number => Number(usdcUnitsToCents(usdcUnits(value), "floor"));

/**
 * A USDC cause, exactly: one USDC is $1, so the figures are the on-chain units in dollars, with no "≈", no market
 * quote and never an XLM figure in their place. The goal is the on-chain goal itself (units), not a stored estimate.
 */
function usdcCauseDisplay(cause: CauseAmounts) {
  const goal = usdcUnits(cause.goal);
  return {
    raisedCents: usdcCents(causeRaisedUnits(cause)),
    targetCents: goal > 0n ? usdcCents(cause.goal) : 0,
    raisedDisplay: formatUsdcList(usdcUnits(causeRaisedUnits(cause))),
    targetDisplay: goal > 0n ? formatUsdcList(goal) : undefined,
  };
}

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
  if (cause.asset === "USDC") return usdcCauseDisplay(cause);
  const estimate = prices ? estimateUsdc(causeRaisedUnits(cause), prices) : null;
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
    raisedDisplay: inXlm ? `${formatXlmDisplay(causeRaisedUnits(cause))} XLM` : `≈ ${formatUsdCents(raisedCents)} USDC`,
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
/**
 * A card's USDC figure in dollars, on the phone and the computer (board C-Causes: "$280.28 raised of 1,450.00 USDC"):
 * "312.62 USDC" to "$312.62", "< 0.01 USDC" to "< $0.01", "0 USDC" to "$0.00". Null for any other text, so an XLM
 * figure is never relabelled. Display only.
 */
export function usdcAsDollars(text: string): string | null {
  const match = /^(≈ |< )?([\d,]+(?:\.\d+)?) USDC$/.exec(text);
  return match ? `${match[1] ?? ""}$${match[2] === "0" ? "0.00" : match[2]}` : null;
}

export function causeCardAmounts(cause: CauseAmounts, prices: MarketPriceResult | null, dollarsOnly = false) {
  if (dollarsOnly && cause.asset !== "USDC") return causeCardDollars(cause, prices);
  if (cause.asset === "USDC") {
    // The prototype's own cards are USDC causes, so a USDC cause reads exactly as they do ("862.07 USDC", "1,540.00"),
    // now exact: to the cent, toward zero (never more than raised), "< 0.01 USDC" below a cent, and no estimate to announce.
    const amounts = usdcCauseDisplay(cause);
    const raised = usdcUnits(causeRaisedUnits(cause));
    return {
      raisedCents: amounts.raisedCents,
      targetCents: amounts.targetCents,
      raisedDisplay: raised === 0n ? "0 USDC" : `${amounts.raisedDisplay.replace("$", "")} USDC`,
      targetDisplay: amounts.targetDisplay?.replace("$", ""),
      raisedEstimate: false,
    };
  }
  const amounts = causeAmountDisplay(cause, prices);
  const inUsdc = amounts.targetCents > 0;
  const raisedNothing = BigInt(causeRaisedUnits(cause)) === 0n;
  return {
    raisedCents: amounts.raisedCents,
    targetCents: amounts.targetCents,
    raisedDisplay: inUsdc
      ? raisedNothing || amounts.raisedCents === 0 ? "0 USDC" : `${cardFigure(amounts.raisedCents)} USDC`
      : raisedNothing ? "0 XLM" : `${formatXlmDisplay(causeRaisedUnits(cause))} XLM`,
    targetDisplay: inUsdc ? cardFigure(amounts.targetCents)
      : BigInt(cause.goal) > 0n ? formatXlmDisplay(cause.goal) : undefined,
    raisedEstimate: inUsdc && !raisedNothing,
  };
}

/**
 * An earlier XLM cause's card once public lists read in dollars (`default`, owner decision 7 Dec 2026; phase only,
 * [C8]): never an XLM figure. Raised is the USDC market estimate ("862.07 USDC", announced as an estimate) and the goal
 * its recorded USD goal, else the goal's estimate. Without a usable quote the raised figure is unknown
 * (`raisedUnavailable`: the card says "Value unavailable"), and the goal stays only when it was recorded in USD.
 * Nothing raised still reads "0 USDC". Display only: the stroops are untouched.
 */
function causeCardDollars(cause: CauseAmounts, prices: MarketPriceResult | null) {
  const cents = (stroops: string) => {
    const estimate = prices && UNITS.test(stroops) ? estimateUsdc(stroops, prices) : null;
    return estimate !== null && Number.isFinite(estimate * 100) ? Math.round(estimate * 100) : null;
  };
  const raisedNothing = BigInt(causeRaisedUnits(cause)) === 0n;
  const raised = cents(causeRaisedUnits(cause));
  const recordedGoal = typeof cause.goalUsdCents === "number" && Number.isSafeInteger(cause.goalUsdCents)
    && cause.goalUsdCents > 0 ? cause.goalUsdCents : null;
  const estimatedGoal = UNITS.test(cause.goal) && BigInt(cause.goal) > 0n ? cents(cause.goal) : null;
  const goal = recordedGoal ?? (estimatedGoal !== null && estimatedGoal > 0 ? estimatedGoal : null);
  const unknown = !raisedNothing && raised === null;
  return {
    raisedCents: raised ?? 0,
    targetCents: goal ?? 0,
    raisedDisplay: raisedNothing || raised === 0 ? "0 USDC" : unknown ? "" : `${cardFigure(raised!)} USDC`,
    targetDisplay: goal !== null ? cardFigure(goal) : undefined,
    raisedEstimate: !raisedNothing && !unknown,
    raisedUnavailable: unknown,
  };
}

/**
 * A donation's figure on Home's LIVE strip. The prototype writes it `usdShort`: "$5" for whole dollars, "$5.25"
 * otherwise. A live gift is XLM, so the dollars are the USDC market estimate, by the cards' rule above: shown only
 * while the shared quote is usable, never as "≈", and stated to assistive technology (`estimate`). Without a quote
 * the strip says what was given on-chain ("12.50 XLM"). Display only: the stroops are untouched.
 */
export function causeTickerAmount(stroops: string, prices: MarketPriceResult | null, asset: CauseAsset = "XLM"): { text: string; estimate: boolean } {
  // A USDC gift is dollars exactly: two decimals like every list amount ("$5.00"), never an estimate, never XLM.
  if (asset === "USDC") return { estimate: false, text: formatUsdcList(usdcUnits(stroops)) };
  const estimate = prices ? estimateUsdc(stroops, prices) : null;
  const cents = estimate !== null && Number.isFinite(estimate * 100) ? Math.round(estimate * 100) : 0;
  if (cents > 0) return { estimate: true, text: cents % 100 === 0
    ? `$${(cents / 100).toLocaleString("en-US")}` : formatUsdCents(cents) };
  return { estimate: false, text: `${formatXlmDisplay(stroops)} XLM` };
}

/** What is still to raise, in the whole cents a card shows ("$1,417.68"), so raised and to go add up to the goal. Null
 *  once the goal is met. Display only. */
export const centsToGo = (raisedCents: number, targetCents: number): string | null =>
  targetCents > raisedCents ? formatUsdCents(targetCents - raisedCents) : null;

/** The same for a Home cause: exact on a USDC cause; null on an earlier XLM one, whose dollars are only an estimate. */
export const causeToGo = (cause: { id: string; total: string; goal: string }): string | null =>
  /^v[345]-/.test(cause.id) ? centsToGo(usdcCents(causeRaisedUnits(cause)), usdcCents(cause.goal)) : null;

/**
 * The Home cause peek's raised and goal figures. A v3 cause is USDC, exactly ("$12.50"). An earlier XLM cause reads as
 * before ("12.50" beside "XLM") unless the phase is `default` (`dollarsOnly`, phase only, [C8]; owner decision 7 Dec
 * 2026): then it is the "≈ $" market estimate, and null without a usable quote (the peek says "Value unavailable" and
 * leaves the goal out). Display only: the stroops are untouched.
 */
export function causePeekAmounts(cause: { id: string; total: string; goal: string }, prices: MarketPriceResult | null,
  dollarsOnly = false): { unit: "XLM"; raised: string; goal: string } | { unit: "USD"; raised: string | null; goal: string | null } {
  if (/^v[345]-/.test(cause.id)) return { unit: "USD", raised: formatUsdcList(usdcUnits(causeRaisedUnits(cause))), goal: formatUsdcList(usdcUnits(cause.goal)) };
  if (!dollarsOnly) return { unit: "XLM", raised: formatXlmDisplay(causeRaisedUnits(cause), 2), goal: formatXlmDisplay(cause.goal, 2) };
  const estimate = (stroops: string) => {
    if (!UNITS.test(stroops)) return null;
    if (BigInt(stroops) === 0n) return formatUsdCents(0);
    const value = prices ? estimateUsdc(stroops, prices) : null;
    return value !== null && Number.isFinite(value * 100) ? `≈ ${formatUsdCents(Math.round(value * 100))}` : null;
  };
  return { unit: "USD", raised: estimate(causeRaisedUnits(cause)), goal: estimate(cause.goal) };
}
