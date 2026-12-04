// Historic XLM values for Activity (USDC migration PR-13, DESIGN.md §1.4): the pure, client-safe half.
//
// An XLM movement is valued at its transaction time, never at today's price. The price comes from, in order:
//   1. Salapi's own receipt for that transaction hash (a Cause v1/v2 donation keeps `amountUsd` and `quoteUsdPerXlm`);
//   2. the hourly XLM/USD bucket of `market_price_history` (CoinGecko coins/stellar/market_chart/range) for the UTC hour
//      the transaction is in;
//   3. otherwise nothing: the row shows XLM only.
// A bucket holds the earliest provider point inside its own hour, so a price from another hour (today's included) can
// never land in it, and a missing hour stays missing rather than borrowing a neighbor.
//
// Every price here is an exact ratio of its decimal spelling and every amount a bigint: stroops × USD per XLM, half-up,
// in seven-decimal dollar units ("$" is one USDC, so lib/usdc-money.ts formats the result). No floating-point operation
// belongs in this module; scripts/check-money-path.mjs scans it.
//
// The table is keyed by hour, not by row, so once every hour of the readable year is stored (the daily cron answers
// `ok: true, backlog: 0`, the check before addendum PR-19 removes CoinGecko), every historic XLM Activity row keeps its
// value. These hourly prices value single movements only. Totals do not take them: an archive cause, the archive vault
// pool, organizer totals and the landing show "≈ $" only under [C22] (every confirmed donation has a receipt quote and
// nothing was refunded: Σ receipt amountUsd × net/gross), and XLM with two decimals otherwise.

import type { WalletActivityUsdAtTime } from "./wallet-activity.ts";
import { usdTextToUsdcUnits } from "./usdc-money.ts";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
/** [C29] CoinGecko's market_chart/range answers hourly points only for a range of 90 days or less (daily beyond). */
export const MAX_FILL_WINDOW_MS = 90 * DAY_MS;
/** The CoinGecko Demo plan reads the past 365 days; a day of margin keeps every request inside it. */
export const PROVIDER_HISTORY_MS = 364 * DAY_MS;
/** `market_price_history.usd` is numeric(20, 10). */
export const PRICE_DECIMALS = 10;
/** More points than 90 days of five-minute data is not a price history this module asked for. */
export const MAX_PROVIDER_POINTS = 30_000;

const PRICE_SCALE = 10n ** 10n;
/** Upper bound of a believable XLM/USD price (numeric(20, 10) holds ten integer digits). */
const MAX_PRICE_SCALED = 1_000_000n * PRICE_SCALE;
/** Far past 2200-01-01; a timestamp beyond it is not a Stellar Testnet time. */
const MAX_TIME_MS = 7_258_118_400_000;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})$/;
const STROOPS = /^[1-9]\d{0,38}$/;

export type PriceRatio = { numerator: bigint; denominator: bigint };
export type FillWindow = { fromMs: number; toMs: number };
/** The usable part of a Salapi receipt for one transaction: its gross amount, the dollars the person chose, its quote. */
export type ReceiptQuote = { grossStroops: string | null; amountUsd: string | null; quoteUsdPerXlm: unknown };

/** The start of the UTC hour a time falls in, in milliseconds; null for anything that is not a plausible time. */
export function hourBucketMs(at: unknown): number | null {
  const ms = typeof at === "number" ? at : typeof at === "string" && ISO_TIME.test(at) ? Date.parse(at) : NaN;
  if (typeof ms !== "number" || !isFinite(ms) || ms < 0 || ms > MAX_TIME_MS || ms % 1 !== 0) return null;
  return ms - (ms % HOUR_MS);
}

/** A bucket as the table stores it: "2026-12-03T05:00:00.000Z". */
export function hourBucketIso(bucketMs: number): string {
  return new Date(bucketMs).toISOString();
}

/** A JSON number as the exact ratio of its shortest decimal spelling ("0.2634", "1.2e-7"); null unless above zero. */
function numberRatio(value: number): PriceRatio | null {
  if (!isFinite(value) || value <= 0) return null;
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(value));
  if (!match) return null;
  const [, whole, fraction = "", exponentText = "0"] = match;
  const exponent = BigInt(exponentText);
  const numerator = BigInt(`${whole}${fraction}`) * 10n ** (exponent > 0n ? exponent : 0n);
  const denominator = 10n ** BigInt(fraction.length) * 10n ** (exponent < 0n ? -exponent : 0n);
  return numerator > 0n ? { numerator, denominator } : null;
}

/**
 * An XLM/USD price as an exact ratio: a decimal string as the table returns it ("0.2634567890"), or a JSON number as a
 * receipt stores it (`quoteUsdPerXlm: 0.2634`). Null for anything else, for zero and below, and for nonsense sizes.
 */
export function parseUsdPerXlm(value: unknown): PriceRatio | null {
  let ratio: PriceRatio | null = null;
  if (typeof value === "string") {
    const match = /^(\d{1,12})(?:\.(\d{1,20}))?$/.exec(value.trim());
    if (match) {
      const [, whole, fraction = ""] = match;
      ratio = { numerator: BigInt(`${whole}${fraction}`), denominator: 10n ** BigInt(fraction.length) };
    }
  } else if (typeof value === "number") ratio = numberRatio(value);
  if (!ratio || ratio.numerator <= 0n) return null;
  return ratio.numerator * PRICE_SCALE <= MAX_PRICE_SCALED * ratio.denominator ? ratio : null;
}

function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  return quotient + ((numerator % denominator) * 2n >= denominator ? 1n : 0n);
}

/** A price as the table stores it: at most ten decimals, half-up, trailing zeros dropped ("0.2634567891"). */
export function priceDecimal(price: PriceRatio): string | null {
  const scaled = roundHalfUp(price.numerator * PRICE_SCALE, price.denominator);
  if (scaled <= 0n || scaled > MAX_PRICE_SCALED) return null;
  const fraction = (scaled % PRICE_SCALE).toString().padStart(PRICE_DECIMALS, "0").replace(/0+$/, "");
  return fraction ? `${scaled / PRICE_SCALE}.${fraction}` : (scaled / PRICE_SCALE).toString();
}

/** Stroops × USD per XLM, in seven-decimal dollar units, half-up. Both sides have seven decimals, so no rescale. */
export function stroopsToUsdUnits(stroops: bigint | string, price: PriceRatio): bigint {
  const amount = typeof stroops === "bigint" ? stroops : STROOPS.test(stroops) ? BigInt(stroops) : -1n;
  if (amount <= 0n) throw new RangeError("Invalid XLM stroops");
  return roundHalfUp(amount * price.numerator, price.denominator);
}

/**
 * Hourly buckets from a CoinGecko market_chart/range body (`{ prices: [[ms, usd], …] }`): the earliest point inside
 * each UTC hour, as a stored decimal. Points outside the requested window (one hour of slack either side) are ignored,
 * so a provider answer can never fill an hour it was not asked for. A malformed body throws; nothing is stored then.
 */
export function bucketProviderPrices(body: unknown, window: FillWindow): Map<number, string> {
  const prices = body && typeof body === "object" && !Array.isArray(body) ? (body as { prices?: unknown }).prices : undefined;
  if (!Array.isArray(prices) || prices.length > MAX_PROVIDER_POINTS) throw new Error("Invalid price history");
  const earliest = new Map<number, { at: number; usd: string }>();
  for (const point of prices) {
    if (!Array.isArray(point) || point.length < 2) throw new Error("Invalid price history point");
    const [at, usd] = point as [unknown, unknown];
    const bucket = typeof at === "number" ? hourBucketMs(at) : null;
    if (typeof at !== "number" || bucket === null || typeof usd !== "number") throw new Error("Invalid price history point");
    if (at < window.fromMs - HOUR_MS || at > window.toMs + HOUR_MS) continue;
    const ratio = parseUsdPerXlm(usd);
    const decimal = ratio ? priceDecimal(ratio) : null;
    if (!decimal) continue;
    const held = earliest.get(bucket);
    if (!held || at < held.at) earliest.set(bucket, { at, usd: decimal });
  }
  return new Map([...earliest].map(([bucket, { usd }]) => [bucket, usd]));
}

/**
 * Lazy-fill windows for missing buckets, newest first: each at most 90 days [C29], padded an hour before and two after
 * so the provider has a point inside every asked hour, inside CoinGecko's readable past, and never past `nowMs`.
 */
export function fillWindows(buckets: readonly number[], nowMs: number, maxWindows: number): FillWindow[] {
  const oldest = hourBucketMs(nowMs - PROVIDER_HISTORY_MS);
  if (oldest === null || maxWindows < 1) return [];
  const wanted = [...new Set(buckets)].filter(bucket => hourBucketMs(bucket) === bucket && bucket >= oldest && bucket <= nowMs)
    .sort((a, b) => b - a);
  const windows: FillWindow[] = [];
  for (const bucket of wanted) {
    const from = Math.max(oldest, bucket - HOUR_MS);
    const last = windows.at(-1);
    if (last && last.toMs - from <= MAX_FILL_WINDOW_MS) { last.fromMs = Math.min(last.fromMs, from); continue; }
    if (windows.length >= maxWindows) break;
    windows.push({ fromMs: from, toMs: Math.min(nowMs, bucket + 2 * HOUR_MS) });
  }
  return windows;
}

/** A range split into windows of at most 90 days [C29], newest first, for the cron and a one-time backfill. */
export function historyWindows(fromMs: number, toMs: number): FillWindow[] {
  const windows: FillWindow[] = [];
  for (let end = toMs; end > fromMs;) {
    const start = Math.max(fromMs, end - MAX_FILL_WINDOW_MS);
    windows.push({ fromMs: start, toMs: end });
    end = start;
  }
  return windows;
}

/**
 * The settled UTC hours inside a window, for the "is this window already stored" check: from the first whole hour at
 * or after `fromMs` up to (not including) the hour `toMs` is in, which may still be running.
 */
export function windowHours(window: FillWindow): { startMs: number; endMs: number; hours: number } {
  const first = hourBucketMs(window.fromMs), last = hourBucketMs(window.toMs);
  if (first === null || last === null) return { startMs: window.fromMs, endMs: window.fromMs, hours: 0 };
  const startMs = first === window.fromMs ? first : first + HOUR_MS;
  return last > startMs ? { startMs, endMs: last, hours: (last - startMs) / HOUR_MS } : { startMs, endMs: startMs, hours: 0 };
}

/**
 * A Cause donation's value from Salapi's own receipt for the same transaction ([C22]: a receipt price belongs to its
 * own transaction only, never to a refund or a payout). The dollars the person chose when the receipt's gross is this
 * exact movement, else this movement's stroops × the receipt's quote. Null when the receipt holds neither.
 */
export function receiptUsdAtTime(item: { amountStroops: string; createdAt: string }, receipt: ReceiptQuote): WalletActivityUsdAtTime | null {
  if (!STROOPS.test(item.amountStroops)) return null;
  const exact = receipt.grossStroops === item.amountStroops ? usdTextToUsdcUnits(receipt.amountUsd) : null;
  if (exact !== null) return { usdUnits: exact.toString(), source: "receipt", pricedAt: item.createdAt };
  const quote = parseUsdPerXlm(receipt.quoteUsdPerXlm);
  return quote ? { usdUnits: stroopsToUsdUnits(item.amountStroops, quote).toString(), source: "receipt", pricedAt: item.createdAt } : null;
}

/** A movement's value from the stored price of the UTC hour it is in. Null when that price is unreadable. */
export function marketUsdAtTime(item: { amountStroops: string }, usd: unknown, bucketMs: number): WalletActivityUsdAtTime | null {
  const price = parseUsdPerXlm(typeof usd === "number" ? usd : typeof usd === "string" ? usd : null);
  if (!price || !STROOPS.test(item.amountStroops) || hourBucketMs(bucketMs) !== bucketMs) return null;
  return { usdUnits: stroopsToUsdUnits(item.amountStroops, price).toString(), source: "market", pricedAt: hourBucketIso(bucketMs) };
}
