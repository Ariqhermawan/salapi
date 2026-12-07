import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { VALUE_UNAVAILABLE, atTimeFigure, dollarsOrUnavailable, xlmNowFigure } from "../lib/xlm-dollars.ts";
import type { MarketPriceResult } from "../lib/market-prices.ts";

// Owner decision (Farrel, 7 Dec 2026): once a viewer's money is USDC, no screen shows an XLM amount except the network
// fee. The root layout decides two flags per request (lib/server/xlmDisplay.ts): `viewer` (usdcForUser) and `catalog`
// (the phase only, [C8]). Both are false in `off` and for a non-owner in `preview`, which therefore read as before.

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(source(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load<T>(path: string, modules: Record<string, unknown>, env: Record<string, string | undefined> = {}): T {
  const exports = {} as T;
  runInNewContext(compile(path), { exports, Error, process: { env }, require(name: string) {
    if (name === "server-only") return {};
    if (Object.hasOwn(modules, name)) return modules[name];
    throw new Error(`Unexpected import ${name} in ${path}`);
  } });
  return exports;
}

const OWNER = "7175a32f-0dbc-4ac3-96cf-b95f1f5fead6";
function flags(env: Record<string, string | undefined>, options: { viewer?: string | null; harness?: "default" | null } = {}) {
  const rollout = load<typeof import("../lib/server/usdcRollout.ts")>("../lib/server/usdcRollout.ts", {}, env);
  const reads = { session: 0 };
  const display = load<typeof import("../lib/server/xlmDisplay.ts")>("../lib/server/xlmDisplay.ts", {
    "@/lib/server/usdcRollout": rollout,
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => options.harness ?? null },
    "@/lib/server/userWallet": { currentUserId: async () => { reads.session += 1; return options.viewer ?? null; } },
  }, env);
  return { display, reads };
}

test("flags: off and a non-owner in preview keep XLM; a preview owner and everyone in default read dollars", async () => {
  const off = flags({});
  assert.deepEqual({ ...await off.display.xlmDisplayFlags() }, { viewer: false, catalog: false });
  assert.equal(off.reads.session, 0, "off never reads the session");

  const preview = { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: OWNER };
  const stranger = flags(preview, { viewer: "someone-else" });
  assert.deepEqual({ ...await stranger.display.xlmDisplayFlags() }, { viewer: false, catalog: false });
  const guest = flags(preview, { viewer: null });
  assert.deepEqual({ ...await guest.display.xlmDisplayFlags() }, { viewer: false, catalog: false });
  const owner = flags(preview, { viewer: OWNER });
  assert.deepEqual({ ...await owner.display.xlmDisplayFlags() }, { viewer: true, catalog: false }, "public lists stay phase-only [C8]");
  assert.equal(owner.reads.session, 1);

  const flipped = flags({ SALAPI_USDC_ROLLOUT: "default" }, { viewer: null });
  assert.deepEqual({ ...await flipped.display.xlmDisplayFlags() }, { viewer: true, catalog: true });
  assert.equal(flipped.reads.session, 0, "default never reads the session");

  const harness = flags({}, { harness: "default" });
  assert.deepEqual({ ...await harness.display.xlmDisplayFlags() }, { viewer: true, catalog: true }, "the E2E harness cookie [C21]");
});

test("the root layout decides the flags on the server and provides them to every screen", () => {
  const layout = source("../app/layout.tsx");
  assert.match(layout, /const xlmDisplay = await xlmDisplayFlags\(\);/);
  assert.match(layout, /<XlmDisplayProvider viewer=\{xlmDisplay\.viewer\} catalog=\{xlmDisplay\.catalog\}>/);
  const provider = source("../components/XlmDisplayProvider.tsx");
  assert.match(provider, /createContext<Flags>\(\{ viewer: false, catalog: false \}\)/, "no provider is today's display");
});

test("[C8] nothing public or edge-cached reads the per-viewer flags", () => {
  const root = new URL("../app/api/public/", import.meta.url).pathname;
  const files: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else files.push(path); } };
  walk(root);
  assert.ok(files.length > 0);
  for (const file of files) assert.doesNotMatch(readFileSync(file, "utf8"), /xlmDisplay|XlmDisplayProvider|useXlmDollarsOnly/, file);
});

test("past values: read only for a USDC viewer, bounded, and never from today's quote", () => {
  const action = source("../app/xlm-value-actions.ts");
  assert.match(action, /^"use server";/);
  assert.match(action, /if \(!\(await xlmDisplayFlags\(\)\)\.viewer\) return checked\.map\(\(\) => null\);/);
  assert.match(action, /items\.length > MAX_SCREEN_VALUES/);
  const history = source("../lib/server/marketPriceHistory.ts");
  const reader = history.slice(history.indexOf("export async function xlmValuesAtTime"), history.indexOf("/** The page's rows with"));
  assert.match(reader, /readStoredPrices\(/);
  assert.match(reader, /marketUsdAtTime\(/);
  assert.doesNotMatch(reader, /getMarketPrices|marketPrices|quote/i, "the hourly price of the movement's own time only [C16]");
});

const quote = (usd: number): MarketPriceResult => {
  const now = Math.floor(Date.now() / 1000);
  return { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
    xlm: { prices: { usd, php: usd * 58, idr: usd * 16_000, vnd: usd * 25_000 }, updatedAt: now },
    usdc: { prices: { usd: 1, php: 58, idr: 16_000, vnd: 25_000 }, updatedAt: now },
  } } as MarketPriceResult;
};

test("figures: a current total is the ≈ estimate or null; a past movement is its dollars at its time", () => {
  assert.equal(xlmNowFigure("1000000000", quote(0.25), "en"), "≈ $25.00");
  assert.equal(xlmNowFigure(100_000_000n, quote(0.25), "en"), "≈ $2.50");
  assert.equal(xlmNowFigure("0", quote(0.25), "en"), "$0.00", "nothing is exact, no ≈");
  assert.equal(xlmNowFigure("1000000000", { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } as MarketPriceResult, "en"), null);
  for (const bad of ["-1", "1.5", "", null, undefined]) assert.equal(xlmNowFigure(bad as string, quote(0.25), "en"), null, String(bad));

  assert.equal(atTimeFigure("12300000"), "≈ $1.23");
  assert.equal(atTimeFigure("1"), "< $0.01");
  assert.equal(atTimeFigure("0"), "< $0.01", "a real movement never reads $0.00");
  for (const bad of [null, undefined, "", "-5", "1.2"]) assert.equal(atTimeFigure(bad as string), null, String(bad));

  assert.equal(dollarsOrUnavailable("≈ $1.23", "en"), "≈ $1.23");
  assert.equal(dollarsOrUnavailable(undefined, "en"), "…");
  assert.deepEqual((["en", "tl", "id", "vi"] as const).map(locale => dollarsOrUnavailable(null, locale)),
    ["Value unavailable", "Hindi available ang halaga", "Nilai tidak tersedia", "Chưa có giá trị"]);
  for (const text of Object.values(VALUE_UNAVAILABLE)) assert.doesNotMatch(text, /XLM/);
});
