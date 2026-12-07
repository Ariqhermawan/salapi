import type { Locale } from "./i18n/config.ts";
import { formatMarketValue, type MarketPriceResult } from "./market-prices.ts";
import { formatUsdcList } from "./usdc-money.ts";

/*
 * Earlier XLM figures for a viewer whose money is USDC (owner decision, Farrel, 7 Dec 2026): no XLM amount on screen
 * except the network fee. Display only; the stroops behind every figure are untouched.
 *
 * - A current figure (a pool, raised so far, a goal, a balance held in escrow) is the "≈" market estimate in the
 *   viewer's currency, as the cause page and the archive vault already read (PR #237); null without a usable quote, and
 *   the screen says "Value unavailable".
 * - A past movement (a gift, a contribution, a payout, an Arisan round) is its dollars at its own time ([C16]), never
 *   today's quote: `atTimeFigure` of the units lib/server/marketPriceHistory.ts xlmValuesAtTime read.
 */

const UNITS = /^(?:0|[1-9]\d{0,38})$/;

/** "≈ $12.34" (or the viewer's currency) for a current XLM figure; "0.00"-style zero stays exact; null without a quote. */
export function xlmNowFigure(stroops: string | bigint | null | undefined, prices: MarketPriceResult, currency: Locale): string | null {
  if (stroops === null || stroops === undefined) return null;
  const value = typeof stroops === "bigint" ? stroops.toString() : stroops;
  if (!UNITS.test(value)) return null;
  const figure = formatMarketValue(value, prices, currency);
  if (figure === null) return null;
  return value === "0" ? figure : `≈ ${figure}`;
}

/** A past movement's dollars at its time: "≈ $1.23", "< $0.01" below a cent, null when no price from then is known. */
export function atTimeFigure(usdUnits: string | null | undefined): string | null {
  if (typeof usdUnits !== "string" || !UNITS.test(usdUnits)) return null;
  const units = BigInt(usdUnits);
  // A real movement worth less than half a unit still reads "< $0.01", never "$0.00" (as Activity, PR #237).
  try {
    const figure = formatUsdcList(units === 0n ? 1n : units);
    return figure.startsWith("<") ? figure : `≈ ${figure}`;
  } catch { return null; }
}

/** "Value unavailable" in the four languages, as Activity and the cause page say it (PR #237). */
export const VALUE_UNAVAILABLE: Record<Locale, string> = {
  en: "Value unavailable", tl: "Hindi available ang halaga", id: "Nilai tidak tersedia", vi: "Chưa có giá trị",
};

/** A figure for a USDC viewer: the dollars, "…" while a past value is still being read, else "Value unavailable". */
export function dollarsOrUnavailable(figure: string | null | undefined, locale: Locale): string {
  return figure === undefined ? "…" : figure ?? VALUE_UNAVAILABLE[locale];
}
