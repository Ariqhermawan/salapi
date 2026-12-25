import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { parse, type Declaration, type Rule } from "postcss";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { donateTabWord, homeCopy } from "../lib/i18n/revamp-home.ts";
import { entryCopy } from "../lib/i18n/home-entry.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";
import { arisanAvailability } from "../lib/arisan-availability.ts";
import * as causeSeedContent from "../lib/i18n/cause-seed-content.ts";

const homeToasts: string[] = [];

type LiveData = {
  guest: boolean;
  handle: string | null;
  wallet: { address: string; pesos: number; nativeStroops?: string } | null;
  walletLoading: boolean;
  walletError: string;
  vaultBalanceStroops: string | null;
  vaultLoading: boolean;
  catalog: { causes: []; now: string; status: "loading" | "ready" | "unavailable" };
  onRetryWallet: () => void;
  onRetryCatalog: () => void;
};

import * as hideBalance from "../lib/ui/hide-balance.ts";

const source = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const icon = () => null;
const icons = new Proxy({}, { get: () => icon });

function render(locale: Locale, liveData?: LiveData) {
  const screen = {} as { default: React.ComponentType<{ liveData?: LiveData }> };
  runInNewContext(code, {
    exports: screen,
    require(name: string) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "react-dom") return { createPortal: (node: unknown) => node };
      if (name === "next/link") return { default: ({ href, children, ...props }: Record<string, unknown>) => React.createElement("a", { href, ...props }, children as React.ReactNode) };
      if (name === "next/image") return { default: (props: Record<string, unknown>) => {
        const { src, alt, width, height, fill, priority, sizes, ...imageProps } = props;
        void fill; void priority; void sizes;
        return React.createElement("img", { src, alt, width, height, ...imageProps });
      } };
      if (name === "next/navigation") return { usePathname: () => "/", useSearchParams: () => new URLSearchParams() };
      if (name === "@remixicon/react") return icons;
      if (name === "@/lib/prototype-causes") return { PROTOTYPE_CAUSES: [] };
      if (name === "@/lib/local-preview") return { previewReferralNoticeIsNew: () => false, previewUsdcBalanceCents: () => 241_226 };
      if (name === "@/lib/home-campaigns") return { openHomeCauses: () => [] };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale, currency: "en", setCurrency() {} }) };
      if (name === "@/lib/i18n/revamp-home") return { donateTabWord, homeCopy };
      if (name === "@/lib/i18n/home-entry") return { entryCopy };
      if (name === "@/lib/entry-toast") return { showToast: (text: string) => homeToasts.push(text) };
      if (name === "@/lib/format-stroops-display") return { formatXlmDisplay };
      if (name === "@/lib/home-fit") return { homeFit: () => ({ tier: "full", zoom: 1 }) };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: { status: "unavailable" } }) };
      if (name === "@/lib/market-prices") return {
        formatMarketValue: () => null,
        estimateUsdc: () => null,
        validateMarketPrices: () => ({ status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" }),
      };
      // USDC on Home (PR-12): only a USDC wallet's figures use it; these wallets hold none.
      if (name === "@/lib/usdc-money") return { formatUsdcList: () => { throw new Error("Unexpected USDC figure"); }, formatUsdcLocal: () => null, usdcUnitsToXlmStroopsEstimate: () => null };
      if (name === "@/components/HomeDonationTicker") return { default: () => React.createElement("div") };
      if (name === "@/components/HomeCausePicks") return { default: () => React.createElement("div") };
      if (name === "@/components/GoogleSignIn") return { default: () => null, googleSignInConfig: () => null };
      if (name === "./PrototypeHomeScreen.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
      if (name === "@/lib/arisan-availability") return arisanAvailability(true);
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // The balance figure rolls through MoneyFlow (@number-flow/react); here it is its plain text.
      if (name === "@/components/ui/MoneyFlow") return { default: function MoneyFlow({ value }: { value: string }) { return value; } };
      if (name === "@/components/HomeAccountButton") return { default: () => null };
      if (name === "@/components/HomeLanguageMenu") return { default: () => null };
      if (name === "@/components/HomeTour") return { default: () => null };
      // The guest pill signs in from Home where Google can (components/useGoogleDirect); here, as in an in-app browser, it opens Sign in.
      if (name === "@/components/useGoogleDirect") return { useGoogleDirect: () => ({ start: () => false, phase: "idle" }) };
      // The web version's Back and Light/Dark switch (drawn only with `web`, which these renders never pass).
      if (name === "@/components/ui/icons") return { Ico: { back: () => null } };
      if (name === "@/lib/ui/theme-store") return { setThemeChoice() {}, useThemeChoice: () => ({ choice: "light", theme: "light" }) };
      if (name === "@/lib/ui/hide-balance") return hideBalance;
      if (name === "@/lib/ui/useBackCloses") return { useBackCloses() {} };
      throw new Error(`Unexpected Home dependency: ${name}`);
    },
  });
  return renderToStaticMarkup(React.createElement(screen.default, { liveData }));
}

const actions = [
  { href: "/topup", label: "Top up" },
  { href: "/withdraw", label: "Withdraw" },
  { href: "/send", label: "Send" },
  { href: "/receive", label: "Receive" },
];
const actionLinks = (html: string) => [...html.matchAll(/<a\b[^>]*class="action"[^>]*>/g)].map(([tag]) => ({
  label: tag.match(/aria-label="([^"]+)"/)?.[1] ?? "",
  href: tag.match(/href="([^"]+)"/)?.[1] ?? "",
}));
const emptyLiveData = (guest = false, nativeStroops?: string): LiveData => ({
  guest, handle: null, wallet: nativeStroops === undefined ? null : { address: "GTEST", pesos: 0, nativeStroops }, walletLoading: false, walletError: "",
  vaultBalanceStroops: null, vaultLoading: false,
  catalog: { causes: [], now: "0", status: "ready" }, onRetryWallet() {}, onRetryCatalog() {},
});

test("prototype Home exposes four native wallet links in preview and live modes across all locales", () => {
  for (const locale of LOCALES) for (const liveData of [undefined, emptyLiveData()]) {
    const html = render(locale, liveData);
    const rail = html.match(/<nav class="actions" data-locale="([^"]+)" aria-label="([^"]+)"/);
    assert.equal(rail?.[1], locale);
    assert.equal(rail?.[2], homeCopy(locale, "Wallet actions"));
    const links = actionLinks(html);
    assert.deepEqual(links.map(link => link.label), actions.map(action => homeCopy(locale, action.label)));
    assert.deepEqual(links.map(link => link.href), actions.map(action => action.href));
  }
});

test("guest wallet links keep native navigation and route through sign-in", () => {
  const html = render("en", emptyLiveData(true));
  const links = actionLinks(html);
  assert.deepEqual(links.map(link => link.href), actions.map(action => `/signin?next=${encodeURIComponent(action.href)}`));
});

test("zero-balance signed-in wallets disable Withdraw and Send while keeping other actions", () => {
  const html = render("en", emptyLiveData(false, "0"));
  const links = actionLinks(html);
  assert.deepEqual(links.map(link => link.label), ["Top up", "Receive"]);
  assert.deepEqual(links.map(link => link.href), ["/topup", "/receive"]);
  const disabled = [...html.matchAll(/<button\b[^>]*class="action"[^>]*>/g)].map(([tag]) => tag);
  assert.deepEqual(disabled.map(tag => tag.match(/aria-label="([^"]+)"/)?.[1]), ["Withdraw", "Send"]);
  assert.ok(disabled.every(tag => tag.includes('disabled=""')));
});

test("prototype wallet action links remain large enough to tap", () => {
  const css = parse(readFileSync(new URL("../components/screens/PrototypeHomeScreen.module.css", import.meta.url), "utf8"));
  const actionRules: Rule[] = [];
  css.walkRules(rule => { if (rule.selectors.includes(".action")) actionRules.push(rule); });
  const minHeight = (rule: Rule) => rule.nodes.filter((node): node is Declaration => node.type === "decl" && node.prop === "min-height").at(-1)?.value;
  assert.ok(actionRules.some(rule => Number.parseFloat(minHeight(rule) ?? "0") >= 44));
});
