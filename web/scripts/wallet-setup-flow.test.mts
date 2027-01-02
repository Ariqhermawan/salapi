import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { walletSetupCopy } from "../lib/i18n/wallet-setup.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import * as adminHost from "../lib/admin-host.ts";
import { referralSignupEligible, signupReturnPath } from "../lib/referral.ts";
import { signInClaimPath } from "../lib/username-onboarding.ts";
import { entryCopy } from "../lib/i18n/home-entry.ts";

// Actual callback/action/screen code, isolated at SDK, funding and router
// boundaries. No real Auth, cookie exchange, database, Friendbot or signing.
const address = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const secret = "S-RAW-CUSTODY-SECRET-MUST-NOT-BE-SERIALIZED";
function compile(path: string) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
}
function pureModule(path: string): Record<string, (...args: never[]) => unknown> {
  const exports = {} as Record<string, (...args: never[]) => unknown>;
  runInNewContext(compile(path), { exports, URL, require(name: string) {
    if (name === "@/lib/ui/app-navigation" || name === "./ui/app-navigation") return pureModule("../lib/ui/app-navigation.ts");
    throw new Error(`Unexpected pure dependency ${name}`);
  } }); return exports;
}
const redirects = pureModule("../lib/authRedirect.ts");
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void; const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }

function callbackHarness({ preview = false, configured = true, exchangeError = false, exchangeThrows = false, serverThrows = false, setupFails = false, newAccount = false } = {}) {
  const cookieJar = new Map<string, string>([["existing-session", "fixture-existing-session"]]);
  const calls = { exchange: [] as string[], prepare: 0, deleted: [] as string[], order: [] as string[], grants: [] as unknown[], devices: [] as unknown[][] };
  type Redirect = { status: number; headers: Headers; cookies: { delete: (name: string) => void } };
  const exports = {} as { GET: (request: Request) => Promise<Redirect> };
  // The route and the shared post-login steps it calls (also used by the Google ID-token action).
  const postLogin = {} as Record<string, unknown>;
  runInNewContext(compile("../app/auth/callback/route.ts"), { exports, URL, console: { error: () => {} }, require: callbackRequire });
  function callbackRequire(name: string): unknown {
    if (name === "server-only") return {};
    if (name === "@/lib/server/post-login") {
      if (!Object.keys(postLogin).length) runInNewContext(compile("../lib/server/post-login.ts"), { exports: postLogin, URL, require: callbackRequire });
      return postLogin;
    }
    if (name === "next/server") return { NextResponse: { redirect(location: string) {
      return { status: 307, headers: new Headers({ location }), cookies: { delete(name: string) { calls.deleted.push(name); cookieJar.delete(name); } } };
    } } };
    if (name === "@/lib/local-preview") return { isLocalPreview: preview };
    if (name === "@/lib/supabase/env") return { supabaseConfigured: () => configured };
    if (name === "@/lib/authRedirect") return redirects;
    if (name === "@/lib/ui/app-navigation") return pureModule("../lib/ui/app-navigation.ts");
    if (name === "@/lib/admin-host") return adminHost;
    if (name === "@/lib/server/referrals") return { async prepareSignupSource() { return null; } };
    if (name === "@/lib/referral") return { referralSignupEligible, signupReturnPath };
    if (name === "@/lib/username-onboarding") return { signInClaimPath };
    // Only a new account (below) is offered Claim username here; the registry answers "has a name" for anyone else.
    if (name === "@/lib/server/usernameOnboarding") return { async ownerWithoutUsername() { return false; } };
    if (name === "@/lib/supabase/server") return { async createSupabaseServer() {
      if (serverThrows) throw new Error("Fixture cookie/Auth creation outage");
      return { auth: { async exchangeCodeForSession(code: string) {
        calls.exchange.push(code); calls.order.push("exchange");
        if (exchangeThrows) throw new Error("Fixture Auth connection outage");
        if (exchangeError) return { error: { message: "Fixture PKCE exchange rejected" } };
        cookieJar.set("access-session", "fixture-access-session"); cookieJar.set("refresh-session", "fixture-refresh-session");
        const now = Date.now();
        return { data: { user: { id: "00000000-0000-4000-8000-000000000001",
          created_at: new Date(newAccount ? now - 5_000 : Date.parse("2026-11-01T00:00:00.000Z")).toISOString(),
          last_sign_in_at: new Date(now - 1_000).toISOString() } }, error: null };
      }, signOut() { throw new Error("Wallet setup must not sign out an exchanged valid session"); } } };
    } };
    // The 100 USDC grant is handed to the scheduler (which runs it in after(), only while USDC_GRANT_MODE=signup).
    if (name === "@/lib/server/landingStats") return { refreshLandingStatsAfter() {} };
    if (name === "@/lib/server/sharedAccountPhoto") return { dropSharedAccountPhoto() {} };
    // The admin device report: the browser of a successful exchange is recorded (after the response).
    if (name === "@/lib/server/userDevices") return { recordSignInDevice(...args: unknown[]) { calls.devices.push(args); calls.order.push("device"); return true; } };
    if (name === "@/lib/server/usdcGrantSchedule") return { scheduleUsdcGrant(userId: unknown) {
      assert.equal(calls.prepare, 1, "only once the wallet is ready"); calls.grants.push(userId); return true; } };
    if (name === "@/lib/server/userWallet") return { async prepareAuthenticatedWallet() {
      calls.prepare++; calls.order.push("prepare");
      assert.equal(cookieJar.get("access-session"), "fixture-access-session");
      if (setupFails) throw new Error(`Fixture provisioning failure ${secret}`);
      return { publicKey: address, secret, demo: false };
    } };
    throw new Error(`Unexpected callback dependency ${name}`);
  }
  return { calls, cookieJar, get: (path: string, cookie?: string, host?: string) =>
    exports.GET(new Request(`https://${host ?? "salapi.app"}${path}`, { headers: { ...(cookie ? { cookie } : {}), ...(host ? { host } : {}), "user-agent": "Fixture Browser/1.0" } })) };
}

test("admin host sign-in keeps the session but never provisions a wallet or lands on /wallet/setup", async () => {
  const h = callbackHarness({ setupFails: true });
  const response = await h.get("/auth/callback?code=fixture-code&next=%2F", undefined, "admin.salapi.app");
  assert.equal(response.headers.get("location"), "https://admin.salapi.app/");
  assert.deepEqual(h.calls.exchange, ["fixture-code"]);
  assert.equal(h.calls.prepare, 0);
  assert.equal(h.cookieJar.get("access-session"), "fixture-access-session");
  const failed = await callbackHarness({ exchangeError: true }).get("/auth/callback?code=bad&next=%2F", undefined, "admin.salapi.app");
  assert.equal(failed.headers.get("location"), "https://admin.salapi.app/signin?error=oauth&next=%2F");
});

for (const next of ["/send", "/campaigns?create=1"]) {
  test(`successful OAuth exchange prepares personal wallet before redirecting to${next}`, async () => {
    const h = callbackHarness(); const response = await h.get(`/auth/callback?code=fixture-code&next=${encodeURIComponent(next)}`);
    assert.equal(response.headers.get("location"), `https://salapi.app${next}`); assert.equal(h.calls.exchange[0], "fixture-code"); assert.equal(h.calls.prepare, 1);
    assert.deepEqual(h.calls.order, ["exchange", "device", "prepare"]); assert.deepEqual(h.calls.devices, [["00000000-0000-4000-8000-000000000001", "Fixture Browser/1.0"]]); assert.equal(h.cookieJar.get("access-session"), "fixture-access-session"); assert.equal(h.cookieJar.get("refresh-session"), "fixture-refresh-session");
    assert.deepEqual(h.calls.deleted, ["salapi_auth_next"]); assert.ok(!JSON.stringify(response).includes(secret));
  });
  test(`setup failure retains exchanged session and original destination${next}`, async () => {
    const h = callbackHarness({ setupFails: true }); const response = await h.get(`/auth/callback?code=fixture-code&next=${encodeURIComponent(next)}`);
    assert.equal(response.headers.get("location"), `https://salapi.app/wallet/setup?next=${encodeURIComponent(next)}`);
    assert.equal(h.cookieJar.get("access-session"), "fixture-access-session"); assert.equal(h.cookieJar.get("refresh-session"), "fixture-refresh-session");
    assert.deepEqual(h.calls.deleted, ["salapi_auth_next"]); assert.ok(!response.headers.get("location")!.includes(secret));
  });
}
test("Auth exchange error goes to sign-in with original destination, never calls provisioning", async () => {
  const h = callbackHarness({ exchangeError: true }); const response = await h.get("/auth/callback?code=rejected&next=%2Fcampaigns%3Fcreate%3D1");
  assert.equal(response.headers.get("location"), "https://salapi.app/signin?error=oauth&next=%2Fcampaigns%3Fcreate%3D1"); assert.equal(h.calls.prepare, 0); assert.equal(h.cookieJar.has("access-session"), false); assert.deepEqual(h.calls.devices, [], "a rejected exchange records no device");
});
test("provider rejection without a code returns a generic sign-in error and preserves the safe destination", async () => {
  const h = callbackHarness();
  const response = await h.get("/auth/callback?error=access_denied&error_description=private-provider-detail&next=%2Fsend");
  assert.equal(response.headers.get("location"), "https://salapi.app/signin?error=oauth&next=%2Fsend");
  assert.deepEqual(h.calls.exchange, []); assert.equal(h.calls.prepare, 0);
  assert.deepEqual(h.calls.deleted, ["salapi_auth_next"]);
  assert.ok(!response.headers.get("location")!.includes("private-provider-detail"));
});
for (const failure of [{ exchangeThrows: true }, { serverThrows: true }]) test(`thrown Auth failure is retryable without losing next${JSON.stringify(failure)}`, async () => {
  const h = callbackHarness(failure); const response = await h.get("/auth/callback?code=fixture&next=%2Fsend");
  assert.equal(response.headers.get("location"), "https://salapi.app/signin?error=oauth&next=%2Fsend"); assert.equal(h.calls.prepare, 0);
});
test("stored OAuth destination wins over callback query, and malformed cookie falls back safely", async () => {
  const h = callbackHarness({ setupFails: true }); const response = await h.get("/auth/callback?code=fixture&next=%2Fsend", "salapi_auth_next=%2Fcampaigns%3Fcreate%3D1");
  assert.equal(response.headers.get("location"), "https://salapi.app/wallet/setup?next=%2Fcampaigns%3Fcreate%3D1");
  const fallback = callbackHarness(); assert.equal((await fallback.get("/auth/callback?next=%2Fsend", "salapi_auth_next=%broken")).headers.get("location"), "https://salapi.app/send");
});
test("OAuth from the landing phone frame returns to the public root after wallet setup", async () => {
  const h = callbackHarness();
  const response = await h.get("/auth/callback?code=fixture-code", "salapi_auth_next=%2F");
  assert.equal(response.headers.get("location"), "https://salapi.app/");
  assert.equal(h.calls.prepare, 1);
  assert.deepEqual(h.calls.deleted, ["salapi_auth_next"]);
});
for (const [title, options, path] of [
  ["ordinary GET without OAuth code", {}, "/auth/callback?next=%2Fsend"],
  ["local preview OAuth callback", { preview: true }, "/auth/callback?code=fixture&next=%2Fsend"],
  ["unconfigured Auth callback", { configured: false }, "/auth/callback?code=fixture&next=%2Fsend"],
] as const) test(`${title} never exchanges sessions, provisions wallets or funds accounts`, async () => {
  const h = callbackHarness(options); assert.equal((await h.get(path)).headers.get("location"), "https://salapi.app/send"); assert.equal(h.calls.exchange.length, 0); assert.equal(h.calls.prepare, 0);
  assert.deepEqual(h.calls.grants, [], "and never schedules the USDC grant");
});
test("the USDC grant is scheduled only after a sign-in's wallet is ready: once, for that account, never on setup failure or admin", async () => {
  const h = callbackHarness();
  assert.equal((await h.get("/auth/callback?code=fixture-code&next=%2Fsend")).headers.get("location"), "https://salapi.app/send");
  assert.deepEqual(h.calls.grants, ["00000000-0000-4000-8000-000000000001"]);
  const failed = callbackHarness({ setupFails: true });
  await failed.get("/auth/callback?code=fixture-code&next=%2Fsend");
  assert.deepEqual(failed.calls.grants, []);
  const admin = callbackHarness();
  await admin.get("/auth/callback?code=fixture-code&next=%2F", undefined, "admin.salapi.app");
  assert.deepEqual(admin.calls.grants, []);
  const rejected = callbackHarness({ exchangeError: true });
  await rejected.get("/auth/callback?code=bad&next=%2Fsend");
  assert.deepEqual(rejected.calls.grants, []);
});
for (const next of ["https://evil.invalid", "//evil.invalid", "/\\evil.invalid", "/%5Cevil.invalid", "/%2F%2Fevil.invalid", "/%252F%252Fevil.invalid", "/%0Aevil", "/auth/callback?code=private", "/tx/private", "/bad%ZZ"]) {
  test(`OAuth callback rejects unsafe/private destination${JSON.stringify(next)}`, async () => {
    const h = callbackHarness(); const response = await h.get(`/auth/callback?next=${encodeURIComponent(next)}`); assert.equal(response.headers.get("location"), "https://salapi.app/app");
  });
}

test("a new account's OAuth sign-in goes on to Claim username, then where it was going; setup recovery keeps it", async () => {
  const h = callbackHarness({ newAccount: true });
  const response = await h.get("/auth/callback?code=fixture-code&next=%2Fdonate%2Fv2-5");
  assert.equal(response.headers.get("location"), "https://salapi.app/username?next=%2Fdonate%2Fv2-5&signin=1");
  assert.deepEqual(h.calls.order, ["exchange", "device", "prepare"]);
  const recovery = callbackHarness({ newAccount: true, setupFails: true });
  assert.equal((await recovery.get("/auth/callback?code=fixture-code&next=%2Fdonate%2Fv2-5")).headers.get("location"),
    `https://salapi.app/wallet/setup?next=${encodeURIComponent("/username?next=%2Fdonate%2Fv2-5&signin=1")}`);
});

function actionHarness({ preview = false, fails = false } = {}) {
  const calls = { prepare: 0, grants: 0 }; const exports = {} as { initializeWallet: () => Promise<{ ok: boolean; address?: string }> };
  runInNewContext(compile("../app/wallet-setup-actions.ts"), { exports, require(name: string) {
    if (name === "@/lib/local-preview") return { isLocalPreview: preview };
    if (name === "@/lib/server/userWallet") return { async prepareAuthenticatedWallet() { calls.prepare++; if (fails) throw new Error(`Fixture verified-auth/setup failure ${secret}`); return { publicKey: address, secret, demo: false }; } };
    if (name === "@/lib/server/landingStats") return { refreshLandingStatsAfter() {} };
    if (name === "@/lib/server/usdcGrantSchedule") return { async scheduleUsdcGrantForCurrentUser() {
      assert.equal(calls.prepare, 1, "only once the wallet is ready"); calls.grants++; return true; } };
    throw new Error(`Unexpected setup action dependency ${name}`);
  } }); return { calls, invoke: exports.initializeWallet };
}
test("the setup POST schedules the USDC grant once its wallet is ready, never on failure or in local preview", async () => {
  const ok = actionHarness(); assert.equal((await ok.invoke()).ok, true); assert.equal(ok.calls.grants, 1);
  const failed = actionHarness({ fails: true }); assert.equal((await failed.invoke()).ok, false); assert.equal(failed.calls.grants, 0);
  const preview = actionHarness({ preview: true }); assert.equal((await preview.invoke()).ok, false); assert.equal(preview.calls.grants, 0);
});
test("setup action returns only confirmed public address, no key or signer fields", async () => {
  const h = actionHarness(), result = await h.invoke(); assert.equal(result.ok, true); assert.equal(result.address, address); assert.deepEqual(Object.keys(result).sort(), ["address", "ok"]);
  assert.ok(!JSON.stringify(result).includes(secret)); assert.equal(h.calls.prepare, 1);
});
test("setup/auth provider failure returns neutral false without serializing provider messages", async () => {
  const h = actionHarness({ fails: true }), result = await h.invoke(); assert.equal(result.ok, false); assert.equal(result.address, undefined); assert.deepEqual(Object.keys(result), ["ok"]); assert.ok(!JSON.stringify(result).includes(secret));
});
test("local preview setup action fails closed before authenticated helper/network/key access", async () => {
  const h = actionHarness({ preview: true }); assert.equal((await h.invoke()).ok, false); assert.equal(h.calls.prepare, 0);
});

function screenHarness({ locale = "en" as Locale, preview = false, nextPath = "/send" } = {}) {
  const states: unknown[] = [], refs: { current: unknown }[] = [];
  // Effects as React commits them: one with no deps runs after every render, one with deps only when they change.
  const effects: { run: () => void; deps?: unknown[] }[] = [], committed: (unknown[] | undefined | null)[] = [];
  let stateCursor = 0, refCursor = 0, effectCursor = 0;
  const calls = { initializations: [] as ReturnType<typeof deferred<{ ok: boolean; address?: string }>>[], replaces: [] as string[], toasts: [] as string[] };
  const exports = {} as { default: (props: { nextPath: string }) => React.ReactElement };
  runInNewContext(compile("../components/screens/WalletSetupScreen.tsx"), { exports, navigator: { onLine: true },
    require(name: string) {
      if (name === "react") return { ...React, useState(initial: unknown) { const index = stateCursor++; if (index >= states.length) states[index] = initial; return [states[index], (value: unknown) => { states[index] = typeof value === "function" ? value(states[index]) : value; }]; }, useRef(initial: unknown) { const index = refCursor++; return refs[index] ?? (refs[index] = { current: initial }); },
        useEffect(run: () => void, deps?: unknown[]) { effects[effectCursor++] = { run, deps }; } };
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "next/link") return { __esModule: true, default: (props: { href: string; children: React.ReactNode }) => React.createElement("a", { href: props.href }, props.children) };
      if (name === "next/navigation") return { useRouter: () => ({ replace: (destination: string) => calls.replaces.push(destination) }) };
      if (name === "@remixicon/react") return new Proxy({}, { get: () => () => null });
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/lib/i18n/wallet-setup") return { walletSetupCopy };
      if (name === "@/lib/i18n/home-entry") return { entryCopy };
      if (name === "@/lib/entry-toast") return { showToast: (text: string) => calls.toasts.push(text) };
      if (name === "@/lib/local-preview") return { isLocalPreview: preview };
      if (name === "@/lib/authRedirect") return redirects;
      if (name === "@/lib/ui/app-navigation") return pureModule("../lib/ui/app-navigation.ts");
      if (name === "@/app/wallet-setup-actions") return { initializeWallet() { const response = deferred<{ ok: boolean; address?: string }>(); calls.initializations.push(response); return response.promise; } };
      if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
      throw new Error(`Unexpected setup screen dependency ${name}`);
    },
  });
  const render = () => { stateCursor = refCursor = effectCursor = 0; return exports.default({ nextPath }); };
  /** Render, then commit: run the effects this render scheduled, as React would after painting. */
  const mount = () => {
    const tree = render();
    effects.slice(0, effectCursor).forEach((effect, index) => {
      const before = committed[index];
      if (before !== undefined && effect.deps && before && effect.deps.length === before.length && effect.deps.every((dep, i) => Object.is(dep, before[i]))) return;
      committed[index] = effect.deps ?? null; effect.run();
    });
    return tree;
  };
  return { calls, render, mount, copy: (key: Parameters<typeof walletSetupCopy>[1]) => walletSetupCopy(locale, key), entry: (phrase: Parameters<typeof entryCopy>[1]) => entryCopy(locale, phrase) };
}
function nodes(tree: unknown): React.ReactElement<Record<string, unknown>>[] {
  if (!React.isValidElement<Record<string, unknown>>(tree)) return Array.isArray(tree) ? tree.flatMap(nodes) : [];
  return [tree, ...nodes(tree.props.children)];
}
function words(tree: unknown): string {
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(words).join("");
  return React.isValidElement<Record<string, unknown>>(tree) ? words(tree.props.children) : "";
}
function button(h: ReturnType<typeof screenHarness>, key: "retry") { return nodes(h.render()).find(node => node.type === "button" && words(node) === h.copy(key))!; }
/** Opens the screen and lets its own silent first check fail, which is when Retry and "Sign in again" appear. */
async function afterFailedCheck(options: Parameters<typeof screenHarness>[0] = {}, failure: "false" | "throw" = "false") {
  const h = screenHarness(options); h.mount();
  assert.equal(h.calls.initializations.length, 1, "the screen checks once by itself on opening");
  if (failure === "throw") h.calls.initializations[0].reject(new Error(`Fixture outage ${secret}`)); else h.calls.initializations[0].resolve({ ok: false });
  await flushScreen();
  return h;
}
const flushScreen = () => new Promise(resolve => setImmediate(resolve));

test("opening the screen shows only a calm check and starts one silent wallet check, never two", () => {
  const h = screenHarness(); const html = renderToStaticMarkup(h.mount());
  assert.ok(html.includes(h.entry("Finish wallet setup"))); assert.ok(html.includes(h.copy("waiting"))); assert.ok(html.includes(h.entry("Checking your wallet…")));
  assert.ok(html.includes('aria-busy="true"')); assert.ok(html.includes("wallet-setup-checking"));
  // No warning, no Retry, no "Sign in again" while the first check runs.
  assert.ok(!html.includes(h.entry("Wallet setup is not confirmed yet"))); assert.ok(!html.includes(h.copy("retry"))); assert.ok(!html.includes(h.copy("signin")));
  assert.ok(!html.includes('role="alert"'));
  assert.equal(h.calls.initializations.length, 1);
  h.mount(); h.mount();
  assert.equal(h.calls.initializations.length, 1, "re-renders never start another check");
  assert.equal(h.calls.replaces.length, 0); assert.deepEqual(h.calls.toasts, []);
});
test("funded late: the silent check confirms the wallet and goes straight on, with no warning ever shown", async () => {
  for (const next of ["/username?next=%2Fdonate%2Fv2-5&signin=1", "/you/heard?next=%2Fsend&claim=1", "/send"]) {
    const h = screenHarness({ nextPath: next }); h.mount();
    h.calls.initializations[0].resolve({ ok: true, address }); await flushScreen();
    assert.deepEqual(h.calls.toasts, [h.entry("Wallet ready")]); assert.deepEqual(h.calls.replaces, [next], "a sign-in's Claim username or heard step continues");
    const html = renderToStaticMarkup(h.render());
    assert.ok(!html.includes(h.entry("Wallet setup is not confirmed yet")), "still calm while it leaves"); assert.ok(!html.includes(address));
  }
});
test("truly failing: only after the silent check fails does the existing warning appear, with Retry and Sign in again", async () => {
  for (const failure of ["false", "throw"] as const) {
    const h = await afterFailedCheck({}, failure); const html = renderToStaticMarkup(h.render());
    assert.ok(html.includes(h.entry("Wallet setup is not confirmed yet")));
    assert.ok(html.includes(h.entry("Check your connection and retry, or sign in again. Your saved wallet will not be replaced.")));
    assert.match(html, /role="alert"/); assert.ok(html.includes(h.copy("retry"))); assert.ok(html.includes(h.copy("signin")));
    assert.equal(button(h, "retry").props.disabled, false); assert.ok(!html.includes(secret));
    assert.equal(h.calls.initializations.length, 1, "no retry loop: the next check waits for the person");
    assert.deepEqual(h.calls.toasts, []); assert.deepEqual(h.calls.replaces, []);
  }
});
test("the USDC grant starts only from sign-in, POST actions and the cron: no page, layout or other GET imports it", () => {
  const root = new URL("../", import.meta.url);
  const walk = (dir: URL): string[] => readdirSync(dir).flatMap(name => {
    const entry = new URL(name, dir);
    return statSync(entry).isDirectory() ? walk(new URL(`${name}/`, dir)) : /\.tsx?$/.test(name) ? [entry.pathname.slice(root.pathname.length)] : [];
  });
  const files = ["app/", "lib/", "components/"].flatMap(dir => walk(new URL(dir, root))).sort();
  const text = (file: string) => readFileSync(new URL(file, root), "utf8");
  const importers = (module: string) => files.filter(file => text(file).includes(`from "@/lib/server/${module}"`));
  // The scheduler (after() + provisionUsdcGrant) is called from the sign-in steps and the wallet-setup POST action.
  assert.deepEqual(importers("usdcGrantSchedule"), ["app/wallet-setup-actions.ts", "lib/server/post-login.ts"]);
  // The sign-in steps run in the OAuth callback (which already creates the wallet) and the ID-token server action only.
  assert.deepEqual(importers("post-login"), ["app/auth/callback/route.ts", "app/google-signin-actions.ts"]);
  // The state machine itself: the cron sweep, the server actions file, the scheduler, and the reads of the admin snapshot
  // and the daily digest (both behind the cron secret).
  // Delete account only writes the identity mark on the grant row.
  assert.deepEqual(importers("usdcGrants"), ["app/account-delete-actions.ts", "app/api/cron/admin-snapshot/route.ts", "app/api/cron/usdc-grants/route.ts",
    "app/usdc-wallet-actions.ts", "lib/server/dailyDigest.ts", "lib/server/usdcGrantSchedule.ts"]);
  for (const file of ["app/usdc-wallet-actions.ts", "app/wallet-setup-actions.ts"]) assert.match(text(file), /^"use server";/, file);
  assert.match(text("app/api/cron/admin-snapshot/route.ts"), /import \{ readUsdcGrantHealth \} from "@\/lib\/server\/usdcGrants";/,
    "the snapshot only reads the grant counts");
  assert.match(text("lib/server/dailyDigest.ts"), /import \{ readUsdcGrantHealth \} from "@\/lib\/server\/usdcGrants";/,
    "the digest only reads the grant counts");
  assert.match(text("app/api/cron/usdc-grants/route.ts"), /import \{ sweepUsdcGrants \} from "@\/lib\/server\/usdcGrants";/);
});
test("actual wallet setup page awaits URL parameters only, no auth/provision/funding dependency on GET", async () => {
  const exports = {} as { default: (props: { searchParams: Promise<{ next?: string | string[] }> }) => Promise<React.ReactElement<{ nextPath: string }>>; metadata: { title: string } };
  runInNewContext(compile("../app/wallet/setup/page.tsx"), { exports, require(name: string) {
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "@/components/screens/WalletSetupScreen") return { __esModule: true, default: "WalletSetupScreen" };
    throw new Error(`Unexpected GET setup dependency ${name}; wallet preparation belongs to explicit retry only`);
  } });
  assert.equal(exports.metadata.title, "Wallet setup · Salapi");
  for (const [value, expected] of [["/send", "/send"], ["/campaigns?create=1", "/campaigns?create=1"], [undefined, "/app"], [["/send", "/campaigns"], "/app"]] as const) {
    const page = await exports.default({ searchParams: Promise.resolve({ next: Array.isArray(value) ? [...value] : value as string | undefined }) });
    assert.equal(page.props.nextPath, expected);
  }
});
test("rapid retry clicks start one preparation, disable controls and never claim ready while pending", async () => {
  const h = await afterFailedCheck(); const click = button(h, "retry").props.onClick as () => Promise<void>; const first = click(), second = click();
  assert.equal(h.calls.initializations.length, 2); assert.equal(button(h, "retry").props.disabled, true); assert.equal(button(h, "retry").props["aria-busy"], true);
  const html = renderToStaticMarkup(h.render()); assert.ok(html.includes(h.entry("Checking your wallet…"))); assert.ok(!html.includes(h.entry("Wallet ready")));
  assert.deepEqual(h.calls.toasts, []); assert.equal(h.calls.replaces.length, 0);
  h.calls.initializations[1].resolve({ ok: false }); await Promise.all([first, second]); assert.equal(button(h, "retry").props.disabled, false); assert.equal(h.calls.replaces.length, 0);
  assert.match(renderToStaticMarkup(h.render()), /role="alert"/); assert.deepEqual(h.calls.toasts, []);
});
for (const failsWithThrow of [false, true]) test(`failed retry does not claim wallet ready, then a confirmed retry says so and continues${failsWithThrow ? " after throw" : ""}`, async () => {
  const h = await afterFailedCheck({ nextPath: "/campaigns?create=1" }); const first = (button(h, "retry").props.onClick as () => Promise<void>)();
  if (failsWithThrow) h.calls.initializations[1].reject(new Error(`Fixture outage ${secret}`)); else h.calls.initializations[1].resolve({ ok: false }); await first;
  const failed = renderToStaticMarkup(h.render()); assert.ok(failed.includes(h.entry("Wallet setup is not confirmed yet"))); assert.ok(!failed.includes(secret));
  assert.deepEqual(h.calls.toasts, []); assert.deepEqual(h.calls.replaces, []);
  const second = (button(h, "retry").props.onClick as () => Promise<void>)(); h.calls.initializations[2].resolve({ ok: true, address }); await second;
  // No extra step (source WalletSetup07): a toast says it, and the sign-in goes on to what was asked for.
  assert.deepEqual(h.calls.toasts, [h.entry("Wallet ready")]); assert.deepEqual(h.calls.replaces, ["/campaigns?create=1"]);
  assert.ok(!renderToStaticMarkup(h.render()).includes(address), "the wallet address is not a success screen");
});
for (const next of ["/send", "/campaigns?create=1", "/circles/tino-relief?tab=updates#latest"]) test(`sign-in and confirmed setup preserve original destination${next}`, async () => {
  const h = await afterFailedCheck({ nextPath: next }); const link = nodes(h.render()).find(node => typeof node.props.href === "string")!; assert.equal(link.props.href, `/signin?next=${encodeURIComponent(next)}`);
  const save = (button(h, "retry").props.onClick as () => Promise<void>)(); h.calls.initializations[1].resolve({ ok: true, address }); await save;
  assert.deepEqual(h.calls.replaces, [next]);
});
for (const next of ["https://evil.invalid", "//evil.invalid", "/\\evil.invalid", "/%5Cevil.invalid", "/%2F%2Fevil.invalid", "/%252F%252Fevil.invalid", "/wallet/setup", "/wallet/setup?next=/send", "/wallet/setup#again", "/wallet/setup/", "/x/../wallet/setup?next=/send", "/%77allet/setup"]) test(`setup rejects unsafe or self-target${JSON.stringify(next)}`, async () => {
  const h = await afterFailedCheck({ nextPath: next }); const link = nodes(h.render()).find(node => typeof node.props.href === "string")!; assert.equal(link.props.href, "/signin?next=%2Fapp");
  const save = (button(h, "retry").props.onClick as () => Promise<void>)(); h.calls.initializations[1].resolve({ ok: true, address }); await save;
  assert.deepEqual(h.calls.replaces, ["/app"]);
  // The silent check is held to the same guard.
  const quiet = screenHarness({ nextPath: next }); quiet.mount(); quiet.calls.initializations[0].resolve({ ok: true, address }); await flushScreen();
  assert.deepEqual(quiet.calls.replaces, ["/app"]);
});
test("preview retry is disabled and never initializes a wallet", async () => {
  const h = screenHarness({ preview: true }); h.mount();
  assert.equal(h.calls.initializations.length, 0, "no silent check in local preview either");
  assert.equal(button(h, "retry").props.disabled, true);
  await (button(h, "retry").props.onClick as () => Promise<void>)();
  assert.equal(h.calls.initializations.length, 0); assert.deepEqual(h.calls.replaces, []);
  const html = renderToStaticMarkup(h.render()); assert.ok(html.includes("Wallet setup is not confirmed yet")); assert.ok(html.includes(h.copy("preview")));
});
for (const locale of LOCALES) test(`${locale}: initial, waiting, failed and ready copy stay localized`, async () => {
  const opening = screenHarness({ locale }); const calm = renderToStaticMarkup(opening.mount());
  assert.ok(calm.includes(opening.entry("Finish wallet setup"))); assert.ok(calm.includes(opening.copy("waiting"))); assert.ok(calm.includes(opening.entry("Checking your wallet…")));
  const h = await afterFailedCheck({ locale }); assert.ok(renderToStaticMarkup(h.render()).includes(h.entry("Wallet setup is not confirmed yet")));
  const save = (button(h, "retry").props.onClick as () => Promise<void>)(); assert.ok(renderToStaticMarkup(h.render()).includes(h.entry("Checking your wallet…")));
  h.calls.initializations[1].resolve({ ok: false }); await save; assert.ok(renderToStaticMarkup(h.render()).includes(h.entry("Wallet setup is not confirmed yet")));
  const retry = (button(h, "retry").props.onClick as () => Promise<void>)(); h.calls.initializations[2].resolve({ ok: true, address }); await retry;
  assert.deepEqual(h.calls.toasts, [h.entry("Wallet ready")]); assert.ok(renderToStaticMarkup(h.render()).includes(h.copy("signin")));
});
