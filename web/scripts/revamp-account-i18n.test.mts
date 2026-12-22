import test from "node:test";
import * as appShell from "../lib/i18n/app-shell.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { ACCOUNT_COPY, accountCopy, accountText, accountCurrencyName, accountLanguageName, type AccountCopyKey } from "../lib/i18n/revamp-account.ts";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { signupSourceCopy } from "../lib/i18n/signup-source.ts";
import * as campaignDiscoveryCopy from "../lib/i18n/revamp-campaign-discovery.ts";
import { accountPhotoCopy } from "../lib/i18n/account-photo.ts";
import { LOCALES, LOCALE_META, type Locale } from "../lib/i18n/config.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import { CURRENCY, localAmount, formatLocalAmount, pesoFromLocal } from "../lib/ui/currency.ts";
import { PREVIEW_RECIPIENT, PREVIEW_WALLET } from "../lib/local-preview.ts";
import { demoAmountMinor, nextDemoPaymentStatus } from "../lib/provider-demo.ts";
import * as paymentChannels from "../lib/payment-channels.ts";
import { paymentChannelText } from "../lib/i18n/payment-channels.ts";
import { requireWalletState } from "../lib/wallet-state.ts";
import { THEME_CHOICES, themeChoiceName } from "../lib/ui/theme.ts";
import { setThemeChoice, useThemeChoice } from "../lib/ui/theme-store.ts";
import { accountParityCopy } from "../lib/i18n/account-parity.ts";
import { DELETE_ACCOUNT_EMAIL } from "../lib/i18n/account-delete.ts";
import { walletUiModules } from "./wallet-ui-test-stubs.mts";
import { walletCopy } from "../lib/i18n/wallet-parity.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const files = ["PaymentProviderDemo", "TopUpScreen", "WithdrawScreen", "KycTierScreen", "SettingsScreen", "LanguagePickerScreen", "CurrencyPickerScreen", "AppearancePickerScreen"] as const;
type ScreenName = typeof files[number] | "UsdcWithdrawScreen";
const runtimeFiles: readonly ScreenName[] = [...files, "UsdcWithdrawScreen"];
const sources = Object.fromEntries(runtimeFiles.map(name => [name, readFileSync(new URL(`../components/screens/${name}.tsx`, import.meta.url), "utf8")])) as Record<ScreenName, string>;
const codes = Object.fromEntries(runtimeFiles.map(name => [name, ts.transpileModule(sources[name], { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText]));
const copyModule = { accountCopy, accountText, accountCurrencyName, accountLanguageName };
const allowanceModule = { exports: {} as { KYC_TIER_CEILING: Record<number, number> } };
runInNewContext(ts.transpileModule(readFileSync(new URL("../lib/circles/allowance.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: allowanceModule.exports, require: () => ({}) });
const { KYC_TIER_CEILING } = allowanceModule.exports;

function translate(locale: Locale, key: string): string {
  const result = key.split(".").reduce<unknown>((value, part) => value && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined, DICTS[locale]);
  assert.equal(typeof result, "string", `Existing dictionary key must exist: ${locale}/${key}`);
  return result as string;
}

// Render the actual screens with real React SSR. No server action, browser,
// provider, storage, camera or auth boundary is permitted in this harness.
function render(name: ScreenName, locale: Locale, preview = true, props: Record<string, unknown> = {}, mounted?: { hooks: typeof React; walletState: () => Promise<{ ok: false; error: string }> }): string {
  const screen = {} as { default: React.ComponentType<Record<string, unknown>> };
  const forbidden = () => { throw new Error("Unexpected external boundary"); };
  const box = (props: Record<string, unknown>) => React.createElement("div", null, props.leading as React.ReactNode, props.title as React.ReactNode, props.sub as React.ReactNode, props.children as React.ReactNode, props.trailing as React.ReactNode);
  const kit = new Proxy({ T: {}, Ico: new Proxy({}, { get: () => () => null }), Money: (props: Record<string, unknown>) => React.createElement("span", { "data-money-value": String(props.value) }) }, { get(target, key) { return Reflect.get(target, key) ?? box; } });
  // v4.2 wallet pieces render as their own boxes: children and their label-like props, so text stays checkable.
  const walletBox = (props: Record<string, unknown>) => React.createElement("div", null, ...["title", "label", "note", "line", "sub", "heading"].map(key => typeof props[key] === "string" || React.isValidElement(props[key]) ? props[key] as React.ReactNode : null), props.children as React.ReactNode);
  const walletUi = walletUiModules();
  walletUi["@/components/wallet/WalletKit"] = new Proxy(walletUi["@/components/wallet/WalletKit"] as Record<string, unknown>, { get(target, key) { const value = Reflect.get(target, key); return typeof value === "string" ? walletBox : value; } });
  walletUi["@/components/wallet/AmountCard"] = { __esModule: true, default: (props: Record<string, unknown>) => React.createElement("section", null, props.label as string, React.createElement("input", { disabled: !!props.off, readOnly: true, value: String(props.text ?? "") }), props.sub as React.ReactNode), Equivalent: walletBox };
  walletUi["@/components/wallet/WalletReceipt"] = { __esModule: true, default: walletBox, ReceiptRoute: walletBox };
  runInNewContext(codes[name], {
    exports: screen, fetch: forbidden, process: { env: {} }, window: { location: {}, sessionStorage: { getItem: forbidden, setItem: forbidden }, addEventListener() {}, removeEventListener() {} },
    require(dependency: string) {
      if (dependency === "react") return mounted?.hooks ?? React;
      if (dependency in walletUi) return walletUi[dependency];
      if (dependency === "react/jsx-runtime") return jsxRuntime;
      if (dependency === "@remixicon/react") return new Proxy({}, { get: () => () => null });
      if (dependency === "@supabase/supabase-js") return { isAuthSessionMissingError };
      if (dependency === "next/link") return { default: box };
      if (dependency === "next/image") return { default: (props: Record<string, unknown>) => React.createElement("span", null, props.alt as string) };
      if (dependency === "next/navigation") return { useRouter: () => ({ push: forbidden, replace: forbidden }), useSearchParams: () => ({ get: () => null }) };
      if (dependency === "@sumsub/websdk-react") return { default: () => null };
      if (dependency.startsWith("@phosphor-icons/react/dist/csr/")) return { [dependency.split("/").at(-1)!]: () => null };
      if (dependency === "@phosphor-icons/react/dist/csr/Moon") return { Moon: () => null };
      if (dependency === "@phosphor-icons/react/dist/csr/Sun") return { Sun: () => null };
      if (dependency === "@/components/I18nProvider") return { useT: () => ({ locale, currency: "en", currencyPref: "en", t: (key: string) => translate(locale, key), setLocale: forbidden, setCurrency: forbidden }) };
      if (dependency === "@/components/AccountAvatar") return { default: box };
      if (dependency === "@/components/MarketValue") return { default: box };
      if (dependency === "@/components/AccountPhotoEditor") return { default: () => null };
      if (dependency === "@/components/useAccountPhoto") return { useAccountPhoto: () => ({ profile: null, status: "ready" }) };
      if (dependency === "@/components/useCopyAddress") return { useCopyAddress: () => [false, async () => {}] };
      if (dependency === "@/lib/i18n/account-photo") return { accountPhotoCopy };
      if (dependency === "@/lib/i18n/revamp-account") return copyModule;
      if (dependency === "@/lib/i18n/revamp-home") return { homeCopy };
      if (dependency === "@/lib/i18n/revamp-campaign-discovery") return campaignDiscoveryCopy;
      if (dependency === "@/lib/i18n/signup-source") return { signupSourceCopy };
      if (dependency === "@/lib/i18n/account-parity") return { accountParityCopy };
      if (dependency === "@/lib/i18n/account-delete") return { DELETE_ACCOUNT_EMAIL };
      // The v4.2 account primitives: the bar renders its title, a sheet only its open content.
      if (dependency === "./AccountKit") return {
        accountKitStyles: new Proxy({}, { get: (_, key) => key }),
        ScreenHeader: (props: { title: string }) => React.createElement("header", null, React.createElement("h1", null, props.title)),
        BottomSheet: (props: { open: boolean; children: React.ReactNode }) => props.open ? React.createElement("div", { role: "dialog" }, props.children) : null,
        useToast: () => [null, () => {}],
      };
      if (dependency === "./useAccountCounts") return { useAccountCounts: () => ({ causes: null, saved: null }) };
      if (dependency === "./UsdcFaucetScreen") return { default: () => React.createElement("span", null, "USDC faucet") };
      if (["./PrototypeTopUpScreen", "./PrototypeTopUpFlowScreen", "./PrototypeWithdrawScreen", "./UsdcWithdrawScreen"].includes(dependency)) return { default: () => React.createElement("span", null, dependency.slice(2)) };
      if (dependency === "@/lib/i18n/config") return { LOCALES, LOCALE_META };
      if (dependency === "@/lib/ui/currency") return { CURRENCY, localAmount, formatLocalAmount, pesoFromLocal };
      if (dependency === "@/lib/ui/theme") return { THEME_CHOICES, themeChoiceName };
      if (dependency === "@/lib/ui/theme-store") return { setThemeChoice, useThemeChoice };
      if (dependency === "@/lib/wallet-state") return { requireWalletState };
      if (dependency === "@/lib/ui/useGoBack") return { useGoBack: () => forbidden };
      if (dependency === "@/lib/ui/useExitFlow") return { useExitFlow: () => forbidden };
      if (dependency === "@/lib/flow-exit") return { FLOW_EXITS: { verify: (dest: string) => ({ dest, inFlow: () => false }) } };
      if (dependency === "@/lib/i18n/app-shell") return appShell;
      if (dependency === "@/lib/app-update") return { appUpdate: { apply: forbidden, check: forbidden }, useAppUpdate: () => "none" };
      if (dependency === "@/lib/ui/install") return { installHelp: () => "menu", promptInstall: forbidden, useInstallState: () => "hidden" };
      if (dependency === "@/components/WhatsNewSheet") return { WhatsNewSheet: () => null };
      // The web version is off here (WebView stub), so its settings page is never drawn.
      if (dependency === "@/components/web/WebSettings") return { default: () => null, WebOptions: () => null, ThemePreview: () => null, webSettingsStyles: {} };
      if (dependency === "@/lib/you-profile") return { givingSummary: () => null };
      if (dependency === "@/components/YouTabs") return { YouTabs: () => null };
      if (dependency === "@/components/welcome/WelcomeProvider") return { useWelcome: () => ({ open: false, dismiss() {}, reopen() {} }) };
      if (dependency === "@/components/YouProfile") return { YourGiving: () => null, YouProfileExtras: () => null, shareProfile: () => undefined, youCopyFor: () => (phrase: string) => phrase };
      if (dependency === "@/lib/release-notes") return { RELEASE_NOTES: [] };
      if (dependency === "@/lib/whats-new") return { HISTORY_AT_MOST: 20, localStore: () => null, markRead: forbidden };
      if (dependency === "@/components/ui/kit") return kit;
      if (dependency === "@/components/ui/flags") return { Flag: () => null };
      if (dependency === "@/components/ui/SuccessMotion") return { default: box };
      if (dependency === "./PaymentProviderDemo") return { default: () => React.createElement("span", null, accountCopy(locale).providersDisconnected) };
      if (dependency === "./PaymentChannelOptions") return { default: () => React.createElement("span", null, paymentChannelText(locale, "notMoney")) };
      if (dependency === "@/lib/local-preview") return { isLocalPreview: preview, PREVIEW_WALLET, PREVIEW_RECIPIENT };
      if (dependency === "@/lib/cause-v1-route") return { causeV1DraftReturnPath: () => null };
      if (dependency === "@/lib/money") return {};
      if (dependency === "@/lib/usdc") return { STELLAR_TESTNET_USDC: { code: "USDC", issuer: "issuer", network: "Stellar Testnet" }, usdcToUnitsExact: () => 0n, usdcUnitsToAmount: () => "0" };
      if (dependency === "@/lib/provider-demo") return { demoAmountMinor, nextDemoPaymentStatus };
      if (dependency === "@/lib/payment-channels") return paymentChannels;
      if (dependency === "@/lib/i18n/payment-channels") return { paymentChannelText };
      if (dependency === "@/lib/circles/allowance") return { KYC_TIER_CEILING };
      if (dependency === "@/components/ui/OperationalAllowanceExplainer") return { Stage2Pill: () => null, WhyExistsLink: box };
      if (dependency === "@/components/ui/OrganizerVerification") return { default: () => null };
      if (dependency === "@/lib/supabase/env") return { supabaseConfigured: () => false };
      // Supabase is off here, so no page load is ever a guest's by its cookies (components/SessionCookieHint.tsx).
      if (dependency === "@/components/SessionCookieHint") return { useNoSessionCookie: () => false };
      if (dependency === "@/lib/supabase/client") return { createSupabaseBrowser: forbidden };
      if (dependency === "@/app/actions") return { walletState: mounted?.walletState ?? forbidden, myHandle: forbidden, topUpSandbox: forbidden, withdrawSandbox: forbidden, renameUsername: forbidden, registerUsername: forbidden };
      if (dependency === "@/app/usdc-wallet-actions") return { walletUsdcState: mounted?.walletState ?? forbidden, enableWalletUsdc: forbidden, prepareWalletUsdcWithdrawal: forbidden, confirmWalletUsdcWithdrawal: forbidden, cancelWalletUsdcWithdrawal: forbidden };
      if (dependency === "@/app/account-actions") return { settingsHandle: forbidden };
      if (dependency === "@/app/you-read-actions") return { youOverview: forbidden };
      if (dependency.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => key }) };
      if (instantTapStub(dependency)) return instantTapStub(dependency);
      throw new Error(`Unexpected dependency: ${dependency}`);
    },
  });
  return renderToStaticMarkup(React.createElement(screen.default, props));
}

test("all account copy keys exist in all four locales with identical interpolation placeholders", () => {
  const keys = Object.keys(ACCOUNT_COPY.en) as AccountCopyKey[];
  assert.ok(keys.length > 150);
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(ACCOUNT_COPY[locale]), keys);
    for (const key of keys) {
      assert.ok(ACCOUNT_COPY[locale][key].trim(), `${locale}/${key}`);
      const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
      assert.deepEqual(placeholders(ACCOUNT_COPY[locale][key]), placeholders(ACCOUNT_COPY.en[key]), `${locale}/${key}`);
      assert.ok(!ACCOUNT_COPY[locale][key].includes("—"));
    }
  }
  assert.strictEqual(accountCopy("invalid" as Locale), ACCOUNT_COPY.en);
});

test("interpolation preserves exact numeric warnings and does not erase unknown placeholders", () => {
  for (const locale of LOCALES) {
    assert.ok(accountText(locale, "decimalError", { dp: 7 }).includes("7"));
    assert.ok(accountText(locale, "upTo", { value: 10 }).includes("10%"));
    assert.ok(accountText(locale, "previewChecks", { kind: "NGO" }).includes("NGO"));
    assert.ok(accountText(locale, "tierWarning", {}).includes("{tier}"));
  }
});

for (const locale of LOCALES) {
  const c = accountCopy(locale);
  test(`${locale}: actual account and preference screens localize warnings and option descriptions`, () => {
    const settings = render("SettingsScreen", locale);
    assert.ok(settings.includes(`@${PREVIEW_WALLET.handle}`));
    for (const key of ["accountDetails", "fundraising", "yourCauses", "helpCenter", "contactSupport", "sendFeedback", "feedbackDescription", "privacy", "terms", "checkForUpdates"] as const) assert.ok(settings.includes(c[key]), key);
    assert.ok(!settings.includes(c.darkMode), "the look is picked on Appearance, never by a dark-mode switch");
    assert.ok(!settings.includes('role="switch"'), "Preferences exposes no theme switch");
    const signedOutSettings = render("SettingsScreen", locale, false);
    assert.ok(signedOutSettings.includes(c.profileLoading));
    assert.ok(signedOutSettings.includes('data-profile-state="loading"'));
    assert.ok(!signedOutSettings.includes(c.guestAccountDetails));
    assert.ok(settings.includes("USD"));
    // You57 shows the display currency's code ("USD") beside Currency, in every state.
    assert.ok(signedOutSettings.includes(">USD<"));
    assert.ok(settings.includes(c.appearance) && settings.includes(c.themeLight), "You lists Appearance with the appearance in effect");
    const appearance = render("AppearancePickerScreen", locale);
    // renderToStaticMarkup escapes the apostrophes these sentences contain.
    for (const key of ["appearance", "themeDevice", "themeDeviceSub", "themeLight", "themeDark"] as const) assert.ok(appearance.includes(c[key].replaceAll("'", "&#x27;")), key);
    assert.equal([...appearance.matchAll(/<button[^>]*role="radio"/g)].length, 3, "Device, Light and Dark can all be picked");
    // Server render and hydration show the default, Light, as chosen; the kept choice follows after hydration.
    assert.match(appearance, /role="radio" aria-checked="true"[^>]*data-theme-option="light"/);
    assert.equal([...appearance.matchAll(/aria-checked="true"/g)].length, 1);
    assert.ok(!appearance.includes(c.notAvailable), "no look is marked not available");
    const languages = render("LanguagePickerScreen", locale);
    for (const language of LOCALES) assert.ok(languages.includes(accountLanguageName(locale, language)));
    const currencies = render("CurrencyPickerScreen", locale);
    assert.ok(currencies.includes(c.currencyWarning));
    for (const currency of LOCALES) assert.ok(currencies.includes(accountCurrencyName(locale, currency)));
    if (locale !== "en") assert.ok(!currencies.includes(accountCopy("en").currencyWarning));
  });
  test(`${locale}: actual provider UI retains not-connected, Mayar restriction and no-money meaning`, () => {
    const topup = render("PaymentProviderDemo", locale);
    assert.ok(topup.includes(c.providersDisconnected));
    assert.ok(topup.includes(c.exploreCheckout));
    assert.ok(topup.includes(c.localOnly));
    const payout = render("PaymentProviderDemo", locale, true, { payout: true });
    for (const key of ["notCash", "rehearsePayout", "noAccountDetails"] as const) assert.ok(payout.includes(c[key]), key);
    assert.ok(payout.includes(paymentChannelText(locale, "mayarPayout")));
    const mayarInput = payout.match(/<input\b[^>]*\bvalue="mayar"[^>]*>/)?.[0];
    assert.ok(mayarInput);
    assert.match(mayarInput, /\bdisabled=""/);
    assert.match(payout, /name="provider"/);
    assert.doesNotMatch(payout, /type="(?:file|email|password)"/);
  });
  test(`${locale}: real non-preview Add money and withdrawal surfaces use USDC without native-XLM labels`, () => {
    assert.ok(render("TopUpScreen", locale, false).includes("PrototypeTopUpScreen"));
    const topup = render("TopUpScreen", locale, false, { initialMethod: "usdc-faucet" });
    assert.ok(topup.includes("USDC faucet"));
    assert.doesNotMatch(topup, /XLM/);
    const withdraw = render("WithdrawScreen", locale, false);
    assert.ok(withdraw.includes("UsdcWithdrawScreen"));
    assert.doesNotMatch(withdraw, /XLM/);
  });
  test(`${locale}: mounted withdrawal reports a returned USDC wallet failure without a zero balance or perpetual loading`, async () => {
    const slots: unknown[] = [], effects: (() => void)[] = [];
    let cursor = 0, mountedOnce = false, reads = 0;
    const forbidden = () => { throw Error("Wallet localization failure fixture forbids writes"); };
    const hooks = { ...React,
      useState(initial: unknown) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial; return [slots[index], (value: unknown) => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }]; },
      useRef(initial: unknown) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }); },
      useEffect(callback: () => void) { if (!mountedOnce) effects.push(callback); },
      useTransition: () => [false, forbidden],
    } as unknown as typeof React;
    const runtime = { hooks, walletState: async () => { reads++; return { ok: false as const, error: "Isolated unavailable wallet" }; } };
    const draw = () => { cursor = 0; return render("UsdcWithdrawScreen", locale, false, { initialCurrency: "USDC" }, runtime); };
    const w = walletCopy(locale);
    assert.ok(draw().includes(w("Checking your USDC balance…"))); mountedOnce = true;
    for (const effect of effects) effect(); await new Promise(resolve => setImmediate(resolve));
    const html = draw(); assert.ok(html.includes("Isolated unavailable wallet")); assert.match(html, /aria-live="polite"/);
    assert.equal(html.includes("Reading your signed-in Testnet wallet."), false); assert.doesNotMatch(html, /Wallet balance: /);
    // A failed read is not an empty wallet: no "Nothing to withdraw", and the amount stays off.
    assert.equal(html.includes(w("Nothing to withdraw")), false);
    assert.ok(html.includes(w("USDC balance unavailable"))); assert.match(html, /disabled=""/); assert.equal(reads, 1);
  });
  test(`${locale}: actual KYC surface localizes live checklist and sandbox warnings`, () => {
    const kyc = render("KycTierScreen", locale);
    for (const key of ["sumsubSandbox", "identityDocumentBody", "selfieBody", "kycCheckingStatus"] as const) assert.ok(kyc.includes(c[key]), key);
    assert.ok(kyc.includes(accountText(locale, "previewChecks", { kind: c.individual })));
    assert.match(kyc, /data-kyc-screen="true"/);
    assert.doesNotMatch(kyc, /Sample photo|sample selfie|Choose an example result|Submit sample for review/);
  });
}

test("owned rendered screens contain no untranslated user-facing JSX prose", () => {
  const allowed = /^(?:Testnet|Salapi · Testnet|Salapi 1\.0 · testnet ·|·|@|↗)$/;
  for (const name of files) {
    const ast = ts.createSourceFile(`${name}.tsx`, sources[name], ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node: ts.Node) {
      if (ts.isJsxText(node)) {
        const prose = node.text.trim();
        if (prose) assert.ok(allowed.test(prose), `${name} untranslated JSX: ${prose}`);
      }
      if (ts.isJsxAttribute(node) && ["aria-label", "ariaLabel", "alt", "title"].includes(node.name.getText(ast)) && node.initializer && ts.isStringLiteral(node.initializer)) {
        if (!(node.name.getText(ast) === "alt" && node.initializer.text === "")) assert.fail(`${name} untranslated attribute: ${node.getText(ast)}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
});

// One word per idea in Indonesian (22 Dec 2026): the same money label must not change between screens.
test("the Indonesian money words are the same on every screen", () => {
  const dir = new URL("../lib/i18n/", import.meta.url);
  const words: Record<string, string> = { "Your wallet is empty": "Wallet kamu masih kosong", "Add money": "Isi saldo", Amount: "Jumlah", "Organizer fee": "Bagian penggalang dana" };
  const seen = new Set<string>();
  for (const file of readdirSync(dir).filter(name => name.endsWith(".ts"))) {
    const source = readFileSync(new URL(file, dir), "utf8");
    assert.doesNotMatch(source, /dompet(?! dhuafa)/i, `${file} says wallet`);
    // Rows are `"English": ["tl", "id", "vi"]`.
    for (const [, key, id] of source.matchAll(/^\s*"([^"]+)": \["[^"]*", "([^"]*)", "[^"]*"\]/gm)) if (Object.hasOwn(words, key)) {
      seen.add(key);
      assert.equal(id, words[key], `${file}: ${key}`);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(words).sort());
});
