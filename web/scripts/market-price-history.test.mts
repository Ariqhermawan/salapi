// USDC migration PR-13 (DESIGN.md §1.4, [C16] [C22] [C29]): XLM Activity rows valued at their transaction time.
// Hour bucketing, receipt quote first, never today's price, bigint math, the lazy fill in after(), the daily cron, its
// route and workflow, and the dark default. Every Supabase and CoinGecko call is an in-memory stand-in (the memory
// Supabase pattern of scripts/seed/memory-supabase.ts); nothing here reaches a network, a database or Testnet.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { timingSafeEqual } from "node:crypto";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as priceHistory from "../lib/market-price-history.ts";
import * as walletActivity from "../lib/wallet-activity.ts";
import * as walletParity from "../lib/i18n/wallet-parity.ts";
import * as receiptCopyModule from "../lib/i18n/activity-receipts.ts";
import * as transferShare from "../lib/transfer-share.ts";
import {
  DAY_MS, HOUR_MS, MAX_FILL_WINDOW_MS, PROVIDER_HISTORY_MS, bucketProviderPrices, fillWindows, historyWindows, hourBucketIso,
  hourBucketMs, marketUsdAtTime, parseUsdPerXlm, priceDecimal, receiptUsdAtTime, stroopsToUsdUnits, windowHours,
} from "../lib/market-price-history.ts";
import { XLM_ACTIVITY_ASSET, USDC_ACTIVITY_ASSET, activityDollarShare, activityValueAtTime, approximateFigure, approximateSignedFigure, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { transferShareAmount } from "../lib/transfer-share.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(read(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

const NOW = Date.parse("2026-12-05T12:20:00Z");
const OWNER = "00000000-0000-4000-8000-0000000000a1";
const ADDRESS = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const OTHER = "GCBKRBBNTQ2YA7U7SOC2NTZCCACFIIQCLKKO2FJYL5WJP5QVYH6UNDHL";
const KEY = "isolated-demo-key-not-a-credential";
const hash = (digit: string) => digit.repeat(64);
/** Values built inside the VM carry its own Array and Object prototypes; compare them as plain data. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const at = (iso: string) => Date.parse(iso);

function item(overrides: Partial<WalletActivityItem> = {}): WalletActivityItem {
  return { id: "1:sac-0", hash: hash("a"), createdAt: "2026-12-03T05:20:00Z", direction: "sent", amountStroops: "400000000",
    asset: XLM_ACTIVITY_ASSET, fee: { status: "unavailable" }, counterparty: OTHER, kind: "soroban-transfer", ...overrides };
}

// ---------------------------------------------------------------------------------------------------------------
// In-memory Supabase: exactly the calls lib/server/marketPriceHistory.ts makes (select with a `::text` cast and a head
// count, eq/in/gte/lt, abortSignal, upsert with ignoreDuplicates on (asset, bucket_start)). Timestamps compare as times,
// as Postgres does, so a stored "+00:00" row matches a "Z" filter.

type Row = Record<string, unknown>;
type Entry = { table: string; op: "select" | "upsert"; columns: string; filters: [string, string, unknown][]; options?: Record<string, unknown>; rows: Row[]; signal?: unknown };
function memoryDb(seed: Record<string, Row[]> = {}, failing: string[] = []) {
  const tables = new Map(Object.entries(seed).map(([name, rows]) => [name, rows.map(row => ({ ...row }))]));
  const log: Entry[] = [];
  const table = (name: string) => { if (!tables.has(name)) tables.set(name, []); return tables.get(name)!; };
  const cell = (key: string, value: unknown) => key === "bucket_start" && typeof value === "string" ? Date.parse(value) : value;
  function from(name: string) {
    const entry: Entry = { table: name, op: "select", columns: "*", filters: [], rows: [] };
    log.push(entry);
    const matches = (row: Row) => entry.filters.every(([kind, key, value]) => {
      const actual = cell(key, row[key]);
      if (kind === "eq") return actual === value;
      if (kind === "in") return (value as unknown[]).map(v => cell(key, v)).includes(actual);
      if (kind === "gte") return (actual as number) >= (cell(key, value) as number);
      if (kind === "lt") return (actual as number) < (cell(key, value) as number);
      return false;
    });
    function result() {
      if (failing.includes(name)) return { data: null, error: { message: "offline" }, count: null };
      if (entry.op === "upsert") {
        const rows = table(name);
        for (const row of entry.rows) {
          const duplicate = rows.some(existing => existing.asset === row.asset && cell("bucket_start", existing.bucket_start) === cell("bucket_start", row.bucket_start));
          if (duplicate && entry.options?.ignoreDuplicates === true) continue;
          if (duplicate) throw Error("Duplicate key");
          rows.push({ ...row, fetched_at: "now()" });
        }
        return { data: null, error: null };
      }
      const selected = table(name).filter(matches);
      if (entry.options?.head === true) return { data: null, error: null, count: selected.length };
      const columns = entry.columns.split(",").map(column => column.trim());
      return { data: selected.map(row => Object.fromEntries(columns.map(column => {
        const [key, cast] = column.split("::");
        const value = row[key];
        return [key, cast === "text" && value !== undefined && value !== null ? String(value) : value ?? null];
      }))), error: null };
    }
    const builder = {
      select(columns = "*", options?: Record<string, unknown>) { entry.columns = columns; entry.options = options; return builder; },
      upsert(rows: Row[], options?: Record<string, unknown>) { entry.op = "upsert"; entry.rows = rows; entry.options = options; return builder; },
      eq(key: string, value: unknown) { entry.filters.push(["eq", key, value]); return builder; },
      in(key: string, value: unknown[]) { entry.filters.push(["in", key, value]); return builder; },
      gte(key: string, value: unknown) { entry.filters.push(["gte", key, value]); return builder; },
      lt(key: string, value: unknown) { entry.filters.push(["lt", key, value]); return builder; },
      abortSignal(signal: unknown) { entry.signal = signal; return builder; },
      then<T>(resolve: (value: unknown) => T, reject?: (reason: unknown) => T) {
        try { return Promise.resolve(resolve(result())); } catch (error) { return reject ? Promise.resolve(reject(error)) : Promise.reject(error); }
      },
    };
    return builder;
  }
  return { client: { from }, tables, log, clients: 0, rows: (name: string) => table(name) };
}

type ServerApi = {
  activityValuesAtTime(owner: string, address: string, items: WalletActivityItem[], usdcViewer: boolean, nowMs?: number): Promise<Map<string, unknown> | undefined>;
  withValuesAtTime(items: WalletActivityItem[], values: unknown): WalletActivityItem[];
  scheduleMarketPriceFill(buckets: number[], nowMs?: number): boolean;
  fillMarketPriceWindows(windows: { fromMs: number; toMs: number }[], key?: string | null): Promise<{ requested: number; points: number; failed: number }>;
  runMarketPriceHistoryCron(nowMs?: number): Promise<Record<string, unknown>>;
};
type Provider = (url: URL, init: RequestInit) => Response | Promise<Response>;

/** CoinGecko's range answer: one point a few minutes into each hour of the requested window, at `price(ms)`. */
function hourlyProvider(price: (ms: number) => number = () => 0.25, offsetMs = 4 * 60_000): Provider {
  return url => {
    const from = Number(url.searchParams.get("from")) * 1000, to = Number(url.searchParams.get("to")) * 1000;
    const prices: [number, number][] = [];
    for (let ms = from - (from % HOUR_MS) + offsetMs; ms <= to; ms += HOUR_MS) if (ms >= from) prices.push([ms, price(ms)]);
    return Response.json({ prices, market_caps: [], total_volumes: [] });
  };
}

function priceServer(options: { key?: string | null; adminConfigured?: boolean; preview?: boolean; seed?: Record<string, Row[]>; failing?: string[];
  provider?: Provider; afterThrows?: boolean } = {}) {
  const db = memoryDb(options.seed, options.failing);
  const required: string[] = [];
  const scheduled: (() => Promise<void>)[] = [];
  const requests: { url: URL; init: RequestInit }[] = [];
  const env: Record<string, string | undefined> = { COINGECKO_DEMO_API_KEY: options.key === undefined ? KEY : options.key ?? undefined };
  const sandbox = { exports: {} as ServerApi };
  runInNewContext(compile("../lib/server/marketPriceHistory.ts"), {
    module: sandbox, exports: sandbox.exports, process: { env }, AbortSignal, TextDecoder, URL, Response, Date, Math, Number, String, Map, Set,
    Promise, Error, JSON, Array, Object,
    fetch: async (url: URL, init: RequestInit) => {
      const parsed = new URL(String(url));
      requests.push({ url: parsed, init });
      return (options.provider ?? hourlyProvider())(parsed, init);
    },
    require(name: string) {
      required.push(name);
      if (name === "server-only") return {};
      if (name === "next/server") return { after(callback: () => Promise<void>) { if (options.afterThrows) throw Error("after() outside a request"); scheduled.push(callback); } };
      if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
      if (name === "@/lib/supabase/env") return { supabaseAdminConfigured: () => options.adminConfigured ?? true };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => { db.clients++; return db.client; } };
      if (name === "@/lib/market-price-history") return priceHistory;
      throw Error(`Unexpected price history dependency: ${name}`);
    },
  });
  return { api: sandbox.exports, db, scheduled, requests, env, required,
    async runAfter() { for (const callback of scheduled.splice(0)) await callback(); } };
}

/** The real Send receipt link screen (WalletSuccessScreen) through React SSR, with a fresh live quote of $0.50 per XLM
 *  at hand; the receipt frame, the kit rows and the poster sheet are stand-ins that show what they are handed. */
function renderWalletSuccess(receipt: WalletActivityItem, locale: "en" | "id" = "en", dollarsOnly = false) {
  const updatedAt = Math.floor(Date.now() / 1000);
  const prices = { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { updatedAt, prices: { usd: 0.5, php: 28, idr: 8000, vnd: 13000 } }, usdc: { updatedAt, prices: { usd: 1, php: 58, idr: 16000, vnd: 26000 } } } };
  const posters: Record<string, unknown>[] = [];
  const exports = {} as { default: React.ComponentType<Record<string, unknown>> };
  const h = React.createElement;
  runInNewContext(compile("../components/screens/WalletSuccessScreen.tsx"), { exports, Intl, require(name: string) {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "next/navigation") return { useRouter: () => ({ replace() {} }) };
    if (name === "@remixicon/react") return new Proxy({}, { get: () => () => null });
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
    if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices }) };
    if (name === "@/components/XlmDisplayProvider") return { useXlmDollarsOnly: () => dollarsOnly };
    if (name === "@/lib/i18n/wallet-parity") return walletParity;
    if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
    if (name === "@/lib/ui/useOwnAccountPhoto") return { useReceiptPhotos: () => ({ self: null, other: null }) };
    if (name === "@/lib/ui/come-back") return { comeBack() {} };
    if (name === "@/lib/wallet-activity") return walletActivity;
    if (name === "@/lib/i18n/activity-receipts") return receiptCopyModule;
    if (name === "@/lib/transfer-share") return transferShare;
    if (name === "@/components/wallet/WalletReceipt") return {
      default: (props: { heading: string; sub?: string; children: React.ReactNode }) =>
        h("section", { "data-heading": props.heading }, props.heading, props.sub ? h("p", { "data-sub": "" }, props.sub) : null, props.children),
      ReceiptRoute: () => null };
    if (name === "@/components/wallet/TransferShareSheet") return { default: (props: Record<string, unknown>) => { posters.push(props); return null; } };
    if (name === "@/components/wallet/WalletKit") return { CopyRow: () => null, CtaBar: () => null, EmptyState: () => null, WalletButton: () => null,
      WalletHeader: () => null, ListRow: (props: { label: string; value: React.ReactNode }) => h("div", null, props.label, " ", props.value),
      shortAddress: (value: string) => `${value.slice(0, 4)}…`, walletStyles: new Proxy({}, { get: (_, key) => String(key) }) };
    throw Error(`Unexpected wallet receipt dependency: ${name}`);
  } });
  const html = renderToStaticMarkup(h(exports.default, { kind: "send", status: "ok", receipt, address: ADDRESS,
    identities: [{ address: OTHER, handle: "imam", photoUrl: null }] }));
  assert.equal(posters.length, 1);
  return { html, poster: posters[0].amount as string };
}

const donationReceipt = (overrides: Row = {}): Row => ({
  owner_id: OWNER, wallet_address: ADDRESS, action: "donate", status: "confirmed", transaction_hash: hash("a"), amount_stroops: "400000000",
  payload: { amountUsd: "10.00", amountStroops: "400000000", quoteUsdPerXlm: 0.25 },
  receipt: { action: "donate", amountUsd: "10.00", quoteUsdPerXlm: 0.25, grossStroops: "400000000" }, ...overrides,
});
const storedHour = (iso: string, usd: string): Row => ({ asset: "XLM", bucket_start: iso.replace(".000Z", "+00:00").replace("Z", "+00:00"), usd, source: "coingecko" });

// ---------------------------------------------------------------------------------------------------------------
// Hour bucketing

test("hour bucketing: every time lands in the start of its own UTC hour, in any spelling Horizon or Postgres uses", () => {
  const five = at("2026-12-03T05:00:00Z");
  for (const value of ["2026-12-03T05:00:00Z", "2026-12-03T05:20:00Z", "2026-12-03T05:59:59.999Z", "2026-12-03T05:30:00+00:00",
    "2026-12-03T12:30:00+07:00", "2026-12-03T05:00:00.000000+00:00", five + 59 * 60_000])
    assert.equal(hourBucketMs(value), five, String(value));
  assert.equal(hourBucketMs("2026-12-03T06:00:00Z"), five + HOUR_MS);
  for (const value of ["", "yesterday", "2026-12-03", "2026-12-03 05:00:00", -1, 1.5, NaN, Infinity, null, undefined, {}, 9e15])
    assert.equal(hourBucketMs(value), null, String(value));
  assert.equal(hourBucketIso(five), "2026-12-03T05:00:00.000Z");
  // A settled window counts whole hours only; the running hour at its end is left for the next run.
  assert.deepEqual(windowHours({ fromMs: five, toMs: five + 5 * HOUR_MS + 30 * 60_000 }), { startMs: five, endMs: five + 5 * HOUR_MS, hours: 5 });
  assert.deepEqual(windowHours({ fromMs: five + 1, toMs: five + 3 * HOUR_MS }), { startMs: five + HOUR_MS, endMs: five + 3 * HOUR_MS, hours: 2 });
});

test("hour bucketing: a provider answer fills each hour with its own earliest point, and a missing hour stays missing", () => {
  const five = at("2026-12-03T05:00:00Z");
  const window = { fromMs: five - HOUR_MS, toMs: five + 4 * HOUR_MS };
  const buckets = bucketProviderPrices({ prices: [
    [five + 34 * 60_000, 0.26], [five + 4 * 60_000, 0.25], // two points in 05:00: the earlier one wins, in any order
    [five + HOUR_MS + 2 * 60_000, 0.27],
    // 07:00 has no point: it is not borrowed from 06:00 or 08:00.
    [five + 3 * HOUR_MS + 60_000, 0.123456789012],
    [five + 9 * HOUR_MS, 0.99], // outside the requested window (and its hour of slack): ignored
    [five + 2 * 60_000, 0], // not a price
  ] }, window);
  assert.deepEqual([...buckets], [[five, "0.25"], [five + HOUR_MS, "0.27"], [five + 3 * HOUR_MS, "0.123456789"]]);
  assert.equal(buckets.has(five + 2 * HOUR_MS), false);
  // Five-minute points (a range ending now) collapse to one per hour the same way.
  const fine = bucketProviderPrices({ prices: Array.from({ length: 24 }, (_, index) => [five + index * 5 * 60_000, 0.2 + index / 1000]) }, window);
  assert.deepEqual([...fine], [[five, "0.2"], [five + HOUR_MS, "0.212"]]);
  for (const body of [null, [], {}, { prices: "x" }, { prices: [[five]] }, { prices: [["2026-12-03T05:04:00Z", 0.25]] }, { prices: [[five, "0.25"]] },
    { prices: Array.from({ length: priceHistory.MAX_PROVIDER_POINTS + 1 }, () => [five, 0.2]) }])
    assert.throws(() => bucketProviderPrices(body, window), /Invalid price history/);
});

// ---------------------------------------------------------------------------------------------------------------
// Bigint math

test("bigint math: stroops × the price at the time, half-up, exact beyond Number precision and never through a float", () => {
  const tenth = parseUsdPerXlm("0.1")!;
  // 9,007,199,254.7409931 XLM (past 2^53 stroops) × $0.1 = $900,719,925.47409931 → 9,007,199,254,740,993 units (half-up of .1).
  assert.equal(stroopsToUsdUnits("90071992547409931", tenth), 9_007_199_254_740_993n);
  assert.equal(stroopsToUsdUnits(90071992547409931n * 10n ** 12n, parseUsdPerXlm("0.2634567891")!),
    (90071992547409931n * 10n ** 12n * 2634567891n + 5_000_000_000n) / 10_000_000_000n);
  assert.equal(stroopsToUsdUnits("1", parseUsdPerXlm("0.5")!), 1n, "half a unit rounds up");
  assert.equal(stroopsToUsdUnits("1", parseUsdPerXlm("0.4999999999")!), 0n);
  assert.equal(stroopsToUsdUnits("123456789", parseUsdPerXlm("0.25")!), 30864197n, "12.3456789 XLM × $0.25 = $3.0864197 (…25 rounds down)");
  assert.equal(stroopsToUsdUnits("123456790", parseUsdPerXlm("0.25")!), 30864198n, "…5 exactly rounds up");
  for (const bad of ["0", "-1", "1.5", "", "abc"]) assert.throws(() => stroopsToUsdUnits(bad, tenth), /Invalid XLM stroops/);
  // Prices: the table's decimal spelling and a receipt's JSON number are exact ratios; nonsense is refused.
  assert.deepEqual(parseUsdPerXlm("0.2634567890"), { numerator: 2634567890n, denominator: 10_000_000_000n });
  assert.deepEqual(parseUsdPerXlm(0.2634), { numerator: 2634n, denominator: 10_000n });
  assert.deepEqual(parseUsdPerXlm(1.2e-7), { numerator: 12n, denominator: 100_000_000n });
  for (const bad of [0, -0.2, NaN, Infinity, "0", "0.0", "-0.2", "1e5", "abc", " ", null, undefined, {}, "2000000", 2_000_000])
    assert.equal(parseUsdPerXlm(bad), null, String(bad));
  assert.equal(priceDecimal(parseUsdPerXlm(0.123456789012)!), "0.123456789");
  assert.equal(priceDecimal(parseUsdPerXlm(0.12345678905)!), "0.1234567891", "half-up at the tenth decimal");
  assert.equal(priceDecimal(parseUsdPerXlm("0.25")!), "0.25");
  assert.equal(priceDecimal(parseUsdPerXlm(1e-11)!), null, "rounds to zero: not a storable price");
  // The module is on the money-path inventory, so CI's float scanner covers it.
  assert.match(read("./check-money-path.mjs"), /"lib\/market-price-history\.ts"/);
});

test("bigint math: the row shows the list figure (toward zero) and never its XLM; a dust value is < $0.01", () => {
  const value = (usdUnits: string | null, amountStroops = "123456789") => activityValueAtTime({ amountStroops, asset: XLM_ACTIVITY_ASSET,
    usdAtTime: usdUnits === null ? null : { usdUnits, source: "market", pricedAt: "2026-12-03T05:00:00.000Z" } });
  // Owner decision (7 Dec 2026): a USDC viewer's XLM row is dollars only; the verdict carries no XLM figure at all.
  assert.deepEqual(value("12345678"), { usd: "$1.23" });
  assert.deepEqual(value("12399999"), { usd: "$1.23" }, "a list never shows more than the value");
  assert.deepEqual(value("0", "1"), { usd: "< $0.01" }, "a real movement never reads $0.00");
  assert.deepEqual(value(null), { usd: null }, "no price at the time: the caller says Value unavailable");
  assert.deepEqual(activityValueAtTime({ amountStroops: "1", asset: XLM_ACTIVITY_ASSET, usdAtTime: { usdUnits: "1.5" } as never })?.usd, null);
  // A part of the movement (a gift's split) is its share of the dollars at the time, toward zero.
  const valued = { amountStroops: "100000000", asset: XLM_ACTIVITY_ASSET, usdAtTime: { usdUnits: "25000000", source: "receipt" as const, pricedAt: "x" } };
  assert.equal(activityDollarShare(valued, 93_000_000n), "$2.32"); assert.equal(activityDollarShare(valued, 100_000_000n), "$2.50");
  assert.equal(activityDollarShare(valued, 100_000_001n), null, "never more than the movement");
  assert.equal(activityDollarShare({ ...valued, usdAtTime: null }, 1n), null);
  assert.equal(activityDollarShare({ ...valued, asset: USDC_ACTIVITY_ASSET }, 1n), null);
  assert.equal(approximateFigure("$1.23"), "≈ $1.23"); assert.equal(approximateFigure("< $0.01"), "< $0.01");
  // No verdict (a viewer on XLM) and USDC rows: undefined, so the caller keeps today's display.
  assert.equal(activityValueAtTime({ amountStroops: "1", asset: XLM_ACTIVITY_ASSET }), undefined);
  assert.equal(activityValueAtTime({ amountStroops: "1", asset: USDC_ACTIVITY_ASSET, usdAtTime: null }), undefined);
  assert.equal(approximateSignedFigure("−", "$1.23"), "≈ −$1.23");
  assert.equal(approximateSignedFigure("+", "< $0.01"), "< $0.01");
});

// ---------------------------------------------------------------------------------------------------------------
// Receipt quote first

test("receipt quote first: a donation reads its own receipt dollars, even when the hour's price differs", async () => {
  const server = priceServer({ seed: {
    cause_campaign_v2_operations: [donationReceipt()],
    cause_campaign_v1_operations: [donationReceipt({ transaction_hash: hash("b"), amount_stroops: "600000000",
      payload: { amountUsd: "", quoteUsdPerXlm: 0.2 }, receipt: { amountUsd: "", quoteUsdPerXlm: 0.2, grossStroops: "600000000" } })],
    market_price_history: [storedHour("2026-12-03T05:00:00Z", "0.3000000000")],
  } });
  const items = [
    item({ id: "1:sac-0" }), // v2 donation: the $10.00 the donor chose (the hour says $12.00)
    item({ id: "2:sac-0", hash: hash("b"), amountStroops: "500000000" }), // v1 receipt, other gross: 50 XLM × its quote $0.20
    item({ id: "3:sac-0", hash: hash("c"), direction: "received", amountStroops: "100000000" }), // no receipt: the hour, 10 XLM × $0.30
  ];
  const values = await server.api.activityValuesAtTime(OWNER, ADDRESS, items, true, NOW);
  assert.deepEqual(Object.fromEntries(values!), {
    "1:sac-0": { usdUnits: "100000000", source: "receipt", pricedAt: "2026-12-03T05:20:00Z" },
    "2:sac-0": { usdUnits: "100000000", source: "receipt", pricedAt: "2026-12-03T05:20:00Z" },
    "3:sac-0": { usdUnits: "30000000", source: "market", pricedAt: "2026-12-03T05:00:00.000Z" },
  });
  // One batched read per receipt table (the owner's own confirmed donations from this wallet, sent hashes only) and one
  // for the page's hours; never a read per row.
  const reads = server.db.log.map(entry => entry.table).sort();
  assert.deepEqual(reads, ["cause_campaign_v1_operations", "cause_campaign_v2_operations", "market_price_history"]);
  for (const entry of server.db.log.filter(entry => entry.table.startsWith("cause_campaign"))) {
    assert.deepEqual(plain(entry.filters), [["eq", "owner_id", OWNER], ["eq", "wallet_address", ADDRESS], ["eq", "action", "donate"],
      ["eq", "status", "confirmed"], ["in", "transaction_hash", [hash("a"), hash("b")]]]);
    assert.ok(entry.signal, "time-bounded");
  }
  const prices = server.db.log.find(entry => entry.table === "market_price_history")!;
  assert.equal(prices.columns, "bucket_start,usd::text");
  assert.deepEqual(plain(prices.filters), [["eq", "asset", "XLM"], ["in", "bucket_start", ["2026-12-03T05:00:00.000Z"]]]);
  assert.equal(server.scheduled.length, 0, "nothing missing, nothing filled");
});

test("receipt quote first: another owner's, unconfirmed, USDC or refund rows never lend a quote ([C22])", async () => {
  const server = priceServer({ seed: { cause_campaign_v2_operations: [
    donationReceipt({ owner_id: "00000000-0000-4000-8000-0000000000b2" }),
    donationReceipt({ transaction_hash: hash("b"), status: "pending" }),
    donationReceipt({ transaction_hash: hash("c"), receipt: { asset: "USDC", amountUsd: "10.00", grossStroops: "400000000" } }),
    donationReceipt({ transaction_hash: hash("d"), action: "refund" }),
  ] } });
  const items = ["a", "b", "c", "d"].map((digit, index) => item({ id: `${index + 1}:sac-0`, hash: hash(digit) }));
  // A refund received back is its own transaction: a donation's receipt never prices it, even with the same hash.
  items.push(item({ id: "5:sac-0", direction: "received", hash: hash("a") }));
  const values = await server.api.activityValuesAtTime(OWNER, ADDRESS, items, true, NOW);
  assert.ok([...values!.values()].every(value => value === null), "no stored hour either: XLM only");
  const v2 = server.db.log.find(entry => entry.table === "cause_campaign_v2_operations")!;
  assert.deepEqual(plain(v2.filters.at(-1)), ["in", "transaction_hash", [hash("a"), hash("b"), hash("c"), hash("d")]]);
});

test("receipt quote first: when the receipts cannot be read, a sent row shows XLM only rather than another figure", async () => {
  const server = priceServer({ failing: ["cause_campaign_v1_operations"],
    seed: { cause_campaign_v2_operations: [donationReceipt()], market_price_history: [storedHour("2026-12-03T05:00:00Z", "0.3")] } });
  const values = await server.api.activityValuesAtTime(OWNER, ADDRESS,
    [item(), item({ id: "2:sac-0", direction: "received", hash: hash("c"), amountStroops: "100000000" })], true, NOW);
  assert.equal(values!.get("1:sac-0"), null);
  assert.deepEqual(values!.get("2:sac-0"), { usdUnits: "30000000", source: "market", pricedAt: "2026-12-03T05:00:00.000Z" });
  // The pure rule, on its own: the exact receipt dollars only for the receipt's own gross; else its quote; else nothing.
  const row = { amountStroops: "400000000", createdAt: "2026-12-03T05:20:00Z" };
  assert.equal(receiptUsdAtTime(row, { grossStroops: "400000000", amountUsd: "10.5", quoteUsdPerXlm: 0.25 })?.usdUnits, "105000000");
  assert.equal(receiptUsdAtTime(row, { grossStroops: "400000001", amountUsd: "10.5", quoteUsdPerXlm: 0.25 })?.usdUnits, "100000000");
  assert.equal(receiptUsdAtTime(row, { grossStroops: "400000000", amountUsd: "10.555", quoteUsdPerXlm: null }), null);
  assert.equal(receiptUsdAtTime(row, { grossStroops: null, amountUsd: null, quoteUsdPerXlm: "0.25" })?.usdUnits, "100000000");
});

// ---------------------------------------------------------------------------------------------------------------
// Never today's price

test("never today's price: a row with no stored hour is XLM only, and an answer holding only today's points never fills it", async () => {
  // 28 hours ago: inside the lazy fill's 48 hours.
  const old = item({ id: "1:sac-0", direction: "received", hash: hash("e"), createdAt: "2026-12-04T08:15:00Z", amountStroops: "100000000" });
  const today = at("2026-12-05T12:00:00Z");
  const server = priceServer({ provider: () => Response.json({ prices: [[today + 60_000, 0.9], [today + 6 * 60_000, 0.91]] }),
    seed: { market_price_history: [storedHour("2026-12-05T11:00:00Z", "0.9"), storedHour("2026-12-05T12:00:00Z", "0.9")] } });
  assert.equal((await server.api.activityValuesAtTime(OWNER, ADDRESS, [old], true, NOW))!.get("1:sac-0"), null);
  // The miss is filled after the response, for that hour's window only (an hour before, two after).
  assert.equal(server.requests.length, 0); assert.equal(server.scheduled.length, 1);
  await server.runAfter();
  assert.equal(server.requests.length, 1);
  const asked = server.requests[0].url;
  assert.equal(Number(asked.searchParams.get("from")) * 1000, at("2026-12-04T07:00:00Z"));
  assert.equal(Number(asked.searchParams.get("to")) * 1000, at("2026-12-04T10:00:00Z"));
  // The provider answered with today's price only: it lands nowhere near 4 Dec, and the row stays XLM only.
  assert.equal(server.db.rows("market_price_history").filter(row => String(row.bucket_start).startsWith("2026-12-04")).length, 0);
  for (const later of [NOW + 11 * 60_000, NOW + 3 * HOUR_MS])
    assert.equal((await server.api.activityValuesAtTime(OWNER, ADDRESS, [old], true, later))!.get("1:sac-0"), null);
  assert.equal(server.requests.length, 1, "that answer was final: the hour is not asked for again");
  // Once the provider has a point inside that hour (another instance), that point is the value.
  const fresh = priceServer({ provider: hourlyProvider(ms => ms < today - 2 * HOUR_MS ? 0.21 : 0.9),
    seed: { market_price_history: server.db.rows("market_price_history") } });
  await fresh.api.activityValuesAtTime(OWNER, ADDRESS, [old], true, NOW + 11 * 60_000);
  await fresh.runAfter();
  const filled = priceServer({ seed: { market_price_history: fresh.db.rows("market_price_history") } });
  assert.deepEqual((await filled.api.activityValuesAtTime(OWNER, ADDRESS, [old], true, NOW + 20 * 60_000))!.get("1:sac-0"),
    { usdUnits: "21000000", source: "market", pricedAt: "2026-12-04T08:00:00.000Z" });
});

test("never today's price: across a page, its lazy fill and a cron run, the only provider call is the hourly range", async () => {
  // The module is loaded with exactly these dependencies (the stand-in throws for any other, the live quote module
  // included), and every request it makes is recorded.
  const server = priceServer({ seed: { market_price_history: [] } });
  const rows = [item({ direction: "received", hash: hash("f"), createdAt: "2026-12-05T08:15:00Z" }),
    item({ id: "2:sac-0", direction: "received", hash: hash("f"), createdAt: "2026-11-20T08:15:00Z" })];
  const values = await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW);
  assert.deepEqual([...values!.values()], [null, null], "nothing stored yet: XLM only, never a current figure");
  await server.runAfter();
  await server.api.runMarketPriceHistoryCron(NOW);
  assert.deepEqual(server.required.sort(), ["@/lib/local-preview", "@/lib/market-price-history", "@/lib/supabase/admin",
    "@/lib/supabase/env", "next/server", "server-only"]);
  assert.ok(server.requests.length > 1);
  for (const { url } of server.requests) {
    assert.equal(url.origin + url.pathname, "https://api.coingecko.com/api/v3/coins/stellar/market_chart/range");
    assert.ok((Number(url.searchParams.get("to")) - Number(url.searchParams.get("from"))) * 1000 <= MAX_FILL_WINDOW_MS);
  }
  // The historic poster: the value at the time, else the exact XLM for a viewer on XLM; a USDC viewer (`usdAtTime` present)
  // never gets XLM, only the "Value unavailable" words. Never "≈" without a figure from that time.
  const xlm = { amountStroops: "123456789", asset: XLM_ACTIVITY_ASSET };
  assert.equal(transferShareAmount(xlm, "$1.23"), "≈ $1.23");
  assert.equal(transferShareAmount(xlm, "< $0.01"), "< $0.01");
  assert.equal(transferShareAmount(xlm, null), "12.3456789 XLM");
  assert.equal(transferShareAmount({ ...xlm, usdAtTime: null }, null, "Value unavailable"), "Value unavailable");
  assert.equal(transferShareAmount({ ...xlm, usdAtTime: null }, "$1.23", "Value unavailable"), "≈ $1.23");
});

test("never today's price: the Send receipt link shows the value at the time, or Value unavailable and never XLM, with a fresh quote at hand", () => {
  const transfer = item({ id: "25791987282128897:payment", kind: "payment", createdAt: "2026-11-28T09:41:00Z", amountStroops: "123456789" });
  // A viewer on XLM (no `usdAtTime`): exactly as today, the current estimate (12.3456789 XLM × $0.50 = $6.17).
  const today = renderWalletSuccess(transfer);
  assert.match(today.html, /You sent ≈ \$6\.17 to @imam/); assert.equal(today.poster, "≈ $6.17"); assert.doesNotMatch(today.html, /Value on/);
  // A USDC viewer, with a price at the time ($0.25 that hour): "≈ $3.08", the day it is for, and the same figure on the poster.
  const valued = renderWalletSuccess({ ...transfer, usdAtTime: { usdUnits: "30864197", source: "market", pricedAt: "2026-11-28T09:00:00.000Z" } });
  assert.match(valued.html, /You sent ≈ \$3\.08 to @imam/);
  assert.match(valued.html, /data-sub="">Value on Nov 28, 2026 · CoinGecko</);
  assert.equal(valued.poster, "≈ $3.08"); assert.doesNotMatch(valued.html, /6\.17/);
  // With no price from that time: "Value unavailable", never the XLM (owner decision, 7 Dec 2026), no line, no "$".
  const unpriced = renderWalletSuccess({ ...transfer, usdAtTime: null });
  assert.match(unpriced.html, /You sent Value unavailable to @imam/); assert.doesNotMatch(unpriced.html, /\$|≈|Value on|XLM|12\.34/);
  assert.equal(unpriced.poster, "Value unavailable");
  // The screen's own guard: a USDC viewer (the layout's flag) whose receipt came without a value still never sees the XLM
  // or today's quote.
  const unvalued = renderWalletSuccess(transfer, "en", true);
  assert.match(unvalued.html, /You sent Value unavailable to @imam/); assert.doesNotMatch(unvalued.html, /\$|≈|XLM|12\.34|6\.17/);
  assert.equal(unvalued.poster, "Value unavailable");
  // The line follows the language.
  assert.match(renderWalletSuccess({ ...transfer, usdAtTime: { usdUnits: "30864197", source: "market", pricedAt: "x" } }, "id").html,
    /Kamu mengirim ≈ \$3\.08 ke @imam[\s\S]*Nilai pada 28 Nov 2026 · CoinGecko/);
});

// ---------------------------------------------------------------------------------------------------------------
// [C29] Windows of 90 days or less, the lazy fill in after(), and CoinGecko's limits

test("[C29] fill windows are 90 days or less, newest first, inside CoinGecko's readable year and never past now", () => {
  const hours = (from: number, to: number) => Array.from({ length: (to - from) / HOUR_MS }, (_, index) => from + index * HOUR_MS);
  const base = hourBucketMs(NOW - 200 * DAY_MS)!;
  const buckets = [...hours(base, base + 3 * HOUR_MS), base + 100 * DAY_MS, hourBucketMs(NOW)!, hourBucketMs(NOW - 400 * DAY_MS)!, hourBucketMs(NOW + DAY_MS)!];
  const windows = fillWindows(buckets, NOW, 5);
  assert.ok(windows.length >= 2);
  for (const window of windows) {
    assert.ok(window.toMs - window.fromMs <= MAX_FILL_WINDOW_MS, JSON.stringify(window));
    assert.ok(window.fromMs >= NOW - PROVIDER_HISTORY_MS - HOUR_MS && window.toMs <= NOW);
  }
  assert.deepEqual(windows.map(window => window.toMs), [...windows.map(window => window.toMs)].sort((a, b) => b - a), "newest first");
  assert.ok(windows.every(window => !(window.fromMs <= hourBucketMs(NOW - 400 * DAY_MS)! && hourBucketMs(NOW - 400 * DAY_MS)! < window.toMs)), "past the readable year: never asked");
  assert.equal(fillWindows(buckets, NOW, 1).length, 1);
  assert.deepEqual(fillWindows([], NOW, 2), []);
  const year = historyWindows(NOW - PROVIDER_HISTORY_MS, NOW);
  assert.equal(year.length, 5);
  assert.ok(year.every(window => window.toMs - window.fromMs <= MAX_FILL_WINDOW_MS));
  assert.equal(year.at(-1)!.fromMs, NOW - PROVIDER_HISTORY_MS); assert.equal(year[0].toMs, NOW);
  for (let index = 1; index < year.length; index++) assert.equal(year[index].toMs, year[index - 1].fromMs, "contiguous");
});

/** CoinGecko's hourly series with one hour it does not have (no point falls inside it), as it sometimes answers. */
function providerSkipping(hourMs: number, offsetMs = 4 * 60_000): Provider {
  return (url, init) => {
    const response = hourlyProvider(() => 0.25, offsetMs)(url, init) as Response;
    return response.json().then((body: { prices: [number, number][] }) =>
      Response.json({ ...body, prices: body.prices.filter(([ms]) => hourBucketMs(ms) !== hourMs) }));
  };
}

test("lazy fill: an hour CoinGecko skipped is asked for once and never again, and an hour older than 48 hours is the cron's", async () => {
  const skipped = at("2026-12-05T08:00:00Z");
  const server = priceServer({ provider: providerSkipping(skipped) });
  const gap = item({ direction: "received", hash: hash("f"), createdAt: "2026-12-05T08:15:00Z" });
  assert.equal((await server.api.activityValuesAtTime(OWNER, ADDRESS, [gap], true, NOW))!.get("1:sac-0"), null);
  assert.equal(server.scheduled.length, 1); await server.runAfter();
  assert.equal(server.requests.length, 1);
  const stored = server.db.rows("market_price_history").map(row => hourBucketMs(row.bucket_start));
  assert.ok(stored.includes(skipped - HOUR_MS) && stored.includes(skipped + HOUR_MS) && !stored.includes(skipped), "the answer skipped 08:00");
  // Activity reads again every 15 s while it is open: past the throttle and the ten-minute retry, for two days, nothing
  // is asked again. The answer was final for every hour it covered.
  for (const later of [NOW + 61_000, NOW + 11 * 60_000, NOW + 3 * HOUR_MS, NOW + 20 * HOUR_MS, NOW + 40 * HOUR_MS, NOW + 49 * HOUR_MS]) {
    assert.equal((await server.api.activityValuesAtTime(OWNER, ADDRESS, [gap], true, later))!.get("1:sac-0"), null);
    assert.equal(server.scheduled.length, 0, `nothing scheduled at +${(later - NOW) / 60_000} min`);
  }
  assert.equal(server.requests.length, 1);
  // A cold start (a new instance with the same table) may ask once more, and then never again.
  const cold = priceServer({ provider: providerSkipping(skipped), seed: { market_price_history: server.db.rows("market_price_history") } });
  for (const later of [NOW + HOUR_MS, NOW + 2 * HOUR_MS, NOW + 30 * HOUR_MS]) {
    await cold.api.activityValuesAtTime(OWNER, ADDRESS, [gap], true, later); await cold.runAfter();
  }
  assert.equal(cold.requests.length, 1);
  // Older than 48 hours: no lazy request at all; the daily cron reads those hours and tolerates CoinGecko's gaps.
  const older = priceServer();
  const old = item({ direction: "received", hash: hash("f"), createdAt: "2026-12-02T10:15:00Z" });
  assert.equal((await older.api.activityValuesAtTime(OWNER, ADDRESS, [old], true, NOW))!.get("1:sac-0"), null);
  assert.equal(older.scheduled.length, 0); assert.equal(older.requests.length, 0);
});

test("lazy fill: only a failed request, or an hour still running when asked, is asked again after ten minutes", async () => {
  let fail = true;
  const server = priceServer({ provider: (url, init) => fail ? new Response("rate limited", { status: 429 }) : hourlyProvider()(url, init) });
  // 30 rows over the last 40 hours, the newest in the running hour.
  const rows = Array.from({ length: 30 }, (_, index) => item({ id: `${index + 1}:sac-0`, direction: "received", hash: hash("f"),
    createdAt: new Date(NOW - 10 * 60_000 - index * 80 * 60_000).toISOString() }));
  const values = await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW);
  assert.equal(values!.size, 30); assert.ok([...values!.values()].every(value => value === null));
  // The page answered before any provider call; one fill was scheduled for the 30 rows' hours, as one window.
  assert.equal(server.requests.length, 0); assert.equal(server.scheduled.length, 1);
  await server.runAfter();
  assert.equal(server.requests.length, 1, "30 rows, one request");
  const request = server.requests[0];
  assert.equal(request.url.origin + request.url.pathname, "https://api.coingecko.com/api/v3/coins/stellar/market_chart/range");
  assert.equal(request.url.searchParams.get("vs_currency"), "usd");
  assert.ok((Number(request.url.searchParams.get("to")) - Number(request.url.searchParams.get("from"))) * 1000 <= MAX_FILL_WINDOW_MS);
  assert.equal((request.init.headers as Record<string, string>)["x-cg-demo-api-key"], KEY);
  assert.equal(request.init.cache, "no-store"); assert.equal(request.init.redirect, "error"); assert.ok(request.init.signal);
  assert.equal(server.db.rows("market_price_history").length, 0, "a 429 stores nothing and throws nothing");
  // No answer came back, so these hours may be asked again, but not inside the minute, and not before ten minutes.
  await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW + 30_000);
  assert.equal(server.scheduled.length, 0, "one fill a minute per instance");
  await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW + 5 * 60_000);
  assert.equal(server.scheduled.length, 0, "a failed request waits ten minutes");
  fail = false;
  await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW + 11 * 60_000);
  assert.equal(server.scheduled.length, 1); await server.runAfter();
  const stored = server.db.rows("market_price_history");
  assert.ok(stored.length >= 30);
  for (const row of stored) {
    // What the migration's checks require: XLM, coingecko, a whole UTC hour, a positive numeric(20, 10).
    assert.equal(row.asset, "XLM"); assert.equal(row.source, "coingecko");
    assert.equal(hourBucketIso(hourBucketMs(row.bucket_start)!), row.bucket_start);
    assert.match(String(row.usd), /^\d{1,10}(?:\.\d{1,10})?$/); assert.ok(parseUsdPerXlm(row.usd));
  }
  const upsert = server.db.log.find(entry => entry.op === "upsert")!;
  assert.deepEqual(plain(upsert.options), { onConflict: "asset,bucket_start", ignoreDuplicates: true });
  const after = await priceServer({ seed: { market_price_history: stored } }).api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW + 12 * 60_000);
  assert.ok([...after!.values()].every(value => (value as { source?: string })?.source === "market"));
  // An hour still running when it was asked has no point yet (here the provider's point sits at half past): the answer
  // is not final for it, so it is asked again ten minutes later and then stored.
  const running = priceServer({ provider: hourlyProvider(() => 0.3, 30 * 60_000) });
  const recent = item({ direction: "received", hash: hash("f"), createdAt: "2026-12-05T12:18:00Z", amountStroops: "100000000" });
  await running.api.activityValuesAtTime(OWNER, ADDRESS, [recent], true, NOW); await running.runAfter();
  assert.equal((await running.api.activityValuesAtTime(OWNER, ADDRESS, [recent], true, NOW + 5 * 60_000))!.get("1:sac-0"), null);
  assert.equal(running.scheduled.length, 0);
  await running.api.activityValuesAtTime(OWNER, ADDRESS, [recent], true, NOW + 11 * 60_000); await running.runAfter();
  assert.equal(running.requests.length, 2);
  assert.deepEqual((await running.api.activityValuesAtTime(OWNER, ADDRESS, [recent], true, NOW + 12 * 60_000))!.get("1:sac-0"),
    { usdUnits: "30000000", source: "market", pricedAt: "2026-12-05T12:00:00.000Z" });
});

test("[C29] without a CoinGecko key, outside a request, or with Supabase down, nothing is filled and the page still renders", async () => {
  const miss = [item({ direction: "received", hash: hash("f"), createdAt: "2026-12-05T08:15:00Z" })];
  const keyless = priceServer({ key: null });
  assert.deepEqual([...(await keyless.api.activityValuesAtTime(OWNER, ADDRESS, miss, true, NOW))!.values()], [null]);
  assert.equal(keyless.scheduled.length, 0, "after PR-19 removes CoinGecko the stored hours are still read, and nothing is fetched");
  assert.equal(keyless.db.log.filter(entry => entry.table === "market_price_history").length, 1);
  const outside = priceServer({ afterThrows: true });
  assert.deepEqual([...(await outside.api.activityValuesAtTime(OWNER, ADDRESS, miss, true, NOW))!.values()], [null]);
  assert.equal(outside.api.scheduleMarketPriceFill([hourBucketMs(NOW)!], NOW + 120_000), false);
  const down = priceServer({ failing: ["market_price_history", "cause_campaign_v1_operations", "cause_campaign_v2_operations"] });
  assert.deepEqual([...(await down.api.activityValuesAtTime(OWNER, ADDRESS, miss, true, NOW))!.values()], [null]);
  assert.equal(down.scheduled.length, 0, "a failed read schedules no provider call");
  const unconfigured = priceServer({ adminConfigured: false });
  assert.deepEqual([...(await unconfigured.api.activityValuesAtTime(OWNER, ADDRESS, miss, true, NOW))!.values()], [null]);
  assert.equal(unconfigured.db.clients, 0);
  // A window over 90 days is refused before any request.
  const wide = priceServer();
  assert.deepEqual(plain(await wide.api.fillMarketPriceWindows([{ fromMs: NOW - MAX_FILL_WINDOW_MS - HOUR_MS, toMs: NOW }])), { requested: 1, points: 0, failed: 1 });
  assert.equal(wide.requests.length, 0);
});

// ---------------------------------------------------------------------------------------------------------------
// Dark by default

test("dark for a viewer on XLM: nothing is read, filled or attached, and the rows are returned untouched", async () => {
  for (const usdcViewer of [false, "true" as never, 1 as never]) {
    const server = priceServer({ seed: { market_price_history: [storedHour("2026-12-03T05:00:00Z", "0.3")] } });
    const rows = [item(), item({ id: "2:sac-0", asset: USDC_ACTIVITY_ASSET })];
    const values = await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, usdcViewer, NOW);
    assert.equal(values, undefined);
    assert.equal(server.db.clients, 0); assert.equal(server.scheduled.length, 0); assert.equal(server.requests.length, 0);
    assert.equal(server.api.withValuesAtTime(rows, values), rows, "the same array: Activity reads exactly as before");
  }
  const server = priceServer();
  const rows = [item(), item({ id: "2:sac-0", asset: USDC_ACTIVITY_ASSET })];
  const valued = server.api.withValuesAtTime(rows, new Map([["1:sac-0", { usdUnits: "1", source: "market", pricedAt: "x" }]]));
  assert.deepEqual(plain(valued.map(row => row.usdAtTime ?? "absent")), [{ usdUnits: "1", source: "market", pricedAt: "x" }, "absent"]);
  assert.deepEqual(plain(server.api.withValuesAtTime(rows, null).map(row => row.usdAtTime === undefined ? "absent" : row.usdAtTime)), [null, "absent"], "a failed valuation is Value unavailable");
  // The page wires it beside the identity reads and passes this viewer's verdict (usdcForUser for the request's phase); the UI
  // never reads the switch itself.
  const activity = read("../lib/server/walletActivity.ts");
  // Read as soon as the page is known (the values depend only on its movements), once the request's phase is read.
  assert.match(activity, /phaseRead\.then\(phase => activityValuesAtTime\(userId, page\.address, page\.items, usdcForUser\(userId, phase\)\)\)\.catch\(\(\) => null\)/);
  assert.match(activity, /items: markSalapiGrants\(withValuesAtTime\(items, values\), grants\)/);
  for (const path of ["../components/screens/ActivityScreen.tsx", "../components/screens/TransferActivityDetail.tsx",
    "../components/screens/ActivityReceiptSheet.tsx", "../components/screens/WalletSuccessScreen.tsx"])
    assert.doesNotMatch(read(path), /usdcRollout|SALAPI_USDC_ROLLOUT|NEXT_PUBLIC_/, path);
});

test("a USDC viewer's Friendbot XLM (account creation) is never valued and never shown: it is dropped from the page", async () => {
  const server = priceServer({ seed: { market_price_history: [storedHour("2026-12-03T05:00:00Z", "0.3")] } });
  const funding = item({ id: "3:creation", kind: "account-created", direction: "received", amountStroops: "100000000000" });
  const rows = [item(), funding, item({ id: "2:sac-0", asset: USDC_ACTIVITY_ASSET })];
  const values = await server.api.activityValuesAtTime(OWNER, ADDRESS, rows, true, NOW);
  assert.deepEqual([...values!.keys()], ["1:sac-0"], "only the transfer is priced");
  // Whether the valuation answered or failed as a whole, this viewer's page has no account-creation row.
  for (const verdict of [values, null]) {
    const shown = server.api.withValuesAtTime(rows, verdict);
    assert.deepEqual(shown.map(row => row.id), ["1:sac-0", "2:sac-0"]);
    assert.ok("usdAtTime" in shown[0]); assert.ok(!("usdAtTime" in shown[1]));
  }
  // A viewer on XLM: untouched, the Top up it always was.
  assert.equal(server.api.withValuesAtTime(rows, undefined), rows);
});

// ---------------------------------------------------------------------------------------------------------------
// The daily cron, its route and its workflow

test("cron: the last two days every run plus two older incomplete windows; backlog 0 only once the readable year is stored", async () => {
  const server = priceServer({ provider: hourlyProvider(ms => 0.2 + (ms % 7) / 1e6) });
  const first = await server.api.runMarketPriceHistoryCron(NOW);
  // `backlog` counts every older window still incomplete when the run started (five 90-day windows of an empty year).
  assert.equal(first.ok, true); assert.equal(first.requested, 3); assert.equal(first.failed, 0); assert.equal(first.backlog, 5);
  const windows = server.requests.map(({ url }) => ({ from: Number(url.searchParams.get("from")) * 1000, to: Number(url.searchParams.get("to")) * 1000 }));
  assert.ok(windows.every(window => window.to - window.from <= MAX_FILL_WINDOW_MS && window.from >= NOW - PROVIDER_HISTORY_MS));
  assert.equal(windows[0].to, NOW - (NOW % 1000)); assert.equal(windows[0].from, hourBucketMs(NOW - 2 * DAY_MS));
  const second = await server.api.runMarketPriceHistoryCron(NOW + DAY_MS);
  const third = await server.api.runMarketPriceHistoryCron(NOW + 2 * DAY_MS);
  assert.equal(second.backlog, 3); assert.equal(third.backlog, 1);
  const fourth = await server.api.runMarketPriceHistoryCron(NOW + 3 * DAY_MS);
  assert.equal(fourth.requested, 1, "a stored year costs one provider request a day");
  // The pre-removal check (addendum PR-19): ok with nothing left, and it stays so.
  assert.equal(fourth.ok, true); assert.equal(fourth.backlog, 0);
  assert.equal((await server.api.runMarketPriceHistoryCron(NOW + 4 * DAY_MS)).backlog, 0);
  // Stored hours are never rewritten: the first price read for an hour stays.
  const sample = server.db.rows("market_price_history")[0];
  const before = sample.usd;
  await server.api.fillMarketPriceWindows([{ fromMs: hourBucketMs(sample.bucket_start)! - HOUR_MS, toMs: hourBucketMs(sample.bucket_start)! + HOUR_MS }]);
  assert.equal(sample.usd, before);
  // Not configured: nothing is read or requested.
  for (const options of [{ key: null }, { adminConfigured: false }, { preview: true }]) {
    const idle = priceServer(options);
    assert.deepEqual(plain(await idle.api.runMarketPriceHistoryCron(NOW)), { ok: false, reason: "not-configured" });
    assert.equal(idle.requests.length, 0); assert.equal(idle.db.log.length, 0);
  }
  // A provider failure is reported, never thrown, and stores nothing.
  const failing = priceServer({ provider: () => new Response("{}", { status: 500 }) });
  const failed = await failing.api.runMarketPriceHistoryCron(NOW);
  assert.equal(failed.ok, false); assert.equal(failed.failed, 3); assert.equal(failing.db.rows("market_price_history").length, 0);
});

test("cron route: CRON_SECRET bearer by name, no query string, no detail leaked, not-configured is its own answer", async () => {
  const secret = "s".repeat(40);
  function route(env: Record<string, string | undefined>, result: () => Promise<unknown>) {
    const sandbox = { exports: {} as { GET(request: Request): Promise<Response>; dynamic: string; runtime: string } };
    const logged: unknown[] = [];
    runInNewContext(compile("../app/api/cron/market-price-history/route.ts"), { module: sandbox, exports: sandbox.exports, process: { env }, Buffer, URL, Response,
      console: { error: (...args: unknown[]) => logged.push(args) },
      require(name: string) {
        if (name === "node:crypto") return { timingSafeEqual };
        if (name === "@/lib/server/marketPriceHistory") return { runMarketPriceHistoryCron: result };
        throw Error(`Unexpected route dependency: ${name}`);
      } });
    return { GET: sandbox.exports.GET, exports: sandbox.exports, logged };
  }
  const request = (auth?: string, query = "") => new Request(`https://salapi.app/api/cron/market-price-history${query}`, { headers: auth ? { authorization: auth } : {} });
  const ran: string[] = [];
  const ok = route({ CRON_SECRET: secret }, async () => { ran.push("run"); return { ok: true, requested: 1, points: 48, failed: 0, backlog: 0 }; });
  assert.equal(ok.exports.dynamic, "force-dynamic"); assert.equal(ok.exports.runtime, "nodejs");
  for (const [auth, query] of [[undefined, ""], ["Bearer wrong", ""], [`Bearer ${secret}x`, ""], [`Bearer ${secret}`, "?force=1"]] as const) {
    const response = await ok.GET(request(auth, query));
    assert.equal(response.status, 401);
  }
  assert.deepEqual(ran, []);
  const good = await ok.GET(request(`Bearer ${secret}`));
  assert.equal(good.status, 200); assert.equal(good.headers.get("cache-control"), "no-store");
  assert.deepEqual(await good.json(), { ok: true, requested: 1, points: 48, failed: 0, backlog: 0 });
  for (const env of [{}, { CRON_SECRET: "short" }]) {
    const response = await route(env, async () => { throw Error("never"); }).GET(request(`Bearer ${secret}`));
    assert.equal(response.status, 503); assert.equal((await response.json()).reason, "not-configured");
  }
  const keyless = await route({ CRON_SECRET: secret }, async () => ({ ok: false, reason: "not-configured" })).GET(request(`Bearer ${secret}`));
  assert.equal(keyless.status, 503); assert.equal((await keyless.json()).reason, "not-configured");
  const partial = await route({ CRON_SECRET: secret }, async () => ({ ok: false, requested: 3, points: 0, failed: 3, backlog: 0 })).GET(request(`Bearer ${secret}`));
  assert.equal(partial.status, 503);
  const broken = route({ CRON_SECRET: secret }, async () => { throw Error(`provider said ${KEY}`); });
  const thrown = await broken.GET(request(`Bearer ${secret}`));
  assert.equal(thrown.status, 503); assert.doesNotMatch(await thrown.text(), new RegExp(KEY));
});

test("workflow: daily, no permissions, skips when the secret is missing, fails when the server is not configured, never prints it", () => {
  const workflow = read("../../.github/workflows/market-price-history.yml");
  assert.match(workflow, /schedule:\n\s+- cron: '40 17 \* \* \*'/);
  assert.match(workflow, /\npermissions: \{\}\n/);
  assert.match(workflow, /CRON_SECRET: \$\{\{ secrets\.ARISAN_CRON_SECRET \}\}/);
  assert.match(workflow, /https:\/\/salapi\.app\/api\/cron\/market-price-history/);
  assert.doesNotMatch(workflow, /set -x|echo "?\$\{?CRON_SECRET|printf '%s\\n' "\$CRON_SECRET"/);
  // Run the job's own script with a fake curl: without a secret it exits 0 before any request; with one, a server
  // that is not configured is a notice, a failure is red, and a good answer is green.
  const script = workflow.slice(workflow.indexOf("run: |") + "run: |".length).split("\n").map(line => line.replace(/^ {10}/, "")).join("\n");
  const dir = mkdtempSync(join(tmpdir(), "salapi-price-cron-"));
  writeFileSync(join(dir, "curl"), `#!/usr/bin/env bash
set -euo pipefail
echo called >> "${dir}/calls"
out=""; while [ $# -gt 0 ]; do case "$1" in --output) out="$2"; shift 2;; *) shift;; esac; done
printf '%s' "$FAKE_BODY" > "$out"; printf '%s' "$FAKE_STATUS"
`);
  chmodSync(join(dir, "curl"), 0o755);
  const run = (env: Record<string, string>) => {
    try {
      const output = execFileSync("bash", ["-c", script], { env: { PATH: `${dir}:${process.env.PATH}`, ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { code: 0, output };
    } catch (error) { return { code: (error as { status: number }).status, output: String((error as { stdout?: string }).stdout ?? "") }; }
  };
  const calls = () => { try { return readFileSync(join(dir, "calls"), "utf8").trim().split("\n").length; } catch { return 0; } };
  const missing = run({ CRON_SECRET: "" });
  assert.equal(missing.code, 0); assert.match(missing.output, /::notice::/); assert.equal(calls(), 0);
  const secret = "z".repeat(40);
  // The server says it cannot fill (no CRON_SECRET, CoinGecko key or service role there): red, so an empty table is seen.
  const unconfigured = run({ CRON_SECRET: secret, FAKE_STATUS: "503", FAKE_BODY: '{"ok":false,"reason":"not-configured"}' });
  assert.notEqual(unconfigured.code, 0); assert.match(unconfigured.output, /::error::.*not configured/);
  assert.notEqual(run({ CRON_SECRET: secret, FAKE_STATUS: "503", FAKE_BODY: '{"ok":false,"failed":3}' }).code, 0);
  const green = run({ CRON_SECRET: secret, FAKE_STATUS: "200", FAKE_BODY: '{"ok":true,"requested":1,"points":48,"failed":0,"backlog":0}' });
  assert.match(green.output, /::notice::Market price history: 48 hourly points read, backlog 0 older window\(s\) not yet stored/);
  assert.equal(green.code, 0); assert.doesNotMatch(green.output, new RegExp(secret));
  assert.equal(calls(), 3);
});

test("marketUsdAtTime reads only its own hour, from a decimal string or a number", () => {
  const five = at("2026-12-03T05:00:00Z");
  assert.deepEqual(marketUsdAtTime({ amountStroops: "100000000" }, "0.2500000000", five), { usdUnits: "25000000", source: "market", pricedAt: "2026-12-03T05:00:00.000Z" });
  assert.equal(marketUsdAtTime({ amountStroops: "100000000" }, 0.25, five)?.usdUnits, "25000000");
  assert.equal(marketUsdAtTime({ amountStroops: "100000000" }, "0.25", five + 1), null, "not an hour start");
  assert.equal(marketUsdAtTime({ amountStroops: "100000000" }, "abc", five), null);
  assert.equal(marketUsdAtTime({ amountStroops: "0" }, "0.25", five), null);
});
