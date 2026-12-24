import type { Locale } from "@/lib/i18n/config";

/** Refresh and age limits shared by estimates and USD Send quotes. */
export const QUOTE_REFRESH_MS = 60_000;
export const QUOTE_FRESH_AGE_MS = 120_000;
export const QUOTE_MAX_AGE_MS = 300_000;
/** A held quote is renewed this long before it would be labelled stale, so the label rarely shows in normal use. */
export const QUOTE_RENEW_MARGIN_MS = 20_000;
const MAX_FUTURE_SKEW_MS = 60_000;
export const MARKET_CURRENCIES = ["usd", "php", "idr", "vnd"] as const;
export type MarketCurrency = (typeof MARKET_CURRENCIES)[number];
/** Only Add money and Withdraw read these. A quote without them (an older cached copy) stays valid. */
export const EXTRA_CURRENCIES = ["eur", "sgd"] as const;
export type ExtraCurrency = (typeof EXTRA_CURRENCIES)[number];
export type AssetQuote = {
  prices: Record<MarketCurrency, number> & Partial<Record<ExtraCurrency, number>>;
  /** CoinGecko's asset timestamp, in Unix seconds. */
  updatedAt: number;
};
export type AvailableMarketPrices = {
  status: "fresh" | "stale";
  source: "CoinGecko";
  /** Fetch completion time, in Unix seconds, not the provider's price time. */
  fetchedAt: number;
  assets: { xlm: AssetQuote; usdc: AssetQuote };
};
export type MarketPriceResult = AvailableMarketPrices | {
  status: "unavailable";
  source: "CoinGecko";
  reason: "not-configured" | "provider-unavailable" | "preview";
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validTimestamp(value: unknown, nowMs: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    && value * 1000 <= nowMs + MAX_FUTURE_SKEW_MS;
}

const usablePrice = (price: unknown): price is number => typeof price === "number" && Number.isFinite(price) && price > 0;

/** The prices out of a quote or CoinGecko's answer: every main currency, or null, and the extras it has. */
export function pickPrices(raw: Record<string, unknown>): AssetQuote["prices"] | null {
  if (!MARKET_CURRENCIES.every(currency => usablePrice(raw[currency]))) return null;
  return Object.fromEntries([...MARKET_CURRENCIES, ...EXTRA_CURRENCIES.filter(currency => usablePrice(raw[currency]))]
    .map(currency => [currency, raw[currency]])) as AssetQuote["prices"];
}

function assetQuote(value: unknown, nowMs: number): AssetQuote | null {
  if (!record(value) || !record(value.prices) || !validTimestamp(value.updatedAt, nowMs)) return null;
  const prices = pickPrices(value.prices);
  return prices && { prices, updatedAt: value.updatedAt };
}

/** Recheck freshness on every use, including cached browser/server quotes. */
export function validateMarketPrices(input: unknown, nowMs = Date.now()): MarketPriceResult {
  const unavailable: MarketPriceResult = { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" };
  if (!record(input) || input.source !== "CoinGecko" || !Number.isFinite(nowMs)) return unavailable;
  if (input.status === "unavailable") {
    return { status: "unavailable", source: "CoinGecko", reason: input.reason === "not-configured" || input.reason === "preview" ? input.reason : "provider-unavailable" };
  }
  if ((input.status !== "fresh" && input.status !== "stale")
    || !validTimestamp(input.fetchedAt, nowMs) || !record(input.assets)) return unavailable;
  const xlm = assetQuote(input.assets.xlm, nowMs);
  const usdc = assetQuote(input.assets.usdc, nowMs);
  if (!xlm || !usdc) return unavailable;
  const oldestTimestamp = Math.min(xlm.updatedAt, usdc.updatedAt, input.fetchedAt);
  const age = Math.max(0, nowMs - oldestTimestamp * 1000);
  if (age > QUOTE_MAX_AGE_MS) return unavailable;
  return { status: input.status === "stale" || age > QUOTE_FRESH_AGE_MS ? "stale" : "fresh",
    source: "CoinGecko", fetchedAt: input.fetchedAt, assets: { xlm, usdc } };
}

/** When a quote was priced, in Unix seconds: its oldest timestamp. Its age, and so its label, counts from here. */
export function quoteTime(quote: AvailableMarketPrices): number {
  return Math.min(quote.assets.xlm.updatedAt, quote.assets.usdc.updatedAt, quote.fetchedAt);
}

/** Milliseconds until a quote is due for renewal (QUOTE_RENEW_MARGIN_MS before it turns stale); 0 or less is now. */
export function quoteRenewInMs(quote: AvailableMarketPrices, nowMs = Date.now()): number {
  return quoteTime(quote) * 1000 + QUOTE_FRESH_AGE_MS - QUOTE_RENEW_MARGIN_MS - nowMs;
}

/**
 * Caches answer out of order (Next's data cache, another server instance, the edge). True when `incoming` was priced
 * before the quote already held and must not replace it. The one exception: an older quote that is still fresh may
 * stand in for a newer one that is only labelled stale (after a failed refresh).
 */
export function isSupersededQuote(incoming: AvailableMarketPrices, held: unknown, nowMs = Date.now()): boolean {
  const current = validateMarketPrices(held, nowMs);
  if (current.status === "unavailable" || quoteTime(incoming) >= quoteTime(current)) return false;
  return !(incoming.status === "fresh" && current.status !== "fresh");
}

export function marketCurrency(locale: Locale): MarketCurrency;
export function marketCurrency(locale: Locale | ExtraCurrency): MarketCurrency | ExtraCurrency;
export function marketCurrency(locale: Locale | ExtraCurrency): MarketCurrency | ExtraCurrency {
  return ({ en: "usd", tl: "php", id: "idr", vi: "vnd", eur: "eur", sgd: "sgd" } as const)[locale];
}

/** Display-only estimate. USDC can deviate from USD; never assume a 1:1 rate. */
export function estimateUsdc(nativeStroops: string, result: MarketPriceResult, nowMs = Date.now()): number | null {
  const checked = validateMarketPrices(result, nowMs);
  if (checked.status === "unavailable" || typeof nativeStroops !== "string"
    || !/^(?:0|[1-9]\d{0,38})$/.test(nativeStroops)) return null;
  const raw = BigInt(nativeStroops);
  // Campaign totals use the contract's nonnegative i128 range, unlike wallet i64 balances.
  if (raw.toString() !== nativeStroops || raw > 170_141_183_460_469_231_731_687_303_715_884_105_727n) return null;
  const xlm = Number(raw / 10_000_000n) + Number(raw % 10_000_000n) / 10_000_000;
  const usdc = xlm * checked.assets.xlm.prices.usd / checked.assets.usdc.prices.usd;
  if (!Number.isFinite(usdc) || (raw > 0n && usdc <= 0)) return null;
  return usdc;
}

/** A fixed USDC goal makes displayed progress follow the current market quote. */
export function marketGoalProgress(nativeStroops: string, result: MarketPriceResult, goalUsdc: number,
  nowMs = Date.now()): { usdc: number; percentage: number } | null {
  if (typeof goalUsdc !== "number" || !Number.isFinite(goalUsdc) || goalUsdc <= 0) return null;
  const usdc = estimateUsdc(nativeStroops, result, nowMs);
  if (usdc === null) return null;
  const percentage = usdc / goalUsdc * 100;
  if (!Number.isFinite(percentage)) return null;
  // Keep genuine overfunding. The rendering component can cap its visual progress bar.
  return { usdc, percentage };
}

const DISPLAY: Record<Locale, { intl: string; decimals: number }> = {
  en: { intl: "en-US", decimals: 2 },
  tl: { intl: "en-PH", decimals: 2 },
  id: { intl: "id-ID", decimals: 0 },
  vi: { intl: "vi-VN", decimals: 0 },
};

/** Approximate fiat formatting only. Preserve raw stroops for every transfer. */
export function formatMarketValue(nativeStroops: string, result: MarketPriceResult, currency: Locale): string | null {
  const checked = validateMarketPrices(result);
  if (checked.status === "unavailable" || typeof nativeStroops !== "string"
    || !/^(?:0|[1-9]\d{0,18})$/.test(nativeStroops)) return null;
  const raw = BigInt(nativeStroops);
  if (raw > 9_223_372_036_854_775_807n) return null;
  const xlm = Number(raw / 10_000_000n) + Number(raw % 10_000_000n) / 10_000_000;
  const value = xlm * checked.assets.xlm.prices[marketCurrency(currency)];
  if (!Number.isFinite(value)) return null;
  const display = DISPLAY[currency];
  return new Intl.NumberFormat(display.intl, {
    style: "currency", currency: marketCurrency(currency).toUpperCase(),
    minimumFractionDigits: display.decimals, maximumFractionDigits: display.decimals,
  }).format(value);
}
