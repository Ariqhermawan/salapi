import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { brotliDecompressSync } from "node:zlib";
import ts from "typescript";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import * as copy from "../lib/i18n/revamp-money.ts";
import * as activityCopyModule from "../lib/i18n/wallet-activity.ts";
import * as activityReceipt from "../lib/activity-receipt.ts";
import * as receiptCopyModule from "../lib/i18n/activity-receipts.ts";
import { activityAmountParts, activityUsdcEquivalent, activityValueAtTime, approximateSignedFigure, filterWalletActivity, signedAmountFigure, spokenAmountFigure } from "../lib/wallet-activity.ts";
import * as money from "../lib/money.ts";
import * as market from "../lib/market-prices.ts";
import * as recipientReview from "../lib/recipient-review.ts";
import { CURRENCY, formatLocal, formatLocalAmount, pesoFromLocal } from "../lib/ui/currency.ts";
import * as stroops from "../lib/format-stroops.ts";
import { authRedirectPath } from "../lib/authRedirect.ts";
import { safeAppFallback } from "../lib/ui/app-navigation.ts";
import { signupReturnPath } from "../lib/referral.ts";
import { PREVIEW_WALLET, PREVIEW_RECIPIENT } from "../lib/local-preview.ts";
import { requireWalletState } from "../lib/wallet-state.ts";
import { receiveCopy } from "../lib/i18n/receive.ts";
import { usdcDepositCopy } from "../lib/i18n/usdc-deposit.ts";
import { receiveDestination, receiveShareData } from "../lib/receive.ts";
import type { AccountDetailsResult } from "../lib/account-details.ts";
import * as contentCopy from "../lib/i18n/circles-content.ts";
import * as adminHost from "../lib/admin-host.ts";
import { entryCopy } from "../lib/i18n/home-entry.ts";
import { walletUiModules } from "./wallet-ui-test-stubs.mts";
import { walletCopy } from "../lib/i18n/wallet-parity.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";
import { localAmountStub } from "./local-amount-stubs.mts";

type Element = { type: unknown; props: Record<string, unknown> };
type Handler = (...args: unknown[]) => unknown;
const compile = (path: string, jsx = false) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
}).outputText;
const usdcModule = {} as { STELLAR_TESTNET_USDC: { issuer: string }; usdcPaymentRequestUri(address: string): string };
runInNewContext(compile("../lib/usdc.ts"), { exports: usdcModule, URLSearchParams, require(name: string) {
  if (name === "./wallet-activity") return { USDC_TESTNET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
  if (instantTapStub(name)) return instantTapStub(name);
  throw Error(`Unexpected USDC helper dependency ${name}`);
} });
const { STELLAR_TESTNET_USDC, usdcPaymentRequestUri } = usdcModule;
const names = ["SendScreen", "ReceiveScreen", "TxDetailScreen", "ActivityScreen", "PaluwaganScreen", "SavingsScreen", "SignInScreen"] as const;
const screens = Object.fromEntries(names.map(name => [name, compile(`../components/screens/${name}.tsx`, true)]));
const helpers = {
  history: compile("../lib/local-preview-history.ts"),
  savings: compile("../lib/savings-preview.ts"),
  paluwagan: compile("../lib/local-preview-paluwagan.ts"),
};
const nodes = (value: unknown): Element[] => {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  // `sub` is the line under the v4.2 AmountCard's figure (quote state, balance, errors).
  return [node, ...nodes(node.props.children), ...nodes(node.props.leading), ...nodes(node.props.trailing), ...nodes(node.props.sub)];
};
const text = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  return value && typeof value === "object" && "props" in value ? text((value as Element).props.children) : "";
};
function dictionary(locale: Locale, key: string, vars?: Record<string, string | number>) {
  const resolve = (value: unknown): string | undefined => key.split(".").reduce<unknown>((current, part) => current && typeof current === "object" ? (current as Record<string, unknown>)[part] : undefined, value) as string | undefined;
  const raw = resolve(DICTS[locale]) ?? resolve(DICTS.en) ?? key;
  return vars ? raw.replace(/\{(\w+)\}/g, (match, name: string) => name in vars ? String(vars[name]) : match) : raw;
}

// Executes real component functions and local helpers, not browser/SDK APIs.
function mount(name: typeof names[number], locale: Locale, options: { preview?: boolean; supabase?: boolean; currency?: Locale; next?: string | null; framed?: boolean; gis?: boolean; hash?: string; denied?: boolean; walletState?: () => Promise<{ ok: false; error: string }>; myHandle?: () => Promise<string | null>; recentRecipients?: string[]; receiveAccount?: () => Promise<AccountDetailsResult> } = {}) {
  const preview = options.preview ?? true;
  const memory = new Map<string, string>();
  const storage = { getItem(key: string) { if (options.denied) throw Error("Isolated denied storage"); return memory.get(key) ?? null; }, setItem(key: string, value: string) { if (options.denied) throw Error("Isolated denied storage"); memory.set(key, value); }, removeItem(key: string) { memory.delete(key); } };
  const calls = { auth: 0, serverWrites: 0, lookups: 0, walletReads: 0, handleReads: 0, receiveReads: 0, navigations: [] as string[], topNavigations: [] as string[], clipboard: [] as string[], cookies: 0, cookieValues: [] as string[], oauthOptions: [] as Record<string, unknown>[] };
  let routeQuery = new URLSearchParams();
  let activityQuery = "";
  const localPreview = { isLocalPreview: preview, PREVIEW_WALLET, PREVIEW_RECIPIENT, localPreviewUsername: () => PREVIEW_WALLET.handle, previewUsdcBalanceCents: () => 241_226 };
  let id = 0;
  const topWindow = { location: { assign: (value: string) => calls.topNavigations.push(value), replace: (value: string) => calls.topNavigations.push(value) } };
  const currentWindow: Record<string, unknown> = {
      location: { origin: "http://localhost:3000", hostname: "localhost", assign: (value: string) => calls.navigations.push(value), replace: (value: string) => calls.navigations.push(value) },
      localStorage: storage, sessionStorage: storage,
      crypto: { randomUUID: () => `00000000-0000-0000-0000-${String(++id).padStart(12, "0")}` },
      addEventListener() {}, removeEventListener() {},
    };
  currentWindow.self = currentWindow;
  currentWindow.top = options.framed ? topWindow : currentWindow;
  const base = { window: currentWindow, sessionStorage: storage, AbortController, AbortSignal, URLSearchParams,
    crypto: { randomUUID: () => `00000000-0000-0000-0000-${String(++id).padStart(12, "0")}` },
    fetch() { return Promise.reject(Error("Network forbidden in localization tests")); } };
  const local: Record<string, Record<string, unknown>> = {};
  for (const [key, source] of Object.entries(helpers)) {
    const exported = {} as Record<string, unknown>;
    runInNewContext(source, { ...base, exports: exported, require(dependency: string) {
      if (dependency === "./local-preview") return localPreview;
      if (dependency === "./money") return money;
      throw Error(`Unstubbed local helper dependency: ${dependency}`);
    } });
    local[key] = exported;
  }
  const slots: unknown[] = [];
  let cursor = 0;
  let effectsRan = false;
  const effects: Handler[] = [];
  const timers: Handler[] = [];
  const transitions: Promise<unknown>[] = [];
  const jsx = (type: unknown, props: Record<string, unknown>) => typeof type === "function" ? type(props) : ({ type, props });
  const icons = new Proxy({}, { get: () => () => null });
  const kit = new Proxy({ T: {}, Ico: icons }, { get(target, key: string) { return key in target ? target[key as keyof typeof target] : key; } });
  const document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {}, get cookie() { return ""; }, set cookie(value: string) { calls.cookies++; calls.cookieValues.push(value); }, getElementById: () => ({ focus() {} }) };
  const component = {} as { default(props?: object): Element };
  const walletUi = walletUiModules(path => calls.navigations.push(path));
  const hooks = {
    useState(initial: unknown) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial; return [slots[index], (value: unknown) => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }]; },
    useRef(initial: unknown) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
    useId: () => "isolated-money-review-title",
    useEffect(fn: Handler) { if (!effectsRan) effects.push(fn); },
    useCallback(fn: Handler) { return fn; },
    useTransition: () => [false, (fn: Handler) => transitions.push(Promise.resolve(fn()))],
  };
  runInNewContext(screens[name], { ...base, exports: component, console, Promise, Intl, document, queueMicrotask,
    navigator: { clipboard: { async writeText(value: string) { calls.clipboard.push(value); } } },
    setTimeout(fn: Handler) { timers.push(fn); return timers.length; }, clearTimeout() {},
    require(dependency: string) {
      if (dependency === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (dependency === "@remixicon/react") return icons;
      if (dependency in walletUi) return walletUi[dependency];
      if (dependency === "react") return hooks;
      const amountField = localAmountStub(dependency, hooks, { currency: options.currency ?? "tl" });
      if (amountField) return amountField;
      if (dependency === "@/components/I18nProvider") return { useT: () => ({ locale, currency: options.currency ?? "tl", t: (key: string, vars?: Record<string, string | number>) => dictionary(locale, key, vars) }) };
      if (dependency === "@/components/XlmDisplayProvider") return { useXlmDollarsOnly: () => false };
      if (dependency === "@/lib/i18n/revamp-money") return copy;
      if (dependency === "@/lib/i18n/receive") return { receiveCopy };
      if (dependency === "@/lib/i18n/usdc-deposit") return { usdcDepositCopy };
      if (dependency === "@/lib/usdc") return { STELLAR_TESTNET_USDC, usdcPaymentRequestUri };
      if (dependency === "@/app/usdc-wallet-actions") return { walletUsdcState: async () => { throw Error("Preview must not read a real wallet"); }, enableWalletUsdc: async () => { throw Error("Preview must not change a real wallet"); },
        // Receive reads the account (and, once it names a wallet, the USDC state) in one server action.
        async receiveWalletState() { calls.receiveReads++; if (!options.receiveAccount) throw Error("Unexpected receive identity read"); const details = await options.receiveAccount(); if (details.ok && details.account.address) throw Error("Unexpected real wallet read"); return { details, usdc: null }; } };
      if (dependency === "@/lib/receive") return { receiveDestination, receiveShareData };
      if (dependency === "@/lib/receive-poster") return { drawReceivePoster: async () => null };
      if (dependency === "@/app/account-details-actions") return { accountDetails() { calls.receiveReads++; if (!options.receiveAccount) throw Error("Unexpected receive identity read"); return options.receiveAccount(); } };
      if (dependency === "@/lib/i18n/wallet-activity") return activityCopyModule;
      if (dependency === "@/lib/i18n/circles-content") return contentCopy;
      if (dependency === "@/lib/activity-receipt") return activityReceipt;
      if (dependency === "@/lib/i18n/activity-receipts") return receiptCopyModule;
      if (dependency === "@/lib/wallet-activity") return { activityAmountParts, activityUsdcEquivalent, activityValueAtTime, approximateSignedFigure, filterWalletActivity, signedAmountFigure, spokenAmountFigure };
      if (dependency === "@/components/AccountAvatar") return { default: "AccountAvatar" };
      if (dependency === "@/lib/ui/usePublicAccountPhotos") return { usePublicAccountPhotos: () => new Map() };
      if (dependency === "@/lib/vault-campaign-cover") return { vaultCircleCover: () => null, donationRowCover: () => null };
      if (dependency === "@/components/ui/MediaImg") return { default: "MediaImg" };
      if (dependency === "./AccountKit") return { useScrolled: () => false };
      if (dependency === "./ActivityReceiptSheet") return { default: "ActivityReceiptSheet" };
      if (dependency === "./TransferActivityDetail") return { default: "TransferActivityDetail" };
      if (dependency === "@/components/web/WebActivity") return { WebActivityRail: "WebActivityRail", WebActivityHistory: "WebActivityHistory",
        WebActivityRailWaiting: "WebActivityRailWaiting", WebActivityHistoryWaiting: "WebActivityHistoryWaiting" };
      if (dependency === "@/components/SessionCookieHint") return { useNoSessionCookie: () => true };
      if (dependency === "@/lib/web-activity") return { activityParty: () => "", WEB_ACTIVITY_FILTERS: {} };
      if (dependency === "@/lib/i18n/web-version") return { webCopy: (_: unknown, phrase: string) => phrase };
      if (dependency === "./PrototypeDoodle") return { default: "PrototypeDoodle" };
      if (dependency === "@/components/web/WebSignInStage") return { default: "WebSignInStage" };
      if (dependency === "@/components/useAccountPhoto") return { useAccountPhoto: () => ({ profile: null }) };
      if (dependency === "@/lib/recipient-review") return recipientReview;
      if (dependency === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: { status: "unavailable", source: "CoinGecko", reason: "preview" } }) };
      if (dependency === "next/navigation") return { useRouter: () => ({
        push(value: string) { calls.navigations.push(value); routeQuery = new URLSearchParams(value.split("?")[1] ?? ""); activityQuery = value.includes("?") ? value.slice(value.indexOf("?") + 1) : ""; },
        replace(value: string) { calls.navigations.push(value); routeQuery = new URLSearchParams(value.split("?")[1] ?? ""); activityQuery = value.includes("?") ? value.slice(value.indexOf("?") + 1) : ""; },
      }), useSearchParams: () => ({ toString: () => activityQuery, get: (key: string) => key === "tab" ? routeQuery.get(key) : key === "next" ? options.next === undefined ? "/vaults" : options.next : new URLSearchParams(activityQuery).get(key) }) };
      if (dependency === "next/image" || dependency === "next/link") return { default: dependency };
      if (dependency === "qrcode.react") return { QRCodeCanvas: "QRCodeCanvas", QRCodeSVG: "QRCodeSVG" };
      if (dependency === "@/components/ui/kit") return kit;
      if (dependency === "@/components/ui/brand") return { SalapiMark: "SalapiMark" };
      if (dependency === "@/components/ui/mascot") return { SalapiMascot: "SalapiMascot" };
      if (dependency === "@/components/ui/SuccessMotion" || dependency === "@/components/ui/TransferMotion" || dependency === "@/components/ui/SubmissionStatusPanel") return { default: dependency };
      if (dependency === "@/lib/ui/useGoBack") return { useGoBack: () => () => calls.navigations.push("back") };
      if (dependency === "@/lib/ui/useReviewRefresh") return { useReviewRefresh: () => {}, reviewStale: () => false };
      if (dependency === "@/lib/analytics") return { track() {}, trackOnce() {}, trackExpected() {}, expectConversion() {}, donationParams: () => ({}) };
      if (dependency === "@/lib/ui/recent-send-recipients") return { listRecentSendRecipients: () => options.recentRecipients ?? [], listRecentSendRecipientWallets: () => ({}), rememberRecentSendRecipient() {} };
      if (dependency === "@/components/AvailableWalletBalance") return { __esModule: true, default: () => null };
      if (dependency === "@/lib/ui/useUnresolvedSubmission") return { useUnresolvedSubmission: () => ({ locked: false, state: { kind: "clear" }, run() { throw Error("Real submission forbidden"); } }) };
      if (dependency === "@/lib/ui/currency") return { CURRENCY, formatLocal, formatLocalAmount, pesoFromLocal };
      if (dependency === "@/lib/format-stroops") return stroops;
      if (dependency === "@/lib/wallet-state") return { requireWalletState };
      if (dependency === "@/lib/money") return money;
      if (dependency === "@/lib/market-prices") return market;
      if (dependency === "@/lib/local-preview") return localPreview;
      if (dependency === "@/lib/local-preview-history") return local.history;
      if (dependency === "@/lib/savings-preview") return local.savings;
      if (dependency === "@/lib/local-preview-paluwagan") return local.paluwagan;
      if (dependency === "@/lib/savings") return { loadGoals() { throw Error("Legacy goal store forbidden"); } };
      if (dependency === "@/lib/authRedirect") return { authRedirectPath };
      if (dependency === "@/lib/ui/app-navigation") return { safeAppFallback };
      if (dependency === "@/lib/inbox") return { newestNotice: () => null, noteInboxLatest() {} };
      if (dependency === "@/lib/admin-host") return adminHost;
      if (dependency === "@/lib/supabase/env") return { supabaseConfigured: () => options.supabase ?? true };
      if (dependency === "@/app/wallet-setup-actions") return { initializeWallet() { calls.serverWrites++; throw Error("Write forbidden"); } };
      if (dependency === "@/app/referral-actions") return { async applySignInReferral() { return null; } };
      if (dependency === "@/lib/referral") return { signupReturnPath };
      if (dependency === "@/lib/i18n/home-entry") return { entryCopy };
      if (dependency === "@/lib/entry-toast") return { markSignInPending: () => undefined };
      // On-page Google sign-in is a separate component (scripts/google-signin.test.mts); here only its wiring.
      if (dependency === "@/components/GoogleSignIn") return {
        default: (props: Record<string, unknown>) => ({ type: "GoogleSignIn", props }),
        googleSignInConfig: () => options.gis ? { clientId: "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com" } : null,
      };
      if (dependency === "@/lib/supabase/client") return { createSupabaseBrowser() {
        calls.auth++;
        if (name === "SignInScreen") return { auth: { async signInWithOAuth(input: { options: Record<string, unknown> }) {
          calls.oauthOptions.push(input.options);
          return { data: { url: "https://gtfgmlfjvahslxhxomac.supabase.co/auth/v1/authorize?provider=google" }, error: null };
        } } };
        if (name === "ReceiveScreen" && !preview) return { auth: {
          async getUser() { return { data: { user: { id: "00000000-0000-4000-8000-000000000001" } }, error: null }; },
          onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
        } };
        throw Error("Auth forbidden in localization tests");
      } };
      if (dependency === "@/app/actions") return { async unresolvedSendReceipt() { return null; }, async lookupRecipient(username: string) { calls.lookups++; return { ok: true, username, address: PREVIEW_RECIPIENT }; }, myHandle() { if (!options.myHandle) throw Error("Unexpected wallet read"); calls.handleReads++; return options.myHandle(); }, walletState() { if (!options.walletState) throw Error("Unexpected wallet read"); calls.walletReads++; return options.walletState(); }, registerUsername() { calls.serverWrites++; throw Error("Write forbidden"); }, prepareUsernameSend() { calls.serverWrites++; throw Error("Write forbidden"); }, confirmUsernameSend() { calls.serverWrites++; throw Error("Write forbidden"); } };
      if (dependency === "@/lib/ui/wallet-activity-read") return { readWalletActivity() { throw Error("Live reads forbidden in local preview"); } };
      if (dependency === "@/lib/ui/watchWalletActivity") return { watchWalletActivity() { throw Error("Live streams forbidden in local preview"); } };
      if (dependency.endsWith(".module.css")) return { default: {} };
      // Receive's GET (app/api/account/receive) answers what its action answers, as the route wraps it.
      if (dependency === "@/lib/ui/private-read") return { readReceiveState: async (owner: string) => {
        calls.receiveReads++; if (!options.receiveAccount) throw Error("Unexpected receive identity read");
        const details = await options.receiveAccount() as { ok: boolean; code?: string; account?: { ownerId: string; address: string | null } };
        if (details.ok && details.account?.address) throw Error("Unexpected real wallet read");
        return details.ok ? { ok: true, ownerId: details.account!.ownerId ?? owner, details, usdc: null } : { ok: false, code: details.code };
      } };
      if (instantTapStub(dependency)) return instantTapStub(dependency);
      throw Error(`Unstubbed screen dependency: ${dependency}`);
    },
  });
  let tree: Element;
  function render() { cursor = 0; tree = component.default({ initialTo: "receiver", hash: options.hash ?? "a".repeat(64) }); return tree; }
  render();
  for (const effect of effects.splice(0)) effect();
  effectsRan = true;
  async function flush() { while (timers.length) timers.shift()!(); while (transitions.length) await Promise.all(transitions.splice(0)); await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); return render(); }
  function find(label: string) { const node = nodes(tree).find(item => text(item.props.children).trim() === label || item.props.title === label); assert.ok(node, `Missing ${name} ${locale} label: ${label}`); return node; }
  function click(label: string) { const node = nodes(tree).find(item => typeof item.props.onClick === "function" && (text(item.props.children).trim() === label || item.props.title === label)); assert.ok(node, `Missing actionable ${name} ${locale} label: ${label}`); assert.notEqual(node.props.disabled, true, `Unexpected disabled ${label}`); (node.props.onClick as Handler)(); return render(); }
  // The v4.2 AmountCard reports its text; a plain input reports an event.
  function change(label: string, value: string) { const node = nodes(tree).find(item => item.props["aria-label"] === label || item.props.id === label); assert.ok(node, `Missing field ${label}`); (node.props.onChange as Handler)(node.type === "AmountCard" ? value : { target: { value } }); return render(); }
  return { calls, memory, local, flush, render, find, click, change, get tree() { return tree!; } };
}

test("all phrase keys preserve English and have complete locale/placeholder translations", () => {
  for (const [key, row] of Object.entries(copy.REVAMP_MONEY_COPY)) {
    assert.equal(copy.moneyText("en", key as copy.RevampMoneyKey), key);
    assert.equal(copy.moneyText(undefined, key as copy.RevampMoneyKey), key);
    for (const translated of row) { assert.ok(translated.trim()); assert.deepEqual(translated.match(/\{\w+\}/g)?.sort() ?? [], key.match(/\{\w+\}/g)?.sort() ?? []); }
  }
  assert.equal(copy.moneyMessage("id", "custom RPC error hash=abc"), "custom RPC error hash=abc");
});

test("the network-fee sponsor's refusals, shown as the server's error on Send and Tip, are translated: a new wording must be too", () => {
  const stellar = readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8");
  const refusals = [...stellar.matchAll(/export const NETWORK_FEE_SPONSOR_\w+ = "([^"]+)";/g)].map(match => match[1]);
  assert.equal(refusals.length, 3);
  for (const refusal of refusals) for (const locale of ["tl", "id", "vi"] as const)
    assert.notEqual(copy.moneyMessage(locale, refusal), refusal, `${locale}: ${refusal}`);
});

test("owned Send accessibility and example username labels cannot regress to fixed English", () => {
  const source = readFileSync(new URL("../components/screens/SendScreen.tsx", import.meta.url), "utf8");
  for (const phrase of ["Back", "Transfer receipt details", "Unresolved Testnet submission", "Transfer review details", "Transfer details", "Quick amounts"]) {
    assert.ok(source.includes(`={m("${phrase}")}`));
    assert.equal(source.includes(`ariaLabel="${phrase}"`) || source.includes(`aria-label="${phrase}"`), false);
  }
  assert.equal(source.includes('={m("Receive")}'), false);
  assert.ok(source.includes('placeholder={m("e.g. jamamam")}'));
  // Send has no username claim of its own: a username is claimed on /username by a signed-in account.
  assert.equal(source.includes("your_username"), false);
});

test("Send shows real recent handles scoped to the signed-in account and fills only the username", async () => {
  const ui = mount("SendScreen", "en", { preview: false, currency: "en", myHandle: async () => "owner_01", recentRecipients: ["maria_s", "jamal_r"] });
  await ui.flush();
  ui.change("send-recipient", "");
  assert.ok(nodes(ui.tree).some(node => node.props["aria-label"] === "Recent recipients" && node.props.role === "group"));
  assert.ok(text(ui.tree).includes(copy.moneyCopy("en")("Recent")));
  const recent = nodes(ui.tree).find(node => node.props["aria-label"] === "@maria_s" && typeof node.props.onClick === "function");
  assert.ok(recent); (recent.props.onClick as Handler)(); ui.render();
  assert.equal(nodes(ui.tree).find(node => node.props.id === "send-recipient")?.props.value, "maria_s");
  assert.equal(ui.calls.serverWrites, 0);
});

test("USD-first Send omits direct XLM entry and keeps an unavailable quote from opening Review", async () => {
  const ui = mount("SendScreen", "en", { preview: false, currency: "en", myHandle: async () => null });
  const reviewButton = () => nodes(ui.tree).find(node => (node.type === "Btn" || node.type === "WalletButton") && text(node.props.children) === "Review transfer")!;
  await ui.flush();
  ui.change("send-amount", "5");
  assert.equal(reviewButton().props.disabled, true);
  ui.find("A fresh CoinGecko quote is unavailable.");
  ui.find("Refresh quote");
  assert.equal(nodes(ui.tree).some(node => text(node).includes("Enter XLM")), false);
  assert.equal(ui.calls.serverWrites, 0);
});

test("production Send keeps the prototype USD contract despite another display-currency preference", async () => {
  const ui = mount("SendScreen", "id", { preview: false, currency: "id", myHandle: async () => "owner_01" });
  await ui.flush();
  const amountCard = nodes(ui.tree).find(node => node.type === "AmountCard");
  assert.ok(amountCard); assert.equal(amountCard.props.label, `${copy.moneyCopy("id")("Amount ·")} USD`);
  assert.equal((amountCard.props.presets as { label: string }[]).map(preset => preset.label).join(""), "$2$5$10$20");
  assert.equal(text(ui.tree).includes("IDR"), false);
  ui.change("send-amount", "5");
  ui.find(copy.moneyCopy("id")("A fresh CoinGecko quote is unavailable."));
  assert.equal(nodes(ui.tree).find(node => (node.type === "Btn" || node.type === "WalletButton") && text(node.props.children) === copy.moneyCopy("id")("Review transfer"))?.props.disabled, true);
  assert.equal(ui.calls.serverWrites, 0);
});

for (const locale of LOCALES) {
  const m = copy.moneyCopy(locale);
  test(`${locale}: Send review/confirmation localizes independently of PHP display and never transfers`, async () => {
    const ui = mount("SendScreen", locale); await ui.flush(); ui.find(dictionary(locale, "send.title"));
    assert.ok(nodes(ui.tree).some(item => item.props.backLabel === m("Back")));
    assert.equal(nodes(ui.tree).some(item => item.props.ariaLabel === m("Receive") || item.props.backLabel === m("Receive")), false);
    for (const label of [m("Transfer details"), m("Quick amounts")]) assert.ok(nodes(ui.tree).some(item => item.props["aria-label"] === label));
    assert.ok(nodes(ui.tree).some(item => item.props.id === "send-recipient" && item.props.placeholder === m("e.g. jamamam")));
    ui.change("send-amount", "100.25"); ui.click(m("Review transfer")); await ui.flush();
    ui.find(m("Confirm local demo")); assert.ok(text(ui.tree).includes("₱100.25"));
    assert.ok(text(ui.tree).includes(m("Testnet forms use fixed demo conversion, not the CoinGecko market estimate. Review the exact XLM before confirming.")));
    ui.click(m("Confirm local demo")); await ui.flush(); ui.find(m("Local transfer demo complete"));
    assert.equal(ui.calls.serverWrites, 0); assert.equal(ui.calls.auth, 0);
    const records = (ui.local.history.listPreviewTransfers as () => { amountStroops: string }[])();
    assert.equal(records.length, 1); assert.equal(records[0].amountStroops, money.moneyInputToStroops({ amount: "100.25", currency: "tl" })!.toString());
  });
  test(`${locale}: Receive localizes preview safety copy and renders the Testnet address QR`, async () => {
    const ui = mount("ReceiveScreen", locale); await ui.flush();
    const deposit = usdcDepositCopy(locale);
    // Receive C4: the preview warning is a title over its line.
    assert.ok(text(ui.tree).includes(`${deposit.previewTitle}${deposit.previewBody}`));
    // Receive49.tsx 73: the code holds the plain address.
    const qr = nodes(ui.tree).find(item => item.type === "QRCodeSVG"); assert.equal(qr?.props.value, PREVIEW_WALLET.address);
    ui.click(walletCopy(locale)("Share")); await ui.flush();
    ui.find(receiveCopy(locale).sharePoster); ui.find(receiveCopy(locale).downloadPoster);
    assert.deepEqual(ui.calls.clipboard, []); assert.equal(ui.calls.auth, 0);
  });
  test(`${locale}: Receive returned wallet failure disables sharing and never fabricates a receive QR`, async () => {
    const ui = mount("ReceiveScreen", locale, { preview: false, receiveAccount: async () => ({ ok: false, code: "unavailable" }) });
    await ui.flush(); ui.find(m("Receive code unavailable"));
    ui.find(m("Your wallet could not be loaded. Reload this page before sharing a receive link."));
    assert.equal(nodes(ui.tree).some(item => item.type === "QRCodeSVG"), false);
    assert.equal(text(ui.tree).includes(m("Loading receive code…")), false);
    assert.equal(ui.find(walletCopy(locale)("Share")).props.disabled, true);
    assert.equal(text(ui.tree).includes(PREVIEW_WALLET.address), false);
    assert.equal(ui.calls.walletReads, 0); assert.equal(ui.calls.handleReads, 0); assert.equal(ui.calls.receiveReads, 1);
    assert.equal(ui.calls.auth, 1); assert.equal(ui.calls.serverWrites, 0);
    assert.deepEqual(ui.calls.clipboard, []); assert.deepEqual(ui.calls.navigations, []);
  });
  test(`${locale}: transaction detail localizes invalid-hash errors without producing an explorer link`, async () => {
    const ui = mount("TxDetailScreen", locale, { hash: "invalid" }); await ui.flush(); ui.find(m("This is not a valid Stellar transaction hash."));
    assert.equal(nodes(ui.tree).filter(item => String(item.props.href ?? "").includes("/tx/")).length, 0);
  });
  test(`${locale}: Activity tabs, empty help and public archive remain localized and separated`, async () => {
    const ui = mount("ActivityScreen", locale); await ui.flush(); ui.find(m("Activity")); ui.find(activityCopyModule.activityCopy(locale)("empty"));
    ui.click(m("Public proof")); await ui.flush(); ui.find(m("Project receipts, not your transactions.")); ui.find(activityCopyModule.activityCopy(locale)("proofCause"));
    // Owner decision, 22 Dec 2026: each row opens its record on the explorer.
    assert.equal(nodes(ui.tree).filter(item => String(item.props.href ?? "").includes("stellar.expert/explorer/testnet/tx/")).length, 2);
    assert.equal(ui.calls.serverWrites, 0);
  });
  test(`${locale}: Paluwagan review/confirm labels retain exact browser-only contributions`, async () => {
    const ui = mount("PaluwaganScreen", locale); await ui.flush(); ui.find(m("Local example"));
    ui.click(m("Review friends' example shares")); await ui.flush(); ui.find(m("Review example contribution")); assert.equal(ui.memory.size, 0);
    ui.click(m("Confirm local simulation")); await ui.flush(); ui.find(m("Example contributions saved for this browser session.")); assert.equal(ui.memory.size, 1);
    assert.equal(ui.calls.serverWrites, 0); assert.equal(ui.calls.auth, 0);
  });
  test(`${locale}: Savings goal review/success/storage errors remain localized with exact target`, async () => {
    const ui = mount("SavingsScreen", locale); await ui.flush(); ui.find(m("Give your goal a name."));
    ui.change(m("Local goal name"), "Locale specimen"); ui.change(m("Local goal target"), "100.25"); ui.click(m("Review local goal")); await ui.flush(); ui.find(m("Check your goal.")); assert.equal(ui.memory.size, 0);
    ui.click(m("Confirm local savings demo")); await ui.flush(); ui.find(m("Local savings demo saved"));
    const result = (ui.local.savings.readSavingsPreview as () => { ok: boolean; value: { goals: { target: string }[] } })(); assert.equal(result.value.goals[0].target, money.moneyInputToStroops({ amount: "100.25", currency: "tl" })!.toString());
    assert.equal(ui.calls.serverWrites, 0); assert.equal(ui.calls.auth, 0);
    const denied = mount("SavingsScreen", locale, { denied: true }); await denied.flush(); denied.find(m("Browser session savings could not be read. Existing data was not reset or overwritten."));
  });
  test(`${locale}: sign-in has an honest localized preview entry and no preview auth calls`, async () => {
    const ui = mount("SignInScreen", locale, { next: "/send?to=receiver" }); await ui.flush(); ui.find(m("Enter local preview"));
    ui.click(m("Enter local preview")); await ui.flush(); assert.deepEqual(ui.calls.navigations, ["/send?to=receiver"]); assert.equal(ui.calls.auth, 0); assert.equal(ui.calls.cookies, 0);
  });
  test(`${locale}: disabled auth setup demo entry preserves safe next without OAuth or session changes`, async () => {
    const ui = mount("SignInScreen", locale, { preview: false, supabase: false, next: "/campaigns?create=1" }); await ui.flush(); ui.find(m("Explore demo"));
    ui.click(m("Explore demo")); await ui.flush(); assert.deepEqual(ui.calls.navigations, ["/campaigns?create=1"]); assert.equal(ui.calls.auth, 0); assert.equal(ui.calls.cookies, 0);
  });
}

test("disabled auth setup demo entry rejects external next targets and does not enable phone authentication", async () => {
  const ui = mount("SignInScreen", "id", { preview: false, supabase: false, next: "//evil.example" }); await ui.flush(); ui.click(copy.moneyText("id", "Explore demo")); await ui.flush();
  assert.deepEqual(ui.calls.navigations, ["/app"]); assert.equal(ui.calls.auth, 0); assert.equal(ui.calls.cookies, 0);
  assert.equal(text(ui.tree).includes(copy.moneyText("id", "Phone sign-in · coming soon")), false);
});

test("Google sign-in from the landing phone frame navigates the top window and returns to the landing root", async () => {
  const ui = mount("SignInScreen", "en", { preview: false, next: null, framed: true }); await ui.flush();
  ui.click("Continue with Google"); await ui.flush();
  assert.equal(ui.calls.cookies, 1);
  assert.match(ui.calls.cookieValues[0], /^salapi_auth_next=%2F;/);
  assert.equal(ui.calls.oauthOptions[0].skipBrowserRedirect, true);
  assert.deepEqual(ui.calls.topNavigations, ["https://gtfgmlfjvahslxhxomac.supabase.co/auth/v1/authorize?provider=google"]);
  assert.deepEqual(ui.calls.navigations, []);
});

test("without a Google Web client id Sign in keeps the redirect button exactly; with one it offers it as the fallback", async () => {
  const plain = mount("SignInScreen", "en", { preview: false, next: "/send" }); await plain.flush();
  assert.equal(nodes(plain.tree).some(node => node.type === "GoogleSignIn"), false);
  assert.equal(plain.find("Continue with Google").type, "button");

  const ui = mount("SignInScreen", "en", { preview: false, gis: true, next: "/send?to=receiver" }); await ui.flush();
  const gis = nodes(ui.tree).find(node => node.type === "GoogleSignIn");
  assert.ok(gis);
  assert.equal(gis.props.next, "/send?to=receiver");
  assert.equal("variant" in gis.props, false, "Sign in is the only place Google's button is drawn");
  assert.equal(text((gis.props.fallback as Element).props.children).trim(), "Continue with Google");
  assert.equal(nodes(ui.tree).some(node => text(node.props.children).trim() === "Continue with Google"), false, "the redirect button is only the fallback");
  // "Other way to sign in with Google" is the unchanged redirect flow.
  (gis.props.onRedirect as Handler)(); await ui.flush();
  assert.equal(ui.calls.oauthOptions.length, 1);
  assert.equal(ui.calls.oauthOptions[0].redirectTo, "http://localhost:3000/auth/callback");
  assert.match(ui.calls.cookieValues[0], /^salapi_auth_next=%2Fsend%3Fto%3Dreceiver;/);

  const unsafe = mount("SignInScreen", "en", { preview: false, gis: true, next: "//evil.example" }); await unsafe.flush();
  assert.equal(nodes(unsafe.tree).find(node => node.type === "GoogleSignIn")!.props.next, "/app");
});

// One table of a woff2, decompressed. `known` is its index in the format's known-tag list: 0 is cmap, 47 is fvar.
const woff2Table = (font: Buffer, known: number): Buffer => {
  assert.equal(font.toString("latin1", 0, 4), "wOF2");
  let p = 48;
  const uint = () => { for (let v = 0, i = 0; i < 5; i++) { const b = font[p++]; v = v * 128 + (b & 0x7f); if (b < 128) return v; } throw Error("UIntBase128"); };
  let at = 0, table: number[] | null = null;
  for (let i = 0; i < font.readUInt16BE(12); i++) {
    const flags = font[p++], tag = flags & 0x3f, version = flags >> 6;
    if (tag === 0x3f) p += 4;
    const length = uint(), stored = (tag === 10 || tag === 11 ? version !== 3 : version !== 0) ? uint() : length;
    if (tag === known) table = [at, stored];
    at += stored;
  }
  assert.ok(table, `known table ${known} is in the font`);
  return brotliDecompressSync(font.subarray(p, p + font.readUInt32BE(20))).subarray(table[0], table[0] + table[1]);
};

// The code points a woff2 maps, read from its own cmap (format 4 subtables: every BMP font has one).
const woff2Cmap = (font: Buffer): Set<number> => {
  const data = woff2Table(font, 0);
  const mapped = new Set<number>();
  for (let i = 0; i < data.readUInt16BE(2); i++) {
    const o = data.readUInt32BE(8 + i * 8);
    if (data.readUInt16BE(o) !== 4) continue;
    const segX2 = data.readUInt16BE(o + 6), ends = o + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let s = 0; s < segX2; s += 2) {
      const start = data.readUInt16BE(starts + s), delta = data.readInt16BE(deltas + s), range = data.readUInt16BE(ranges + s);
      for (let c = start; c <= data.readUInt16BE(ends + s) && c < 0xffff; c++) {
        const raw = range ? data.readUInt16BE(ranges + s + range + (c - start) * 2) : c;
        if (raw && (raw + delta) & 0xffff) mapped.add(c);
      }
    }
  }
  return mapped;
};

test("money signs: ₱, ₫ and ≈ are drawn by a font the app ships, never left to the phone", () => {
  // Tester #18, 19 Dec 2026: Outfit has none of the three, and a phone whose own font has no ₱ drew a box in front of a
  // PHP balance. A small face in the "Outfit Variable" family carries them for every screen on that family.
  const file = (path: string) => readFileSync(new URL(path, import.meta.url));
  assert.equal(["₱", "₫", "≈"].some(sign => woff2Cmap(file("../public/landing/assets/outfit-latin.woff2")).has(sign.codePointAt(0)!)), false, "Outfit still lacks them");
  const font = file("../app/fonts/inter-money-signs.woff2");
  assert.ok(font.length <= 10_000, `${font.length} bytes`);
  const mapped = woff2Cmap(font);
  for (const sign of ["₱", "₫", "≈"]) assert.ok(mapped.has(sign.codePointAt(0)!), `${sign} is in the shipped font`);
  // A re-cut that drops the variable weight axis would draw every sign at one weight, so bold amounts get a thin ₱.
  const fvar = woff2Table(font, 47);
  const axes = Array.from({ length: fvar.readUInt16BE(8) }, (_, i) => fvar.subarray(fvar.readUInt16BE(4) + i * fvar.readUInt16BE(10)));
  const wght = axes.find(axis => axis.toString("latin1", 0, 4) === "wght");
  assert.ok(wght, "the shipped font keeps its wght axis");
  assert.deepEqual([wght.readInt32BE(4) / 65536, wght.readInt32BE(12) / 65536], [100, 900], "the axis spans 100 to 900, as font-weight declares");
  const css = file("../app/fonts/money-signs.css").toString("utf8");
  assert.match(css, /font-family: "Outfit Variable";\s*src: url\("\.\/inter-money-signs\.woff2"\) format\("woff2"\);/);
  assert.match(css, /font-weight: 100 900;/, "bold amounts stay bold");
  assert.match(css, /unicode-range: U\+20AB, U\+20B1, U\+2248;/, "only these three, so it downloads only when one is on the page");
  assert.match(file("../app/layout.tsx").toString("utf8"), /^import "\.\/fonts\/money-signs\.css";$/m, "the root layout loads it on every screen");
});
