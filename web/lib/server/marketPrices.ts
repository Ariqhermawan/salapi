import "server-only";
import { isLocalPreview } from "@/lib/local-preview";
import {
  MARKET_CURRENCIES, QUOTE_FRESH_AGE_MS, QUOTE_REFRESH_MS, QUOTE_RENEW_MARGIN_MS, isSupersededQuote, quoteRenewInMs,
  validateMarketPrices,
  type AvailableMarketPrices, type AssetQuote, type MarketPriceResult,
} from "@/lib/market-prices";

const REQUEST_TIMEOUT_MS = 4_000;
const MANUAL_RETRY_MIN_INTERVAL_MS = 10_000;
/**
 * Next's data cache answers with an expired copy at once and refreshes it in the background, and a copy inside its
 * minute can already be due for renewal (CoinGecko's own response can be a minute old when Next stores it). Such a
 * copy gets one uncached read, at most once a minute per instance (the CoinGecko Demo plan allows 100 requests a
 * minute and 10,000 a month).
 */
const CACHE_BYPASS_MIN_INTERVAL_MS = 60_000;
/**
 * A held quote due for renewal is read again through the data cache (no credit of its own), but never more often than
 * this: a read of an expired copy also starts one background revalidation in Next.
 */
const MIN_REREAD_MS = 10_000;
const MAX_RESPONSE_BYTES = 16_384;
const PRICE_URL = "https://api.coingecko.com/api/v3/simple/price?ids=stellar%2Cusd-coin&vs_currencies=usd%2Cphp%2Cidr%2Cvnd&include_last_updated_at=true&precision=full";
let configuredKey = "";
let cached: AvailableMarketPrices | null = null;
let refreshAfter = 0;
let lastManualRefreshAt = 0;
let lastBypassAt = 0;
let inFlight: Promise<MarketPriceResult> | null = null;

function unavailable(reason: "not-configured" | "provider-unavailable" | "preview"): MarketPriceResult {
  return { status: "unavailable", source: "CoinGecko", reason };
}

function providerAsset(value: unknown): AssetQuote | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const prices = {} as AssetQuote["prices"];
  for (const currency of MARKET_CURRENCIES) {
    const price = raw[currency];
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
    prices[currency] = price;
  }
  if (typeof raw.last_updated_at !== "number") return null;
  return { prices, updatedAt: raw.last_updated_at };
}

function lastKnown(nowMs: number, failed = false): MarketPriceResult {
  if (!cached) return unavailable("provider-unavailable");
  return validateMarketPrices(failed ? { ...cached, status: "stale" } : cached, nowMs);
}

/** One server-only keyed request shared by concurrent callers in this instance. */
export async function getMarketPrices(options: { forceRefresh?: boolean } = {}): Promise<MarketPriceResult> {
  if (isLocalPreview) return unavailable("preview");
  const key = process.env.COINGECKO_DEMO_API_KEY?.trim();
  if (!key) return unavailable("not-configured");
  // A configuration change cannot keep a previous provider credential/cache.
  if (configuredKey !== key) {
    configuredKey = key; cached = null; refreshAfter = 0; lastManualRefreshAt = 0; lastBypassAt = 0; inFlight = null;
  }
  const forceRefresh = options.forceRefresh === true;
  if (inFlight) {
    const shared = await inFlight;
    // A manual refresh that joined an automatic read still gets its own uncached read if that one was not fresh.
    if (!forceRefresh || shared.status === "fresh") return shared;
    if (inFlight) return inFlight;
  }
  const now = Date.now();
  if (forceRefresh) {
    const held = lastKnown(now);
    // Already fresh here, with time to spare (another caller's uncached read, say): no provider credit is spent.
    if (held.status === "fresh" && quoteRenewInMs(held, now) > 0) return held;
    if (now - lastManualRefreshAt < MANUAL_RETRY_MIN_INTERVAL_MS) return held;
    lastManualRefreshAt = now;
  } else if (now < refreshAfter) return lastKnown(now);
  const task = requestPrices(key, forceRefresh);
  inFlight = task;
  try { return await task; }
  finally { if (inFlight === task) inFlight = null; }
}

async function providerPrices(key: string, signal: AbortSignal, uncached = false): Promise<unknown> {
  const response = await fetch(PRICE_URL, {
    headers: { accept: "application/json", "x-cg-demo-api-key": key },
    // `no-store` reads CoinGecko directly and does not write Next's data cache; the cached read shares one copy
    // across instances, but Next may answer with an expired copy while it refreshes it in the background.
    ...(uncached ? { cache: "no-store" as const } : { next: { revalidate: QUOTE_REFRESH_MS / 1000 } }),
    redirect: "error", signal,
  });
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES || !response.body) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("Market provider is unavailable");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new Error("Quote response is too large");
      }
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();
    return JSON.parse(body) as unknown;
  } finally { reader.releaseLock(); }
}

function normalizedProviderPrices(body: unknown, nowMs: number) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid quote response");
  const raw = body as Record<string, unknown>;
  const xlm = providerAsset(raw.stellar);
  const usdc = providerAsset(raw["usd-coin"]);
  if (!xlm || !usdc) throw new Error("Missing quote");
  const timestamps = [xlm.updatedAt, usdc.updatedAt];
  const timestampsValid = timestamps.every(value => Number.isSafeInteger(value) && value > 0 && value * 1000 <= nowMs + 60_000);
  // Only a structurally valid quote that is already due for renewal (20 s before the stale label, or later) is "aged":
  // rereading the data cache inside its minute can only return the same copy. Malformed or future timestamps never
  // authorize an extra provider request.
  const aged = timestampsValid && nowMs - Math.min(...timestamps) * 1000 >= QUOTE_FRESH_AGE_MS - QUOTE_RENEW_MARGIN_MS;
  const result = validateMarketPrices({ status: "fresh", source: "CoinGecko",
    fetchedAt: Math.floor(nowMs / 1000), assets: { xlm, usdc } }, nowMs);
  return { result, aged };
}

/**
 * One provider read. Automatic reads go through Next's shared data cache; an aged copy from it gets one uncached
 * read when this instance has not made one in the last minute. Returns null when only an expired copy came back and
 * that read is spent, so the caller keeps what it already holds. A still-valid aged copy is handed to `keepAged`
 * before the uncached read, so the caller can answer with it if that read fails or runs out of time.
 */
async function providerRead(key: string, signal: AbortSignal, uncached: boolean,
  keepAged: (quote: AvailableMarketPrices) => void): Promise<AvailableMarketPrices | null> {
  let read = normalizedProviderPrices(await providerPrices(key, signal, uncached), Date.now());
  if (!uncached && read.aged) {
    const now = Date.now();
    if (now - lastBypassAt >= CACHE_BYPASS_MIN_INTERVAL_MS) {
      lastBypassAt = now;
      if (read.result.status !== "unavailable") keepAged(read.result);
      read = normalizedProviderPrices(await providerPrices(key, signal, true), Date.now());
    } else if (read.result.status === "unavailable") return null;
  }
  if (read.result.status === "unavailable") throw new Error("Quote timestamps are unavailable");
  return read.result;
}

async function requestPrices(key: string, uncached = false): Promise<MarketPriceResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryInMs = QUOTE_REFRESH_MS;
  let agedCopy = null as AvailableMarketPrices | null;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Market provider deadline exceeded"));
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    // The caller's entire read, including the aged-cache bypass, is bounded.
    // Next's internal background cache revalidation has its own lifetime.
    const read = await Promise.race([providerRead(key, controller.signal, uncached, quote => { agedCopy = quote; }), deadline]);
    if (configuredKey !== key) return read ?? unavailable("provider-unavailable");
    const now = Date.now();
    // An older copy (the data cache can lag an uncached read) never replaces a newer quote held here.
    const result = read && !isSupersededQuote(read, cached, now) ? read : lastKnown(now);
    if (result.status === "unavailable") retryInMs = MIN_REREAD_MS;
    else {
      cached = result;
      // Read again shortly before the quote would be labelled stale, not a full minute later.
      retryInMs = Math.min(QUOTE_REFRESH_MS, Math.max(MIN_REREAD_MS, quoteRenewInMs(result, now)));
    }
    return result;
  } catch {
    // Never expose provider bodies, credential details, or made-up prices.
    if (configuredKey !== key) return unavailable("provider-unavailable");
    const now = Date.now();
    // The uncached read after a valid aged copy failed (a 429, the network, the deadline): answer that copy, labelled
    // by its own age, instead of nothing on an instance that holds no quote yet. Back off for the minute all the same.
    const aged = agedCopy && validateMarketPrices(agedCopy, now);
    if (aged && aged.status !== "unavailable") {
      if (!isSupersededQuote(aged, cached, now)) cached = aged;
      return lastKnown(now);
    }
    const result = lastKnown(now, true);
    if (result.status !== "unavailable") cached = result;
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (configuredKey === key) refreshAfter = Date.now() + retryInMs;
  }
}
