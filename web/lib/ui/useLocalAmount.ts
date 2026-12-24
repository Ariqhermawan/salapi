"use client";

import { useState } from "react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import type { Locale } from "@/lib/i18n/config";
import { isLocalCurrency, localLimit, localMinimum, localTextToUsd, LOCAL_DRAFT, QUICK_LOCAL, readTypedTag, typedTag, TYPED_USD, type LocalCurrency } from "@/lib/local-amount";
import { validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import { usdcSendDraft } from "@/lib/send-asset";
import { moneySign } from "@/lib/ui/currency";
import { formatUsdcList, formatUsdcLocal, usdcUnitsToLocalText, USDC_UNITS_PER_DOLLAR } from "@/lib/usdc-money";

/** An amount as a link or a kept form carries it: exact dollars, and what was typed when that was a local amount. */
export type AmountCarried = { amount: string; typed: string };

/**
 * The amount field of every USDC screen (Send, Donate, tips, the Vault), K10: typed in the Currency setting (IDR, PHP,
 * VND) while a CoinGecko rate is known or on its way, else in USD. `text` is what the field holds; `usd` is the exact dollars it makes,
 * and the only thing a screen checks, shows as paid and sends. The first edit fixes the currency the digits mean, so a
 * rate that arrives or leaves later never re-reads them; `flip` changes it on purpose. `enabled` false (an XLM screen, the
 * local preview) or Currency set to USD: `usd` is the typed text and nothing else changes. `pick`: the currency this screen
 * is about, in place of the setting (Add money).
 */
export function useLocalAmount(enabled: boolean, start?: Partial<AmountCarried>, pick?: LocalCurrency) {
  const { currency } = useT();
  const { prices: livePrices, loading, refresh } = useMarketPrices();
  /** The Currency setting an amount can be typed in, or null. */
  const offered: LocalCurrency | null = !enabled ? null : pick ?? (isLocalCurrency(currency) ? currency : null);
  // A carried local amount comes back as it was typed only where that currency is still the setting; else its dollars do.
  const [carried] = useState(() => { const typed = readTypedTag(start?.typed); return typed && typed.local === offered ? typed : null; });
  const [text, setText] = useState(carried?.text ?? start?.amount ?? "");
  const [typeIn, setTypeIn] = useState<Locale | LocalCurrency | null>(carried?.local ?? (start?.amount || start?.typed === TYPED_USD ? "en" : null));
  // From Donate's tap or the Vault's Review on: these dollars, at this rate, whatever the quote does meanwhile.
  const [held, setHeld] = useState<{ usd: string; prices: MarketPriceResult; at: number } | null>(null);
  // A tap that found no fresh rate: the field says so until one comes.
  const [refused, setRefused] = useState(false);
  // The first rate is on its way: the field is already in the Currency setting, so it does not turn from USD a moment
  // after the screen is drawn. Once that read has ended, no rate means USD.
  const [answered, setAnswered] = useState(!loading);
  if (!loading && !answered) setAnswered(true);

  const prices = held?.prices ?? livePrices;
  const at = held?.at;
  const frozen = isLocalCurrency(typeIn) ? typeIn : null;
  const rateCurrency = frozen ?? offered;
  const rate = rateCurrency ? formatUsdcLocal(USDC_UNITS_PER_DOLLAR, prices, rateCurrency, at) : null;
  /** The local currency the field is typed in now, null for USD. */
  const local: LocalCurrency | null = !enabled ? null : typeIn === null ? rate || !answered ? offered : null : frozen;
  const usd = held?.usd ?? (local ? localTextToUsd(text, prices, local) : text);

  const carry = (next: string, currencyNow: LocalCurrency | null): AmountCarried =>
    ({ amount: currencyNow ? localTextToUsd(next, livePrices, currencyNow) : next, typed: typedTag(next, currencyNow) ?? "" });
  const put = (next: string, currencyNow: LocalCurrency | null): AmountCarried => {
    setTypeIn(currencyNow ?? "en"); setText(next); setHeld(null); setRefused(false);
    return carry(next, currencyNow);
  };

  return {
    text, usd, local, offered, rate, loading, refresh,
    code: moneySign(local ?? "en").code,
    symbol: moneySign(local ?? "en").symbol.trim(),
    /** Whether the field lets this text through; `dollars` is the screen's own rule for USD. */
    accepts: (next: string, dollars: (text: string) => boolean) => local ? LOCAL_DRAFT[local].test(next) : dollars(next),
    edit: (next: string) => put(next, local),
    clear: () => { put("", null); setTypeIn(null); },
    /** The same amount in the other currency, at the rate on screen; one that does not convert is cleared. */
    flip: () => {
      const units = unitsOf(usd);
      const next = local ? null : offered;
      const moved = units === 0n ? "" : next ? usdcUnitsToLocalText(units, prices, next, at) ?? "" : usd;
      return put(moved.replace(/\.00$/, ""), next);
    },
    /** What Review or Donate acts on: the dollars on screen, once their rate is fresh. Null asks for a fresh rate and
     *  waits for the next tap, so the amount is never one the person has not seen. Typed dollars need no rate. */
    settle: (): string | null => {
      const fresh = !local || held ? usd : localTextToUsd(text, livePrices, local, Date.now(), true);
      if (!local || usd && fresh === usd) { setRefused(false); return usd; }
      setRefused(true);
      void refresh(true);
      return null;
    },
    /** Keeps the settled dollars (and their rate, for the "≈" beside them) until `release` or an edit. */
    hold: () => setHeld({ usd, prices: livePrices, at: Date.now() }),
    release: () => setHeld(null),
    /** No rate to read a local amount with, or a tap that found only an old one. */
    needsRate: !!local && (!rate || refused && validateMarketPrices(livePrices).status !== "fresh"),
    /** "≈ Rp 200.050" for these USDC units, null where the Currency setting is USD or no rate is known. */
    estimate: (units: bigint) => rateCurrency && units > 0n ? formatUsdcLocal(units, prices, rateCurrency, at) : null,
    /** Under the figure, the amount in the other currency: "≈ 10.86 USDC" for a local one, "≈ Rp 200.050" for dollars. */
    equivalent: (units: bigint | null) => units === null || units === 0n ? null
      : local ? `≈ ${formatUsdcList(units).replace("$", "")} USDC` : offered ? formatUsdcLocal(units, prices, offered, at) : null,
    /** What is available in the Currency setting, "≈ Rp 1.694.714", beside its dollars; null where that is USD or no rate is known. */
    available: (units: bigint | string) => rateCurrency ? localLimit(units, prices, rateCurrency, at) : null,
    /** The balance limit and the $1 minimum in the currency being typed; the dollar text given when that is USD. The "≈"
     *  stays with its figure where the sentence wraps. */
    limit: (units: bigint | string, dollars: string) => local ? localLimit(units, prices, local, at)?.replace("≈ ", "≈\u00a0") ?? dollars : dollars,
    minimum: (dollarLine: string) => { const least = local ? localMinimum(prices, local, at) : null; return least ? dollarLine.replace("$1", () => least) : dollarLine; },
    /** The local quick amounts, off when over `available` units; null while typing USD. */
    presets: (available: bigint | null) => local ? QUICK_LOCAL[local].map(({ text: value, label }) => {
      const dollars = localTextToUsd(value, prices, local, at);
      return { label, text: value, off: available !== null && dollars !== "" && unitsOf(dollars) > available };
    }) : null,
    /** `typed` for an empty field opened from this one (Donate's tip): USD where this one was switched to it. */
    unit: offered && !local ? TYPED_USD : "",
    /** What a link or a kept form carries of the amount now. */
    carried: carry(text, local),
  };
}

export type LocalAmount = ReturnType<typeof useLocalAmount>;

/** The dollars on screen in USDC units; 0 for an empty field. */
const unitsOf = (usd: string): bigint => usdcSendDraft(usd)?.units ?? 0n;
