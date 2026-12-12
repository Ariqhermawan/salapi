import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Catatu lesson (PR #481, 11 Dec 2026): a refresh that merely failed is no verdict, never a guest.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const URL_ = "https://abcd1234.supabase.co";
const COOKIE = "sb-abcd1234-auth-token";

type Listener = (event: string, session: unknown) => unknown;

function load(cookie: { value: string }) {
  const sent: string[] = [];
  const subscribed: Listener[] = [];
  const client = { auth: { onAuthStateChange(callback: Listener) { subscribed.push(callback); return { data: { subscription: { unsubscribe() {} } } }; } } };
  const js = ts.transpileModule(source("../lib/supabase/client.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} as Record<string, (...args: unknown[]) => unknown> };
  const require = (name: string) => {
    if (name === "@supabase/ssr") return { createBrowserClient: () => client };
    if (name === "./env") return { SUPABASE_URL: URL_, SUPABASE_ANON: "anon" };
    if (name === "@/lib/client-errors") return { AUTH_HOLD_EVENT: "salapi:auth-hold" };
    throw Error(`Unexpected dependency ${name}`);
  };
  const window = { dispatchEvent: (event: { type: string }) => { sent.push(event.type); return true; } };
  const document = { get cookie() { return cookie.value; } };
  runInNewContext(js, { module: mod, exports: mod.exports, require, window, document, Event: class { type: string; constructor(type: string) { this.type = type; } }, URL, WeakSet });
  return { api: mod.exports, subscribed, sent };
}

function listen(cookieValue: string) {
  const cookie = { value: cookieValue };
  const { api, subscribed, sent } = load(cookie);
  const seen: Array<[string, unknown]> = [];
  const client = api.createSupabaseBrowser() as { auth: { onAuthStateChange: (cb: Listener) => unknown } };
  client.auth.onAuthStateChange((event, session) => { seen.push([event, session]); });
  return { cookie, seen, sent, subscribed, fire: (event: string, session: unknown) => subscribed.at(-1)!(event, session), api, client };
}

test("the auth cookie is found whole or as its first chunk, never by a prefix or another project's name", () => {
  const { api } = load({ value: "" });
  const has = (cookies: string) => api.hasAuthCookie(cookies, URL_);
  assert.equal(has(`a=1; ${COOKIE}=base64-x`), true);
  assert.equal(has(`${COOKIE}.0=base64-x; ${COOKIE}.1=y`), true);
  assert.equal(has(`${COOKIE}-code-verifier=x`), false);
  assert.equal(has("sb-other-auth-token=x"), false);
  assert.equal(has(""), false);
  // proxy.ts empties a refused session's cookie in the request it forwards to the root layout: that is no session.
  assert.equal(has(`a=1; ${COOKIE}=`), false);
  assert.equal(has(`${COOKIE}.0=; ${COOKIE}.1=`), false);
});

test("a null INITIAL_SESSION while the cookie is still here is held, and the hold is reported", () => {
  const { seen, sent, fire } = listen(`${COOKIE}=base64-x`);
  fire("INITIAL_SESSION", null);
  assert.deepEqual(seen, [], "no guest state from a refresh that only failed");
  assert.deepEqual(sent, ["salapi:auth-hold"]);
  const session = { user: { id: "u1" } };
  fire("TOKEN_REFRESHED", session);
  assert.deepEqual(seen, [["TOKEN_REFRESHED", session]], "the SDK's own retry still arrives");
});

test("a refused refresh (cookie deleted first) and a real sign-out still reach the app", () => {
  const { cookie, seen, sent, fire } = listen(`${COOKIE}=base64-x`);
  fire("SIGNED_OUT", null);
  cookie.value = "";
  fire("INITIAL_SESSION", null);
  assert.deepEqual(seen, [["SIGNED_OUT", null], ["INITIAL_SESSION", null]]);
  assert.deepEqual(sent, []);
});

test("a guest (no cookie) and a signed-in start pass through unchanged", () => {
  const guest = listen("theme=dark");
  guest.fire("INITIAL_SESSION", null);
  assert.deepEqual(guest.seen, [["INITIAL_SESSION", null]]);
  const signedIn = listen(`${COOKIE}=base64-x`);
  const session = { user: { id: "u1" } };
  signedIn.fire("INITIAL_SESSION", session);
  assert.deepEqual(signedIn.seen, [["INITIAL_SESSION", session]]);
});

test("the shared client is wrapped once, however often it is asked for", () => {
  const { api, subscribed, client } = listen("");
  assert.equal(api.createSupabaseBrowser(), client);
  (api.createSupabaseBrowser() as typeof client).auth.onAuthStateChange(() => {});
  assert.equal(subscribed.length, 2, "one SDK subscription per listener, never a wrapper of a wrapper");
});

test("wiring: guest checks read the cookie, the proxy keeps the SSR no-cache headers, the reporter logs holds", () => {
  for (const screen of ["LimitsScreen", "KycTierScreen"]) {
    const code = source(`../components/screens/${screen}.tsx`);
    assert.match(code, /hasAuthCookie\(\)/, screen);
    assert.doesNotMatch(code, /auth\.getSession\(/, `${screen}: getSession() answers null when a refresh merely failed`);
  }
  assert.match(source("../proxy.ts"), /setAll\(cookiesToSet, cacheHeaders\)[\s\S]*Object\.entries\(cacheHeaders \?\? \{\}\)\.forEach\(\(\[key, value\]\) => response\.headers\.set\(key, value\)\)/);
  const reporter = source("../components/ErrorReporter.tsx");
  assert.match(reporter, /window\.addEventListener\(AUTH_HOLD_EVENT, onAuthHold\)/);
  assert.match(reporter, /window\.removeEventListener\(AUTH_HOLD_EVENT, onAuthHold\)/);
});
