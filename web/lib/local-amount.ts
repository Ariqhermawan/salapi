// K10 (Ariq, 20 Dec 2026 for Send; 22 Dec 2026 for Donate, tips and the Vault): an amount typed in the reader's Currency
// (IDR, PHP or VND) is only a way to type exact dollars. This module is that text: what the field lets through, how it is
// grouped, the USDC cents it makes (lib/usdc-money.ts) and how a link carries it. Nothing here is a float.
// The state around it is lib/ui/useLocalAmount.ts.
import type { Locale } from "./i18n/config.ts";
import type { MarketPriceResult } from "./market-prices.ts";
import { formatLocalText, formatUsdcLocal, localTextToUsdcCents, USDC_UNITS_PER_CENT, USDC_UNITS_PER_DOLLAR, usdCentsToText, usdcUnitsToLocalText } from "./usdc-money.ts";

export type LocalCurrency = Exclude<Locale, "en">;
export const isLocalCurrency = (value: unknown): value is LocalCurrency => value === "tl" || value === "id" || value === "vi";

/** The quick amounts while an amount is typed in the Currency setting, with the chip's label. */
export const QUICK_LOCAL: Record<LocalCurrency, readonly { text: string; label: string }[]> = {
  tl: [{ text: "100", label: "₱100" }, { text: "500", label: "₱500" }, { text: "1000", label: "₱1,000" }, { text: "2000", label: "₱2,000" }],
  id: [{ text: "50000", label: "Rp 50k" }, { text: "100000", label: "Rp 100k" }, { text: "200000", label: "Rp 200k" }, { text: "500000", label: "Rp 500k" }],
  vi: [{ text: "50000", label: "50k ₫" }, { text: "100000", label: "100k ₫" }, { text: "200000", label: "200k ₫" }, { text: "500000", label: "500k ₫" }],
};
/** What the local amount field lets through while typing: whole rupiah or dong, pesos with up to two decimals. */
export const LOCAL_DRAFT: Record<LocalCurrency, RegExp> = { tl: /^\d{0,9}(\.\d{0,2})?$/, id: /^\d{0,12}$/, vi: /^\d{0,12}$/ };

const GROUP: Record<LocalCurrency, "," | "."> = { tl: ",", id: ".", vi: "." };
/** "1500000" as the field shows it, "1.500.000" ("1,500.5" in pesos). The text is grouped as it is, never re-written. */
export function groupLocalText(text: string, local: LocalCurrency): string {
  const [whole, ...rest] = text.split(".");
  return [whole.replace(/\B(?=(\d{3})+$)/g, GROUP[local]), ...rest].join(".");
}
/** The typed text back from the field, without the grouping. */
export const ungroupLocalText = (shown: string, local: LocalCurrency): string => shown.split(GROUP[local]).join("");

/** The dollars a typed local amount makes, "10.86", exact to the cent; "0.00" for a typed zero, and "" for an empty field
 *  or while no usable CoinGecko rate can say (`freshOnly`: none that is fresh). */
export function localTextToUsd(text: string, prices: MarketPriceResult, local: LocalCurrency, nowMs = Date.now(), freshOnly = false): string {
  // "5." and ".5" on the way to a peso amount read as they will be: 5 and 0.5.
  const value = `${text.startsWith(".") ? "0" : ""}${text}`.replace(/\.$/, "");
  const cents = localTextToUsdcCents(value, prices, local, nowMs, freshOnly);
  return cents !== null ? usdCentsToText(cents) : /^0+(\.0*)?$/.test(value) ? usdCentsToText(0n) : "";
}

/** "≈ Rp 1.694.714": the most that can be typed for this USDC. Whole cents first, so typing the figure is never refused. */
export function localLimit(units: bigint | string, prices: MarketPriceResult, local: LocalCurrency, nowMs = Date.now()): string | null {
  const held = BigInt(units);
  return formatUsdcLocal(held - held % USDC_UNITS_PER_CENT, prices, local, nowMs);
}

/** "Rp 18.421": the least to type, which makes $1.00. */
export function localMinimum(prices: MarketPriceResult, local: LocalCurrency, nowMs = Date.now()): string | null {
  const text = usdcUnitsToLocalText(USDC_UNITS_PER_DOLLAR, prices, local, nowMs);
  return text === null ? null : formatLocalText(text, local);
}

/** Carried in place of a tag when dollars were chosen over the Currency setting: a field opened from that one starts in USD. */
export const TYPED_USD = "usd";
/** How a link or a kept form carries what was typed, "id-200000", beside the exact dollars it made. The dollars alone are
 *  always a valid amount: whoever does not know this tag reads dollars, never local digits as dollars. */
export const typedTag = (text: string, local: LocalCurrency | null): string | undefined => local && /\d/.test(text) ? `${local}-${text}` : undefined;
export function readTypedTag(value: unknown): { local: LocalCurrency; text: string } | null {
  const match = typeof value === "string" ? /^(tl|id|vi)-(\d[\d.]*)$/.exec(value) : null;
  const local = match?.[1] as LocalCurrency | undefined;
  return match && local && LOCAL_DRAFT[local].test(match[2]) ? { local, text: match[2] } : null;
}
