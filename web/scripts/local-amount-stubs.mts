// K10's amount field (lib/ui/useLocalAmount.ts) for the isolated-module tests that compile one screen with a fixed
// dependency map. The hook and its text rules are the real ones, run with the test's own React, Currency and rate, so a
// screen's amounts are the ones the app makes; only the drawn parts (TypeInRow, YouPay) are stand-ins.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { LocalAmount } from "../lib/ui/useLocalAmount.ts";
import * as localText from "../lib/i18n/local-amount.ts";
import * as localAmount from "../lib/local-amount.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as sendAsset from "../lib/send-asset.ts";
import { CURRENCY } from "../lib/ui/currency.ts";
import * as usdcMoney from "../lib/usdc-money.ts";

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const hookCode = compile("../lib/ui/useLocalAmount.ts"), fieldCode = compile("../lib/ui/amount-input.ts");

type Hooks = { useState(initial: unknown): unknown };

function run(code: string, modules: Record<string, unknown>): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  runInNewContext(code, { exports, Date, Math, BigInt, String, requestAnimationFrame() {}, require: (name: string) => {
    if (!(name in modules)) throw Error(`Unexpected dependency ${name} of the amount field`);
    return modules[name];
  } });
  return exports;
}

/** The K10 modules, or undefined for any other name. `react` is the test's hooks, `currency` its Currency setting and
 *  `prices` what its MarketPricesProvider gives; without the last two the screen is in dollars with no rate. */
export function localAmountStub(name: string, react: object, { currency = "en", prices }: { currency?: string; prices?: () => object } = {}): unknown {
  if (name === "@/lib/local-amount") return localAmount;
  if (name === "@/lib/i18n/local-amount") return localText;
  if (name === "@/components/wallet/TypeInRow") return { __esModule: true, default: "TypeInRow" };
  if (name === "@/components/cause/YouPay") return { __esModule: true, default: "YouPay" };
  if (name === "@/lib/ui/amount-input") return run(fieldCode, { "@/lib/local-amount": localAmount });
  if (name !== "@/lib/ui/useLocalAmount") return undefined;
  const hooks = react as Hooks;
  return run(hookCode, {
    // Some harnesses keep a lazy first value as the function itself.
    react: { ...hooks, useState: (initial: unknown) => hooks.useState(typeof initial === "function" ? (initial as () => unknown)() : initial) },
    "@/components/I18nProvider": { useT: () => ({ currency }) },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ loading: false, refresh: async () => {},
      ...(prices?.() ?? { prices: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }) }) },
    "@/lib/local-amount": localAmount, "@/lib/market-prices": marketPrices, "@/lib/send-asset": sendAsset,
    "@/lib/ui/currency": { CURRENCY }, "@/lib/usdc-money": usdcMoney,
  });
}

/** The amount field on its own: `now()` reads it as the screen would, `market` is the rate feed, which a test may change
 *  at any time, and `asked` counts the times it wanted a fresh rate. */
export function amountField(currency: string, prices: unknown, start?: { amount: string; typed: string }) {
  const cells: unknown[] = [];
  let cursor = 0;
  const market = { prices, loading: false }, asked = { refreshes: 0 };
  const react = { useState(initial: unknown) {
    const at = cursor++;
    if (!(at in cells)) cells[at] = initial;
    return [cells[at], (value: unknown) => { cells[at] = typeof value === "function" ? (value as (old: unknown) => unknown)(cells[at]) : value; }];
  } };
  const { useLocalAmount: field } = localAmountStub("@/lib/ui/useLocalAmount", react,
    { currency, prices: () => ({ ...market, refresh: async () => { asked.refreshes++; } }) }) as { useLocalAmount: (enabled: boolean, start?: object) => LocalAmount };
  const read = () => { cursor = 0; return field(true, start); };
  // Twice: a state set while drawing (the first rate's answer) is drawn again, as React does.
  return { market, asked, now: () => { read(); return read(); } };
}
