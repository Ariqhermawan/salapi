"use client";

import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { VALUE_UNAVAILABLE, xlmNowFigure } from "@/lib/xlm-dollars";

/**
 * The earlier XLM causes (D4, D5, Cause v1, an organizer's XLM Cause v2) for a viewer whose money is USDC (owner
 * decision, Farrel, 7 Dec 2026): no XLM amount on screen except the network fee.
 * - `dollarsOnly`: this viewer's money is USDC (a preview owner, or everyone once the phase is `default`). False keeps
 *   every screen exactly as before.
 * - `now(stroops)`: a current figure (raised, escrow held, a refundable contribution, a goal) as the "≈" market estimate
 *   in the viewer's currency, or "Value unavailable" without a usable quote. Never for a past movement: those read their
 *   dollars at their own time (useXlmValuesAtTime).
 */
export function useLegacyXlmDollars(): { dollarsOnly: boolean; now: (stroops: string | bigint) => string } {
  const dollarsOnly = useXlmDollarsOnly();
  const { locale, currency } = useT();
  const { prices } = useMarketPrices();
  return { dollarsOnly, now: stroops => xlmNowFigure(stroops, prices, currency) ?? VALUE_UNAVAILABLE[locale] };
}
