import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { ACCOUNT_COPY, accountCopy, accountText, accountCurrencyName, accountLanguageName, type AccountCopyKey } from "../lib/i18n/revamp-account.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import { walletUiModules } from "./wallet-ui-test-stubs.mts";
import { walletCopy } from "../lib/i18n/wallet-parity.ts";
import { instantTapStub, moneyFlowStub } from "./instant-taps-stubs.mts";
import { appRequire } from "./app-require.ts";

const files = ["TopUpScreen", "WithdrawScreen", "KycTierScreen", "SettingsScreen", "LanguagePickerScreen", "CurrencyPickerScreen", "AppearancePickerScreen"] as const;
type ScreenName = typeof files[number] | "UsdcWithdrawScreen";
const sources = Object.fromEntries(files.map(name => [name, readFileSync(new URL(`../components/screens/${name}.tsx`, import.meta.url), "utf8")])) as Record<typeof files[number], string>;

function translate(locale: Locale, key: string): string {
  const result = key.split(".").reduce<unknown>((value, part) => value && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined, DICTS[locale]);
  assert.equal(typeof result, "string", `Existing dictionary key must exist: ${locale}/${key}`);
  return result as string;
}

// Render the actual screens with real React SSR. No server action, browser,
// provider, storage, camera or auth boundary is permitted in this harness.
function render(name: ScreenName, locale: Locale, preview = true, props: Record<string, unknown> = {}, mounted?: { hooks: typeof React; walletState: () => Promise<{ ok: false; error: string }> }): string {
  const forbidden = () => { throw new Error("Unexpected external boundary"); };
  const box = (props: Record<string, unknown>) => React.createElement("div", null, props.leading as React.ReactNode, props.title as React.ReactNode, props.sub as React.ReactNode, props.children as React.ReactNode, props.trailing as React.ReactNode);
  const kit = new Proxy({ T: {}, Ico: new Proxy({}, { get: () => () => null }), Money: (props: Record<string, unknown>) => React.createElement("span", { "data-money-value": String(props.value) }) }, { get(target, key) { return Reflect.get(target, key) ?? box; } });
  // v4.2 wallet pieces render as their own boxes: children and their label-like props, so text stays checkable.
  const walletBox = (props: Record<string, unknown>) => React.createElement("div", null, ...["title", "label", "note", "line", "sub", "heading"].map(key => typeof props[key] === "string" || React.isValidElement(props[key]) ? props[key] as React.ReactNode : null), props.children as React.ReactNode);
  const walletUi = walletUiModules();
  walletUi["@/components/wallet/WalletKit"] = new Proxy(walletUi["@/components/wallet/WalletKit"] as Record<string, unknown>, { get(target, key) { const value = Reflect.get(target, key); return typeof value === "string" ? walletBox : value; } });
  walletUi["@/components/wallet/AmountCard"] = { __esModule: true, default: (props: Record<string, unknown>) => React.createElement("section", null, props.label as string, React.createElement("input", { disabled: !!props.off, readOnly: true, value: String(props.text ?? "") }), props.sub as React.ReactNode), Equivalent: walletBox };
  walletUi["@/components/wallet/WalletReceipt"] = { __esModule: true, default: walletBox, ReceiptRoute: walletBox };
  const screen = appRequire({
    globals: { fetch: forbidden, process: { env: {} }, window: { location: {}, sessionStorage: { getItem: forbidden, setItem: forbidden }, addEventListener() {}, removeEventListener() {} } },
    stubs: {
      ...(mounted ? { react: mounted.hooks } : {}),
      ...walletUi,
      "next/link": { default: box },
      "next/image": { default: (props: Record<string, unknown>) => React.createElement("span", null, props.alt as string) },
      "next/navigation": { useRouter: () => ({ push: forbidden, replace: forbidden }), useSearchParams: () => ({ get: () => null }) },
      "@/components/I18nProvider": { useT: () => ({ locale, currency: "en", currencyPref: "en", t: (key: string) => translate(locale, key), setLocale: forbidden, setCurrency: forbidden }) },
      "@/components/AccountAvatar": { default: box },
      "@/components/AccountPhotoEditor": { default: () => null },
      "@/components/useAccountPhoto": { useAccountPhoto: () => ({ profile: null, status: "ready" }) },
      "@/components/useCopyAddress": { useCopyAddress: () => [false, async () => {}] },
      // The v4.2 account primitives: the bar renders its title, a sheet only its open content.
      "@/components/screens/AccountKit": {
        accountKitStyles: new Proxy({}, { get: (_, key) => key }),
        ScreenHeader: (props: { title: string }) => React.createElement("header", null, React.createElement("h1", null, props.title)),
        BottomSheet: (props: { open: boolean; children: React.ReactNode }) => props.open ? React.createElement("div", { role: "dialog" }, props.children) : null,
        useToast: () => [null, () => {}],
      },
      "@/components/screens/UsdcFaucetScreen": { default: () => React.createElement("span", null, "USDC faucet") },
      ...Object.fromEntries(["PrototypeTopUpScreen", "PrototypeTopUpFlowScreen", "PrototypeWithdrawScreen", "UsdcWithdrawScreen"].map(screen =>
        [`@/components/screens/${screen}`, { default: () => React.createElement("span", null, screen) }])),
      "@/lib/ui/useGoBack": { useGoBack: () => forbidden },
      "@/lib/ui/useExitFlow": { useExitFlow: () => forbidden },
      "@/lib/app-update": { appUpdate: { apply: forbidden, check: forbidden }, useAppUpdate: () => "none" },
      "@/lib/ui/install": { installHelp: () => "menu", promptInstall: forbidden, useInstallState: () => "hidden" },
      "@/components/WhatsNewHistory": { WhatsNewHistory: () => null },
      // The web version is off here (WebView stub), so its settings page is never drawn.
      "@/components/web/WebSettings": { default: () => null, WebOptions: () => null, ThemePreview: () => null, webSettingsStyles: {} },
      "@/components/YouTabs": { YouTabs: () => null },
      "@/components/welcome/WelcomeProvider": { useWelcome: () => ({ open: false, dismiss() {}, reopen() {} }) },
      "@/components/YouProfile": { YourGiving: () => null, YouProfileExtras: () => null, shareProfile: () => undefined, youCopyFor: () => (phrase: string) => phrase },
      "@/lib/whats-new": { localStore: () => null, markRead: forbidden },
      "@/components/ui/kit": kit,
      "@/lib/local-preview": { isLocalPreview: preview },
      "@/lib/supabase/env": { supabaseConfigured: () => false },
      // Supabase is off here, so no page load is ever a guest's by its cookies (components/SessionCookieHint.tsx).
      "@/components/SessionCookieHint": { useNoSessionCookie: () => false },
      "@/lib/supabase/client": { createSupabaseBrowser: forbidden },
      "@/app/actions": { myHandle: forbidden },
      "@/app/usdc-wallet-actions": { walletUsdcState: mounted?.walletState ?? forbidden, checkWalletUsdcWithdrawal: async () => null, enableWalletUsdc: forbidden, prepareWalletUsdcWithdrawal: forbidden, confirmWalletUsdcWithdrawal: forbidden, cancelWalletUsdcWithdrawal: forbidden },
      "@/app/you-read-actions": { youOverview: forbidden },
      ...Object.fromEntries(["@/lib/ui/private-cache", "@/lib/ui/private-read"].map(name => [name, instantTapStub(name)])),
      "@/components/ui/MoneyFlow": moneyFlowStub,
    },
  })<{ default: React.ComponentType<Record<string, unknown>> }>(`@/components/screens/${name}`);
  return renderToStaticMarkup(React.createElement(screen.default, props));
}

test("all account copy keys exist in all four locales with identical interpolation placeholders", () => {
  const keys = Object.keys(ACCOUNT_COPY.en) as AccountCopyKey[];
  assert.ok(keys.length > 100);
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

// A computer has the same choice (25 Dec 2026): the line under Device named a phone there.
test("the Device look names the device, never a phone", () => {
  for (const locale of LOCALES) assert.doesNotMatch(accountCopy(locale).themeDeviceSub, /phone|\bHP\b|điện thoại/i, locale);
});

test("interpolation preserves exact numeric warnings and does not erase unknown placeholders", () => {
  for (const locale of LOCALES) {
    assert.ok(accountText(locale, "decimalError", { dp: 7 }).includes("7"));
    assert.ok(accountText(locale, "upTo", { value: 10 }).includes("10%"));
    assert.ok(accountText(locale, "kycStep", { step: 2, total: 3 }).includes("2"));
    assert.ok(accountText(locale, "tierWarning", {}).includes("{tier}"));
  }
});

for (const locale of LOCALES) {
  const c = accountCopy(locale);
  test(`${locale}: actual account and preference screens localize warnings and option descriptions`, () => {
    const settings = render("SettingsScreen", locale);
    assert.ok(settings.includes(`@${PREVIEW_WALLET.handle}`));
    for (const key of ["accountDetails", "helpCenter", "contactSupport", "sendFeedback", "feedbackDescription", "privacy", "terms", "checkForUpdates"] as const) assert.ok(settings.includes(c[key]), key);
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
  test(`${locale}: actual KYC surface waits for its first answer, and says who checks and whether it is a test`, () => {
    const kyc = render("KycTierScreen", locale);
    // This process is not a Didit live build, so the header says test mode; without the keys, not connected.
    for (const key of ["kycHeaderTest", "kycCheckingStatus"] as const) assert.ok(kyc.includes(c[key]), key);
    assert.ok(render("KycTierScreen", locale, true, { connected: false }).includes(c.kycOff));
    // No checklist before the answer: a result must not replace something the person started to read.
    assert.ok(!kyc.includes(c.identityDocumentBody) && !kyc.includes('role="checkbox"'));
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
    // Didit runs the identity check (owner decision, 24 Dec 2026): legal.ts alone names the old one, in its change log.
    if (file !== "legal.ts") assert.doesNotMatch(source, /sumsub/i, `${file} names a provider Salapi no longer uses`);
    // Rows are `"English": ["tl", "id", "vi"]`.
    for (const [, key, id] of source.matchAll(/^\s*"([^"]+)": \["[^"]*", "([^"]*)", "[^"]*"\]/gm)) if (Object.hasOwn(words, key)) {
      seen.add(key);
      assert.equal(id, words[key], `${file}: ${key}`);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(words).sort());
});
