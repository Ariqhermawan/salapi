import test from "node:test";
import * as appShell from "../lib/i18n/app-shell.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { accountCopy, accountCurrencyName } from "../lib/i18n/revamp-account.ts";
import { LOCALES, LOCALE_META, type Locale } from "../lib/i18n/config.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import { CURRENCY } from "../lib/ui/currency.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import { accountPhotoCopy } from "../lib/i18n/account-photo.ts";
import { requireWalletState } from "../lib/wallet-state.ts";
import { themeChoiceName } from "../lib/ui/theme.ts";
import { useThemeChoice } from "../lib/ui/theme-store.ts";
import { DELETE_ACCOUNT_EMAIL } from "../lib/i18n/account-delete.ts";
import { accountParityCopy } from "../lib/i18n/account-parity.ts";
import { REFERRAL_HIDDEN } from "../lib/referral.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const source = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
// The real session-cookie hint (components/SessionCookieHint.tsx): the root layout's answer for a page load, then the
// browser's own cookies. Its cookie test is the exact project ref (lib/supabase/client.ts hasAuthCookie, tested in
// scripts/auth-no-verdict.test.mts); this fixture's project is `abc`.
const hintCompiled = ts.transpileModule(readFileSync(new URL("../components/SessionCookieHint.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const ast = ts.createSourceFile("SettingsScreen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const screenFunction = ast.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "SettingsScreen");
assert.ok(screenFunction?.body, "Tests must exercise the actual SettingsScreen function");
const stateNames = screenFunction.body.statements.flatMap((statement) => {
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap((declaration) => {
    if (!ts.isArrayBindingPattern(declaration.name) || !declaration.initializer || !ts.isCallExpression(declaration.initializer)
      || declaration.initializer.expression.getText(ast) !== "useState") return [];
    const first = declaration.name.elements[0];
    return first && ts.isBindingElement(first) ? [first.name.getText(ast)] : [];
  });
});

type HandleResult = { ok: true; handle: string | null } | { ok: false };
type AuthResult = { data: { user: { email?: string | null; created_at?: string } | null }; error?: unknown };
type WalletResult = { address: string } | { ok: false; error: string };
type Effect = () => void | (() => void);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function translate(locale: Locale, key: string): string {
  const value = key.split(".").reduce<unknown>((current, part) =>
    current && typeof current === "object" ? (current as Record<string, unknown>)[part] : undefined, DICTS[locale]);
  assert.equal(typeof value, "string", `Dictionary key must exist: ${locale}/${key}`);
  return value as string;
}

const forbidden = () => { throw new Error("Unexpected external or mutation boundary"); };

function loadScreen({
  locale = "en", preview = false, configured = true, clientThrows = false, hooks = React,
  settingsHandle = forbidden, walletState = forbidden, getUser = forbidden, routerPush = forbidden, accountPhoto, cookie, serverNoSession,
  webLayout = false,
  // The computer version's cookie; a narrow window has it without the layout.
  webCookie = webLayout, referralHidden = REFERRAL_HIDDEN,
}: {
  locale?: Locale;
  preview?: boolean;
  configured?: boolean;
  clientThrows?: boolean;
  hooks?: typeof React;
  settingsHandle?: () => Promise<HandleResult>;
  walletState?: () => Promise<WalletResult>;
  getUser?: () => Promise<AuthResult>;
  routerPush?: (path: string) => void;
  accountPhoto?: { status: string; profile: unknown };
  cookie?: string;
  /** The root layout found no session cookie in the request (a guest's page load). */
  serverNoSession?: boolean;
  /** The web version's layout is on screen (a computer). */
  webLayout?: boolean;
  webCookie?: boolean;
  referralHidden?: boolean;
} = {}) {
  const screen = {} as { default: React.ComponentType };
  const hint = {} as { SessionCookieHint: React.ComponentType<{ none: boolean; children?: React.ReactNode }>; useNoSessionCookie: () => boolean };
  runInNewContext(hintCompiled, { exports: hint, require(dependency: string) {
    if (dependency === "react") return hooks;
    if (dependency === "react/jsx-runtime") return jsxRuntime;
    if (dependency === "@/lib/supabase/env") return { supabaseConfigured: () => configured };
    if (dependency === "@/lib/supabase/client") return { hasAuthCookie: () => (cookie ?? "").split(/;\s*/)
      .some(pair => pair.startsWith("sb-abc-auth-token=") || pair.startsWith("sb-abc-auth-token.0=")) };
    throw new Error(`Unexpected hint dependency: ${dependency}`);
  } });
  const box = (props: Record<string, unknown>) => React.createElement("div", null,
    props.children as React.ReactNode);
  const kit = new Proxy({
    T: {}, Ico: new Proxy({}, { get: () => () => null }),
    Avatar: (props: { name: string }) => React.createElement("span", { "data-avatar-name": props.name }),
  }, { get(target, key) { return Reflect.get(target, key) ?? box; } });
  runInNewContext(compiled, {
    exports: screen, fetch: forbidden, window: { location: {} }, document: { documentElement: { dataset: { theme: "light" } }, cookie },
    localStorage: { getItem: (key: string) => { assert.equal(key, "salapi_notif"); return null; }, setItem: forbidden },
    require(dependency: string) {
      if (dependency === "react") return hooks;
      if (dependency === "react/jsx-runtime") return jsxRuntime;
      if (dependency.startsWith("@phosphor-icons/react/")) return new Proxy({}, { get: () => () => null });
      if (dependency === "@remixicon/react") return new Proxy({}, { get: () => () => null });
      if (dependency === "@/lib/i18n/account-parity") return { accountParityCopy };
      if (dependency === "@/lib/i18n/account-delete") return { DELETE_ACCOUNT_EMAIL };
      // The sheet and toast are portals into the phone frame; SSR shows the sheet's content only while open.
      if (dependency === "./AccountKit") return {
        BottomSheet: (props: { open: boolean; title: string; children: React.ReactNode }) => props.open ? React.createElement("div", { role: "dialog", "aria-label": props.title }, props.children) : null,
        useToast: () => [null, () => {}],
      };
      if (dependency === "./useAccountCounts") return { useAccountCounts: () => ({ causes: null, saved: null }) };
      if (dependency === "@/lib/app-update") return { appUpdate: { apply: forbidden, check: forbidden }, useAppUpdate: () => "none" };
      if (dependency === "@/lib/ui/install") return { installHelp: () => "menu", promptInstall: forbidden, useInstallState: () => "hidden" };
      if (dependency === "@/components/WhatsNewHistory") return { WhatsNewHistory: () => null };
      if (dependency === "@/lib/you-profile") return { givingSummary: () => null };
      if (dependency === "@/components/YouTabs") return { YouTabs: () => null };
      if (dependency === "@/components/WebView") return { useWebView: () => webCookie, useWebLayoutShown: () => webLayout, WebColumn: ({ children }: { children: unknown }) => children };
      if (dependency === "@/components/welcome/WelcomeProvider") return { useWelcome: () => ({ open: false, dismiss() {}, reopen() {} }) };
      if (dependency === "@/components/YouProfile") return { GuestGiving: ({ action }: { action: React.ReactNode }) => React.createElement("section", { "data-guest-giving": "" }, action), YourGiving: () => null, YouProfileExtras: () => null, YouSocials: () => null, shareProfile: () => undefined, youCopyFor: () => (phrase: string) => phrase };
      if (dependency === "@/lib/referral") return { REFERRAL_HIDDEN: referralHidden };
      if (dependency === "@/lib/release-notes") return { RELEASE_NOTES: [] };
      if (dependency === "@/lib/whats-new") return { APP_VERSION: "v4.2.1", localStore: () => null, markRead: forbidden };
      if (dependency === "@/lib/i18n/app-shell") return appShell;
      if (dependency === "@supabase/supabase-js") return { isAuthSessionMissingError };
      if (dependency === "next/image") return { default: (props: { alt: string }) => React.createElement("span", null, props.alt) };
      if (dependency === "next/navigation") return { useRouter: () => ({ push: routerPush }) };
      if (dependency === "@/components/I18nProvider") return { useT: () => ({ locale, currency: "en", currencyPref: "en", t: (key: string) => translate(locale, key) }) };
      if (dependency === "@/components/AccountAvatar") return { default: kit.Avatar };
      if (dependency === "@/components/AccountPhotoEditor") return { default: () => null };
      if (dependency === "@/components/useAccountPhoto") return { useAccountPhoto: () => accountPhoto ?? { profile: null, status: "ready" } };
      // The copy hook keeps its own state; tested with Account details (account-details-ui.test.mts).
      if (dependency === "@/components/useCopyAddress") return { useCopyAddress: () => [false, async () => {}] };
      if (dependency === "@/lib/i18n/account-photo") return { accountPhotoCopy };
      if (dependency === "@/lib/i18n/revamp-account") return { accountCopy, accountCurrencyName };
      if (dependency === "@/lib/i18n/revamp-campaign-discovery") return { campaignDiscoveryCopy: () => (copy: string) => copy };
      if (dependency === "@/lib/i18n/config") return { LOCALE_META };
      if (dependency === "@/lib/ui/currency") return { CURRENCY };
      if (dependency === "@/lib/ui/theme") return { themeChoiceName };
      if (dependency === "@/lib/ui/theme-store") return { useThemeChoice };
      if (dependency === "@/lib/wallet-state") return { requireWalletState };
      if (dependency === "@/lib/local-preview") return { isLocalPreview: preview, PREVIEW_WALLET };
      if (dependency === "@/components/ui/kit") return kit;
      if (dependency === "@/lib/supabase/env") return { supabaseConfigured: () => configured };
      if (dependency === "@/components/SessionCookieHint") return hint;
      if (dependency === "@/lib/supabase/client") return { createSupabaseBrowser: () => {
        if (clientThrows) throw new AuthSessionMissingError();
        return { auth: { getUser, signOut: forbidden } };
      } };
      // You reads everything in one Server Action; each part arrives on its own (the fixture keeps them separate).
      if (dependency === "@/app/you-read-actions") return { youOverview: () => {
        const handle = settingsHandle(), wallet = walletState();
        return Promise.resolve({ handle, wallet, counts: Promise.resolve(null) });
      } };
      if (dependency.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => key }) };
      if (instantTapStub(dependency)) return instantTapStub(dependency);
      throw new Error(`Unexpected dependency: ${dependency}`);
    },
  });
  if (serverNoSession === undefined) return screen.default;
  const Screen = screen.default;
  return function PageLoad(props: object) { return React.createElement(hint.SessionCookieHint, { none: serverNoSession }, React.createElement(Screen, props)); };
}

// Initial render uses real React hooks and SSR. Transition tests additionally
// control root hook state cells and invoke the exact effect callback captured
// from the actual screen, then SSR its actual JSX. These are unit fixtures,
// not proof of real Supabase authentication or browser/Android E2E behavior.
function harness({ locale = "en", preview = false, configured = true, clientThrows = false, accountPhoto }:
  { locale?: Locale; preview?: boolean; configured?: boolean; clientThrows?: boolean; accountPhoto?: { status: string; profile: unknown } } = {}) {
  const identity = deferred<HandleResult>();
  const wallet = deferred<WalletResult>();
  const auth = deferred<AuthResult>();
  const state: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const changes: string[] = [];
  const calls = { handle: 0, wallet: 0, auth: 0 };
  const routes: string[] = [];
  let lastTree: React.ReactNode;
  let root = false;
  let stateCursor = 0;
  let refCursor = 0;
  const capturedEffects: Effect[] = [];
  let captureEffects = true;
  const hooks = {
    ...React,
    useState(initial: unknown) {
      // The isolated adapter controls root hooks; child SSR uses real hooks.
      // eslint-disable-next-line react-hooks/rules-of-hooks
      if (!root) return React.useState(initial);
      const index = stateCursor++;
      if (index >= state.length) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (next: unknown) => {
        state[index] = typeof next === "function" ? next(state[index]) : next;
        changes.push(stateNames[index]);
      }];
    },
    useRef(initial: unknown) {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      if (!root) return React.useRef(initial);
      const index = refCursor++;
      return refs[index] ?? (refs[index] = { current: initial });
    },
    useEffect(callback: Effect, dependencies?: React.DependencyList) {
      // eslint-disable-next-line react-hooks/rules-of-hooks, react-hooks/exhaustive-deps
      if (!root) return React.useEffect(callback, dependencies);
      if (captureEffects) capturedEffects.push(callback);
    },
  } as typeof React;
  const Screen = loadScreen({
    locale, preview, configured, clientThrows, hooks, accountPhoto,
    settingsHandle: () => { calls.handle++; return identity.promise; },
    walletState: () => { calls.wallet++; return wallet.promise; },
    getUser: () => { calls.auth++; return auth.promise; },
    routerPush: (path: string) => { routes.push(path); },
  });
  function UnitRoot() {
    root = true;
    stateCursor = refCursor = 0;
    try { lastTree = (Screen as () => React.ReactNode)(); return lastTree; }
    finally { root = false; }
  }
  const render = () => {
    const html = renderToStaticMarkup(React.createElement(UnitRoot));
    captureEffects = false;
    return html;
  };
  const mount = () => {
    if (!capturedEffects.length) render();
    const cleanups = capturedEffects.map(effect => effect()).filter((cleanup): cleanup is () => void => typeof cleanup === "function");
    return () => cleanups.forEach(cleanup => cleanup());
  };
  const snapshot = () => Object.fromEntries(stateNames.map((name, index) => [name, state[index]]));
  const beginSignOut = () => { refs[0].current = true; };
  function openAccountDetails() {
    function find(node: React.ReactNode): React.ReactElement<Record<string, unknown>> | undefined {
      if (Array.isArray(node)) return node.map(find).find(Boolean);
      if (!React.isValidElement<Record<string, unknown>>(node)) return;
      if (typeof node.type === "function" && node.type.name === "SettingRow"
        && node.props.title === accountCopy(locale).accountDetails) return node;
      return find(node.props.children as React.ReactNode);
    }
    const accountRow = find(lastTree); assert.ok(accountRow);
    assert.equal(typeof accountRow.props.onClick, "function");
    (accountRow.props.onClick as () => void)();
  }
  return { identity, wallet, auth, render, mount, snapshot, calls, changes, beginSignOut, routes, openAccountDetails };
}

async function flush() { for (let step = 0; step < 6; step++) await Promise.resolve(); }

for (const locale of LOCALES) test(`${locale}: structured wallet failure retains the verified identity and offers no fabricated wallet link`, async () => {
  const h = harness({ locale }); h.render(); h.mount();
  h.identity.resolve({ ok: true, handle: "ariqhermawan" });
  h.auth.resolve({ data: { user: { email: "fixture@example.invalid" } } });
  h.wallet.resolve({ ok: false, error: "Isolated unavailable wallet" });
  await flush(); const html = h.render();
  profileState(html, "ready"); assert.ok(html.includes("@ariqhermawan"));
  assert.equal(h.snapshot().addr, ""); assert.equal(h.snapshot().loadError, "settingsWalletLoad");
  assert.ok(html.includes(accountCopy(locale).settingsWalletLoad)); assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /href="https:\/\/stellar\.expert\/explorer\/testnet\/account\//);
  assert.equal(html.includes(translate(locale, "settings.salapiUser")), false);
  assert.deepEqual(h.calls, { handle: 1, wallet: 1, auth: 1 });
});

function profileState(html: string, status: "loading" | "ready" | "error", _locale?: Locale) {
  const stateAt = html.indexOf(`data-profile-state="${status}"`);
  assert.notEqual(stateAt, -1, `Actual profile must render ${status} state`);
  const start = html.lastIndexOf("<section", stateAt);
  const end = html.indexOf(">", stateAt);
  const section = html.slice(start, end + 1);
  assert.ok(section.includes(`aria-busy="${status === "loading"}"`));
  return section;
}

function assertNoDefaultIdentity(html: string, locale: Locale = "en") {
  assert.ok(!html.includes(translate(locale, "settings.salapiUser")), "Unresolved identity must not render Salapi user");
  assert.ok(!html.includes(accountCopy(locale).guestAccount), "Unresolved identity must not claim to be a guest");
  assert.ok(!html.includes(accountCopy(locale).sharedDemoWallet), "Unresolved identity must not claim a demo wallet");
  assert.ok(!html.includes(accountCopy(locale).managedWallet), "Unresolved identity must not claim a personal managed wallet");
  assert.ok(!html.includes(`>${translate(locale, "settings.claim")}<`), "Unresolved identity must not offer Claim");
  assert.doesNotMatch(html, /data-avatar-name=/, "Unresolved identity must use neutral avatar placeholder");
}

for (const locale of LOCALES) {
  test(`${locale}: real React initial SSR is neutral and has no false username Claim`, () => {
    const Screen = loadScreen({ locale });
    const html = renderToStaticMarkup(React.createElement(Screen));
    profileState(html, "loading");
    assertNoDefaultIdentity(html, locale);
    assert.ok(html.includes(accountCopy(locale).profileLoading));
    assert.ok(html.includes("profileAvatarPlaceholder"));
    assert.ok(html.includes("profileNamePlaceholder"));
    // The loading line is a shimmer the width of a name; its words are for screen readers only (handoff 10 Dec 2026).
    assert.ok(html.includes(`<span class="srOnly">${accountCopy(locale).profileLoading}</span><span class="profileNameSkeleton sl-skel" aria-hidden="true"></span>`));
  });
}

test("pending identity remains neutral after auth and wallet settle first", async () => {
  const h = harness();
  h.render();
  h.mount();
  assert.deepEqual(h.calls, { handle: 1, wallet: 1, auth: 1 });
  h.auth.resolve({ data: { user: { email: "fixture@example.invalid" } } });
  h.wallet.resolve({ address: PREVIEW_WALLET.address });
  await flush();
  const html = h.render();
  profileState(html, "loading");
  assertNoDefaultIdentity(html);
  assert.ok(html.includes("fixture@example.invalid"));
  assert.equal(h.snapshot().nameStatus, "loading");
  assert.equal(h.snapshot().authChecked, true);
});

test("verified handle replaces the placeholder without ever offering Claim", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: "ariqhermawan" });
  await flush();
  const html = h.render();
  profileState(html, "ready");
  assert.ok(html.includes("@ariqhermawan"));
  assert.match(html, /data-avatar-name="ariqhermawan"/);
  // A claimed name is read-only (You57): it is shown, with no Change and no Claim.
  assert.ok(!html.includes(`>${translate("en", "settings.change")}<`));
  assert.ok(!html.includes(`>${translate("en", "settings.claim")}<`));
  assert.match(html, /class="preferenceValue">@ariqhermawan<\/span>/);
  assert.deepEqual(h.snapshot().name, "ariqhermawan");
});

test("a confirmed no-handle result waits for auth before showing identity or Claim", async () => {
  const h = harness();
  const pending = h.render();
  assertNoDefaultIdentity(pending);
  h.mount();
  h.identity.resolve({ ok: true, handle: null });
  await flush();
  profileState(h.render(), "loading");
  assertNoDefaultIdentity(h.render());
  h.auth.resolve({ data: { user: null } });
  await flush();
  const html = h.render();
  profileState(html, "ready");
  assert.ok(html.includes(accountCopy("en").guestAccount));
  assert.ok(html.includes(accountCopy("en").guestAccountDetails));
  assert.ok(!html.includes(accountCopy("en").managedWallet));
  assert.ok(html.includes(`>${translate("en", "settings.claim")}<`));
  assert.ok(html.includes(`data-account-mark="guest"`), "A guest gets the person mark, not an invented initial");
});

for (const locale of LOCALES) {
  test(`${locale}: a confirmed live guest is explicitly guest and told what signing in shows`, async () => {
    const h = harness({ locale }); h.render(); h.mount();
    h.identity.resolve({ ok: true, handle: null });
    h.auth.resolve({ data: { user: null }, error: null });
    h.wallet.resolve({ address: PREVIEW_WALLET.address });
    await flush(); const html = h.render();
    profileState(html, "ready", locale);
    const c = accountCopy(locale);
    // A guest's title is marked so the Profile card lets it wrap instead of cutting it (17 Dec 2026: "Guest a…" in Tagalog).
    assert.ok(html.includes(`class="profileName" data-guest-name="">${c.guestAccount}</span>`));
    assert.ok(html.includes(`class="profileSub">${c.guestAccountDetails}</span>`));
    assert.ok(html.includes(`data-account-mark="guest"`), "A guest gets the person mark, not an invented initial");
    assert.ok(!html.includes(`data-avatar-name="${c.guestAccount}"`));
    assert.ok(!html.includes(translate(locale, "settings.salapiUser")));
    assert.ok(!html.includes(c.managedWallet));
    assert.ok(html.includes(`>${translate(locale, "signin.signIn")}<`));
    assert.deepEqual(h.calls, { handle: 1, wallet: 1, auth: 1 });
  });
  test(`${locale}: a signed-in account without a handle displays its verified email and email avatar`, async () => {
    const h = harness({ locale });
    h.render();
    h.mount();
    h.identity.resolve({ ok: true, handle: null });
    h.auth.resolve({ data: { user: { email: "fixture@example.invalid" } }, error: null });
    await flush();
    const html = h.render();
    profileState(html, "ready");
    assert.match(html, /class="profileName">fixture@example\.invalid<\/span>/);
    assert.match(html, /data-avatar-name="fixture@example\.invalid"/);
    assert.ok(!html.includes(translate(locale, "settings.salapiUser")));
    assert.ok(html.includes(`aria-label="${accountCopy(locale).copyWalletAddress}"`), "A signed-in card offers the wallet address, as You57 does");
    assert.ok(!html.includes(accountCopy(locale).guestAccountDetails));
    assert.ok(!html.includes(accountCopy(locale).guestAccount));
    assert.ok(html.includes(`>${translate(locale, "settings.claim")}<`));
    assert.ok(!html.includes(`>${translate(locale, "signin.signIn")}<`));
  });
}

test("a verified handle takes precedence over a verified email", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: "ariqhermawan" });
  h.auth.resolve({ data: { user: { email: "fixture@example.invalid" } }, error: null });
  await flush();
  const html = h.render();
  profileState(html, "ready");
  assert.match(html, /class="profileName">@ariqhermawan<\/span>/);
  assert.match(html, /data-avatar-name="ariqhermawan"/);
  assert.ok(html.includes("fixture@example.invalid"), "The accounts row still shows the verified email");
  assert.doesNotMatch(html, /Joined/, "No Auth sign-up date, no Joined line: nothing is invented");
});

test("the account card's Joined line is the verified Auth record's sign-up month", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: "ariqhermawan" });
  h.auth.resolve({ data: { user: { email: "fixture@example.invalid", created_at: "2026-06-14T03:12:00.000Z" } }, error: null });
  await flush();
  assert.match(h.render(), /class="profileSub">Joined Jun 2026<\/span>/);
});

test("email arriving first remains neutral until the handle lookup completes", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.auth.resolve({ data: { user: { email: "fixture@example.invalid" } } });
  await flush();
  profileState(h.render(), "loading");
  assertNoDefaultIdentity(h.render());
  h.identity.resolve({ ok: true, handle: null });
  await flush();
  profileState(h.render(), "ready");
  assert.match(h.render(), /class="profileName">fixture@example\.invalid<\/span>/);
});

test("a long verified email is rendered completely and profile CSS permits wrapping", async () => {
  const h = harness();
  const email = `${"long.account.".repeat(5)}fixture@${"long-domain.".repeat(4)}example.invalid`;
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: null });
  h.auth.resolve({ data: { user: { email: ` ${email} ` } } });
  await flush();
  const html = h.render();
  profileState(html, "ready");
  assert.ok(html.includes(`class="profileName">${email}</span>`));
  assert.ok(html.includes(`data-avatar-name="${email}"`));
  const css = readFileSync(new URL("../components/screens/SettingsRevamp.module.css", import.meta.url), "utf8");
  assert.match(css, /\.profileCopy\s*\{[^}]*min-width:\s*0\s*;/);
  assert.match(css, /\.profileName\s*\{[^}]*overflow-wrap:\s*anywhere\s*;/);
});

for (const failMode of ["error result", "rejected request"] as const) {
  test(`${failMode}: failed auth without a handle stays unavailable, not generic or guest`, async () => {
    const h = harness();
    h.render();
    h.mount();
    h.identity.resolve({ ok: true, handle: null });
    if (failMode === "error result") h.auth.resolve({ data: { user: { email: "untrusted@example.invalid" } }, error: { status: 503 } });
    else h.auth.reject(new Error("Isolated Auth network failure"));
    await flush();
    const html = h.render();
    profileState(html, "error");
    assertNoDefaultIdentity(html);
    assert.ok(!html.includes("untrusted@example.invalid"));
    assert.ok(!html.includes(`>${translate("en", "signin.signIn")}<`));
    assert.equal(h.snapshot().authFailed, true);
  });
}

for (const email of [undefined, null, "", " "]) {
  test(`a signed-in user with ${JSON.stringify(email)} email stays neutral rather than claiming a generic identity`, async () => {
    const h = harness();
    h.render();
    h.mount();
    h.identity.resolve({ ok: true, handle: null });
    h.auth.resolve({ data: { user: { email } }, error: null });
    await flush();
    profileState(h.render(), "error");
    assertNoDefaultIdentity(h.render());
  });
}

test("a malformed Auth user result does not become a confirmed guest", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: null });
  h.auth.resolve({ data: { user: undefined } } as unknown as AuthResult);
  await flush();
  profileState(h.render(), "error");
  assertNoDefaultIdentity(h.render());
  assert.equal(h.snapshot().authFailed, true);
});

for (const missingMode of ["error result", "rejected request"] as const) {
  test(`${missingMode}: an explicit missing session is a confirmed guest`, async () => {
    const h = harness();
    h.render();
    h.mount();
    h.identity.resolve({ ok: true, handle: null });
    if (missingMode === "error result") h.auth.resolve({ data: { user: null }, error: new AuthSessionMissingError() });
    else h.auth.reject(new AuthSessionMissingError());
    await flush();
    profileState(h.render(), "ready");
    assert.ok(h.render().includes(accountCopy("en").guestAccount));
    assert.ok(h.render().includes(accountCopy("en").guestAccountDetails));
    assert.ok(!h.render().includes(accountCopy("en").managedWallet));
    assert.ok(h.render().includes(`>${translate("en", "signin.signIn")}<`));
    assert.equal(h.snapshot().authFailed, false);
  });
}

test("client setup failure is unavailable even if the thrown class resembles a missing session", async () => {
  const h = harness({ clientThrows: true });
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: null });
  await flush();
  profileState(h.render(), "error");
  assertNoDefaultIdentity(h.render());
  assert.equal(h.snapshot().authFailed, true);
});

for (const locale of LOCALES) {
  test(`${locale}: structured identity failure is unavailable, not a missing username`, async () => {
    const h = harness({ locale });
    h.render();
    h.mount();
    h.identity.resolve({ ok: false });
    await flush();
    const html = h.render();
    profileState(html, "error", locale);
    assertNoDefaultIdentity(html, locale);
    assert.ok(html.includes(accountCopy(locale).profileUnavailable));
    assert.ok(html.includes(accountCopy(locale).usernameLoad));
    assert.match(html, /role="alert"/);
    assert.equal(h.snapshot().nameStatus, "error");
  });
}

test("rejected identity lookup leaves an explicit error and no Claim action", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.identity.reject(new Error("Isolated action transport failure"));
  await flush();
  const html = h.render();
  profileState(html, "error");
  assertNoDefaultIdentity(html);
  assert.equal(h.snapshot().loadError, "usernameLoad");
});

test("username outage still permits the actual Account Details route, and photo editing opens from the You avatar", async () => {
  const h = harness(); h.render(); h.mount();
  h.identity.resolve({ ok: false });
  h.auth.resolve({ data: { user: { email: "fixture@example.invalid" } } });
  h.wallet.resolve({ address: PREVIEW_WALLET.address });
  await flush(); const html = h.render();
  profileState(html, "error"); assertNoDefaultIdentity(html);
  // Without a verified account photo there is nothing to edit yet: the neutral placeholder, no edit button.
  assert.doesNotMatch(html, /data-testid="you-photo-edit"/);
  h.openAccountDetails(); assert.deepEqual(h.routes, ["/you/account"]);
  assert.match(source, /<AccountPhotoEditor photo=\{photo\} name=\{avatarName\} \/>/);
});

test("a username registry outage never locks the photo: the verified account photo still opens the editor", async () => {
  const email = "fixture@example.invalid";
  const accountPhoto = { status: "ready", profile: { ownerId: "00000000-0000-4000-8000-000000000001", email, photoUrl: null,
    googlePhotoUrl: null, source: "initials" } };
  for (const outcome of ["error", "loading"] as const) {
    const h = harness({ accountPhoto }); h.render(); h.mount();
    if (outcome === "error") h.identity.resolve({ ok: false });
    h.auth.resolve({ data: { user: { email } } });
    h.wallet.resolve({ address: PREVIEW_WALLET.address });
    await flush(); const html = h.render();
    profileState(html, outcome);
    assert.match(html, /data-testid="you-photo-edit"/, `the avatar button renders while the username is ${outcome}`);
    assert.ok(html.includes(`aria-label="${accountPhotoCopy("en").edit}"`));
    assert.ok(!html.includes(`>${translate("en", "settings.claim")}<`));
    assert.ok(!html.includes(accountCopy("en").guestAccount));
  }
  // A photo whose email is not the verified session's is never editable.
  const other = harness({ accountPhoto: { ...accountPhoto, profile: { ...accountPhoto.profile, email: "someone@example.invalid" } } });
  other.render(); other.mount(); other.identity.resolve({ ok: false }); other.auth.resolve({ data: { user: { email } } });
  other.wallet.resolve({ address: PREVIEW_WALLET.address });
  await flush(); assert.doesNotMatch(other.render(), /data-testid="you-photo-edit"/);
});

test("wallet failure does not overwrite a verified username or restore generic profile", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.identity.resolve({ ok: true, handle: "ariqhermawan" });
  h.wallet.reject(new Error("Isolated wallet failure"));
  await flush();
  const html = h.render();
  profileState(html, "ready");
  assert.ok(html.includes("@ariqhermawan"));
  assert.ok(!html.includes(translate("en", "settings.salapiUser")));
  assert.equal(h.snapshot().loadError, "settingsWalletLoad");
});

test("auth rejection cannot settle or overwrite independently verified identity", async () => {
  const h = harness();
  h.render();
  h.mount();
  h.auth.reject(new Error("Isolated browser auth lookup failure"));
  await flush();
  const pending = h.render();
  profileState(pending, "loading");
  assertNoDefaultIdentity(pending);
  h.identity.resolve({ ok: true, handle: "ariqhermawan" });
  await flush();
  profileState(h.render(), "ready");
  assert.equal(h.snapshot().name, "ariqhermawan");
});

test("unmount prevents all stale fulfilled callbacks from changing component state", async () => {
  const h = harness();
  h.render();
  const cleanup = h.mount();
  assert.equal(typeof cleanup, "function");
  cleanup!();
  const before = h.snapshot();
  h.identity.resolve({ ok: true, handle: "old_identity" });
  h.wallet.resolve({ address: "old_wallet" });
  h.auth.resolve({ data: { user: { email: "old@example.invalid" } } });
  await flush();
  assert.deepEqual(h.snapshot(), before);
  assert.deepEqual(h.changes.filter(name => name !== "darkTheme"), []);
});

test("sign-out in flight suppresses late account, handle and wallet results before document unload", async () => {
  const h = harness();
  h.render();
  h.mount();
  await flush();
  h.changes.length = 0;
  h.beginSignOut();
  const before = h.snapshot();
  h.identity.resolve({ ok: true, handle: "stale_identity" });
  h.wallet.resolve({ address: "stale_wallet" });
  h.auth.resolve({ data: { user: { email: "stale@example.invalid" } } });
  await flush();
  assert.deepEqual(h.snapshot(), before);
  assert.deepEqual(h.changes.filter(name => name !== "darkTheme"), []);
});

test("sign-out in flight suppresses late account failures", async () => {
  const h = harness();
  h.render();
  h.mount();
  await flush();
  h.changes.length = 0;
  h.beginSignOut();
  const before = h.snapshot();
  h.identity.reject(new Error("Old identity rejection"));
  h.wallet.reject(new Error("Old wallet rejection"));
  h.auth.reject(new Error("Old auth rejection"));
  await flush();
  assert.deepEqual(h.snapshot(), before);
  assert.deepEqual(h.changes, []);
});

test("unmount prevents stale failed callbacks from exposing errors on another section", async () => {
  const h = harness();
  h.render();
  const cleanup = h.mount();
  cleanup!();
  const before = h.snapshot();
  h.identity.reject(new Error("Old identity rejection"));
  h.wallet.reject(new Error("Old wallet rejection"));
  h.auth.reject(new Error("Old auth rejection"));
  await flush();
  assert.deepEqual(h.snapshot(), before);
  assert.deepEqual(h.changes.filter(name => name !== "darkTheme"), []);
});

test("effect cleanup followed by a fresh mount still permits the active result", async () => {
  const h = harness();
  h.render();
  const oldCleanup = h.mount();
  oldCleanup!();
  h.mount();
  h.identity.resolve({ ok: true, handle: "active_identity" });
  await flush();
  assert.equal(h.snapshot().name, "active_identity");
  assert.equal(h.changes.filter(name => name === "name").length, 1);
  profileState(h.render(), "ready");
});

test("preview identity is immediately ready and invokes no real handle, wallet or auth lookup", async () => {
  const Screen = loadScreen({ preview: true });
  const initial = renderToStaticMarkup(React.createElement(Screen));
  profileState(initial, "ready");
  assert.ok(initial.includes(`@${PREVIEW_WALLET.handle}`));
  const h = harness({ preview: true });
  h.render();
  h.mount();
  await flush();
  assert.deepEqual(h.calls, { handle: 0, wallet: 0, auth: 0 });
  assert.equal(h.snapshot().nameStatus, "ready");
  assert.equal(h.snapshot().name, PREVIEW_WALLET.handle);
});

// A tab tap to You renders on the client (useSyncExternalStore's client snapshot): with no Supabase session cookie the
// browser cannot be signed in, so the guest card is drawn at once and nothing below it moves when the reads settle.
// The server's HTML (renderToStaticMarkup takes the server snapshot) stays neutral, as the tests above require.
const clientRender = { ...React, useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot() } as typeof React;
for (const locale of LOCALES) {
  test(`${locale}: You opened in the app with no session cookie draws the guest card at once`, () => {
    const html = renderToStaticMarkup(React.createElement(loadScreen({ locale, hooks: clientRender, cookie: "theme=dark" })));
    profileState(html, "ready");
    assert.ok(html.includes(accountCopy(locale).guestAccount));
    assert.ok(html.includes(accountCopy(locale).guestAccountDetails));
    assert.ok(html.includes(translate(locale, "signin.signIn")));
    assert.ok(!html.includes(accountCopy(locale).profileLoading));
  });
}
// A page load (reload, the installed app's launch): the root layout read the request's cookies. With none of Supabase's,
// the server's HTML is already the guest card, so the page does not move once the browser finds the same.
for (const locale of LOCALES) {
  test(`${locale}: a guest's page load of You draws the guest card in the server's HTML`, () => {
    const html = renderToStaticMarkup(React.createElement(loadScreen({ locale, serverNoSession: true })));
    profileState(html, "ready");
    assert.ok(html.includes(accountCopy(locale).guestAccount));
    assert.ok(html.includes(translate(locale, "signin.signIn")));
    assert.ok(!html.includes(accountCopy(locale).profileLoading));
  });
}
// 22 Dec 2026: a guest's Profile was one card on an empty page. The invitation is drawn only for someone known to be a
// guest, with one Sign in on each layout: the blue card's on a phone, the invitation's own on a computer.
test("a guest's Profile says what signing in shows; the settings page and someone who may be signed in never see it", () => {
  type Props = { view?: "settings" | "profile" };
  const render = (options: Parameters<typeof loadScreen>[0], props: Props = { view: "profile" }) =>
    renderToStaticMarkup(React.createElement(loadScreen(options) as React.ComponentType<Props>, props));
  const phone = render({ serverNoSession: true });
  assert.match(phone, /<div class="screen sl-stagger" data-guest="" data-one-page="">/);
  assert.match(phone, /<section data-guest-giving=""><\/section>/, "no second Sign in on a phone");
  const web = render({ serverNoSession: true, webLayout: true });
  assert.match(web, /data-web-you="" data-guest="">/);
  assert.match(web, /<section data-guest-giving=""><div>Sign in<\/div><\/section>/);
  const narrow = render({ serverNoSession: true, webCookie: true });
  assert.match(narrow, /data-web-you="" data-guest="" data-one-page="">/);
  assert.match(narrow, /<section data-guest-giving=""><\/section>/, "the web version in a narrow window draws the phone's blue card, which has the Sign in");
  for (const html of [render({ serverNoSession: true }, {}), render({ serverNoSession: false }), render({ serverNoSession: false, webLayout: true })])
    assert.doesNotMatch(html, /data-guest-giving|data-guest=""|data-one-page/);
});
test("a guest never reads that a wallet failed to load, and nothing pushes the card down", async () => {
  const h = harness(); h.render(); h.mount();
  h.identity.resolve({ ok: true, handle: null });
  h.auth.resolve({ data: { user: null } });
  h.wallet.reject(new Error("Isolated wallet failure"));
  await flush(); const html = h.render();
  profileState(html, "ready"); assert.equal(h.snapshot().loadError, "settingsWalletLoad");
  assert.doesNotMatch(html, /role="alert"/);
});
test("a page load with a session cookie, or without Supabase, keeps the server's HTML neutral", () => {
  const held = renderToStaticMarkup(React.createElement(loadScreen({ serverNoSession: false, referralHidden: false })));
  profileState(held, "loading");
  // A session cookie: a signed-in account's rows are held, inert, so the kept account fills them without moving.
  for (const title of [accountCopy("en").accountDetails, accountCopy("en").inviteFriends]) {
    assert.match(held, new RegExp(`<div class="row"><span class="rowIcon">(?:(?!class="row").)*?<span class="rowTitle">${title}</span>`), title);
    assert.doesNotMatch(held, new RegExp(`<button type="button" class="row"[^>]*>(?:(?!</button>).)*${title}`), `${title} is not a button while held`);
  }
  // Its email's line is held too, so the title does not rise when the email arrives.
  assert.ok(held.includes(`<span class="rowTitle">${accountCopy("en").accountDetails}</span><span class="rowSub">\u00a0</span>`));
  assert.match(held, /<button type="button" class="signOutRow" disabled="" aria-haspopup="dialog">Sign out<\/button>/);
  // Their section says it is busy, so a screen reader does not offer rows that cannot be opened yet.
  assert.match(held, /<section class="sheet" aria-labelledby="account-title" aria-busy="true">/);
  // The wallet line keeps the address's own box.
  assert.match(held, /<span class="walletCopy" aria-hidden="true">\u00a0<\/span>/);
  // No session cookie (the guest's card, above) or no Supabase: no account rows.
  const guest = renderToStaticMarkup(React.createElement(loadScreen({ serverNoSession: true })));
  assert.ok(!guest.includes(`<span class="rowTitle">${accountCopy("en").accountDetails}</span>`));
  assert.ok(!guest.includes(">Sign out<"));
  assert.ok(guest.includes("<section class=\"sheet\" aria-labelledby=\"account-title\">"), "a guest's account section is not busy");
  // Without Supabase the layout never says "no session", and You stays as it was even if it did.
  profileState(renderToStaticMarkup(React.createElement(loadScreen({ serverNoSession: true, configured: false }))), "loading");
  // The root layout asks with each cookie's value, so a session cookie proxy.ts emptied (a refused refresh) is none
  // (lib/supabase/client.ts hasAuthCookie, tested in auth-no-verdict).
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /const signedIn = hasAuthCookie\(jar\.getAll\(\)\.map\(\(\{ name, value \}\) => `\$\{name\}=\$\{value\}`\)\.join\("; "\)\);/);
  assert.match(layout, /const noSessionCookie = supabaseConfigured\(\) && !signedIn;/);
});
test("any Supabase session cookie, whole or in chunks, keeps You neutral until its reads answer", () => {
  for (const cookie of ["sb-abc-auth-token=base64-eyJ", "theme=dark; sb-abc-auth-token.0=base64-eyJ; sb-abc-auth-token.1=x"]) {
    const html = renderToStaticMarkup(React.createElement(loadScreen({ hooks: clientRender, cookie })));
    profileState(html, "loading");
    assertNoDefaultIdentity(html);
  }
  const unconfigured = renderToStaticMarkup(React.createElement(loadScreen({ hooks: clientRender, cookie: "", configured: false })));
  // Without Supabase the cookie decides nothing: You stays as it was.
  profileState(unconfigured, "loading");
});

// Owner, 22 Dec 2026: inviting friends is hidden for now (lib/referral.ts). One switch brings the row back.
test("no settings screen offers Invite friends while referral is hidden", () => {
  const { inviteFriends, accountDetails } = accountCopy("en");
  type Props = { inPanel?: boolean };
  const render = (options: Parameters<typeof loadScreen>[0], props: Props) =>
    renderToStaticMarkup(React.createElement(loadScreen(options) as React.ComponentType<Props>, props));
  for (const webLayout of [false, true]) for (const inPanel of [false, true])
    assert.ok(!render({ webLayout }, { inPanel }).includes(inviteFriends), `web ${webLayout}, panel ${inPanel}`);
  const reopened = render({ referralHidden: false }, {});
  for (const row of [accountDetails, inviteFriends]) assert.ok(reopened.includes(`>${row}<`), row);
});

// Owner pick B (20 Dec 2026, board B1): on a computer the web drawer is short, and everything else is one tap away on the
// Settings page's rail. The phone panel and the /settings page keep every row.
test("the web drawer on a computer keeps only the card, All settings, Salapi app, causes, Currency and Help & legal", () => {
  const c = accountCopy("en");
  const p = accountParityCopy("en");
  type Props = { inPanel?: boolean };
  const render = (webLayout: boolean, props: Props) =>
    renderToStaticMarkup(React.createElement(loadScreen({ webLayout }) as React.ComponentType<Props>, props));
  const hidden = [translate("en", "settings.language"), c.appearance, translate("en", "settings.notifications"), translate("en", "settings.security")];

  const slim = render(true, { inPanel: true });
  assert.ok(slim.includes(`>${c.allSettings}<`), "the drawer offers All settings");
  for (const kept of [c.salapiApp, c.fundraising, c.yourCauses, "Saved causes", p.currency, c.helpLegal, c.helpCenter, c.contactSupport, DELETE_ACCOUNT_EMAIL, c.privacy, c.terms]) {
    assert.ok(slim.includes(kept.replaceAll("&", "&amp;")), `the web drawer keeps ${kept}`);
  }
  assert.ok(!slim.includes('id="account-title"'), "Username, Account details and Invite friends live on the Settings page");
  for (const gone of hidden) assert.ok(!slim.includes(`>${gone}<`), `${gone} lives on the Settings page and in the header`);

  for (const [name, html] of [["phone panel", render(false, { inPanel: true })], ["web /settings page", render(true, {})]] as const) {
    assert.ok(!html.includes(`>${c.allSettings}<`), `the ${name} has no All settings button`);
    assert.ok(html.includes('id="account-title"'), `the ${name} keeps the Account group`);
    for (const row of hidden) assert.ok(html.includes(`>${row}<`), `the ${name} keeps ${row}`);
  }
});
