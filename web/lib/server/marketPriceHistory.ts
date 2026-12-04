import "server-only";
import { after } from "next/server";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import {
  DAY_MS, HOUR_MS, MAX_FILL_WINDOW_MS, PROVIDER_HISTORY_MS, bucketProviderPrices, fillWindows, historyWindows, hourBucketIso,
  hourBucketMs, marketUsdAtTime, receiptUsdAtTime, windowHours, type FillWindow, type ReceiptQuote,
} from "@/lib/market-price-history";
import type { WalletActivityItem, WalletActivityUsdAtTime } from "@/lib/wallet-activity";
import type { UsdcRolloutPhase } from "./usdcRollout";

/*
 * Historic XLM values for Activity (USDC migration PR-13, DESIGN.md §1.4): reads, the lazy fill and the daily cron.
 * The valuation rules and the bigint math are in lib/market-price-history.ts.
 *
 * Dark until the flip: `activityValuesAtTime` reads and fills nothing unless the rollout phase is `default`, so in `off`
 * and `preview` Activity reads exactly as before. The daily cron (app/api/cron/market-price-history) fills the table in
 * every phase, from public CoinGecko prices only.
 *
 * After the flip, addendum PR-19 removes CoinGecko. The read path below needs only Supabase (receipts and the stored
 * hours); the fill needs COINGECKO_DEMO_API_KEY and does nothing without it. So the one-time backfill before removal is
 * `fillMarketPriceHistory` over Salapi's whole Testnet history, after which every historic XLM row is read from the
 * table, and an hour the backfill could not price shows XLM only.
 */

const TABLE = "market_price_history";
/** Salapi's own donation receipts that keep the quote of their time (DESIGN.md §1.4, source 1). */
const RECEIPT_TABLES = ["cause_campaign_v2_operations", "cause_campaign_v1_operations"] as const;
const RANGE_URL = "https://api.coingecko.com/api/v3/coins/stellar/market_chart/range";
/** The Activity read is bounded: past this, the page renders with those rows XLM only. */
const READ_TIMEOUT_MS = 2_500;
const PROVIDER_TIMEOUT_MS = 8_000;
/** 90 days of hourly points is about 230 KB; a five-minute day is far less. */
const MAX_RESPONSE_BYTES = 1_500_000;
const UPSERT_CHUNK = 500;
/**
 * The lazy fill shares the CoinGecko Demo plan (per-minute and monthly credits) with the quote reads: one fill at a time
 * per instance, at most once a minute, at most two windows each, and an hour asked for once waits ten minutes.
 */
const LAZY_MIN_INTERVAL_MS = 60_000;
const LAZY_MAX_WINDOWS = 2;
const LAZY_RETRY_MS = 10 * 60_000;
const LAZY_MEMORY = 5_000;
/** The cron: the last two days on every run, plus at most two older incomplete windows, so an empty table completes
 *  its readable year in a few days for a handful of provider credits a day. */
const CRON_RECENT_MS = 2 * DAY_MS;
const CRON_BACKLOG_WINDOWS = 2;

/** Each XLM row's dollars at its transaction time, by item id; null when no price from that time is known. */
export type ActivityValues = Map<string, WalletActivityUsdAtTime | null>;
export type FillResult = { requested: number; points: number; failed: number };
export type MarketPriceHistoryCronResult =
  | { ok: false; reason: "not-configured" }
  | ({ ok: boolean; backlog: number } & FillResult);
type Admin = ReturnType<typeof createSupabaseAdmin>;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function providerKey(): string | null {
  if (isLocalPreview) return null;
  return process.env.COINGECKO_DEMO_API_KEY?.trim() || null;
}

/**
 * The dollars of every XLM row on an Activity page at its transaction time ([C16], DESIGN.md §1.4), or undefined unless
 * the rollout phase is `default`: then nothing is read or filled and the page reads exactly as before.
 *
 * In `default`: one batched receipt read (the sent rows' hashes, Cause v1 and v2) and one batched read of the rows'
 * hours, in parallel and time-bounded. Receipt first, then the stored hour, else null (XLM only); today's price is never
 * a fallback. Hours missing from the table are filled after the response ([C29]); those rows show XLM only until then.
 * A failed or slow read never fails the page: the rows it would have valued show XLM only.
 */
export async function activityValuesAtTime(ownerId: string, address: string, items: readonly WalletActivityItem[],
  phase: UsdcRolloutPhase, nowMs = Date.now()): Promise<ActivityValues | undefined> {
  if (phase !== "default") return undefined;
  const xlm = items.filter(item => item.asset.code === "XLM");
  const values: ActivityValues = new Map(xlm.map(item => [item.id, null]));
  if (!xlm.length || isLocalPreview || !supabaseAdminConfigured()) return values;
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  const buckets = [...new Set(xlm.map(item => hourBucketMs(item.createdAt)).filter((bucket): bucket is number => bucket !== null))];
  const sentHashes = [...new Set(xlm.filter(item => item.direction === "sent").map(item => item.hash))];
  const admin = createSupabaseAdmin();
  const [receipts, prices] = await Promise.all([
    readReceiptQuotes(admin, ownerId, address, sentHashes, signal).catch(() => null),
    readStoredPrices(admin, buckets, signal).catch(() => null),
  ]);
  const missing = new Set<number>();
  for (const item of xlm) {
    if (item.direction === "sent") {
      // Receipt first. When the receipts cannot be read, a sent row is not valued from the hour instead: its own
      // receipt may name another figure, so it shows XLM only until the next read.
      if (receipts === null) continue;
      const receipt = receipts.get(item.hash);
      const value = receipt ? receiptUsdAtTime(item, receipt) : null;
      if (value) { values.set(item.id, value); continue; }
    }
    const bucket = hourBucketMs(item.createdAt);
    if (bucket === null || prices === null) continue;
    const value = prices.has(bucket) ? marketUsdAtTime(item, prices.get(bucket), bucket) : null;
    if (value) values.set(item.id, value);
    else missing.add(bucket);
  }
  if (missing.size) scheduleMarketPriceFill([...missing], nowMs);
  return values;
}

/** The page's rows with their dollars at the time. Unchanged when `values` is undefined (not `default`); every XLM row
 *  XLM only (null) when the valuation failed as a whole. USDC rows are never touched. */
export function withValuesAtTime<T extends WalletActivityItem>(items: T[], values: ActivityValues | null | undefined): T[] {
  if (values === undefined) return items;
  return items.map(item => item.asset.code === "XLM" ? { ...item, usdAtTime: values?.get(item.id) ?? null } : item);
}

async function readReceiptQuotes(admin: Admin, ownerId: string, address: string, hashes: string[], signal: AbortSignal) {
  const quotes = new Map<string, ReceiptQuote>();
  if (!hashes.length) return quotes;
  const wanted = new Set(hashes);
  // The owner's own confirmed donations from this wallet only; one read per receipt table for the whole page.
  const reads = await Promise.all(RECEIPT_TABLES.map(table => admin.from(table)
    .select("transaction_hash,amount_stroops,payload,receipt")
    .eq("owner_id", ownerId).eq("wallet_address", address).eq("action", "donate").eq("status", "confirmed")
    .in("transaction_hash", hashes).abortSignal(signal)));
  for (const { data, error } of reads) {
    if (error || !Array.isArray(data)) throw new Error("Receipt quotes are unavailable");
    for (const row of data as unknown[]) {
      if (!record(row) || typeof row.transaction_hash !== "string" || !wanted.has(row.transaction_hash)) continue;
      const receipt = record(row.receipt) ? row.receipt : {}, payload = record(row.payload) ? row.payload : {};
      // A USDC receipt keeps no quote; its movement is a USDC row anyway.
      if (receipt.asset === "USDC" || payload.asset === "USDC") continue;
      quotes.set(row.transaction_hash, {
        grossStroops: typeof receipt.grossStroops === "string" ? receipt.grossStroops
          : typeof row.amount_stroops === "string" ? row.amount_stroops : null,
        amountUsd: typeof receipt.amountUsd === "string" && receipt.amountUsd ? receipt.amountUsd
          : typeof payload.amountUsd === "string" && payload.amountUsd ? payload.amountUsd : null,
        quoteUsdPerXlm: receipt.quoteUsdPerXlm ?? payload.quoteUsdPerXlm,
      });
    }
  }
  return quotes;
}

async function readStoredPrices(admin: Admin, buckets: number[], signal: AbortSignal) {
  const prices = new Map<number, string | number>();
  if (!buckets.length) return prices;
  const wanted = new Set(buckets);
  // `usd::text` keeps numeric(20, 10) as its decimal spelling; a JSON number is accepted as well.
  const { data, error } = await admin.from(TABLE).select("bucket_start,usd::text").eq("asset", "XLM")
    .in("bucket_start", buckets.map(hourBucketIso)).abortSignal(signal);
  if (error || !Array.isArray(data)) throw new Error("Price history is unavailable");
  for (const row of data as unknown[]) {
    const bucket = record(row) ? hourBucketMs(row.bucket_start) : null;
    if (bucket === null || !wanted.has(bucket) || !record(row)) continue;
    if (typeof row.usd === "string" || typeof row.usd === "number") prices.set(bucket, row.usd);
  }
  return prices;
}

let lazyRunning = false;
let lazyLastAt = -Infinity;
const lazyTried = new Map<number, number>();

/**
 * [C29] Fill a page's missing hours after the response is sent (`after()`), never inside the request. Throttled per
 * instance (see LAZY_*), batched into windows of 90 days or less, and a no-op without a CoinGecko key. Returns whether
 * a fill was scheduled. Any failure is swallowed: the rows stay XLM only and the daily cron fills them.
 */
export function scheduleMarketPriceFill(buckets: readonly number[], nowMs = Date.now()): boolean {
  const key = providerKey();
  if (!key || !supabaseAdminConfigured() || lazyRunning || nowMs - lazyLastAt < LAZY_MIN_INTERVAL_MS) return false;
  for (const [bucket, at] of lazyTried) if (nowMs - at >= LAZY_RETRY_MS) lazyTried.delete(bucket);
  const windows = fillWindows(buckets.filter(bucket => !lazyTried.has(bucket)), nowMs, LAZY_MAX_WINDOWS);
  if (!windows.length) return false;
  if (lazyTried.size > LAZY_MEMORY) lazyTried.clear();
  for (const bucket of buckets) if (windows.some(window => bucket >= window.fromMs && bucket < window.toMs)) lazyTried.set(bucket, nowMs);
  lazyRunning = true;
  lazyLastAt = nowMs;
  try {
    after(async () => {
      try { await fillMarketPriceWindows(windows, key); }
      catch { /* best effort */ }
      finally { lazyRunning = false; }
    });
    return true;
  } catch {
    // Outside a request (a script, a test) there is no after(): nothing is filled here.
    lazyRunning = false;
    return false;
  }
}

async function limitedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Missing price history");
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, body = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) { void reader.cancel().catch(() => undefined); throw new Error("Price history is too large"); }
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();
    return JSON.parse(body) as unknown;
  } finally { reader.releaseLock(); }
}

/** One CoinGecko market_chart/range read: one request for a whole window, never one per row. */
async function providerHistory(key: string, window: FillWindow): Promise<unknown> {
  // [C29] Over 90 days the range endpoint answers daily points; such a window is never asked for.
  if (!(window.toMs > window.fromMs) || window.toMs - window.fromMs > MAX_FILL_WINDOW_MS) throw new Error("Invalid price window");
  const url = new URL(RANGE_URL);
  url.searchParams.set("vs_currency", "usd");
  url.searchParams.set("from", String(Math.floor(window.fromMs / 1000)));
  url.searchParams.set("to", String(Math.ceil(window.toMs / 1000)));
  url.searchParams.set("precision", "full");
  const response = await fetch(url, {
    method: "GET", headers: { accept: "application/json", "x-cg-demo-api-key": key },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("Price history provider is unavailable");
  }
  return limitedJson(response);
}

async function storePrices(admin: Admin, buckets: Map<number, string>): Promise<number> {
  const rows = [...buckets].map(([bucket, usd]) => ({ asset: "XLM", bucket_start: hourBucketIso(bucket), usd, source: "coingecko" }));
  for (let index = 0; index < rows.length; index += UPSERT_CHUNK) {
    // A stored hour is never rewritten: the first price read for it stays, so a value already shown does not move.
    const { error } = await admin.from(TABLE).upsert(rows.slice(index, index + UPSERT_CHUNK),
      { onConflict: "asset,bucket_start", ignoreDuplicates: true });
    if (error) throw new Error("Price history could not be stored");
  }
  return rows.length;
}

/** Read and store whole windows, one provider request each, one after another (no burst on the shared credits). */
export async function fillMarketPriceWindows(windows: readonly FillWindow[], key = providerKey()): Promise<FillResult> {
  const result: FillResult = { requested: 0, points: 0, failed: 0 };
  if (!key || !supabaseAdminConfigured()) return { ...result, failed: windows.length };
  const admin = createSupabaseAdmin();
  for (const window of windows) {
    result.requested++;
    try { result.points += await storePrices(admin, bucketProviderPrices(await providerHistory(key, window), window)); }
    catch { result.failed++; }
  }
  return result;
}

/**
 * Fill every readable hour from `fromMs` to `toMs`, in windows of 90 days or less. For a one-time backfill (addendum
 * PR-19, before CoinGecko is removed): run it over Salapi's Testnet history; stored hours are kept as they are.
 */
export async function fillMarketPriceHistory(fromMs: number, toMs = Date.now()): Promise<FillResult> {
  const oldest = (hourBucketMs(toMs - PROVIDER_HISTORY_MS) ?? toMs) + HOUR_MS;
  return fillMarketPriceWindows(historyWindows(Math.max(fromMs, oldest), toMs));
}

/** Whether a window's settled hours are already stored. CoinGecko's hourly series skips the odd hour, so a window
 *  missing at most 1% of them (two at least) counts as stored and is not asked for again. */
async function windowStored(admin: Admin, window: FillWindow): Promise<boolean> {
  const { startMs, endMs, hours } = windowHours(window);
  if (hours === 0) return true;
  const { count, error } = await admin.from(TABLE).select("bucket_start", { count: "exact", head: true }).eq("asset", "XLM")
    .gte("bucket_start", hourBucketIso(startMs)).lt("bucket_start", hourBucketIso(endMs));
  if (error || typeof count !== "number") throw new Error("Price history is unavailable");
  return hours - count <= Math.max(2, Math.floor(hours / 100));
}

/**
 * The daily cron: the last two days on every run (yesterday's hours settle, today's so far), then the older windows of
 * the readable year, newest first, at most two incomplete ones per run. Public prices only; writes only this table.
 */
export async function runMarketPriceHistoryCron(nowMs = Date.now()): Promise<MarketPriceHistoryCronResult> {
  const key = providerKey();
  const recentFrom = hourBucketMs(nowMs - CRON_RECENT_MS), oldest = hourBucketMs(nowMs - PROVIDER_HISTORY_MS);
  if (!key || !supabaseAdminConfigured() || recentFrom === null || oldest === null) return { ok: false, reason: "not-configured" };
  const admin = createSupabaseAdmin();
  const windows: FillWindow[] = [{ fromMs: recentFrom, toMs: nowMs }];
  let backlog = 0, unchecked = 0;
  for (const window of historyWindows(oldest + HOUR_MS, recentFrom)) {
    const stored = await windowStored(admin, window).catch(() => null);
    if (stored === null) unchecked++;
    else if (!stored) {
      if (windows.length <= CRON_BACKLOG_WINDOWS) windows.push(window);
      else backlog++;
    }
  }
  const filled = await fillMarketPriceWindows(windows, key);
  return { ok: filled.failed === 0 && unchecked === 0, ...filled, failed: filled.failed + unchecked, backlog };
}
