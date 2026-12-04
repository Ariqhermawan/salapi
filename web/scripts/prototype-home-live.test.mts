import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { entryCopy } from "../lib/i18n/home-entry.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";

const homeToasts: string[] = [];
import { PROTOTYPE_CAUSES } from "../lib/prototype-causes.ts";
import { openHomeCauses, type HomeCauseCatalog } from "../lib/home-campaigns.ts";
import { estimateUsdc, formatMarketValue, validateMarketPrices, type MarketPriceResult } from "../lib/market-prices.ts";
import { arisanAvailability } from "../lib/arisan-availability.ts";

type HomeLiveData = {
  guest: boolean;
  handle: string | null;
  wallet: { address: string; pesos: number; nativeStroops?: string } | null;
  walletLoading: boolean;
  walletError: string;
  vaultBalanceStroops: string | null;
  vaultLoading: boolean;
  catalog: HomeCauseCatalog & { status: "loading" | "ready" | "unavailable" };
  recentDonations?: Map<string, unknown[]> | null;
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
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const icon = () => null;
const icons = new Proxy({}, { get: () => icon });

function render(liveData?: HomeLiveData) {
  const screen = {} as { default: React.ComponentType<{ liveData?: HomeLiveData }> };
  runInNewContext(code, {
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
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: "en" }) };
      if (name === "@/lib/i18n/revamp-home") return { homeCopy };
      if (name === "@/lib/i18n/home-entry") return { entryCopy };
      if (name === "@/lib/entry-toast") return { showToast: (text: string) => homeToasts.push(text) };
      if (name === "@/lib/format-stroops-display") return { formatXlmDisplay };
      if (name === "@/lib/home-fit") return { homeFit: () => ({ tier: "full", zoom: 1 }), homeGreetingWraps: () => false };
      if (name === "@/lib/home-campaigns") return { openHomeCauses };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: { status: "unavailable" } }) };
      if (name === "@/lib/market-prices") return { estimateUsdc, formatMarketValue, validateMarketPrices };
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
      throw new Error(`Unexpected Home dependency: ${name}`);
    },
  });
  return renderToStaticMarkup(React.createElement(screen.default, { liveData }));
}

type ElementNode = { type: unknown; props: Record<string, unknown> };
type LiveHomeOptions = { prices?: MarketPriceResult; loading?: boolean; hidden?: boolean; storage?: Map<string, string> };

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

function renderInteractive(data: HomeLiveData, options: LiveHomeOptions = {}) {
  const screen = {} as { default(props: { liveData?: HomeLiveData }): unknown };
  const hooks: unknown[] = [];
  const effectIndexes = new Set<number>();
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
    useEffect(effect: () => void | (() => void)) {
      const index = cursor++;
      if (!effectIndexes.has(index)) { effectIndexes.add(index); pendingEffects.push(effect); }
    },
    useLayoutEffect() { cursor++; },
  };
  const jsx = (type: unknown, props: Record<string, unknown>, key?: string) => ({ type, props, key });
  let refreshCount = 0;
  const storage = options.storage ?? new Map<string, string>();
  runInNewContext(code, {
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
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: "en" }) };
      if (name === "@/lib/i18n/revamp-home") return { homeCopy };
      if (name === "@/lib/i18n/home-entry") return { entryCopy };
      if (name === "@/lib/entry-toast") return { showToast: (text: string) => homeToasts.push(text) };
      if (name === "@/lib/format-stroops-display") return { formatXlmDisplay };
      if (name === "@/lib/home-fit") return { homeFit: () => ({ tier: "full", zoom: 1 }), homeGreetingWraps: () => false };
      if (name === "@/lib/home-campaigns") return { openHomeCauses };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({
        prices: options.prices ?? { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" },
        loading: options.loading ?? false,
        refresh: (force: boolean) => { refreshCount++; refreshedWith.push(force); return Promise.resolve(); },
      }) };
      if (name === "@/lib/market-prices") return { estimateUsdc, formatMarketValue, validateMarketPrices };
      if (name === "@/components/HomeDonationTicker" || name === "@/components/HomeCausePicks") return { default: () => null };
      if (name === "@/components/GoogleSignIn") return googleSignInModule;
      if (name === "./PrototypeHomeScreen.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
      if (name === "@/lib/arisan-availability") return arisanAvailability(true);
      throw new Error(`Unexpected Home dependency: ${name}`);
    },
    window: {
      localStorage: {
        getItem: (key: string) => key === "salapi.security.hide-home-balance.v1" && options.hidden ? "1" : storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); }, removeItem: (key: string) => { storage.delete(key); },
      },
      addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
      location: { assign() {} }, history: { replaceState() {} },
    },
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

function nodes(root: unknown): ElementNode[] {
  if (!root || typeof root !== "object") return [];
  if (Array.isArray(root)) return root.flatMap(nodes);
  const node = root as Partial<ElementNode>;
  if (!node.props || typeof node.props !== "object") return [];
  return [node as ElementNode, ...nodes(node.props.children)];
}

function nodeText(root: unknown): string {
  if (typeof root === "string" || typeof root === "number") return String(root);
  if (Array.isArray(root)) return root.map(nodeText).join("");
  if (!root || typeof root !== "object") return "";
  const props = (root as { props?: Record<string, unknown> }).props;
  return props ? nodeText(props.children) : "";
}

function findNode(root: unknown, predicate: (node: ElementNode) => boolean): ElementNode | undefined {
  return nodes(root).find(predicate);
}

test("local preview renders its sample activity and prototype causes", () => {
  const html = render();
  assert.match(html, /data-testid="prototype-home"/);
  assert.match(html, /SAMPLE/);
  assert.match(html, /href="\/vault"/);
  assert.match(html, /Bantayan Island/);
  assert.doesNotMatch(html, /data-testid="home-donation-ticker"/);
});

test("live Home passes only open verified Cause v1 data and retains the Testnet wallet", () => {
  const baseCause = { category: "Medical", coverSrc: null, createdAt: "1", fundingDeadline: "200", goal: "100000000", netTotal: "25000000", recentDonorCount: 0 };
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
      { ...baseCause, id: "105", title: "Fully funded cause", netTotal: "100000000" },
    ] },
    onRetryWallet() {},
    onRetryCatalog() {},
  });
  assert.match(html, /data-testid="home-dashboard"/);
  assert.match(html, /Welcome, @edwin/);
  assert.doesNotMatch(html, /Welcome to Salapi, @edwin/);
  assert.match(html, /href="\/vault"/);
  assert.match(html, /class="balanceAmount" data-native-stroops="15000000"/);
  assert.match(html, /data-home-balance="true" data-balance-currency="USDC"/);
  assert.match(html, /Market price unavailable/);
  assert.doesNotMatch(html, /0\.1120489|0\.999532/);
  assert.match(html, /data-testid="home-donation-ticker"[^>]*data-cause-ids="103"/);
    assert.match(html, /data-testid="home-cause-picks"><a href="\/cause-v1\/103">Bantayan Testnet relief/);
  assert.doesNotMatch(html, /Expired cause|Fully funded cause|campaigns\?id=/);
  assert.doesNotMatch(html, /SAMPLE/);
});

test("live Home hands the LIVE strip the Cause v2 donations read after it settled, for the open causes only", () => {
  const baseCause = { category: "Medical", coverSrc: null, createdAt: "1", fundingDeadline: "200", goal: "100000000", netTotal: "25000000", recentDonorCount: 0 };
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

test("hidden Home balance links to Security and cannot be revealed from Home", () => {
  const root = renderInteractive(liveData(), { hidden: true, prices: quote() }).render();
  const securityLink = findNode(root, node => node.props.href === "/you/security");
  assert.ok(securityLink);
  assert.match(nodeText(securityLink), /Hidden\. Show it in Security/);
  assert.equal(findNode(root, node => node.props["data-home-balance"] !== undefined), undefined);
  assert.equal(findNode(root, node => node.type === "button" && /Show balance/.test(nodeText(node))), undefined);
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

test("Home balance currency persists across remounts independently of locale", () => {
  const storage = new Map<string, string>();
  const h = renderInteractive(liveData(), { prices: quote(), storage });
  let root = h.render();
  const opener = findNode(root, node => node.type === "button" && node.props["aria-label"] === "Balance shown in USDC. Change");
  (opener!.props.onClick as () => void)();
  root = h.render();
  const idr = nodes(root).find(node => node.props.role === "radio" && nodeText(node).includes("IDR · Indonesian Rupiah"));
  (idr!.props.onClick as () => void)();
  root = h.render();
  assert.equal(storage.get("salapi_home_balance_currency.v1"), "IDR");

  const remounted = renderInteractive(liveData(), { prices: quote(), storage }).render();
  const balance = findNode(remounted, node => node.props["data-home-balance"] !== undefined);
  assert.equal(balance?.props["data-balance-currency"], "IDR");
  assert.match(nodeText(balance), /^≈ /);
});
