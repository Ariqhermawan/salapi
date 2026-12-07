import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { activityStroopsToXlm } from "../lib/wallet-activity.ts";
import type { CampaignDonorEntry, CampaignDonorFeedResult } from "../lib/campaign-donor.ts";
import type { Locale } from "../lib/i18n/config.ts";
import { estimateUsdc, validateMarketPrices, type MarketPriceResult } from "../lib/market-prices.ts";
import { formatIllustrativeUsd } from "../lib/money.ts";
import * as xlmDollars from "../lib/xlm-dollars.ts";

const unavailablePrices: MarketPriceResult = { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" };
function prices(xlmUsd = .25, status: "fresh" | "stale" = "fresh", age = 0): MarketPriceResult {
  const timestamp = Math.floor((Date.now() - age) / 1000);
  return { status, source: "CoinGecko", fetchedAt: timestamp, assets: {
    xlm: { prices: { usd: xlmUsd, php: 14, idr: 4000, vnd: 6250 }, updatedAt: timestamp },
    usdc: { prices: { usd: .5, php: 28, idr: 8000, vnd: 12500 }, updatedAt: timestamp },
  } };
}

const wallet = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const hash = "a".repeat(64);
const entry = (id = "10", anonymous = false): CampaignDonorEntry => ({ id, network: "testnet", campaignId: "1", createdAt: "2026-10-06T02:00:00Z",
  amountStroops: "10000001", asset: "XLM", badge: "confirmed_testnet", anonymous, comment: "A kind comment <script>never executes</script>",
  donor: anonymous ? null : { address: wallet, handle: "confirmed_user", photoUrl: null }, hash: anonymous ? null : hash,
  link: anonymous ? null : `https://stellar.expert/explorer/testnet/tx/${hash}` });
const response = (entries: CampaignDonorEntry[] = [entry()], nextCursor: string | null = null): CampaignDonorFeedResult => ({ ok: true,
  campaignId: "1", entries, nextCursor, anonymityNotice: "Display anonymity is not chain privacy." });
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
async function flush() { for (let n = 0; n < 12; n++) await Promise.resolve(); }
type Effect = { callback: () => void | (() => void); deps: readonly unknown[]; cleanup?: () => void };
type FeedProps = { campaignId: string; refreshKey?: string | number };
const compiled = ts.transpileModule(readFileSync(new URL("../components/CampaignDonorActivity.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
// Executes the real component's hooks, handlers and JSX with isolated server
// actions. This is not browser/Gmail/Supabase E2E evidence.
/** `dollarsOnly`: the viewer's money is USDC (owner decision, 7 Dec 2026); `atTime`: each gift's dollars at its time by
 *  entry id (null: no price from then; absent: still reading). `valued` records what the feed asked to value. */
function setup(locale: Locale = "en", initialPrices: MarketPriceResult = unavailablePrices, dollarsOnly = false,
  atTime: Record<string, string | null> = {}, valued: { stroops: string; at: unknown; enabled: boolean }[] = []) {
  const cells: unknown[] = [], effects = new Map<number, Effect>(), waiting = new Map<number, Effect>();
  const calls: { id: string; cursor: string | undefined; result: ReturnType<typeof deferred<CampaignDonorFeedResult>> }[] = [];
  let index = 0, props: FeedProps = { campaignId: "1" };
  let marketPrices = initialPrices;
  const exports = {} as { default: (props: FeedProps) => React.ReactElement };
  runInNewContext(compiled, { exports, Date, Set, JSON,
    require(name: string) {
      if (name === "react") return {
        useId: () => "fixture-donor-title",
        useState(initial: unknown) { const position = index++; if (!(position in cells)) cells[position] = initial; return [cells[position], (value: unknown) => { cells[position] = typeof value === "function" ? value(cells[position]) : value; }]; },
        useRef(initial: unknown) { const position = index++; return cells[position] ?? (cells[position] = { current: initial }); },
        useEffect(callback: Effect["callback"], deps: readonly unknown[]) { const position = index++, previous = effects.get(position); if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) waiting.set(position, { callback, deps }); },
      };
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name.startsWith("@phosphor-icons/react/dist/csr/")) return new Proxy({ __esModule: true }, {
        get: (_target, key) => key === "__esModule" ? true : () => React.createElement("span", { "data-icon": name.split("/").at(-1), "aria-hidden": true }),
      });
      if (name === "next/image") return { __esModule: true, default: (props: { src: string; alt: string; width: number; height: number }) => React.createElement("img", props) };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: marketPrices }) };
      if (name === "@/lib/market-prices") return { estimateUsdc, validateMarketPrices };
      if (name === "@/lib/money") return { formatIllustrativeUsd };
      if (name === "@/lib/wallet-activity") return { activityStroopsToXlm };
      if (name === "@/components/XlmDisplayProvider") return { useXlmDollarsOnly: () => dollarsOnly };
      if (name === "@/lib/xlm-dollars") return xlmDollars;
      if (name === "@/lib/ui/useXlmValuesAtTime") return { useXlmValuesAtTime(movements: { key: string; stroops: string; at: unknown }[], enabled: boolean) {
        for (const item of movements) valued.push({ stroops: item.stroops, at: item.at, enabled });
        return { figure: (key: string) => key in atTime ? atTime[key] : undefined };
      } };
      if (name === "@/lib/ui/public-read") return { readPublicCampaignDonors(id: string, cursor?: string) { const result = deferred<CampaignDonorFeedResult>(); calls.push({ id, cursor, result }); return result.promise; } };
      if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
      throw Error(`Unexpected import ${name}`);
    },
  });
  function render(next = props) {
    props = next; index = 0; const tree = exports.default(props);
    for (const [position, effect] of waiting) { effects.get(position)?.cleanup?.(); effects.set(position, { ...effect, cleanup: effect.callback() || undefined }); }
    waiting.clear(); return tree;
  }
  function nodes(value: unknown): React.ReactElement<Record<string, unknown>>[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!React.isValidElement<Record<string, unknown>>(value)) return [];
    return [value, ...nodes(value.props.children)];
  }
  function click(text: string) {
    const button = nodes(render()).find(item => item.type === "button" && (item.props.children === text || item.props["aria-label"] === text));
    assert.ok(button, `Button ${text} must be rendered`); return (button.props.onClick as () => unknown)();
  }
  return { render, calls, nodes, click, setPrices(value: MarketPriceResult) { marketPrices = value; }, html: () => renderToStaticMarkup(render()), cleanup() { for (const effect of effects.values()) effect.cleanup?.(); } };
}
async function ready(h: ReturnType<typeof setup>, value = response()) { h.render(); h.calls.at(-1)!.result.resolve(value); await flush(); h.render(); }

test("initial donor loading is neutral and never renders sample donations or empty totals", () => {
  const h = setup(); const html = h.html(); assert.match(html, /Loading confirmed donor records/); assert.doesNotMatch(html, /No confirmed app donor|confirmed_user|View receipt/); assert.equal(h.calls.length, 1);
});
test("real component renders exact XLM, safe username/address and confirmed badge", async () => {
  const h = setup(); await ready(h); const html = h.html(); assert.match(html, /@confirmed_user/); assert.match(html, /1\.0000001/); assert.match(html, /Confirmed Testnet/);
  assert.doesNotMatch(html, /identityBadge/);
  assert.ok(html.includes(wallet)); assert.ok(html.includes(`href="https://stellar.expert/explorer/testnet/tx/${hash}"`)); assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /&lt;script&gt;never executes&lt;\/script&gt;/); assert.doesNotMatch(html, /<script>/);
});

for (const [locale, publicLabel, anonymousLabel] of [
  ["en", "Public donor", "Anonymous"],
  ["id", "Donatur publik", "Anonim"],
  ["tl", "Public na donor", "Anonymous"],
  ["vi", "Người quyên góp công khai", "Ẩn danh"],
] as const) test(`${locale}: a public donor without a username is distinct from an anonymous donor`, async () => {
  const h = setup(locale), publicEntry = entry("10"), anonymousEntry = entry("9", true);
  publicEntry.donor = { ...publicEntry.donor!, handle: null };
  await ready(h, response([publicEntry, anonymousEntry]));
  const html = h.html(), rows = html.match(/<li class="entry">[\s\S]*?<\/li>/g);
  assert.equal(rows?.length, 2);
  assert.ok(rows![0].includes(publicLabel));
  assert.ok(rows![0].includes(wallet));
  assert.ok(rows![0].includes(`https://stellar.expert/explorer/testnet/tx/${hash}`));
  assert.ok(rows![1].includes(anonymousLabel));
  assert.ok(!rows![1].includes("<details"));
  assert.ok(!rows![1].includes(wallet));
  assert.ok(!rows![1].includes(hash));
  assert.doesNotMatch(html, /Supporter|@null|@undefined/);
});
test("wallet is shortened by default and the exact address stays accessible in a collapsed disclosure", async () => {
  const h = setup(); await ready(h); const html = h.html();
  assert.match(html, /<details class="address"><summary/);
  assert.match(html, /<details class="details"><summary/);
  assert.ok(html.includes(`${wallet.slice(0, 6)}…${wallet.slice(-6)}`));
  assert.ok(html.includes(`<code class="fullAddress">${wallet}</code>`));
  assert.doesNotMatch(html, /<details class="address" open/);
  assert.doesNotMatch(html, /<details class="details" open/);
});

test("timeline groups adjacent donation dates without rearranging the receipt order", async () => {
  const h = setup();
  await ready(h, response([
    { ...entry("4"), createdAt: "2026-10-08T12:00:00Z", donor: { ...entry().donor!, handle: "first_donor" } },
    { ...entry("3"), createdAt: "2026-10-08T13:00:00Z", donor: { ...entry().donor!, handle: "second_donor" } },
    { ...entry("2", true), createdAt: "2026-10-07T12:00:00Z" },
    { ...entry("1"), createdAt: "2026-10-08T14:00:00Z", donor: { ...entry().donor!, handle: "late_saved_receipt" } },
  ]));
  assert.equal(h.nodes(h.render()).filter(node => node.type === "h4").length, 3);
  const html = h.html();
  assert.ok(html.indexOf("@first_donor") < html.indexOf("@second_donor"));
  assert.ok(html.indexOf("@second_donor") < html.indexOf("Anonymous"));
  assert.ok(html.indexOf("Anonymous") < html.indexOf("@late_saved_receipt"));
});

test("a donor comment is visible between contribution and confirmation while an absent comment creates no bubble", async () => {
  const h = setup();
  await ready(h, response([{ ...entry(), comment: "Hope this helps." }, { ...entry("9", true), comment: "" }]));
  const html = h.html(), rows = html.match(/<li class="entry">[\s\S]*?<\/li>/g)!;
  assert.equal(rows.length, 2);
  assert.ok(rows[0].indexOf("1.0000001") < rows[0].indexOf("Hope this helps."));
  assert.ok(rows[0].indexOf("Hope this helps.") < rows[0].indexOf("Confirmed Testnet"));
  assert.equal((html.match(/class="comment"/g) ?? []).length, 1);
  assert.ok(!rows[1].includes('class="comment"'));
});
for (const locale of ["en", "id", "tl", "vi"] as const) test(`${locale}: donor estimates use current USDC market prices without losing exact XLM`, async () => {
  const h = setup(locale, prices()); await ready(h); const html = h.html();
  assert.match(html, /1\.0000001/);
  assert.ok(html.includes(locale === "id" || locale === "vi" ? "≈ 0,50 USDC" : "≈ 0.50 USDC"));
  assert.match(html, /CoinGecko/);
});
test("quote refresh changes only the donor estimate and never reloads or mutates donor records", async () => {
  const h = setup("en", prices()); await ready(h); assert.match(h.html(), /≈ 0\.50 USDC/);
  h.setPrices(prices(.5)); const html = h.html();
  assert.match(html, /≈ 1\.00 USDC/); assert.match(html, /1\.0000001/); assert.equal(h.calls.length, 1);
});
test("stale donor estimate is labelled and expired quote disappears while XLM remains", async () => {
  const h = setup("en", prices(.25, "stale", 180_000)); await ready(h);
  assert.match(h.html(), /Last known price/); assert.match(h.html(), /≈ 0\.50 USDC/);
  h.setPrices(prices(.25, "fresh", 301_000)); const html = h.html();
  assert.match(html, /USDC estimate unavailable/); assert.match(html, /1\.0000001/); assert.match(html, /≈ \$0\.11/); assert.doesNotMatch(html, /≈ [0-9,.]+ USDC|Last known price/);
});
test("anonymous component presentation discards even contradictory response identities", async () => {
  const h = setup("en", prices()); const malicious = { ...entry(), anonymous: true, donor: { address: wallet, handle: "confirmed_user", photoUrl: "https://lh3.googleusercontent.com/hidden-photo" } }; await ready(h, response([malicious]));
  const html = h.html(); assert.match(html, /Anonymous/); for (const privateField of [wallet, hash, "confirmed_user", "View receipt"]) assert.ok(!html.includes(privateField));
  assert.match(html, /Identity hidden/); assert.doesNotMatch(html, /Public donor/);
  assert.match(html, /1\.0000001/); assert.match(html, /≈ \$0\.11/);
  assert.doesNotMatch(html, /hidden-photo|class="address"|class="details"/);
});
test("empty app log explains incomplete history instead of claiming no donations", async () => {
  const h = setup(); await ready(h, response([])); const html = h.html(); assert.match(html, /No confirmed app donor records yet/); assert.match(html, /does not mean the cause received no funds/);
});
test("schema/setup error is not rendered as empty ledger and retry uses same campaign", async () => {
  const h = setup(); await ready(h, { ok: false, campaignId: "1", code: "not_configured" }); assert.match(h.html(), /Donor log setup is pending/);
  assert.doesNotMatch(h.html(), /No confirmed app donor records yet/); h.click("Try again"); h.render(); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].id, "1");
  h.calls[1].result.resolve(response()); await flush(); assert.match(h.html(), /confirmed_user/);
});
test("load older uses lossless cursor, merges without duplicates and cannot double-submit", async () => {
  const h = setup(); await ready(h, response([entry("10")], "10"));
  const button = h.nodes(h.render()).find(node => node.type === "button" && node.props.children === "Load older records"); assert.ok(button);
  const click = button.props.onClick as () => unknown;
  click(); click(); assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].cursor, "10"); h.calls[1].result.resolve(response([entry("10"), entry("9", true)], null)); await flush();
  const html = h.html(); assert.match(html, /2 records shown/); assert.equal((html.match(/@confirmed_user/g) ?? []).length, 1); assert.doesNotMatch(html, /Load older records/);
  assert.equal(h.nodes(h.render()).filter(node => node.type === "h4").length, 1, "Adjacent records from the same date share one heading across pages");
});
test("older-page failure preserves confirmed records and retries cursor only", async () => {
  const h = setup(); await ready(h, response([entry("10")], "10")); const pending = h.click("Load older records"); h.calls[1].result.reject(Error("Network failure")); await pending; await flush();
  assert.match(h.html(), /@confirmed_user/); assert.match(h.html(), /temporarily unavailable/); const retry = h.click("Try again"); assert.equal(h.calls[2].cursor, "10");
  h.calls[2].result.resolve(response([entry("9", true)])); await retry; await flush(); assert.match(h.html(), /2 records shown/);
});
test("campaign change suppresses old entries immediately and ignores late response", async () => {
  const h = setup(); h.render(); const old = h.calls[0]; h.render({ campaignId: "2" }); const newer = h.calls[1];
  newer.result.resolve({ ...response([], null), campaignId: "2" }); await flush(); old.result.resolve(response()); await flush(); assert.doesNotMatch(h.html(), /confirmed_user/);
  assert.match(h.html(), /No confirmed app donor records yet/);
});
test("unmount and refresh races cannot restore stale donors", async () => {
  const h = setup(); h.render(); const old = h.calls[0]; h.render({ campaignId: "1", refreshKey: 2 });
  h.calls[1].result.resolve(response([entry("20", true)])); await flush(); old.result.resolve(response()); await flush(); assert.doesNotMatch(h.html(), /confirmed_user/);
  h.cleanup(); h.calls[1].result.resolve(response()); await flush(); assert.doesNotMatch(h.html(), /confirmed_user/);
});
test("wrong campaign response cannot populate donor feed", async () => {
  const h = setup(); await ready(h, { ...response(), campaignId: "2" }); assert.match(h.html(), /temporarily unavailable/); assert.doesNotMatch(h.html(), /confirmed_user/);
});
test("native anonymous disclosure is present in all four locales", async () => {
  for (const locale of ["en", "id", "tl", "vi"] as const) {
    const h = setup(locale); await ready(h, response([entry("10", true)])); const html = h.html(); assert.match(html, /<details class="privacy"><summary>/);
    assert.match(html, /Stellar/); assert.doesNotMatch(html, /confirmed_user/);
  }
});
test("UI has bounded pages and selectable wrapping addresses", () => {
  const source = readFileSync(new URL("../components/CampaignDonorActivity.tsx", import.meta.url), "utf8"), css = readFileSync(new URL("../components/CampaignDonorActivity.module.css", import.meta.url), "utf8");
  assert.match(source, /MAX_VISIBLE = 50/); assert.match(source, /slice\(0, MAX_VISIBLE\)/); assert.match(css, /overflow-wrap: anywhere/);
  assert.match(css, /max-width: 370px/); assert.match(source, /scope === requestedScope/);
});

test("a viewer whose money is USDC sees each gift in its dollars at its time, never XLM or today's quote", async () => {
  const valued: { stroops: string; at: unknown; enabled: boolean }[] = [];
  const h = setup("en", prices(), true, { "10": "≈ $0.26", "9": null }, valued);
  await ready(h, response([entry("10"), entry("9", true), entry("8")]));
  const html = h.html();
  assert.doesNotMatch(html, /XLM/);
  assert.match(html, /Donated <span class="amount">≈ \$0\.26<\/span>/);
  assert.match(html, /Value unavailable/);
  assert.match(html, /…/, "a gift still being valued shows a placeholder, never a figure");
  // Today's quote is never shown for a past gift, and the fixed illustrative rate is gone.
  assert.doesNotMatch(html, /Market reference|USDC estimate|\$0\.11/);
  assert.match(html, /Each donation shows its dollar value at the time it was made/);
  assert.ok(valued.some(item => item.stroops === "10000001" && item.at === "2026-10-06T02:00:00Z" && item.enabled));
});
for (const locale of ["en", "id", "tl", "vi"] as const) test(`${locale}: the dollars-only feed note is translated and names no XLM`, async () => {
  const h = setup(locale, unavailablePrices, true, { "10": null });
  await ready(h);
  const html = h.html();
  assert.doesNotMatch(html, /XLM/);
  assert.ok(html.includes(xlmDollars.VALUE_UNAVAILABLE[locale]));
});
test("a viewer on XLM keeps the exact XLM and the illustrative estimate, and nothing is valued", async () => {
  const valued: { stroops: string; at: unknown; enabled: boolean }[] = [];
  const h = setup("en", prices(), false, {}, valued);
  await ready(h);
  const html = h.html();
  assert.match(html, /1\.0000001 XLM/);
  assert.match(html, /Market reference/);
  assert.ok(valued.every(item => !item.enabled));
});
