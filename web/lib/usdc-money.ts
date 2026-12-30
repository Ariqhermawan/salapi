// Exact USDC money boundary: USD cents, Circle Testnet USDC units and the strings people read.
//
// "$" means one Circle Testnet USDC (owner rule: new rows show an exact "$"), so a dollar amount becomes USDC units
// with no market quote: one cent is 100,000 units, because USDC has seven decimals like XLM stroops. Every figure here
// is a bigint or a decimal string. No floating-point operation belongs in this module; scripts/check-money-path.mjs
// scans it. PHP, IDR and VND are estimates through the CoinGecko USDC quote and are always marked "≈".
//
// Typed bigint inputs that break the contract (negative, past i128) throw a RangeError; text from people or the
// network returns null instead, like lib/usdc.ts and lib/money.ts.

import type { Locale } from "./i18n/config.ts";
import { formatXlmDisplay } from "./format-stroops-display.ts";
import { marketCurrency, validateMarketPrices, type ExtraCurrency, type MarketPriceResult } from "./market-prices.ts";

/** What an estimate can be read in: the Currency setting, or a currency only Add money and Withdraw offer. */
type MoneyLocale = Locale | ExtraCurrency;

/** Units in one USDC cent (USDC has seven decimals). */
export const USDC_UNITS_PER_CENT = 100_000n;
/** Units in one USDC, which is one dollar on every Salapi surface. */
export const USDC_UNITS_PER_DOLLAR = 10_000_000n;
/** The largest amount a Soroban i128 holds: contract goals, totals and escrows. */
export const MAX_I128_UNITS = 170_141_183_460_469_231_731_687_303_715_884_105_727n;
/** The largest amount a Stellar account balance or payment holds (i64). */
export const MAX_I64_UNITS = 9_223_372_036_854_775_807n;
/** The most cents that still fit in an i128 once converted to units. */
export const MAX_USD_CENTS = MAX_I128_UNITS / USDC_UNITS_PER_CENT;

export type CentsRounding = "half-up" | "floor";

const DIGITS = /^(?:0|[1-9]\d{0,38})$/;

/** A non-negative integer amount of seven-decimal units (USDC units or XLM stroops), as a bigint or digits. */
function units(value: bigint | string, label = "USDC units"): bigint {
  const amount = typeof value === "bigint" ? value : typeof value === "string" && DIGITS.test(value) ? BigInt(value) : null;
  if (amount === null || amount < 0n || amount > MAX_I128_UNITS) throw new RangeError(`Invalid ${label}`);
  return amount;
}

function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  return quotient + ((numerator % denominator) * 2n >= denominator ? 1n : 0n);
}

const XLM_STROOPS_PER_HUNDREDTH = 100_000n;
const grouped = (value: bigint) => value.toLocaleString("en-US");
const dollars = (cents: bigint) => `$${grouped(cents / 100n)}.${(cents % 100n).toString().padStart(2, "0")}`;

/** USD cents to USDC units, exactly: `cents * 100,000`. No quote is read; "$1.00" is 10,000,000 units. */
export function usdCentsToUsdcUnits(cents: bigint): bigint {
  if (typeof cents !== "bigint" || cents < 0n || cents > MAX_USD_CENTS) throw new RangeError("Invalid USD cents");
  return cents * USDC_UNITS_PER_CENT;
}

/** USDC units to whole cents: half-up for amounts on lists, floored for what is available (never more than held). */
export function usdcUnitsToCents(value: bigint | string, rounding: CentsRounding): bigint {
  const amount = units(value);
  if (rounding === "floor") return amount / USDC_UNITS_PER_CENT;
  if (rounding === "half-up") return roundHalfUp(amount, USDC_UNITS_PER_CENT);
  throw new RangeError("Invalid cents rounding");
}

/** USDC units to cents only when the amount is a whole number of cents; otherwise null. */
export function usdcUnitsToCentsExact(value: bigint | string): bigint | null {
  const amount = units(value);
  return amount % USDC_UNITS_PER_CENT === 0n ? amount / USDC_UNITS_PER_CENT : null;
}

/**
 * A typed dollar amount ("12", "12.5", "12.50") to cents, exactly. More than two decimals, signs, exponents, grouping
 * and empty text are refused rather than rounded. Null also for zero ("0", "0.00"): a USDC SAC transfer of 0 succeeds
 * on chain and moves nothing, so a typed amount is never zero. Null when the amount would not fit an i128 in units.
 */
export function usdTextToCents(input: unknown): bigint | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (value.length > 48 || !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return cents > 0n && cents <= MAX_USD_CENTS ? cents : null;
}

/** A typed dollar amount straight to USDC units, exactly (see `usdTextToCents`). */
export function usdTextToUsdcUnits(input: unknown): bigint | null {
  const cents = usdTextToCents(input);
  return cents === null ? null : usdCentsToUsdcUnits(cents);
}

/** Contracts round every fee down, so a whole-cent amount can come out a few units short (4.4599999 for 4.46). Up to 99
 *  units, under a thousandth of a cent, a list reads it as that cent (Ariq, 23 Dec 2026). */
export const ROUNDING_DUST = 99n;
const listCents = (amount: bigint) => (amount + ROUNDING_DUST) / USDC_UNITS_PER_CENT;
const listText = (cents: bigint, amount: bigint) => amount > 0n && cents === 0n ? `< ${dollars(1n)}` : dollars(cents);

/**
 * The amount on a list (Activity rows, cards, the ticker, vault rows, posters and held or raised totals): "$12.50",
 * rounded toward zero to the cent, so a list never shows more than was sent, held or raised (0.015 USDC reads "$0.01",
 * $99.995 raised reads "$99.99", never "$100.00"), but for a contract's rounding dust (above). An amount above zero but
 * below one cent reads "< $0.01", so a real movement never shows as "$0.00". A receipt shows every unit instead
 * (`formatUsdcExact`).
 */
export function formatUsdcList(value: bigint | string): string {
  const amount = units(value);
  return listText(listCents(amount), amount);
}

/**
 * The fees taken out of one amount, so that a breakdown adds up on screen: what is left (`kept`) and the fees together
 * read exactly the figure on `kept + fees`. `kept` keeps its own list figure; the cents its fees' fractions add up to go
 * to the largest fractions, the first on a tie, so every fee is within one cent of its exact amount.
 */
export function formatUsdcFees(kept: bigint | string, fees: readonly (bigint | string)[]): string[] {
  const left = units(kept), parts = fees.map(fee => units(fee));
  const cents = parts.map(part => part / USDC_UNITS_PER_CENT), rest = parts.map(part => part % USDC_UNITS_PER_CENT);
  const sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);
  let over = listCents(left + sum(parts)) - listCents(left) - sum(cents);
  const largestFirst = parts.map((_, index) => index).sort((x, y) => rest[x] === rest[y] ? x - y : rest[x] > rest[y] ? -1 : 1);
  for (const index of largestFirst) if (over > 0n) { cents[index] += 1n; over -= 1n; }
  return cents.map((value, index) => listText(value, parts[index]));
}

/** What is available, and limits: floored to the cent, so it never names an amount that would be refused. */
export function formatUsdcAvailable(value: bigint | string): string {
  return dollars(units(value) / USDC_UNITS_PER_CENT);
}

/** Receipts and details: every significant unit, at least two decimals and at most seven ("$0.003", "$12.50"). */
export function formatUsdcExact(value: bigint | string): string {
  const amount = units(value);
  const fraction = (amount % USDC_UNITS_PER_DOLLAR).toString().padStart(7, "0").replace(/0+$/, "").padEnd(2, "0");
  return `$${grouped(amount / USDC_UNITS_PER_DOLLAR)}.${fraction}`;
}

/** The secondary XLM line on a list: "12.35 XLM", half-up to two decimals, and "< 0.01 XLM" for a smaller movement. */
export function formatXlmList(value: bigint | string): string {
  const stroops = units(value, "XLM stroops");
  if (stroops > 0n && stroops < XLM_STROOPS_PER_HUNDREDTH) return `< ${formatXlmDisplay(XLM_STROOPS_PER_HUNDREDTH, 2)} XLM`;
  return `${formatXlmDisplay(stroops, 2)} XLM`;
}

/**
 * XLM available (a USDC wallet's network-fee balance) with two decimals, rounded toward zero like `formatUsdcAvailable`,
 * so it never names more than is there: 0.9999999 XLM reads "0.99" (still under the 1 XLM warning), never "1.00".
 * The figure only, no unit ("9,998.50"): the sentence around it names XLM.
 */
export function formatXlmAvailableAmount(value: bigint | string): string {
  const stroops = units(value, "XLM stroops");
  return formatXlmDisplay(stroops - stroops % XLM_STROOPS_PER_HUNDREDTH, 2);
}

type Ratio = { numerator: bigint; denominator: bigint };

/** A quote from the price feed as an exact ratio of its shortest decimal spelling ("58.123", "1.2e-7"); null unless > 0. */
function priceRatio(price: unknown): Ratio | null {
  if (typeof price !== "number") return null;
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(price));
  if (!match) return null;
  const [, whole, fraction = "", exponentText = "0"] = match;
  const exponent = BigInt(exponentText);
  const numerator = BigInt(`${whole}${fraction}`) * 10n ** (exponent > 0n ? exponent : 0n);
  const denominator = 10n ** BigInt(fraction.length) * 10n ** (exponent < 0n ? -exponent : 0n);
  return numerator > 0n ? { numerator, denominator } : null;
}

const LOCAL_DISPLAY: Record<Exclude<MoneyLocale, "en">, { intl: string; decimals: 0 | 2; scale: bigint }> = {
  tl: { intl: "en-PH", decimals: 2, scale: 100n },
  id: { intl: "id-ID", decimals: 0, scale: 1n },
  vi: { intl: "vi-VN", decimals: 0, scale: 1n },
  eur: { intl: "en-IE", decimals: 2, scale: 100n },
  sgd: { intl: "en-SG", decimals: 2, scale: 100n },
};

/**
 * A USDC amount in the reader's local currency, "≈ ₱712.50": units × the CoinGecko USDC price in PHP, IDR or VND,
 * rounded half-up to that currency's display decimals in bigint math. English reads "$", which is exact (one USDC), so
 * there is no estimate to show and the result is null. Also null when the quote is unavailable or too old.
 */
export function formatUsdcLocal(value: bigint | string, prices: MarketPriceResult, locale: MoneyLocale, nowMs = Date.now()): string | null {
  const text = usdcUnitsToLocalText(value, prices, locale, nowMs);
  return text === null || locale === "en" ? null : `≈ ${formatLocalText(text, locale)}`;
}

/** A local amount's exact decimal text ("200000", "580.25") with the currency's sign and grouping, "Rp 200.000": the
 *  text goes to Intl as a string, so it never passes through a float. Display only. */
export function formatLocalText(text: string, locale: Exclude<MoneyLocale, "en">): string {
  const display = LOCAL_DISPLAY[locale];
  const shown = new Intl.NumberFormat(display.intl, { style: "currency", currency: marketCurrency(locale).toUpperCase(),
    minimumFractionDigits: display.decimals, maximumFractionDigits: display.decimals }).format(text as `${number}`);
  // "$" is US dollars everywhere in the app.
  return locale === "sgd" ? shown.replace("$", "S$$") : shown;
}

/** The USDC price in the reader's currency, as an exact ratio; null for English, an unusable quote or a price that is
 *  not above zero. `freshOnly` takes a fresh quote only: the rate a Send review locks (K10). */
function localUsdcPrice(prices: MarketPriceResult, locale: MoneyLocale, nowMs: number, freshOnly: boolean): Ratio | null {
  if (locale === "en" || !LOCAL_DISPLAY[locale]) return null;
  const checked = validateMarketPrices(prices, nowMs);
  if (checked.status === "unavailable" || freshOnly && checked.status !== "fresh") return null;
  return priceRatio(checked.assets.usdc.prices[marketCurrency(locale)]);
}

/** A USDC amount in the reader's currency as plain decimal text ("184208", "580.25"), half-up to that currency's
 *  decimals in bigint math, with no sign or grouping: what the Send amount field holds when it flips to the local
 *  currency (K10). Null where `formatUsdcLocal` gives none. */
export function usdcUnitsToLocalText(value: bigint | string, prices: MarketPriceResult, locale: MoneyLocale, nowMs = Date.now()): string | null {
  const amount = units(value);
  const price = localUsdcPrice(prices, locale, nowMs, false);
  if (!price || locale === "en") return null;
  const display = LOCAL_DISPLAY[locale];
  const minor = roundHalfUp(amount * price.numerator * display.scale, USDC_UNITS_PER_DOLLAR * price.denominator);
  return display.decimals === 0 ? minor.toString()
    : `${minor / display.scale}.${(minor % display.scale).toString().padStart(display.decimals, "0")}`;
}

/** Cents as the dollar text USDC Send's server reads: "10.86", "10.00". */
export function usdCentsToText(cents: bigint): string {
  if (typeof cents !== "bigint" || cents < 0n || cents > MAX_USD_CENTS) throw new RangeError("Invalid USD cents");
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/**
 * K10 (Ariq, 20 Dec 2026): Send typed in the reader's Currency. A typed local amount (whole rupiah or dong, pesos with
 * up to two decimals; no grouping, sign or other text) to whole USDC cents at the CoinGecko USDC quote, half-up to the
 * cent in bigint math: Rp 200.000 at Rp 18.420,81 is 1,085.73… cents, so $10.86. The local text is only how the amount
 * was typed: these cents become exact USDC units (`usdCentsToUsdcUnits`), and a Send review locks those units, so a
 * later rate never changes what is sent. Null for English, text that is not a local amount above zero, more than an
 * i128 holds, or a quote that cannot be used (with `freshOnly`, any quote that is not fresh).
 */
export function localTextToUsdcCents(text: unknown, prices: MarketPriceResult, locale: MoneyLocale, nowMs = Date.now(), freshOnly = false): bigint | null {
  if (typeof text !== "string" || locale === "en" || !LOCAL_DISPLAY[locale]) return null;
  const display = LOCAL_DISPLAY[locale];
  const value = text.trim();
  if (!(display.decimals === 0 ? /^\d{1,40}$/ : /^\d{1,40}(?:\.\d{1,2})?$/).test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor = BigInt(whole) * display.scale + (fraction ? BigInt(fraction.padEnd(display.decimals, "0")) : 0n);
  const price = localUsdcPrice(prices, locale, nowMs, freshOnly);
  if (minor === 0n || !price) return null;
  const cents = roundHalfUp(minor * 100n * price.denominator, display.scale * price.numerator);
  return cents <= MAX_USD_CENTS ? cents : null;
}

/**
 * A USDC amount as an estimate in Testnet XLM, in stroops: units × (USDC/USD ÷ XLM/USD) at the CoinGecko quotes,
 * rounded half-up in bigint math (units and stroops both have seven decimals). Display only: Home's XLM choice for a
 * wallet whose money is USDC, always marked "≈". Null when either quote is unavailable or too old.
 */
export function usdcUnitsToXlmStroopsEstimate(value: bigint | string, prices: MarketPriceResult, nowMs = Date.now()): bigint | null {
  const amount = units(value);
  const checked = validateMarketPrices(prices, nowMs);
  if (checked.status === "unavailable") return null;
  const usdc = priceRatio(checked.assets.usdc.prices.usd);
  const xlm = priceRatio(checked.assets.xlm.prices.usd);
  if (!usdc || !xlm) return null;
  return roundHalfUp(amount * usdc.numerator * xlm.denominator, usdc.denominator * xlm.numerator);
}
