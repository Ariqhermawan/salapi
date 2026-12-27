import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { donateTabWord, homeCopy } from "../lib/i18n/revamp-home.ts";
import { entryCopy } from "../lib/i18n/home-entry.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";

const homeToasts: string[] = [];
import { PROTOTYPE_CAUSES } from "../lib/prototype-causes.ts";
import { openHomeCauses, type HomeCauseCatalog } from "../lib/home-campaigns.ts";
import { estimateUsdc, formatMarketValue, validateMarketPrices, type MarketPriceResult } from "../lib/market-prices.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import { arisanAvailability } from "../lib/arisan-availability.ts";
import * as causeSeedContent from "../lib/i18n/cause-seed-content.ts";

type HomeLiveData = {
  guest: boolean;
  handle: string | null;
  handlePending?: boolean;
  wallet: { address: string; pesos: number; nativeStroops?: string; asset?: "USDC"; usdcUnits?: string; xlmAvailableStroops?: string } | null;
  walletLoading: boolean;
  walletError: string;
  vaultBalanceStroops: string | null;
  vaultLoading: boolean;
  catalog: HomeCauseCatalog & { status: "loading" | "ready" | "unavailable" };
  recentDonations?: Map<string, unknown[]> | null;
  usdcSignInGrant?: boolean;
  prices?: MarketPriceResult | null;
  onRetryWallet: () => void;
  onRetryCatalog: () => void;
};

const source = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
// Google's button (its own tests: scripts/google-signin.test.mts) belongs to Sign in only. Stubbed so a Home that drew
// it on the guest card again would show up as data-google-signin in the guest-card test, not as a load error.
let googleConfig: { clientId: string } | null = null;
const googleSignInModule = {
  default: (props: { next: string; fallback: React.ReactNode }) =>
    React.createElement("div", { "data-google-signin": "gis", "data-next": props.next }, props.fallback),
  googleSignInConfig: () => googleConfig,
};
const compileHome = (text: string) => ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const code = compileHome(source);
// Hide balance (lib/ui/hide-balance.ts), Security's and the eye's one choice: the real module, run on the renderer's own
// React and window, so its layout-effect read and its listeners are what Home gets.
const hideBalanceCode = compileHome(readFileSync(new URL("../lib/ui/hide-balance.ts", import.meta.url), "utf8"));
function hideBalanceModule(react: unknown, window: unknown) {
  const exported = {} as Record<string, unknown>;
  runInNewContext(hideBalanceCode, { exports: exported, window, require(name: string) {
    if (name === "react") return react;
    throw new Error(`Unexpected Hide balance dependency: ${name}`);
  } });
  return exported;
}
const icon = () => null;
const icons = new Proxy({}, { get: () => icon });

function render(liveData?: HomeLiveData, homeCode = code, ssr: { prices?: MarketPriceResult; locale?: "en" | "tl" | "id" | "vi" } = {}) {
  const screen = {} as { default: React.ComponentType<{ liveData?: HomeLiveData }> };
  runInNewContext(homeCode, {
    exports: screen,
    require(name: string) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "react-dom") return { createPortal: (node: React.ReactNode) => node };
      if (name === "next/link") return { default: ({ href, children, ...props }: Record<string, unknown>) => React.createElement("a", { href, ...props }, children as React.ReactNode) };
      if (name === "next/image") return { default: (props: Record<string, unknown>) => {
        const { src, alt, width, height, fill, priority, sizes, ...imageProps } = props;
        void fill; void priority; void sizes;
        return React.createElement("img", { src, alt, width, height, ...imageProps });
      } };
      if (name === "next/navigation") return { usePathname: () => "/", useSearchParams: () => new URLSearchParams() };
      if (name === "@remixicon/react") return icons;
      if (name === "@/lib/prototype-causes") return { PROTOTYPE_CAUSES };
      if (name === "@/lib/local-preview") return { previewReferralNoticeIsNew: () => false, previewUsdcBalanceCents: () => 241_226 };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: ssr.locale ?? "en", currency: "en", setCurrency() {} }) };
      if (name === "@/lib/i18n/revamp-home") return { donateTabWord, homeCopy };
      if (name === "@/lib/i18n/home-entry") return { entryCopy };
      if (name === "@/lib/entry-toast") return { showToast: (text: string) => homeToasts.push(text) };
      if (name === "@/lib/format-stroops-display") return { formatXlmDisplay };
      if (name === "@/lib/home-campaigns") return { openHomeCauses };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: ssr.prices ?? { status: "unavailable" } }) };
      if (name === "@/lib/market-prices") return { estimateUsdc, formatMarketValue, validateMarketPrices };
      if (name === "@/lib/usdc-money") return usdcMoney;
      if (name === "@/components/HomeDonationTicker") return { default: (props: Record<string, unknown>) => {
        const causes = props.causes as { id: string; recentDonors?: unknown[] }[];
        const donations = props.donations as Map<string, unknown[]> | null | undefined;
        const live = causes.filter(cause => (donations?.get(cause.id) ?? cause.recentDonors)?.length);
        if (!live.length) return null;
        return React.createElement("div", {
          "data-testid": "home-donation-ticker",
          "data-cause-ids": live.map(cause => cause.id).join(","),
        }, "Recent campaign activity");
      } };
      if (name === "@/components/GoogleSignIn") return googleSignInModule;
      if (name === "@/components/HomeCausePicks") return { default: ({ causes }: { causes: { id: string; title: string }[] }) => React.createElement("div",
        { "data-testid": "home-cause-picks" }, causes.map(cause => React.createElement("a", { key: cause.id, href: `/cause-v1/${cause.id}` }, cause.title))) };
      if (name === "./PrototypeHomeScreen.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
      if (name === "@/lib/arisan-availability") return arisanAvailability(true);
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // The balance figure rolls through MoneyFlow (@number-flow/react); here it is its plain text.
      if (name === "@/components/ui/MoneyFlow") return { default: function MoneyFlow({ value }: { value: string }) { return value; } };
      if (name === "@/components/HomeAccountButton") return { default: () => null };
      if (name === "@/components/HomeLanguageMenu") return { default: () => null };
      if (name === "@/components/HomeTour") return { default: () => null };
      if (name === "@/components/useGoogleDirect") return { useGoogleDirect: () => ({ start: () => false, phase: "idle" }) };
      // The web version's Back and Light/Dark switch (drawn only with `web`, which these renders never pass).
      if (name === "@/components/ui/icons") return { Ico: { back: () => null } };
      if (name === "@/lib/ui/theme-store") return { setThemeChoice() {}, useThemeChoice: () => ({ choice: "light", theme: "light" }) };
      if (name === "@/lib/ui/hide-balance") return hideBalanceModule(React, {});
      if (name === "@/lib/ui/useBackCloses") return { useBackCloses() {} };
      throw new Error(`Unexpected Home dependency: ${name}`);
    },
  });
  return renderToStaticMarkup(React.createElement(screen.default, { liveData }));
}

/** What the browser keeps for each balance currency: the app's one Currency (I18nProvider), or the XLM look over it. */
const kept = (currency: string) => new Map<string, string>(currency === "XLM" ? [["salapi_home_xlm_view.v1", "en"]]
  : [["salapi_currency", ({ PHP: "tl", IDR: "id", VND: "vi" } as Record<string, string>)[currency] ?? "en"]]);

type ElementNode = { type: unknown; props: Record<string, unknown> };
type LiveHomeOptions = { prices?: MarketPriceResult; loading?: boolean; hidden?: boolean; storage?: Map<string, string>; locale?: "en" | "tl" | "id" | "vi" };

function quote(now = Date.now(), xlmUsd = 0.2, usdcUsd = 0.9998): MarketPriceResult {
  const updatedAt = Math.floor(now / 1000);
  return { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { prices: { usd: xlmUsd, php: xlmUsd * 56, idr: xlmUsd * 16_000, vnd: xlmUsd * 25_000 }, updatedAt },
    usdc: { prices: { usd: usdcUsd, php: 55.9888, idr: 15_996.8, vnd: 24_995 }, updatedAt },
  } };
}

function liveData(stroops: string | null = "15000000"): HomeLiveData {
  return {
    guest: false, handle: "edwin", wallet: stroops === null ? null : { address: "GTEST", pesos: 0, nativeStroops: stroops },
    walletLoading: false, walletError: "", vaultBalanceStroops: null, vaultLoading: false,
    catalog: { status: "loading", now: "0", causes: [] }, onRetryWallet() {}, onRetryCatalog() {},
  };
}

function renderInteractive(data: HomeLiveData, options: LiveHomeOptions = {}, homeCode = code) {
  const screen = {} as { default(props: { liveData?: HomeLiveData }): unknown };
  const hooks: unknown[] = [];
  const effectDeps = new Map<number, unknown[] | undefined>();
  let cursor = 0;
  let pendingEffects: (() => void)[] = [];
  const refreshedWith: boolean[] = [];
  const react = {
    useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = typeof initial === "function" ? (initial as () => T)() : initial;
      return [hooks[index] as T, next => { hooks[index] = typeof next === "function" ? (next as (previous: T) => T)(hooks[index] as T) : next; }];
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = { current: initial };
      return hooks[index] as { current: T };
    },
    useMemo<T>(factory: () => T) { cursor++; return factory(); },
    useSyncExternalStore(_subscribe: () => () => void, getSnapshot: () => unknown) { cursor++; return getSnapshot(); },
    useEffect(effect: () => void | (() => void), deps?: unknown[]) {
      const index = cursor++;
      const last = effectDeps.get(index);
      if (effectDeps.has(index) && !(deps && last && deps.some((value, i) => !Object.is(value, last[i])))) return;
      effectDeps.set(index, deps); pendingEffects.push(effect);
    },
    // Run once like useEffect: Hide balance is read in a layout effect (before the first paint); the measuring ones
    // return at once here, with no DOM behind their refs.
    useLayoutEffect(effect: () => void | (() => void), deps?: unknown[]) { react.useEffect(effect, deps); },
  };
  const jsx = (type: unknown, props: Record<string, unknown>, key?: string) => ({ type, props, key });
  let refreshCount = 0;
  const storage = options.storage ?? new Map<string, string>();
  const window = {
    localStorage: {
      getItem: (key: string) => key === "salapi.security.hide-home-balance.v1" && options.hidden && !storage.has(key) ? "1" : storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); }, removeItem: (key: string) => { storage.delete(key); },
    },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    location: { assign() {} }, history: { replaceState() {} },
  };
  runInNewContext(homeCode, {
    exports: screen,
    require(name: string) {
      if (name === "react") return react;
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "react-dom") return { createPortal: (node: unknown) => node };
      if (name === "next/link") return { default: (props: Record<string, unknown>) => jsx("a", props) };
      if (name === "next/image") return { default: (props: Record<string, unknown>) => jsx("img", props) };
      if (name === "next/navigation") return { usePathname: () => "/", useSearchParams: () => new URLSearchParams() };
      if (name === "@remixicon/react") return icons;
      if (name === "@/lib/prototype-causes") return { PROTOTYPE_CAUSES };
      if (name === "@/lib/local-preview") return { previewReferralNoticeIsNew: () => false, previewUsdcBalanceCents: () => 241_226 };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: options.locale ?? "en",
        currency: storage.get("salapi_currency") ?? "en", setCurrency: (picked: string) => { storage.set("salapi_currency", picked); } }) };
      if (name === "@/lib/i18n/revamp-home") return { donateTabWord, homeCopy };
      if (name === "@/lib/i18n/home-entry") return { entryCopy };
      if (name === "@/lib/entry-toast") return { showToast: (text: string) => homeToasts.push(text) };
      if (name === "@/lib/format-stroops-display") return { formatXlmDisplay };
      if (name === "@/lib/home-campaigns") return { openHomeCauses };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({
        prices: options.prices ?? { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" },
        loading: options.loading ?? false,
        refresh: (force: boolean) => { refreshCount++; refreshedWith.push(force); return Promise.resolve(); },
      }) };
      if (name === "@/lib/market-prices") return { estimateUsdc, formatMarketValue, validateMarketPrices };
      if (name === "@/lib/usdc-money") return usdcMoney;
      if (name === "@/components/HomeDonationTicker" || name === "@/components/HomeCausePicks") return { default: () => null };
      if (name === "@/components/GoogleSignIn") return googleSignInModule;
      if (name === "./PrototypeHomeScreen.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
      if (name === "@/lib/arisan-availability") return arisanAvailability(true);
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // The balance figure rolls through MoneyFlow (@number-flow/react); here it is its plain text.
      if (name === "@/components/ui/MoneyFlow") return { default: function MoneyFlow({ value }: { value: string }) { return value; } };
      if (name === "@/components/HomeAccountButton") return { default: () => null };
      if (name === "@/components/HomeLanguageMenu") return { default: () => null };
      if (name === "@/components/HomeTour") return { default: () => null };
      if (name === "@/components/useGoogleDirect") return { useGoogleDirect: () => ({ start: () => false, phase: "idle" }) };
      // The web version's Back and Light/Dark switch (drawn only with `web`, which these renders never pass).
      if (name === "@/components/ui/icons") return { Ico: { back: () => null } };
      if (name === "@/lib/ui/theme-store") return { setThemeChoice() {}, useThemeChoice: () => ({ choice: "light", theme: "light" }) };
      if (name === "@/lib/ui/hide-balance") return hideBalanceModule(react, window);
      if (name === "@/lib/ui/useBackCloses") return { useBackCloses() {} };
      throw new Error(`Unexpected Home dependency: ${name}`);
    },
    window,
  });

  let root: unknown;
  function renderAgain(): unknown {
    cursor = 0;
    pendingEffects = [];
    root = screen.default({ liveData: data });
    const effects = pendingEffects.splice(0);
    if (effects.length) {
      effects.forEach(effect => { effect(); });
      return renderAgain();
    }
    return root;
  }
  return { render: renderAgain, get root() { return root; }, refreshCount: () => refreshCount, refreshedWith: () => refreshedWith };
}

/** Child components the interactive renderer draws in place, because the card's own figures live in them (PR-12, and the
 *  balance's MoneyFlow since 10 Dec 2026). */
const DRAWN_IN_PLACE = new Set(["UsdcFirstBalance", "MoneyFlow"]);

function nodes(root: unknown): ElementNode[] {
  if (!root || typeof root !== "object") return [];
  if (Array.isArray(root)) return root.flatMap(nodes);
  const node = root as Partial<ElementNode>;
  if (!node.props || typeof node.props !== "object") return [];
  if (typeof node.type === "function" && DRAWN_IN_PLACE.has(node.type.name))
    return [node as ElementNode, ...nodes((node.type as (props: Record<string, unknown>) => unknown)(node.props))];
  return [node as ElementNode, ...nodes(node.props.children)];
}

function nodeText(root: unknown): string {
  if (typeof root === "string" || typeof root === "number") return String(root);
  if (Array.isArray(root)) return root.map(nodeText).join("");
  if (!root || typeof root !== "object") return "";
  const { type, props } = root as { type?: unknown; props?: Record<string, unknown> };
  if (props && typeof type === "function" && DRAWN_IN_PLACE.has(type.name)) return nodeText((type as (value: Record<string, unknown>) => unknown)(props));
  return props ? nodeText(props.children) : "";
}

function findNode(root: unknown, predicate: (node: ElementNode) => boolean): ElementNode | undefined {
  return nodes(root).find(predicate);
}

test("local preview renders its sample activity and prototype causes", () => {
  const html = render();
  assert.match(html, /data-testid="prototype-home"/);
  assert.match(html, /SAMPLE/);
  assert.doesNotMatch(html, /href="\/vault"/, "no Disaster Vault card on Home (owner, 23 Dec 2026)");
  assert.match(html, /Bantayan Island/);
  assert.doesNotMatch(html, /data-testid="home-donation-ticker"/);
});

test("live Home passes only open verified Cause v1 data and retains the Testnet wallet", () => {
  const baseCause = { category: "Medical", coverSrc: null, createdAt: "1", fundingDeadline: "200", goal: "100000000", total: "25000000", netTotal: "25000000", recentDonorCount: 0 };
  const html = render({
    guest: false,
    handle: "edwin",
    wallet: { address: "GTEST", pesos: 1000, nativeStroops: "15000000" },
    walletLoading: false,
    walletError: "",
    vaultBalanceStroops: "15000000",
    vaultLoading: false,
    catalog: { status: "ready", now: "100", causes: [
      { ...baseCause, id: "103", title: "Bantayan Testnet relief", recentDonors: [
        { id: "donor-1", amountStroops: "1500000", createdAt: "99", display: { kind: "public_handle", handle: "donor_1" } },
      ] },
      { ...baseCause, id: "104", title: "Expired cause", fundingDeadline: "99" },
      { ...baseCause, id: "105", title: "Fully funded cause", total: "100000000", netTotal: "100000000" },
    ] },
    onRetryWallet() {},
    onRetryCatalog() {},
  });
  assert.match(html, /data-testid="home-dashboard"/);
  assert.match(html, /Welcome, @edwin/);
  assert.doesNotMatch(html, /Welcome to Salapi, @edwin/);
  assert.doesNotMatch(html, /href="\/vault"/, "no Disaster Vault card on Home (owner, 23 Dec 2026)");
  assert.match(html, /class="balanceAmount" data-native-stroops="15000000"/);
  assert.match(html, /data-home-balance="true" data-balance-currency="USDC"/);
  assert.match(html, /Market price unavailable/);
  assert.doesNotMatch(html, /0\.1120489|0\.999532/);
  assert.match(html, /data-testid="home-donation-ticker"[^>]*data-cause-ids="103"/);
    assert.match(html, /data-testid="home-cause-picks"><a href="\/cause-v1\/103">Bantayan Testnet relief/);
  assert.doesNotMatch(html, /Expired cause|Fully funded cause|campaigns\?id=/);
  assert.doesNotMatch(html, /SAMPLE/);
});

test("a signed-in Home never greets as a guest while its @username is still being read", () => {
  const live = { guest: false, handle: null, wallet: null, walletLoading: true, walletError: "", vaultBalanceStroops: null, vaultLoading: true,
    catalog: { status: "loading" }, onRetryWallet() {}, onRetryCatalog() {} } as unknown as HomeLiveData;
  assert.doesNotMatch(render({ ...live, handlePending: true }), /Welcome to Salapi/);
  // Read, and the account has no @username yet: the plain welcome, as before.
  assert.match(render({ ...live, handlePending: false }), /Welcome to Salapi/);
});
test("live Home hands the LIVE strip the Cause v2 donations read after it settled, for the open causes only", () => {
  const baseCause = { category: "Medical", coverSrc: null, createdAt: "1", fundingDeadline: "200", goal: "100000000", total: "25000000", netTotal: "25000000", recentDonorCount: 0 };
  const data = (recentDonations: Map<string, unknown[]> | null) => render({
    guest: true, handle: null, wallet: null, walletLoading: false, walletError: "", vaultBalanceStroops: null, vaultLoading: false,
    catalog: { status: "ready", now: "100", causes: [
      { ...baseCause, id: "v2-29", title: "A water tank" },
      { ...baseCause, id: "v2-28", title: "Closed cause", fundingDeadline: "99" },
    ] },
    recentDonations, onRetryWallet() {}, onRetryCatalog() {},
  });
  const anonymous = { id: "1", amountStroops: "50000000", createdAt: "99", display: { kind: "anonymous" } };
  assert.doesNotMatch(data(null), /data-testid="home-donation-ticker"/, "nothing until the strip's read lands");
  assert.match(data(new Map([["v2-29", [anonymous]], ["v2-28", [anonymous]]])), /data-testid="home-donation-ticker"[^>]*data-cause-ids="v2-29"/);
  assert.doesNotMatch(data(new Map([["v2-28", [anonymous]]])), /data-testid="home-donation-ticker"/, "a cause Home does not show never runs on the strip");
});

test("guest wallet actions route through sign in and never render a wallet value", () => {
  const html = render({
    guest: true,
    handle: null,
    wallet: null,
    walletLoading: false,
    walletError: "",
    vaultBalanceStroops: null,
    vaultLoading: false,
    catalog: { status: "loading", now: "0", causes: [] },
    onRetryWallet() {},
    onRetryCatalog() {},
  });
  assert.match(html, /Guest account/);
  assert.match(html, /Welcome to Salapi/);
  assert.match(html, /href="\/signin\?next=%2Fsend"/);
  assert.doesNotMatch(html, /data-home-balance|Balance shown in/);
  assert.doesNotMatch(html, /data-testid="home-donation-ticker"/);
});

test("guest card always shows Salapi's own Sign in with Google pill, never Google's button, configured or not", () => {
  const guest = { guest: true, handle: null, wallet: null, walletLoading: false, walletError: "", vaultBalanceStroops: null, vaultLoading: false,
    catalog: { status: "loading" as const, now: "0", causes: [] }, onRetryWallet() {}, onRetryCatalog() {} };
  const pill = /<a href="\/signin\?next=%2Fapp"[^>]*>Sign in with Google<\/a>/;
  try {
    for (const config of [null, { clientId: "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com" }]) {
      googleConfig = config;
      const html = render(guest);
      assert.match(html, /<strong>Guest account<\/strong><a href="\/signin\?next=%2Fapp"/, "the pill sits right under Guest account");
      assert.match(html, pill);
      // GIS draws a personalised "Continue as <name> · <email>" box for a returning browser: never on Home.
      assert.doesNotMatch(html, /data-google-signin|Continue as|Continue with Google/);
    }
    assert.doesNotMatch(render(liveData()), /data-google-signin|Guest account/);
  } finally {
    googleConfig = null;
  }
  // Home neither imports the GIS component nor loads Google's script, so first paint stays as light as before.
  assert.doesNotMatch(source, /@\/components\/GoogleSignIn|google-identity|accounts\.google\.com|renderButton/);
  for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(homeCopy(locale, "Sign in with Google"), "Sign in with Google", locale);
});

test("signed-in Home uses exact wallet stroops, live USDC estimates, and the source price sheet", () => {
  const h = renderInteractive(liveData(), { prices: quote() });
  let root = h.render();
  const balance = findNode(root, node => node.props["data-home-balance"] !== undefined);
  assert.equal(balance?.props["data-balance-currency"], "USDC");
  // The figure stands beside its USDC chip with no "$": the chip names the unit (source `Home08`).
  assert.equal(nodeText(balance), "≈ 0.30");
  assert.equal(findNode(root, node => node.props["data-native-stroops"] === "15000000")?.props["data-native-stroops"], "15000000");
  assert.ok(findNode(root, node => node.props["aria-label"] === "Balance shown in USDC. Change"));

  const details = findNode(root, node => node.type === "button" && node.props["aria-label"] === "Price details");
  assert.ok(details);
  (details!.props.onClick as () => void)();
  root = h.render();
  const sheet = findNode(root, node => node.props.title === "Prices");
  assert.ok(sheet);
  assert.match(nodeText(sheet), /Current market prices/);
  assert.match(nodeText(sheet), /\$0\.200000/);
  assert.match(nodeText(sheet), /\$0\.999800/);
  assert.match(nodeText(sheet), /Updated/);
  assert.ok(findNode(sheet, node => node.props.href === "https://www.coingecko.com" && node.props.rel === "noopener noreferrer"));
  assert.ok(findNode(sheet, node => node.props.role === "img" && node.props["aria-label"] === "CoinGecko"));
  assert.match(nodeText(sheet), /USDC and local currency values are estimates/);
  assert.match(nodeText(sheet), /This wallet holds Testnet XLM, not USDC/);
  assert.doesNotMatch(nodeText(sheet), /0\.1120489|0\.999532/);
});

test("zero balance keeps a real zero and the empty balance caption", () => {
  const root = renderInteractive(liveData("0")).render();
  const balance = findNode(root, node => node.props["data-home-balance"] !== undefined);
  assert.equal(nodeText(balance), "≈ 0.00");
  assert.match(nodeText(root), /Add money to send or withdraw\./);
  assert.equal(findNode(root, node => node.type === "button" && node.props["aria-label"] === "Price details"), undefined);
  const html = render(liveData("0"));
  assert.match(html, /<button type="button" class="action" aria-label="Withdraw" disabled="">/);
  assert.match(html, /<button type="button" class="action" aria-label="Send" disabled="">/);
  assert.match(html, /<a href="\/topup" class="action"/);
  assert.match(html, /<a href="\/receive" class="action"/);
});

test("K11: the eye after Total balance hides and shows the figure with Security's one Hide balance choice", () => {
  const storage = new Map<string, string>();
  const h = renderInteractive(liveData(), { hidden: true, prices: quote(), storage });
  let root = h.render();
  const eye = () => findNode(root, node => node.props["data-testid"] === "home-balance-eye")!;
  // Hidden (Security's switch was on): no figure, the eye pressed, an XLM wallet still finds the switch in Security.
  assert.equal(eye().props["aria-label"], "Hide balance");
  assert.equal(eye().props["aria-pressed"], true);
  assert.equal(findNode(root, node => node.props["data-home-balance"] !== undefined), undefined);
  assert.equal(nodeText(findNode(root, node => node.props["data-home-balance-hidden"] !== undefined)), "•••••");
  assert.match(nodeText(findNode(root, node => node.props.href === "/you/security")), /Hidden\. Show it in Security/);
  // A tap shows it again and keeps that in the one stored choice Security's switch reads.
  (eye().props.onClick as () => void)();
  root = h.render();
  assert.equal(storage.get("salapi.security.hide-home-balance.v1"), "0");
  assert.equal(eye().props["aria-pressed"], false);
  assert.ok(findNode(root, node => node.props["data-home-balance"] !== undefined));
  // And hides it once more.
  (eye().props.onClick as () => void)();
  root = h.render();
  assert.equal(storage.get("salapi.security.hide-home-balance.v1"), "1");
  assert.equal(findNode(root, node => node.props["data-home-balance"] !== undefined), undefined);
});

test("a balance comes in only where its shimmer was seen: one drawn at once, hidden, or shown again with the eye stays still", () => {
  const card = (root: unknown) => findNode(root, node => String(node.props.className).startsWith("liveBalance"))!.props.className;
  const loading = () => ({ ...liveData(), wallet: null, walletLoading: true });
  const arrived = { wallet: liveData().wallet, walletLoading: false };
  const data = loading(), h = renderInteractive(data, { prices: quote() });
  assert.equal(card(h.render()), "liveBalance");
  Object.assign(data, arrived);
  assert.equal(card(h.render()), "liveBalance sl-arrive");
  // Kept on this device, so drawn at once.
  assert.equal(card(renderInteractive(liveData(), { prices: quote() }).render()), "liveBalance");
  // Hidden all along: the dots do not blink when the figure behind them comes, and the eye shows it as it always did.
  const covered = loading(), hidden = renderInteractive(covered, { prices: quote(), hidden: true });
  hidden.render();
  Object.assign(covered, arrived);
  assert.equal(card(hidden.render()), "liveBalance");
  (findNode(hidden.root, node => node.props["data-testid"] === "home-balance-eye")!.props.onClick as () => void)();
  assert.equal(card(hidden.render()), "liveBalance");
});

test("the page's own quote stands in until the app's is in, and an aged one is no quote", () => {
  const figure = (page: MarketPriceResult | null, app?: MarketPriceResult) => nodeText(findNode(renderInteractive({ ...usdcWallet(), prices: page },
    { loading: !app, prices: app, storage: kept("IDR") }).render(), node => node.props["data-home-balance"] !== undefined));
  assert.equal(figure(null), "Loading price…");
  assert.match(figure(quote()), /\d/);
  assert.equal(figure(quote()), figure(null, quote()), "the same figure the app's own quote gives");
  const app = quote();
  if (app.status !== "unavailable") app.assets.usdc.prices.idr = 17_000;
  assert.equal(figure(quote(), app), figure(null, app), "which wins as soon as it is in");
  assert.notEqual(figure(quote(), app), figure(quote()));
  assert.equal(figure(quote(Date.now() - 24 * 60 * 60_000)), "Loading price…");
});

test("K11: a hidden USDC balance names no amount anywhere on the card, in any currency", () => {
  for (const currency of ["USDC", "PHP", "IDR", "VND"]) {
    for (const wallet of [usdcWallet(), usdcWallet("0")]) {
      const root = renderInteractive(wallet, { hidden: true, prices: quote(), storage: kept(currency) }).render();
      const card = findNode(root, node => node.props.className === "balance");
      const text = nodeText(card);
      assert.doesNotMatch(text, /\d/, `${currency}: ${text}`);
      assert.match(text, /•••••.*Testnet USDC · no real value/);
    }
  }
  // A guest has no balance to hide: no eye.
  const guestRoot = renderInteractive({ ...usdcWallet(), guest: true, handle: null }).render();
  assert.equal(findNode(guestRoot, node => node.props["data-testid"] === "home-balance-eye"), undefined);
});

test("price sheet labels stale quotes and retains their real values and timestamp", () => {
  const fresh = quote();
  const stale = fresh.status === "unavailable" ? fresh : { ...fresh, status: "stale" as const };
  const h = renderInteractive(liveData(), { prices: stale });
  let root = h.render();
  const details = findNode(root, node => node.type === "button" && node.props["aria-label"] === "Price details");
  (details!.props.onClick as () => void)();
  root = h.render();
  const sheet = findNode(root, node => node.props.title === "Prices");
  const status = findNode(sheet, node => node.props["data-price-status"] === "stale");
  assert.equal(nodeText(status), "Last known prices · stale");
  assert.match(nodeText(sheet), /\$0\.200000/);
  assert.match(nodeText(sheet), /Updated/);
  assert.doesNotMatch(nodeText(sheet), /Unavailable/);
});

test("unavailable prices stay unavailable and Home refreshes the shared provider", () => {
  const h = renderInteractive(liveData(), { loading: false });
  let root = h.render();
  const balance = findNode(root, node => node.props["data-home-balance"] !== undefined);
  assert.equal(nodeText(balance), "Market price unavailable");
  const details = findNode(root, node => node.type === "button" && node.props["aria-label"] === "Price details");
  (details!.props.onClick as () => void)();
  root = h.render();
  const sheet = findNode(root, node => node.props.title === "Prices");
  assert.match(nodeText(sheet), /Market prices unavailable/);
  assert.match(nodeText(sheet), /Unavailable/);
  assert.doesNotMatch(nodeText(sheet), /\$0\.00|0\.1120489|0\.999532/);
  const refresh = findNode(sheet, node => node.type === "button" && nodeText(node) === "Refresh prices");
  (refresh!.props.onClick as () => void)();
  assert.equal(h.refreshCount(), 1);
  assert.deepEqual(h.refreshedWith(), [true]);
});

test("live currency selector offers all five source currencies and changes display estimate", () => {
  const h = renderInteractive(liveData(), { prices: quote() });
  let root = h.render();
  const opener = findNode(root, node => node.type === "button" && node.props["aria-label"] === "Balance shown in USDC. Change");
  (opener!.props.onClick as () => void)();
  root = h.render();
  const options = nodes(root).filter(node => node.props.role === "radio");
  assert.equal(options.length, 5);
  assert.deepEqual(options.map(node => nodeText(node).split(" · ")[0]), ["USDC", "XLM", "PHP", "IDR", "VND"]);
  assert.deepEqual(options.map(option => findNode(option, node => typeof node.props.src === "string")?.props.src), [
    "/home-money/usdc.svg", "/home-money/xlm.svg", "/home-money/php.svg", "/home-money/idr.svg", "/home-money/vnd.svg",
  ]);
  for (const currency of ["XLM", "PHP", "IDR", "VND"] as const) {
    const selected = findNode(root, node => node.props["data-home-balance"] !== undefined)?.props["data-balance-currency"];
    const current = findNode(root, node => node.type === "button" && node.props["aria-label"] === `Balance shown in ${selected}. Change`);
    (current!.props.onClick as () => void)();
    root = h.render();
    const choice = nodes(root).find(node => node.props.role === "radio" && nodeText(node).includes(`${currency} ·`));
    (choice!.props.onClick as () => void)();
    root = h.render();
    const balance = findNode(root, node => node.props["data-home-balance"] !== undefined);
    assert.equal(balance?.props["data-balance-currency"], currency);
    if (currency === "XLM") assert.equal(nodeText(balance), "1.50", "two XLM decimals on a browse surface (source xlm(cents, 2))");
    else assert.match(nodeText(balance), /^≈ /);
  }
});

// Ariq, 23 Dec 2026: "ketika saya ganti currency di gambar1, di side bar currency nya ga ikut berubah". The pill kept its
// own currency; now it reads and writes the app's one Currency, so Settings, Send, Donate, tip and Vault always agree.
test("Home's pill is the app's Currency: a pick writes it, and a change elsewhere shows on the card at once", () => {
  assert.doesNotMatch(source, /salapi_home_balance_currency|useSyncExternalStore/, "Home keeps no currency of its own");
  const storage = new Map<string, string>();
  const h = renderInteractive(liveData(), { prices: quote(), storage });
  let root = h.render();
  const opener = findNode(root, node => node.type === "button" && node.props["aria-label"] === "Balance shown in USDC. Change");
  (opener!.props.onClick as () => void)();
  root = h.render();
  const idr = nodes(root).find(node => node.props.role === "radio" && nodeText(node).includes("IDR · Indonesian Rupiah"));
  (idr!.props.onClick as () => void)();
  root = h.render();
  assert.deepEqual([...storage], [["salapi_currency", "id"]], "the pick is the Currency, and nothing else is kept");

  const remounted = renderInteractive(liveData(), { prices: quote(), storage }).render();
  const balance = findNode(remounted, node => node.props["data-home-balance"] !== undefined);
  assert.equal(balance?.props["data-balance-currency"], "IDR");
  assert.match(nodeText(balance), /^≈ /);
  // Settings' Currency changes under a mounted Home (the web version's Settings opens over it): no remount needed.
  const shown = () => findNode(h.render(), node => node.props["data-home-balance"] !== undefined)?.props["data-balance-currency"];
  for (const [picked, pill] of [["vi", "VND"], ["tl", "PHP"], ["en", "USDC"], ["id", "IDR"]]) {
    storage.set("salapi_currency", picked);
    assert.equal(shown(), pill);
  }
});

test("XLM on the pill is only a look of the card: it never changes the Currency, and a new Currency shows over it", () => {
  const storage = kept("IDR");
  const h = renderInteractive(liveData(), { prices: quote(), storage });
  const shown = () => findNode(h.render(), node => node.props["data-home-balance"] !== undefined)?.props["data-balance-currency"];
  const pick = (from: string, to: string) => {
    (findNode(h.render(), node => node.type === "button" && node.props["aria-label"] === `Balance shown in ${from}. Change`)!.props.onClick as () => void)();
    (nodes(h.render()).find(node => node.props.role === "radio" && nodeText(node).includes(`${to} ·`))!.props.onClick as () => void)();
  };
  pick("IDR", "XLM");
  assert.equal(shown(), "XLM");
  assert.equal(storage.get("salapi_currency"), "id", "Settings, Send and Donate stay in rupiah");
  // Kept for the next visit, as before.
  assert.equal(findNode(renderInteractive(liveData(), { prices: quote(), storage }).render(), node => node.props["data-home-balance"] !== undefined)?.props["data-balance-currency"], "XLM");
  storage.set("salapi_currency", "vi");
  assert.equal(shown(), "VND");
  storage.set("salapi_currency", "id");
  assert.equal(shown(), "IDR", "a new Currency ended the XLM look: it does not come back with the old one");
  storage.set("salapi_currency", "vi");
  assert.equal(shown(), "VND");
  pick("VND", "PHP");
  assert.equal(shown(), "PHP");
  assert.deepEqual([...storage], [["salapi_currency", "tl"]]);
});

// ── USDC on Home (USDC migration PR-12) ────────────────────────────────────────────────────────────────────────────

/**
 * Every Home a wallet without USDC can see, as its markup: the server sends such a wallet exactly the fields it sent
 * before PR-12 (scripts/wallet-readiness.test.mts), and the guest card has no grant flag while the phase is `off`.
 */
/** The wallet card and its action row in rendered Home markup. */
function cardMarkup(html: string): string {
  const start = html.indexOf('<section class="balance"');
  const end = html.indexOf("</nav>", start);
  assert.ok(start >= 0 && end > start, "the wallet card and its action row");
  return html.slice(start, end + 6);
}

function offHomeCases(homeCode: string): Record<string, string> {
  const at = (value: string) => value.replace(/[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}:\d{2}\s?[AP]M/g, "<quote time>");
  const tree = (root: unknown): unknown => {
    if (root === null || root === undefined || root === false || root === true) return undefined;
    if (typeof root !== "object") return root;
    if (Array.isArray(root)) return root.map(tree).filter(value => value !== undefined);
    const { type, props } = root as { type: unknown; props: Record<string, unknown> };
    const shown: Record<string, unknown> = {};
    for (const key of Object.keys(props).sort()) {
      const value = props[key];
      if (key === "children" || value === undefined) continue;
      shown[key] = typeof value === "function" ? "[function]" : value;
    }
    const children = tree(props.children);
    return { type: typeof type === "function" ? `<${type.name}>` : type, props: shown,
      ...(children === undefined || (Array.isArray(children) && !children.length) ? {} : { children }) };
  };
  // The wallet card, the action row and the two sheets: the parts PR-12 touches, so unrelated Home work never moves this.
  const card = (html: string) => at(cardMarkup(html));
  const interactive = (data: HomeLiveData, options: LiveHomeOptions = {}, act?: (root: unknown) => void) => {
    const h = renderInteractive(data, options, homeCode);
    let root = h.render();
    if (act) { act(root); root = h.render(); }
    const parts = nodes(root).filter(node => node.props.className === "balance" || node.props.className === "actions"
      || (typeof node.type === "function" && node.type.name === "BottomSheet"));
    assert.ok(parts.length >= 2, "the wallet card and its action row");
    return at(JSON.stringify(parts.map(tree)));
  };
  const openPrices = (root: unknown) => {
    const details = nodes(root).find(node => node.type === "button" && node.props["aria-label"] === "Price details");
    (details!.props.onClick as () => void)();
  };
  // The old pill's own key too, for HOME_OFF_GOLDEN_FROM's older component.
  const withCurrency = (currency: string) => kept(currency).set("salapi_home_balance_currency.v1", currency);
  const guest = { ...liveData(null), guest: true, handle: null };
  const cases: Record<string, string> = {
    "ssr signed-in, prices unavailable": card(render(liveData(), homeCode)),
    "ssr signed-in, fresh prices": card(render(liveData(), homeCode, { prices: quote() })),
    "ssr signed-in, fresh prices, Tagalog": card(render(liveData(), homeCode, { prices: quote(), locale: "tl" })),
    "ssr zero balance": card(render(liveData("0"), homeCode, { prices: quote() })),
    "ssr wallet error": card(render({ ...liveData(null), walletError: "Your wallet balance is unavailable." }, homeCode)),
    "ssr wallet loading": card(render({ ...liveData(null), walletLoading: true }, homeCode)),
    "ssr wallet unread": card(render(liveData(null), homeCode)),
    "ssr guest": card(render(guest, homeCode)),
    "ssr guest, grant flag off": card(render({ ...guest, usdcSignInGrant: false }, homeCode)),
    "tree signed-in, fresh prices": interactive(liveData(), { prices: quote() }),
    "tree price sheet": interactive(liveData(), { prices: quote() }, openPrices),
    "tree price sheet, stale": interactive(liveData(), { prices: { ...quote(), status: "stale" } as MarketPriceResult }, openPrices),
    "tree prices loading": interactive(liveData(), { loading: true }),
    "tree hidden": interactive(liveData(), { prices: quote(), hidden: true }),
    "tree zero": interactive(liveData("0"), { prices: quote() }),
  };
  for (const currency of ["XLM", "PHP", "IDR", "VND"]) cases[`tree currency ${currency}`] = interactive(liveData(), { prices: quote(), storage: withCurrency(currency) });
  return cases;
}

test("a balance that could not be read says so in the reader's language", () => {
  const said = [...readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8").matchAll(/setWalletError\("([^"]+)"\)/g)].map(match => match[1]);
  assert.ok(said.length > 0);
  for (const walletError of new Set(said)) for (const locale of ["tl", "id", "vi"] as const) {
    const card = cardMarkup(render({ ...liveData(null), walletError }, code, { locale }));
    assert.notEqual(homeCopy(locale, walletError), walletError, locale);
    assert.ok(card.includes(homeCopy(locale, walletError)) && !card.includes(walletError), locale);
  }
});

const OFF_GOLDEN = new URL("./prototype-home-off.golden.json", import.meta.url);

test("[off] a wallet without USDC sees Home exactly as before PR-12 (every state, against origin/main's markup)", () => {
  // Regenerate only from the pre-PR-12 component: HOME_OFF_GOLDEN_FROM=<that PrototypeHomeScreen.tsx> node --test this file.
  const from = process.env.HOME_OFF_GOLDEN_FROM;
  if (from) writeFileSync(OFF_GOLDEN, `${JSON.stringify(offHomeCases(compileHome(readFileSync(from, "utf8"))), null, 2)}\n`);
  const golden = JSON.parse(readFileSync(OFF_GOLDEN, "utf8")) as Record<string, string>;
  const current = offHomeCases(code);
  assert.deepEqual(Object.keys(current), Object.keys(golden));
  for (const [name, markup] of Object.entries(golden)) assert.equal(current[name], markup, name);
  // A stray "0" from the server changes nothing either: the held-USDC line is for a balance above zero only.
  const zeroUsdc = { ...liveData(), wallet: { address: "GTEST", pesos: 0, nativeStroops: "15000000", usdcUnits: "0" } };
  assert.equal(cardMarkup(render(zeroUsdc, code, { prices: quote() })), golden["ssr signed-in, fresh prices"]);
});

/** A USDC-first wallet as walletState sends it; null leaves that field out (the server could not read it). */
function usdcWallet(usdcUnits: string | null = "1000000000", xlmAvailableStroops: string | null = "99985000000"): HomeLiveData {
  return { ...liveData("100000000000"), wallet: { address: "GTEST", pesos: 0, nativeStroops: "100000000000", asset: "USDC",
    ...(usdcUnits === null ? {} : { usdcUnits }), ...(xlmAvailableStroops === null ? {} : { xlmAvailableStroops }) } };
}

test("[C10] an XLM-first wallet that holds USDC shows it exactly on the card's second line, in every phase", () => {
  const data = { ...liveData(), wallet: { address: "GTEST", pesos: 0, nativeStroops: "15000000", usdcUnits: "1000000000" } };
  const h = renderInteractive(data, { prices: quote() });
  let root = h.render();
  // The figure is the XLM wallet's, as before; nothing here makes the card USDC-first.
  const balance = findNode(root, node => node.props["data-home-balance"] !== undefined);
  assert.equal(nodeText(balance), "≈ 0.30"); assert.equal(balance?.props["data-balance-asset"], undefined);
  assert.ok(findNode(root, node => node.props["data-native-stroops"] === "15000000"));
  const line = findNode(root, node => node.props["data-home-usdc"] !== undefined);
  assert.equal(line?.props["data-home-usdc"], "1000000000");
  assert.equal(nodeText(line), "Also 100.00 USDC");
  assert.equal(line?.props["aria-label"], undefined, "its own words name it for a screen reader");
  assert.equal(findNode(root, node => node.props["aria-label"] === "Price details"), undefined);
  (line!.props.onClick as () => void)();
  root = h.render();
  const sheet = findNode(root, node => node.props.title === "Prices");
  assert.match(nodeText(sheet), /The USDC this wallet holds is shown exactly/);
  assert.doesNotMatch(nodeText(sheet), /This wallet holds Testnet XLM, not USDC|Network fee balance/);
  // Any amount above zero is shown, a sub-cent one too; the card keeps Send and Withdraw for an XLM wallet with XLM.
  const dust = renderInteractive({ ...data, wallet: { ...data.wallet, usdcUnits: "1" } }, { prices: quote() }).render();
  assert.equal(nodeText(findNode(dust, node => node.props["data-home-usdc"] !== undefined)), "Also < 0.01 USDC");
  const html = render(data, code, { prices: quote() });
  assert.match(html, /<a href="\/send" class="action"/); assert.match(html, /<a href="\/withdraw" class="action"/);
  for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(entryCopy(locale, "Also {amount} USDC"), "Also {amount} USDC", locale);
});

test("a USDC wallet shows exact USDC first, no XLM anywhere, and the same two rows as the XLM card", () => {
  const h = renderInteractive(usdcWallet(), { prices: quote() });
  let root = h.render();
  const balance = findNode(root, node => node.props["data-home-balance"] !== undefined);
  assert.equal(nodeText(balance), "100.00", "exact: no \"≈\" and no \"$\" beside the USDC chip");
  assert.equal(balance?.props["data-balance-asset"], "USDC"); assert.equal(balance?.props["data-balance-currency"], "USDC");
  assert.ok(findNode(root, node => node.props["data-usdc-units"] === "1000000000"));
  assert.equal(findNode(root, node => node.props["data-native-stroops"] !== undefined), undefined);
  const fee = findNode(root, node => node.props["data-home-fee-line"] !== undefined);
  assert.equal(fee?.props["data-home-fee-line"], "99985000000");
  // Owner decision (7 Dec 2026): a USDC user sees no XLM, so the second line names the asset, not a fee balance.
  assert.equal(nodeText(fee), "Testnet USDC · no real value");
  assert.equal(fee?.props["data-fee-low"], undefined);
  (fee!.props.onClick as () => void)();
  root = h.render();
  const sheet = findNode(root, node => node.props.title === "Prices");
  assert.doesNotMatch(nodeText(sheet), /Network fee balance/);
  assert.equal(findNode(sheet, node => node.props["data-home-fee-balance"] !== undefined), undefined);
  assert.match(nodeText(sheet), /Your balance is Circle-issued Testnet USDC, shown exactly/);
  assert.doesNotMatch(nodeText(sheet), /This wallet holds Testnet XLM, not USDC/);
  // Owner decision (7 Dec 2026): no XLM price row, no network-fee balance and no XLM in the note for a USDC wallet.
  assert.equal(findNode(sheet, node => node.props.src === "/home-money/xlm.svg"), undefined);
  assert.doesNotMatch(nodeText(sheet), /XLM/);
  assert.doesNotMatch(nodeText(root), /XLM/);
});

test("a USDC wallet's figure in PHP, IDR and VND is the USDC quote's estimate, and it is never shown in XLM", () => {
  const prices = quote();
  for (const [currency, locale] of [["PHP", "tl"], ["IDR", "id"], ["VND", "vi"]] as const) {
    const root = renderInteractive(usdcWallet(), { prices, storage: kept(currency) }).render();
    assert.equal(nodeText(findNode(root, node => node.props["data-home-balance"] !== undefined)), usdcMoney.formatUsdcLocal(1_000_000_000n, prices, locale));
    // Out of USDC, the second line is the exact USDC.
    assert.equal(nodeText(findNode(root, node => node.props["data-home-fee-line"] !== undefined)), "100.00 USDC");
  }
  assert.equal(usdcMoney.formatUsdcLocal(1_000_000_000n, prices, "tl"), "≈ ₱5,598.88");
  // Owner decision (7 Dec 2026): for a USDC wallet XLM is only the network fee. A saved XLM choice (from before the
  // wallet was USDC) shows the exact USDC instead, and the picker offers no XLM.
  const xlmChoice = renderInteractive(usdcWallet(), { prices, storage: kept("XLM") });
  const xlm = xlmChoice.render();
  const figure = findNode(xlm, node => node.props["data-home-balance"] !== undefined);
  assert.equal(nodeText(figure), "100.00"); assert.equal(figure?.props["data-balance-currency"], "USDC");
  assert.doesNotMatch(nodeText(findNode(xlm, node => node.props["data-usdc-units"] !== undefined)), /XLM|499/);
  (findNode(xlm, node => node.type === "button" && node.props["aria-label"] === "Balance shown in USDC. Change")!.props.onClick as () => void)();
  const options = nodes(xlmChoice.render()).filter(node => node.props.role === "radio");
  assert.deepEqual(options.map(node => nodeText(node).split(" · ")[0]), ["USDC", "PHP", "IDR", "VND"]);
  assert.equal(options[0].props["aria-checked"], true);
  // No quote: the estimate says so; the exact USDC never waits for a quote.
  const noQuote = renderInteractive(usdcWallet(), { storage: kept("PHP") }).render();
  assert.equal(nodeText(findNode(noQuote, node => node.props["data-home-balance"] !== undefined)), "Market price unavailable");
  assert.equal(nodeText(findNode(renderInteractive(usdcWallet()).render(), node => node.props["data-home-balance"] !== undefined)), "100.00");
});

test("a USDC wallet warns below 1 XLM for network fees with no XLM figure, and is empty at 0 USDC", () => {
  const low = renderInteractive(usdcWallet("1000000000", "4200000"), { prices: quote() }).render();
  const lowLine = findNode(low, node => node.props["data-home-fee-line"] !== undefined);
  // Owner decision (7 Dec 2026): the warning names no XLM and never asks for XLM; it sends the user to support.
  assert.equal(nodeText(lowLine), "Network fees are running low. Contact Salapi support."); assert.equal(lowLine?.props["data-fee-low"], true);
  assert.doesNotMatch(nodeText(low), /XLM/);
  // The warning wins over the exact USDC in another currency: it is the one thing to act on.
  const lowPhp = renderInteractive(usdcWallet("1000000000", "4200000"), { prices: quote(), storage: kept("PHP") }).render();
  assert.equal(nodeText(findNode(lowPhp, node => node.props["data-home-fee-line"] !== undefined)), "Network fees are running low. Contact Salapi support.");
  const exactlyOne = renderInteractive(usdcWallet("1000000000", "10000000")).render();
  assert.equal(findNode(exactlyOne, node => node.props["data-home-fee-line"] !== undefined)?.props["data-fee-low"], undefined);
  // Just under 1 XLM is still a warning.
  for (const stroops of ["9999999", "9950000", "9900000"]) {
    const under = renderInteractive(usdcWallet("1000000000", stroops)).render();
    const line = findNode(under, node => node.props["data-home-fee-line"] !== undefined);
    assert.equal(nodeText(line), "Network fees are running low. Contact Salapi support.", stroops); assert.equal(line?.props["data-fee-low"], true);
  }
  // An unread fee figure is no warning and names no XLM: the line is the asset, as for a wallet with enough.
  const unread = renderInteractive(usdcWallet("1000000000", null)).render();
  const unreadLine = findNode(unread, node => node.props["data-home-fee-line"] !== undefined);
  assert.equal(nodeText(unreadLine), "Testnet USDC · no real value"); assert.equal(unreadLine?.props["data-fee-low"], undefined);
  // 0 USDC (before the grant lands): the empty caption, and Send and Withdraw are off, as for an empty XLM wallet.
  const empty = render(usdcWallet("0"), code, { prices: quote() });
  assert.match(empty, /Add money to send or withdraw\./);
  assert.match(empty, /<button type="button" class="action" aria-label="Withdraw" disabled="">/);
  assert.match(empty, /<button type="button" class="action" aria-label="Send" disabled="">/);
  assert.match(empty, /data-balance-asset="USDC"[^>]*>0\.00</);
  // A USDC line the server could not read is unavailable, never a made-up zero or the XLM figure.
  const missing = render(usdcWallet(null), code, { prices: quote() });
  assert.match(missing, /Your wallet balance is unavailable\./);
  assert.doesNotMatch(missing, /data-home-balance/);
  for (const locale of ["tl", "id", "vi"] as const) for (const phrase of ["Testnet USDC · no real value",
    "Network fees are running low. Contact Salapi support."] as const) {
    assert.notEqual(entryCopy(locale, phrase), phrase, `${locale}: ${phrase}`); assert.doesNotMatch(entryCopy(locale, phrase), /XLM/, `${locale}: ${phrase}`);
  }
});

test("[C25] a guest never sees a USDC figure; while USDC rolls out the pill offers 100 Testnet USDC for signing in", () => {
  // Even a guest DTO carrying USDC fields (it never does: the server leaves them out for the demo signer) draws none.
  const guest = { ...usdcWallet(), guest: true, handle: null };
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const off = render(guest, code, { locale });
    assert.match(off, new RegExp(`<a href="/signin\\?next=%2Fapp">${homeCopy(locale, "Sign in with Google")}</a>`));
    const rolling = render({ ...guest, usdcSignInGrant: true }, code, { locale });
    const pill = `<a href="/signin?next=%2Fapp" data-usdc-grant="true"><span>${entryCopy(locale, "Sign in to get 100 Testnet USDC")}</span></a>`;
    assert.ok(rolling.includes(pill), `${locale}: ${rolling.match(/<a href="\/signin\?next=%2Fapp"[^]*?<\/a>/)?.[0]}`);
    for (const html of [off, rolling]) {
      assert.match(html, new RegExp(`<strong>${homeCopy(locale, "Guest account")}</strong>`));
      assert.doesNotMatch(html, /data-home-balance|data-usdc-units|data-home-fee-line|data-home-usdc|100\.00|9,998\.50/);
    }
    if (locale !== "en") assert.notEqual(entryCopy(locale, "Sign in to get 100 Testnet USDC"), "Sign in to get 100 Testnet USDC");
  }
  // The pill is one line in its fixed 36 px height on a 320 or 360 px phone (review of #222): short words in every locale.
  assert.deepEqual((["en", "tl", "id", "vi"] as const).map(locale => entryCopy(locale, "Sign in to get 100 Testnet USDC")),
    ["Sign in to get 100 Testnet USDC", "Mag-sign in: 100 Testnet USDC", "Masuk untuk 100 USDC Testnet", "Đăng nhập: 100 USDC Testnet"]);
  // A signed-in Home never shows the guest offer, flag or not.
  assert.doesNotMatch(render({ ...liveData(), usdcSignInGrant: true }), /Sign in to get 100 Testnet USDC|data-usdc-grant/);
});
