import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  GIS_SCRIPT_SRC, createGoogleButton, gisLocale, googleSignInPath, googleWebClientId, loadGoogleIdentity, makeGoogleNonce,
  type GoogleIdentityApi, type GoogleNonce,
} from "../lib/auth/google-identity.ts";
import { authRedirectPath } from "../lib/authRedirect.ts";
import { safeAppFallback } from "../lib/ui/app-navigation.ts";
import { referralSignupEligible, signupReturnPath } from "../lib/referral.ts";
import { signInClaimPath } from "../lib/username-onboarding.ts";
import * as adminHost from "../lib/admin-host.ts";

// On-page Google sign-in (owner guide, Option A) and the post-login steps it shares with /auth/callback. No Google,
// Supabase, wallet or network: GIS, Auth and the server boundaries are isolated fakes.
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const CLIENT_ID = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";
const TOKEN = "fixture-google-id-token-never-logged";

function compile(path: string) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

test("a nonce pair is a fresh 32-byte raw value and its lowercase-hex SHA-256", async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const { raw, hashed } = await makeGoogleNonce(webcrypto as Crypto);
    assert.match(raw, /^[0-9a-f]{64}$/);
    assert.match(hashed, /^[0-9a-f]{64}$/);
    assert.equal(hashed, sha256(raw), "Google receives the hash of exactly the raw value Supabase receives");
    assert.notEqual(hashed, raw);
    assert.ok(!seen.has(raw), "never reused");
    seen.add(raw);
  }
});

test("only a well-formed public Web client id turns the feature on", () => {
  assert.equal(googleWebClientId(CLIENT_ID), CLIENT_ID);
  assert.equal(googleWebClientId(`  ${CLIENT_ID}\n`), CLIENT_ID);
  for (const value of [undefined, "", "   ", "GOCSPX-not-a-client-id", "abc.apps.googleusercontent.com",
    `${CLIENT_ID}.evil.example`, "123456789012-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345.apps.googleusercontent.com"]) {
    assert.equal(googleWebClientId(value), "", String(value));
  }
  // The real environment of this test run has no client id: the feature is off by default.
  assert.equal(googleWebClientId(), "");
});

test("the button speaks the app's language", () => {
  assert.deepEqual(["en", "tl", "id", "vi"].map(locale => gisLocale(locale as "en")), ["en", "fil", "id", "vi"]);
});

test("iOS/WebKit uses the redirect, in-app browsers get the open-in-browser hint, the rest the GIS button", () => {
  const cases: [string, number, ReturnType<typeof googleSignInPath>][] = [
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", 0, "identity"],
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", 5, "identity"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", 0, "identity"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", 0, "identity"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", 5, "redirect"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1", 5, "redirect"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15", 5, "redirect"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/131.0.2903.68 Mobile/15E148 Safari/605.1.15", 5, "redirect"],
    // iPadOS asks for the desktop site: a Mac with touch.
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", 5, "redirect"],
    // Chrome and Firefox for iPad asking for the desktop site still name themselves.
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Safari/604.1", 0, "redirect"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Safari/605.1.15", 0, "redirect"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0", 5, "in-app"],
    ["Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0;]", 5, "in-app"],
    ["Mozilla/5.0 (Linux; Android 13; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36", 5, "in-app"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0", 5, "in-app"],
    ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview/d8a21c6", 5, "in-app"],
    ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Zalo android/12", 5, "in-app"],
  ];
  for (const [ua, touch, expected] of cases) assert.equal(googleSignInPath(ua, touch), expected, ua);
});

// A stand-in for google.accounts.id that records what Salapi hands it.
function fakeGis() {
  const configs: Record<string, unknown>[] = [];
  const buttons: Record<string, unknown>[] = [];
  const order: string[] = [];
  let cancelled = 0;
  const api: GoogleIdentityApi = {
    initialize(config) { configs.push(config); order.push("initialize"); },
    renderButton(_parent, options) { buttons.push(options); order.push("renderButton"); },
    cancel() { cancelled++; },
  };
  const container = { replaceChildren() { order.push("clear"); } } as unknown as HTMLElement;
  const callback = () => configs.at(-1)!.callback as (response: { credential?: unknown }) => void;
  return { api, container, configs, buttons, order, callback, cancelled: () => cancelled };
}

function harness(options: { exchange?: (token: string, raw: string) => Promise<void>; width?: number; theme?: "outline" | "filled_black" } = {}) {
  const gis = fakeGis();
  const nonces: GoogleNonce[] = [];
  const calls = { exchange: [] as { token: string; raw: string }[], busy: [] as boolean[], errors: 0 };
  const button = createGoogleButton(gis.api, gis.container, { clientId: CLIENT_ID, locale: "fil", width: options.width, theme: options.theme }, {
    async exchange(token, raw) { calls.exchange.push({ token, raw }); await (options.exchange?.(token, raw)); },
    onBusy(value) { calls.busy.push(value); },
    onError() { calls.errors++; },
  }, async () => {
    // Same pairing as makeGoogleNonce (tested above), without WebCrypto's thread-pool timing, so these tests are
    // deterministic on slow CI runners.
    const raw = randomBytes(32).toString("hex");
    const nonce = { raw, hashed: sha256(raw) };
    nonces.push(nonce);
    return nonce;
  });
  return { gis, nonces, calls, button };
}

// Let the controller's promise chain (nonce, exchange, re-arm) run to rest.
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };

test("the button is drawn only after GIS holds the hash of a ready nonce, with the official look", async () => {
  const { gis, nonces, button } = harness({ width: 358 });
  assert.equal(await button.render(), true);
  assert.deepEqual(gis.order, ["initialize", "clear", "renderButton"]);
  const config = gis.configs[0];
  assert.equal(config.client_id, CLIENT_ID);
  assert.equal(config.nonce, nonces[0].hashed);
  assert.equal(config.use_fedcm_for_button, true);
  assert.equal(config.auto_select, false, "no automatic sign-in, so sign-out needs no disableAutoSelect");
  assert.equal("use_fedcm_for_prompt" in config, false, "deprecated and ignored by GIS");
  assert.deepEqual(gis.buttons[0], { type: "standard", theme: "outline", size: "large", text: "continue_with", shape: "pill",
    logo_alignment: "left", locale: "fil", width: 358 });
  for (const [width, drawn] of [[520, 400], [120, 200]]) {
    const other = harness({ width });
    await other.button.render();
    assert.equal(other.gis.buttons[0].width, drawn);
  }
});

test("in Dark, Google's button uses its own filled_black theme, so a personalised 'Continue as' box is never a white slab", async () => {
  const dark = harness({ width: 358, theme: "filled_black" });
  await dark.button.render();
  assert.equal(dark.gis.buttons[0].theme, "filled_black");
  const source = readFileSync(new URL("../components/GoogleSignIn.tsx", import.meta.url), "utf8");
  assert.match(source, /getAttribute\("data-theme"\) === "dark" \? "filled_black" : "outline"/);
  assert.match(source, /attributeFilter: \["data-theme"\]/, "a theme change while on Sign in redraws the button");
  const css = readFileSync(new URL("../components/GoogleSignIn.module.css", import.meta.url), "utf8");
  assert.match(css, /:global\(\[data-theme="dark"\]\) \.cover \{ border-color: #8e918f; background: #131314; color: #e3e3e3; \}/);
});

test("a credential goes to Supabase with the raw nonce, once, and the button stays locked while navigating", async () => {
  const logged: unknown[] = [];
  const original = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const level of ["log", "error", "warn", "info"] as const) console[level] = (...args: unknown[]) => { logged.push(args); };
  try {
    let finish!: () => void;
    const { gis, nonces, calls, button } = harness({ exchange: () => new Promise<void>(resolve => { finish = resolve; }) });
    await button.render();
    const callback = gis.callback();
    callback({ credential: TOKEN });
    callback({ credential: `${TOKEN}-second-tap` }); // A fast second tap while the first is running.
    await settle();
    assert.deepEqual(calls.exchange, [{ token: TOKEN, raw: nonces[0].raw }]);
    assert.equal(sha256(calls.exchange[0].raw), gis.configs[0].nonce);
    assert.deepEqual(calls.busy, [true]);
    finish();
    await settle();
    assert.deepEqual(calls.busy, [true], "navigation has begun: no unlock, no second render");
    assert.equal(gis.configs.length, 1);
    assert.equal(calls.errors, 0);
    callback({ credential: TOKEN });
    await settle();
    assert.equal(calls.exchange.length, 1);
  } finally {
    Object.assign(console, original);
  }
  assert.ok(!JSON.stringify(logged).includes(TOKEN), "the ID token is never logged");
});

test("a rejected sign-in shows one friendly error and re-arms the button with a brand-new nonce", async () => {
  let reject = true;
  const { gis, nonces, calls, button } = harness({ exchange: async () => { if (reject) throw new Error(`provider said ${TOKEN}`); } });
  await button.render();
  gis.callback()({ credential: TOKEN });
  await settle();
  assert.deepEqual(calls.busy, [true, false]);
  assert.equal(calls.errors, 1);
  assert.equal(gis.configs.length, 2, "initialize again, last configuration wins");
  assert.equal(nonces.length, 2);
  assert.notEqual(nonces[1].raw, nonces[0].raw);
  assert.equal(gis.configs[1].nonce, nonces[1].hashed);
  reject = false;
  gis.callback()({ credential: TOKEN });
  await settle();
  assert.deepEqual(calls.exchange.map(call => call.raw), [nonces[0].raw, nonces[1].raw], "the second attempt never reuses the first nonce");
  assert.equal(calls.errors, 1);
});

test("closing the account sheet is not an error and keeps the same nonce for the next press", async () => {
  const { gis, nonces, calls, button } = harness();
  await button.render();
  // Cancel or close: GIS never calls back. Nothing changes.
  await settle();
  assert.deepEqual(calls, { exchange: [], busy: [], errors: 0 });
  gis.callback()({ credential: TOKEN });
  await settle();
  assert.deepEqual(calls.exchange, [{ token: TOKEN, raw: nonces[0].raw }]);
});

test("a callback without a credential redraws with a fresh nonce instead of signing in", async () => {
  const { gis, nonces, calls, button } = harness();
  await button.render();
  gis.callback()({});
  await settle();
  assert.equal(calls.exchange.length, 0);
  assert.equal(calls.errors, 0);
  assert.equal(gis.configs.length, 2);
  assert.equal(gis.configs[1].nonce, nonces[1].hashed);
});

test("a removed button neither draws nor signs in", async () => {
  const { gis, calls, button } = harness();
  await button.render();
  button.dispose();
  assert.equal(gis.cancelled(), 1);
  gis.callback()({ credential: TOKEN });
  await settle();
  assert.equal(calls.exchange.length, 0);
  assert.equal(await button.render(), false);
  assert.equal(gis.configs.length, 1);
});

function fakeWindow() {
  const scripts: { src: string; async: boolean; onload?: () => void; onerror?: () => void; removed: boolean; remove(): void }[] = [];
  const timers: (() => void)[] = [];
  const win = {
    google: undefined as unknown,
    setTimeout(fn: () => void) { timers.push(fn); return timers.length; },
    clearTimeout(id: number) { timers[id - 1] = () => {}; },
    document: {
      createElement() { const script = { src: "", async: false, removed: false, remove() { script.removed = true; } }; scripts.push(script); return script; },
      head: { appendChild() {} },
    },
  };
  return { win: win as unknown as Window & { google?: unknown }, scripts, timers };
}

test("the GIS script loads once from Google's exact URL, and a block or timeout falls back and may retry", async () => {
  const blocked = fakeWindow();
  const first = loadGoogleIdentity(blocked.win, GIS_SCRIPT_SRC, 10);
  assert.equal(blocked.scripts[0].src, "https://accounts.google.com/gsi/client");
  assert.equal(blocked.scripts[0].async, true);
  blocked.scripts[0].onerror!();
  await assert.rejects(first, /gis_blocked/);
  assert.equal(blocked.scripts[0].removed, true);

  const slow = fakeWindow();
  const second = loadGoogleIdentity(slow.win, GIS_SCRIPT_SRC, 10);
  slow.timers[0]();
  await assert.rejects(second, /gis_timeout/);

  const ok = fakeWindow();
  const third = loadGoogleIdentity(ok.win, GIS_SCRIPT_SRC, 10);
  assert.equal(loadGoogleIdentity(ok.win), third, "one script per page");
  const api = { initialize() {}, renderButton() {} };
  ok.win.google = { accounts: { id: api } };
  ok.scripts[0].onload!();
  assert.equal(await third, api);
  assert.equal(ok.scripts.length, 1);
});

// ── Post-login steps shared by /auth/callback and completeGoogleSignIn ─────────────────────────────────────────
type Target = { next: string; landingRoot: boolean; adminHost: boolean };
type Account = { id?: string; created_at?: string; last_sign_in_at?: string } | null;
type PostLogin = { postLoginTarget(requested: string | null, adminHost: boolean): Target; finishSignIn(target: Target, account?: Account): Promise<string>;
  storedAuthNext(cookie: string | null): string | null; isNewAccount(account: Account, now?: number): boolean };
const OWNER = "00000000-0000-4000-8000-000000000001";
/** An account Auth created moments ago (its first sign-in), and one that signed up long before. */
const justCreated = (): Account => ({ id: OWNER, created_at: new Date(Date.now() - 20_000).toISOString(), last_sign_in_at: new Date(Date.now() - 15_000).toISOString() });
const returning = (): Account => ({ id: OWNER, created_at: "2026-11-01T00:00:00.000Z", last_sign_in_at: new Date(Date.now() - 1_000).toISOString() });
function postLogin(options: { heard?: string | null; signupThrows?: boolean; walletFails?: boolean; unnamed?: boolean | "throws" } = {}) {
  const calls: string[] = [];
  /** Who the 100 USDC grant was handed to (the scheduler itself decides, from USDC_GRANT_MODE, whether to run it). */
  const grants: unknown[] = [];
  /** Whose shared photo answer was dropped: a sign-in is when Auth takes over Google's photo. */
  const photos: string[] = [];
  const exports = {} as PostLogin;
  runInNewContext(compile("../lib/server/post-login.ts"), { exports, URL, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/authRedirect") return { authRedirectPath };
    if (name === "@/lib/ui/app-navigation") return { safeAppFallback };
    if (name === "@/lib/referral") return { referralSignupEligible, signupReturnPath };
    if (name === "@/lib/username-onboarding") return { signInClaimPath };
    if (name === "@/lib/server/referrals") return { async prepareSignupSource(next: string) {
      calls.push(`signup:${next}`);
      if (options.signupThrows) throw new Error("Fixture attribution outage");
      return options.heard ?? null;
    } };
    if (name === "@/lib/server/usernameOnboarding") return { async ownerWithoutUsername(owner: string) {
      calls.push(`username:${owner}`);
      if (options.unnamed === "throws") throw new Error("Fixture registry outage");
      return options.unnamed ?? false;
    } };
    if (name === "@/lib/server/userWallet") return { async prepareAuthenticatedWallet() {
      calls.push("wallet");
      if (options.walletFails) throw new Error("Fixture provisioning failure S-SECRET");
      return { publicKey: "GFIXTURE", secret: "S-SECRET", demo: false };
    } };
    if (name === "@/lib/server/landingStats") return { refreshLandingStatsAfter() {} };
    if (name === "@/lib/server/sharedAccountPhoto") return { dropSharedAccountPhoto(owner: string) { photos.push(owner); } };
    if (name === "@/lib/server/usdcGrantSchedule") return { scheduleUsdcGrant(userId: unknown) { grants.push(userId); return false; } };
    throw new Error(`Unexpected post-login dependency ${name}`);
  } });
  return { ...exports, calls, grants, photos };
}

test("the destination guard keeps only same-origin app paths and the explicit landing root", () => {
  const { postLoginTarget } = postLogin();
  assert.deepEqual({ ...postLoginTarget("/send?to=ariq", false) }, { next: "/send?to=ariq", landingRoot: false, adminHost: false });
  assert.deepEqual({ ...postLoginTarget("/", false) }, { next: "/", landingRoot: true, adminHost: false });
  assert.deepEqual({ ...postLoginTarget(null, false) }, { next: "/app", landingRoot: false, adminHost: false });
  for (const unsafe of ["https://evil.invalid", "//evil.invalid", "/\\evil.invalid", "/%5Cevil.invalid", "/%2F%2Fevil.invalid", "/%252F%252Fevil.invalid",
    "/%0Aevil", "/x\nfoo", "javascript:alert(1)", "/auth/callback?code=private", "/tx/private", "/api/admin", "/bad%ZZ", ""]) {
    assert.equal(postLoginTarget(unsafe, false).next, "/app", JSON.stringify(unsafe));
    assert.equal(postLoginTarget(unsafe, false).landingRoot, false);
  }
  // The admin host has no /app: any safe path stays, anything else is its root.
  assert.deepEqual({ ...postLoginTarget("/", true) }, { next: "/", landingRoot: false, adminHost: true });
  assert.equal(postLoginTarget("//evil.invalid", true).next, "/");
});

test("the OAuth hop's stored destination is read exactly, and a malformed cookie is ignored", () => {
  const { storedAuthNext } = postLogin();
  assert.equal(storedAuthNext("a=1; salapi_auth_next=%2Fcampaigns%3Fcreate%3D1; b=2"), "/campaigns?create=1");
  assert.equal(storedAuthNext("salapi_auth_next=%broken"), null);
  assert.equal(storedAuthNext("other_salapi_auth_next=%2Fsend"), null);
  assert.equal(storedAuthNext(null), null);
});

test("finishing sign-in attributes the signup, then prepares the wallet, and lands where the callback would", async () => {
  const plain = postLogin();
  assert.equal(await plain.finishSignIn(plain.postLoginTarget("/send", false)), "/send");
  assert.deepEqual(plain.calls, ["signup:/send", "wallet"]);

  const heard = postLogin({ heard: "/you/heard?next=%2Fsend" });
  assert.equal(await heard.finishSignIn(heard.postLoginTarget("/send", false)), "/you/heard?next=%2Fsend");

  const landing = postLogin();
  assert.equal(await landing.finishSignIn(landing.postLoginTarget("/", false)), "/");

  const outage = postLogin({ signupThrows: true });
  assert.equal(await outage.finishSignIn(outage.postLoginTarget("/campaigns?create=1", false)), "/campaigns?create=1");
  assert.deepEqual(outage.calls, ["signup:/campaigns?create=1", "wallet"]);

  const noWallet = postLogin({ walletFails: true, heard: "/you/heard?next=%2Fsend" });
  const destination = await noWallet.finishSignIn(noWallet.postLoginTarget("/send", false));
  assert.equal(destination, `/wallet/setup?next=${encodeURIComponent("/you/heard?next=%2Fsend")}`);
  assert.ok(!destination.includes("SECRET"));

  const admin = postLogin({ walletFails: true });
  assert.equal(await admin.finishSignIn(admin.postLoginTarget("/", true)), "/");
  assert.deepEqual(admin.calls, [], "the admin host needs only the session");
});

test("a sign-in drops the answer the servers share about the person's photo, on both hosts: Auth just took over Google's photo", async () => {
  for (const adminHost of [false, true]) {
    const h = postLogin({ walletFails: true });
    await h.finishSignIn(h.postLoginTarget("/", adminHost), returning());
    assert.deepEqual(h.photos, [OWNER]);
  }
  const unknown = postLogin();
  await unknown.finishSignIn(unknown.postLoginTarget("/app", false));
  assert.deepEqual(unknown.photos, []);
});

test("the 100 USDC grant is handed over once the wallet is ready, never before it, on a failed setup or on the admin host", async () => {
  const ready = postLogin();
  assert.equal(await ready.finishSignIn(ready.postLoginTarget("/send", false), returning()), "/send");
  assert.deepEqual(ready.grants, [OWNER]);
  const failed = postLogin({ walletFails: true });
  assert.match(await failed.finishSignIn(failed.postLoginTarget("/send", false), returning()), /^\/wallet\/setup\?next=/);
  assert.deepEqual(failed.grants, [], "no wallet, no grant: the cron sweep picks the wallet up later");
  const admin = postLogin();
  await admin.finishSignIn(admin.postLoginTarget("/", true), returning());
  assert.deepEqual(admin.grants, []);
  // Without an Auth record the scheduler gets nothing it could use, and refuses it.
  const unknown = postLogin();
  await unknown.finishSignIn(unknown.postLoginTarget("/app", false));
  assert.deepEqual(unknown.grants, [undefined]);
});

// ── Claim username at the end of sign-in (2026-12-04: people who skipped it donated as "Anonymous") ───────────
test("an account without a username is offered Claim username, then goes on to where the sign-in was going", async () => {
  // A new account (its first sign-in, moments after Auth made it) has no name yet: no registry read is needed.
  const fresh = postLogin();
  assert.equal(await fresh.finishSignIn(fresh.postLoginTarget("/donate/v2-5", false), justCreated()), "/username?next=%2Fdonate%2Fv2-5&signin=1");
  assert.deepEqual(fresh.calls, ["signup:/donate/v2-5", "wallet"]);

  // An older account is offered it only when the registry proves it has no name.
  const unnamed = postLogin({ unnamed: true });
  assert.equal(await unnamed.finishSignIn(unnamed.postLoginTarget("/app", false), returning()), "/username?next=%2Fapp&signin=1");
  assert.deepEqual(unnamed.calls, ["signup:/app", `username:${OWNER}`, "wallet"], "the registry read runs alongside the wallet step");
  for (const answer of [false, "throws"] as const) {
    const named = postLogin({ unnamed: answer });
    assert.equal(await named.finishSignIn(named.postLoginTarget("/app", false), returning()), "/app", String(answer));
  }
  // No Auth record (or no id) proves nothing: the sign-in goes straight on.
  for (const account of [undefined, null, { created_at: "2026-11-01T00:00:00.000Z" }] as const) {
    const unknown = postLogin({ unnamed: true });
    assert.equal(await unknown.finishSignIn(unknown.postLoginTarget("/app", false), account), "/app");
    assert.ok(!unknown.calls.some(call => call.startsWith("username:")));
  }
});

test("the claim follows How did you hear, survives wallet recovery, and never takes over the landing, a query or admin", async () => {
  const heard = postLogin({ heard: "/you/heard?next=%2Fsend" });
  assert.equal(await heard.finishSignIn(heard.postLoginTarget("/send", false), justCreated()), "/you/heard?next=%2Fsend&claim=1");

  // Wallet setup could not be confirmed: /wallet/setup keeps the claim in `next`, two addresses deep at most.
  const recovery = postLogin({ walletFails: true });
  assert.equal(await recovery.finishSignIn(recovery.postLoginTarget("/donate/v2-5", false), justCreated()),
    `/wallet/setup?next=${encodeURIComponent("/username?next=%2Fdonate%2Fv2-5&signin=1")}`);
  const both = postLogin({ walletFails: true, heard: "/you/heard?next=%2Fsend" });
  assert.equal(await both.finishSignIn(both.postLoginTarget("/send", false), justCreated()),
    `/wallet/setup?next=${encodeURIComponent("/you/heard?next=%2Fsend&claim=1")}`);

  // The public landing's phone frame returns to "/" as before; a destination with a query cannot follow a claim.
  const landing = postLogin({ unnamed: true });
  assert.equal(await landing.finishSignIn(landing.postLoginTarget("/", false), justCreated()), "/");
  assert.ok(!landing.calls.some(call => call.startsWith("username:")));
  const query = postLogin({ unnamed: true });
  assert.equal(await query.finishSignIn(query.postLoginTarget("/campaigns?create=1", false), returning()), "/campaigns?create=1");
  const admin = postLogin({ unnamed: true });
  assert.equal(await admin.finishSignIn(admin.postLoginTarget("/", true), justCreated()), "/");
  assert.deepEqual(admin.calls, []);
});

test("a new account is one Auth made moments ago, on its first sign-in", () => {
  const { isNewAccount } = postLogin();
  const now = Date.parse("2026-12-04T07:18:50.000Z");
  // The owner's report: created 07:18:37, signed in at once.
  assert.equal(isNewAccount({ created_at: "2026-12-04T07:18:37.000Z", last_sign_in_at: "2026-12-04T07:18:38.000Z" }, now), true);
  assert.equal(isNewAccount({ created_at: "2026-11-01T00:00:00.000Z", last_sign_in_at: "2026-12-04T07:18:38.000Z" }, now), false);
  assert.equal(isNewAccount({ created_at: "2026-12-04T07:10:00.000Z", last_sign_in_at: "2026-12-04T07:10:01.000Z" }, now), false, "past the sign-up window");
  for (const account of [null, undefined, {}, { created_at: 42 }, { created_at: "2026-12-04T07:18:37.000Z" }] as Account[])
    assert.equal(isNewAccount(account, now), false, JSON.stringify(account));
});

// ── completeGoogleSignIn: the server action the ID-token path calls once the session is in cookies ─────────────
function action(options: { preview?: boolean; configured?: boolean; user?: boolean; userError?: boolean; getUserThrows?: boolean; host?: string; walletFails?: boolean } = {}) {
  const calls = { getUser: 0, finish: [] as Target[], accounts: [] as (Account | undefined)[], devices: [] as unknown[][] };
  const real = postLogin({ walletFails: options.walletFails });
  const exports = {} as { completeGoogleSignIn(next: unknown): Promise<{ ok: boolean; destination?: string }> };
  runInNewContext(compile("../app/google-signin-actions.ts"), { exports, URL, require(name: string) {
    if (name === "next/headers") return { async headers() { return new Headers({ ...(options.host ? { host: options.host } : {}), "user-agent": "Fixture Browser/1.0" }); } };
    if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
    // The admin device report: the signed-in browser is recorded (after the response) for a verified user only.
    if (name === "@/lib/server/userDevices") return { recordSignInDevice(...args: unknown[]) { calls.devices.push(args); return true; } };
    if (name === "@/lib/supabase/env") return { supabaseConfigured: () => options.configured ?? true };
    if (name === "@/lib/admin-host") return adminHost;
    if (name === "@/lib/supabase/server") return { async createSupabaseServer() { return { auth: { async getUser() {
      calls.getUser++;
      if (options.getUserThrows) throw new Error("Fixture Auth outage with private detail");
      if (options.userError) return { data: { user: null }, error: { message: "Fixture session missing" } };
      return { data: { user: options.user === false ? null : { id: "00000000-0000-4000-8000-000000000001" } }, error: null };
    } } }; } };
    if (name === "@/lib/server/post-login") return {
      postLoginTarget: real.postLoginTarget,
      async finishSignIn(target: Target, account?: Account) { calls.finish.push({ ...target }); calls.accounts.push(account); return real.finishSignIn(target, account); },
    };
    throw new Error(`Unexpected action dependency ${name}`);
  } });
  return { ...exports, calls, steps: real.calls };
}

test("completeGoogleSignIn runs the callback's steps for the cookied session and returns a guarded destination", async () => {
  const signedIn = action({ host: "salapi.app" });
  assert.deepEqual({ ...await signedIn.completeGoogleSignIn("/send?to=ariq") }, { ok: true, destination: "/send?to=ariq" });
  assert.deepEqual(signedIn.steps, ["signup:/send?to=ariq", "wallet"], "a destination with a query is not offered a claim, so nothing is read");
  assert.equal(signedIn.calls.accounts[0]?.id, OWNER, "the verified Auth user decides whether Claim username is offered");
  assert.deepEqual(signedIn.calls.devices, [[OWNER, "Fixture Browser/1.0"]], "the browser that signed in is recorded for the device report");
  const plainPath = action();
  assert.deepEqual({ ...await plainPath.completeGoogleSignIn("/send") }, { ok: true, destination: "/send" });
  assert.deepEqual(plainPath.steps, ["signup:/send", `username:${OWNER}`, "wallet"]);

  for (const unsafe of ["//evil.invalid", "https://evil.invalid", 42, null, { next: "/send" }, `/${"a".repeat(3000)}`]) {
    const h = action();
    assert.deepEqual({ ...await h.completeGoogleSignIn(unsafe) }, { ok: true, destination: "/app" }, JSON.stringify(unsafe)?.slice(0, 40));
  }
  const landing = action();
  assert.deepEqual({ ...await landing.completeGoogleSignIn("/") }, { ok: true, destination: "/" });

  const noWallet = action({ walletFails: true });
  assert.deepEqual({ ...await noWallet.completeGoogleSignIn("/send") }, { ok: true, destination: "/wallet/setup?next=%2Fsend" });

  const admin = action({ host: "admin.salapi.app:443" });
  assert.deepEqual({ ...await admin.completeGoogleSignIn("/") }, { ok: true, destination: "/" });
  assert.equal(admin.calls.finish[0].adminHost, true);
  assert.deepEqual(admin.steps, []);
});

test("completeGoogleSignIn never runs sign-up or wallet steps without a verified session", async () => {
  for (const options of [{ user: false }, { userError: true }, { getUserThrows: true }, { preview: true }, { configured: false }]) {
    const h = action(options);
    const result = await h.completeGoogleSignIn("/send");
    assert.deepEqual({ ...result }, { ok: false }, JSON.stringify(options));
    assert.deepEqual(h.steps, []);
    assert.equal(h.calls.finish.length, 0);
    assert.equal(h.calls.devices.length, 0, "no device is recorded without a verified session");
  }
});

test("the component hands the token only to signInWithIdToken and leaves Sign in by replacing it", () => {
  const source = readFileSync(new URL("../components/GoogleSignIn.tsx", import.meta.url), "utf8");
  assert.match(source, /auth\.signInWithIdToken\(\{ provider: "google", token, nonce: rawNonce \}\)/);
  assert.match(source, /createSupabaseBrowser\(supabase\)/, "the cookie client from @supabase/ssr, so the server reads the session");
  // GIS and Salapi's own button (Option B) end alike: the post-login action, then the destination replaces Sign in.
  assert.match(source, /await leave\(latest\.current\.next, latest\.current\.invitedBy\)/);
  assert.match(source, /const leave = useCallback\(async \(next: string, by: string \| null\) => \{\s*const result = await completeGoogleSignIn\(next\);/);
  assert.match(source, /top\.location\.replace\(result\.destination\)/);
  assert.doesNotMatch(source, /location\.assign|router\.push|localStorage|sessionStorage|console\.|id_token|credential=/);
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.equal((code.match(/\btoken\b/g) ?? []).length, 2, "named once as a parameter and once in the call");
  const signIn = readFileSync(new URL("../components/screens/SignInScreen.tsx", import.meta.url), "utf8");
  assert.match(signIn, /gis \? <GoogleSignIn config=\{gis\} next=\{next\} fallback=\{redirectButton\}/);
  assert.match(signIn, /onRedirect=\{configured \|\| googleHarness \? \(\) => void google\(\) : undefined\}/);
  assert.match(signIn, /supabase\.auth\.signInWithOAuth\(/, "the redirect flow stays as the fallback");
});
