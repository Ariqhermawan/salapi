import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  GOOGLE_AUTHORIZE_ENDPOINT, GOOGLE_CALLBACK_PATH, GOOGLE_CALLBACK_URL, GOOGLE_OWN_ORIGIN, GOOGLE_PENDING_KEY, GOOGLE_PENDING_MAX_AGE_MS,
  GOOGLE_POPUP_NAME, GOOGLE_RESULT_KEY, GOOGLE_RESULT_MAX_AGE_MS, GOOGLE_RETURN_BOOT_SCRIPT, GOOGLE_SIGNIN_CHANNEL, GOOGLE_TAKEN_KEY,
  announceGoogleResult, claimGoogleResult, createGoogleOwnDomain, finishGoogleReturn, googleAuthorizeUrl, googleCallbackUrl, googlePendingStorage,
  googleSignInPlan, googleSignal, isStandaloneDisplay, prepareGoogleAttempt, readGoogleResult, readGoogleSignal, saveGoogleResult, savePending,
  takeGoogleReturnFragment, takePending,
  type GoogleAttempt, type GooglePending, type GooglePhase, type GoogleResult,
} from "../lib/auth/google-own-domain.ts";

// Sign in with Google with salapi.app on Google's screen (owner guide, Option B). No Google, Supabase or network:
// windows, storage, channels and Auth are small fakes that record what Salapi hands them.
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const CLIENT_ID = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";
const TOKEN = "fixture-google-id-token.for-option-b.never-logged";
const UA = {
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
  iphoneFirefox: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
  iphoneEdge: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/131.0.2903.68 Mobile/15E148 Safari/605.1.15",
  // The home-screen app's own user agent: no "Safari/" token.
  iphoneHomeScreen: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  // Chrome on an iPad asking for the desktop site: a Mac that still names CriOS.
  ipadChromeDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Safari/604.1",
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidTablet: "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  desktopChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  desktopFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  desktopSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0",
};

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const log: string[] = [];
  return {
    data, log,
    getItem(key: string) { log.push(`get:${key}`); return data.get(key) ?? null; },
    setItem(key: string, value: string) { log.push(`set:${key}`); data.set(key, value); },
    removeItem(key: string) { log.push(`remove:${key}`); data.delete(key); },
  };
}

function attemptFixture(): GoogleAttempt {
  const raw = randomBytes(32).toString("hex");
  return { state: randomBytes(16).toString("hex"), nonce: { raw, hashed: sha256(raw) } };
}

function pendingFixture(overrides: Partial<GooglePending> = {}): GooglePending {
  const attempt = attemptFixture();
  return { state: attempt.state, raw: attempt.nonce.raw, ts: 1_800_000_000_000, next: "/learn", mode: "popup", by: null, ...overrides };
}

// ── The request Google receives ─────────────────────────────────────────────────────────────────────────────────
test("Google's request has exactly the OpenID parameters and the canonical callback", () => {
  assert.equal(GOOGLE_CALLBACK_URL, "https://salapi.app/auth/google/callback");
  assert.equal(GOOGLE_OWN_ORIGIN + GOOGLE_CALLBACK_PATH, GOOGLE_CALLBACK_URL);
  assert.equal(googleCallbackUrl(), "https://salapi.app/auth/google/callback");
  // Only the local/CI harness passes another origin.
  assert.equal(googleCallbackUrl("http://localhost:4747"), "http://localhost:4747/auth/google/callback");

  const { state, nonce } = attemptFixture();
  const url = new URL(googleAuthorizeUrl({ clientId: CLIENT_ID, redirectUri: googleCallbackUrl(), hashedNonce: nonce.hashed, state }));
  assert.equal(`${url.origin}${url.pathname}`, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(GOOGLE_AUTHORIZE_ENDPOINT, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.deepEqual([...url.searchParams], [
    ["client_id", CLIENT_ID],
    ["redirect_uri", "https://salapi.app/auth/google/callback"],
    ["response_type", "id_token"],
    ["scope", "openid email profile"],
    ["nonce", nonce.hashed],
    ["state", state],
    ["prompt", "select_account"],
  ]);
  assert.equal(url.hash, "");
  assert.ok(!url.href.includes(nonce.raw), "Google never sees the raw nonce");
});

test("each attempt has a fresh 16-byte state, separate from a fresh nonce pair whose hash is SHA-256 hex", async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const { state, nonce } = await prepareGoogleAttempt(webcrypto as Crypto);
    assert.match(state, /^[0-9a-f]{32}$/);
    assert.match(nonce.raw, /^[0-9a-f]{64}$/);
    assert.equal(nonce.hashed, sha256(nonce.raw));
    assert.ok(!nonce.raw.includes(state) && !nonce.hashed.includes(state), "state is its own random value");
    for (const value of [state, nonce.raw]) { assert.ok(!seen.has(value)); seen.add(value); }
  }
});

// ── The pending record ──────────────────────────────────────────────────────────────────────────────────────────
test("the callback takes the record once, only for the same state, fresh and well formed", () => {
  const now = 1_800_000_000_000;
  const stored = (pending: unknown) => memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) });
  const pending = pendingFixture({ ts: now - 1000, by: "rina_p", next: "/send?to=ariq", mode: "redirect" });

  const ok = stored(pending);
  assert.deepEqual(takePending(ok, pending.state, now), pending);
  assert.equal(ok.data.has(GOOGLE_PENDING_KEY), false, "removed at once");
  assert.equal(takePending(ok, pending.state, now), null, "one-time: a replay finds nothing");

  // Another state or none (a reload of the callback, a second Google tab, a forged link): refused, and the attempt
  // still waiting for Google is left alone, so its real answer still signs in.
  for (const [name, state] of [["another state", "0".repeat(32)], ["no state", null], ["a prefix of the state", pending.state.slice(0, 31)]] as const) {
    const storage = stored(pending);
    assert.equal(takePending(storage, state, now), null, name);
    assert.equal(storage.data.get(GOOGLE_PENDING_KEY), JSON.stringify(pending), `${name}: kept`);
    assert.deepEqual(takePending(storage, pending.state, now), pending, `${name}: the real answer still matches`);
  }
  // A record that can never match is cleared.
  const cases: [string, ReturnType<typeof memoryStorage>, string | null][] = [
    ["expired", stored({ ...pending, ts: now - GOOGLE_PENDING_MAX_AGE_MS - 1 }), pending.state],
    ["expired, another state", stored({ ...pending, ts: now - GOOGLE_PENDING_MAX_AGE_MS - 1 }), "0".repeat(32)],
    ["from the future", stored({ ...pending, ts: now + 60_000 }), pending.state],
    ["malformed JSON", memoryStorage({ [GOOGLE_PENDING_KEY]: "{not json" }), pending.state],
    ["a short raw nonce", stored({ ...pending, raw: "abc" }), pending.state],
    ["an unknown mode", stored({ ...pending, mode: "iframe" }), null],
    ["no record", memoryStorage(), pending.state],
  ];
  for (const [name, storage, state] of cases) {
    assert.equal(takePending(storage, state, now), null, name);
    assert.equal(storage.data.has(GOOGLE_PENDING_KEY), false, `${name}: cleared`);
  }
  // At the limit, still fresh.
  assert.ok(takePending(stored({ ...pending, ts: now - GOOGLE_PENDING_MAX_AGE_MS }), pending.state, now));
  // Blocked storage is never an exception.
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); }, removeItem() { throw new Error("SecurityError"); } };
  assert.equal(takePending(blocked, pending.state, now), null);
  assert.equal(savePending(blocked, pending), false);
  assert.equal(savePending(null, pending), false);
  assert.equal(googlePendingStorage(undefined), null);
  assert.equal(googlePendingStorage({ get localStorage(): Storage { throw new Error("SecurityError"); } }), null);
});

test("the destination carried through Google is a same-origin path only (open-redirect guard)", () => {
  const now = 1_800_000_000_000;
  for (const unsafe of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/x\nfoo", " /send", "", 42, null, `/${"a".repeat(3000)}`]) {
    const pending = pendingFixture({ ts: now, next: unsafe as string });
    const storage = memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) });
    assert.equal(takePending(storage, pending.state, now)?.next, "/app", JSON.stringify(unsafe)?.slice(0, 30));
  }
  for (const safe of ["/learn", "/send?to=ariq", "/", "/campaigns?create=1"]) {
    const pending = pendingFixture({ ts: now, next: safe });
    assert.equal(takePending(memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) }), pending.state, now)?.next, safe);
  }
  // The inviter shown on Sign in, or nothing.
  const pending = pendingFixture({ ts: now, by: "<script>" as string });
  assert.equal(takePending(memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) }), pending.state, now)?.by, null);
});

// ── The callback ────────────────────────────────────────────────────────────────────────────────────────────────
function returnFragment(values: Record<string, string>) {
  return new URLSearchParams({ authuser: "0", prompt: "consent", ...values }).toString();
}

test("the callback signs in only for this browser's fresh attempt, once, with the raw nonce", async () => {
  const now = 1_800_000_000_000;
  const pending = pendingFixture({ ts: now - 5000 });
  const signIns: [string, string][] = [];
  const signIn = async (token: string, raw: string) => { signIns.push([token, raw]); return true; };
  const storage = memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) });

  const outcome = await finishGoogleReturn({ fragment: returnFragment({ state: pending.state, id_token: TOKEN }), storage, now, signIn });
  assert.equal(outcome.kind, "signed-in");
  assert.deepEqual(signIns, [[TOKEN, pending.raw]]);
  assert.equal(sha256(signIns[0][1]), sha256(pending.raw));
  assert.equal(storage.data.has(GOOGLE_PENDING_KEY), false);
  // The same URL again (Back, reload, a copied link): refused, no second sign-in.
  assert.deepEqual(await finishGoogleReturn({ fragment: returnFragment({ state: pending.state, id_token: TOKEN }), storage, now, signIn }), { kind: "unknown" });
  assert.equal(signIns.length, 1);
});

test("a forged, stale or tokenless return never signs in, and a stray one leaves the waiting attempt alone", async () => {
  const now = 1_800_000_000_000;
  const pending = pendingFixture({ ts: now - 5000 });
  let signIns = 0;
  const signIn = async () => { signIns++; return true; };
  const cases: [string, string, GooglePending | null, boolean][] = [
    ["someone else's state", returnFragment({ state: "f".repeat(32), id_token: TOKEN }), pending, true],
    ["no state", returnFragment({ id_token: TOKEN }), pending, true],
    ["a reload with no fragment", "", pending, true],
    ["expired", returnFragment({ state: pending.state, id_token: TOKEN }), { ...pending, ts: now - GOOGLE_PENDING_MAX_AGE_MS - 1 }, false],
    ["nothing started here", returnFragment({ state: pending.state, id_token: TOKEN }), null, false],
    ["no token", returnFragment({ state: pending.state }), pending, false],
  ];
  for (const [name, fragment, stored, kept] of cases) {
    const storage = memoryStorage(stored ? { [GOOGLE_PENDING_KEY]: JSON.stringify(stored) } : {});
    assert.deepEqual(await finishGoogleReturn({ fragment, storage, now, signIn }), { kind: "unknown" }, name);
    assert.equal(storage.data.has(GOOGLE_PENDING_KEY), kept, name);
  }
  assert.equal(signIns, 0);
  // A forged "cancel" for another attempt does not end the one waiting for Google.
  const storage = memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) });
  assert.deepEqual(await finishGoogleReturn({ fragment: returnFragment({ state: "f".repeat(32), error: "access_denied" }), storage, now, signIn }), { kind: "cancelled", pending: null });
  assert.equal((await finishGoogleReturn({ fragment: returnFragment({ state: pending.state, id_token: TOKEN }), storage, now, signIn })).kind, "signed-in");
});

// ── The popup's stored result ───────────────────────────────────────────────────────────────────────────────────
test("the popup's result is one-time, short-lived, guarded, and never carries the token or nonce", () => {
  const now = 1_800_000_000_000;
  const pending = pendingFixture();
  const result: GoogleResult = { state: pending.state, outcome: "signed-in", next: "/learn", by: "rina_p", ts: now - 1000 };
  const storage = memoryStorage();
  assert.equal(saveGoogleResult(storage, { ...result, token: TOKEN, raw: pending.raw } as GoogleResult), true);
  const wire = storage.data.get(GOOGLE_RESULT_KEY)!;
  assert.deepEqual(Object.keys(JSON.parse(wire)), ["state", "outcome", "next", "by", "ts"]);
  for (const secret of [TOKEN, pending.raw]) assert.ok(!wire.includes(secret));

  assert.deepEqual(readGoogleResult(storage, now), result, "reading does not take it");
  assert.equal(claimGoogleResult(storage, "0".repeat(32), now), null, "another attempt's result is not ours");
  assert.ok(storage.data.has(GOOGLE_RESULT_KEY));
  assert.deepEqual(claimGoogleResult(storage, pending.state, now), result);
  assert.equal(storage.data.has(GOOGLE_RESULT_KEY), false);
  assert.equal(claimGoogleResult(storage, pending.state, now), null, "claimed once: the other window knows it was taken");
  // A reloaded Sign in has no attempt of its own and takes any fresh result.
  saveGoogleResult(storage, result);
  assert.deepEqual(claimGoogleResult(storage, null, now), result);

  const stored = (value: unknown) => memoryStorage({ [GOOGLE_RESULT_KEY]: JSON.stringify(value) });
  for (const [name, value] of [
    ["stale", { ...result, ts: now - GOOGLE_RESULT_MAX_AGE_MS - 1 }],
    ["from the future", { ...result, ts: now + 60_000 }],
    ["an unknown outcome", { ...result, outcome: "maybe" }],
    ["a bad state", { ...result, state: "x" }],
  ] as const) {
    const bad = stored(value);
    assert.equal(readGoogleResult(bad, now), null, name);
    assert.equal(bad.data.has(GOOGLE_RESULT_KEY), false, `${name}: cleared`);
  }
  assert.ok(readGoogleResult(stored({ ...result, ts: now - GOOGLE_RESULT_MAX_AGE_MS }), now), "at the limit, still fresh");
  assert.equal(readGoogleResult(stored({ ...result, next: "https://evil.example" }), now)?.next, "/app", "open-redirect guard");
  assert.equal(readGoogleResult(stored({ ...result, by: "<b>" }), now)?.by, null);
  assert.equal(readGoogleResult(memoryStorage({ [GOOGLE_RESULT_KEY]: "{" }), now), null);
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); }, removeItem() { throw new Error("SecurityError"); } };
  assert.equal(saveGoogleResult(blocked, result), false);
  assert.equal(saveGoogleResult(null, result), false);
  assert.equal(claimGoogleResult(blocked, pending.state, now), null);
});

test("a result Sign in marked taken is not the popup's to finish; another attempt's, a stale or a malformed mark change nothing", () => {
  const now = 1_800_000_000_000;
  const state = "a".repeat(32);
  const result: GoogleResult = { state, outcome: "signed-in", next: "/learn", by: null, ts: now - 1000 };
  // The popup's own storage: its result, plus whatever Sign in's mark looks like by the time it is pressed.
  const popupStorage = (mark?: unknown) => {
    const storage = memoryStorage();
    saveGoogleResult(storage, result);
    if (mark !== undefined) storage.setItem(GOOGLE_TAKEN_KEY, typeof mark === "string" ? mark : JSON.stringify(mark));
    return storage;
  };
  const taken = popupStorage({ state, ts: now - 1000 });
  assert.equal(claimGoogleResult(taken, state, now), null, "Sign in took it over");
  assert.equal(taken.data.has(GOOGLE_RESULT_KEY), false, "and the result is gone, so nothing acts on it later");
  assert.equal(claimGoogleResult(popupStorage({ state, ts: now - GOOGLE_RESULT_MAX_AGE_MS }), state, now), null, "at the limit, still fresh");
  for (const [name, mark] of [
    ["no mark (Sign in closed or never heard)", undefined],
    ["another attempt's mark", { state: "b".repeat(32), ts: now }],
    ["a stale mark", { state, ts: now - GOOGLE_RESULT_MAX_AGE_MS - 1 }],
    ["a mark from the future", { state, ts: now + 1 }],
    ["a mark without a time", { state }],
    ["a malformed mark", "{"],
  ] as const) {
    assert.deepEqual(claimGoogleResult(popupStorage(mark), state, now), result, name);
  }
});

test("cancelling at Google is quiet, other Google errors and refused tokens fail, and none of them sign in", async () => {
  const now = 1_800_000_000_000;
  const pending = pendingFixture({ ts: now });
  const stored = () => memoryStorage({ [GOOGLE_PENDING_KEY]: JSON.stringify(pending) });
  let signIns = 0;
  const signIn = async () => { signIns++; return true; };
  assert.deepEqual(await finishGoogleReturn({ fragment: returnFragment({ state: pending.state, error: "access_denied" }), storage: stored(), now, signIn }), { kind: "cancelled", pending });
  assert.deepEqual(await finishGoogleReturn({ fragment: returnFragment({ error: "access_denied" }), storage: stored(), now, signIn }), { kind: "cancelled", pending: null });
  // An error wins over a token in the same answer.
  assert.deepEqual(await finishGoogleReturn({ fragment: returnFragment({ state: pending.state, error: "interaction_required", id_token: TOKEN }), storage: stored(), now, signIn }), { kind: "failed", pending });
  assert.equal(signIns, 0);
  for (const refuse of [async () => false, async () => { throw new Error(`Supabase said ${TOKEN}`); }]) {
    assert.deepEqual(await finishGoogleReturn({ fragment: returnFragment({ state: pending.state, id_token: TOKEN }), storage: stored(), now, signIn: refuse }), { kind: "failed", pending });
  }
});

function returnWindow(path: string, hash: string, state: unknown = null) {
  const replaced: { data: unknown; url?: string }[] = [];
  const win = {
    location: { pathname: path, hash },
    history: {
      state,
      replaceState(data: unknown, _unused: string, url?: string) { replaced.push({ data, url }); win.location.hash = ""; },
    },
  } as { location: { pathname: string; hash: string }; history: { state: unknown; replaceState(data: unknown, unused: string, url?: string): void } } & Record<string, unknown>;
  return { win, replaced };
}

test("the boot script takes the token out of the address bar before any app code, and hands it over once", () => {
  const fragment = returnFragment({ state: "a".repeat(32), id_token: TOKEN });
  const { win, replaced } = returnWindow(GOOGLE_CALLBACK_PATH, `#${fragment}`);
  runInNewContext(GOOGLE_RETURN_BOOT_SCRIPT, { window: win });
  assert.deepEqual(replaced, [{ data: null, url: "/auth/google/callback" }], "path only: no fragment, no query");
  assert.equal(win.location.hash, "");
  assert.equal(Object.keys(win).includes("__salapiGoogleReturn"), false, "not enumerable");
  assert.equal(takeGoogleReturnFragment(win), fragment);
  assert.equal(takeGoogleReturnFragment(win), "", "read once");
  assert.equal("__salapiGoogleReturn" in win, false);

  // Every other page: untouched.
  for (const path of ["/signin", "/auth/callback", "/auth/google/callback/x", "/"]) {
    const other = returnWindow(path, `#${fragment}`);
    runInNewContext(GOOGLE_RETURN_BOOT_SCRIPT, { window: other.win });
    assert.deepEqual(other.replaced, [], path);
    assert.equal(other.win.location.hash, `#${fragment}`, path);
    assert.equal("__salapiGoogleReturn" in other.win, false, path);
  }
  // The script is inert where history throws.
  const broken = returnWindow(GOOGLE_CALLBACK_PATH, `#${fragment}`);
  broken.win.history.replaceState = () => { throw new Error("SecurityError"); };
  assert.doesNotThrow(() => runInNewContext(GOOGLE_RETURN_BOOT_SCRIPT, { window: broken.win }));
});

test("without the boot script the page strips the fragment itself and keeps the router's history state", () => {
  const fragment = returnFragment({ state: "b".repeat(32), id_token: TOKEN });
  const routerState = { __NA: true };
  const { win, replaced } = returnWindow(GOOGLE_CALLBACK_PATH, `#${fragment}`, routerState);
  assert.equal(takeGoogleReturnFragment(win), fragment);
  assert.deepEqual(replaced, [{ data: routerState, url: "/auth/google/callback" }]);
  assert.equal(takeGoogleReturnFragment(win), "");
  assert.equal(replaced.length, 1, "nothing to strip the second time");
});

// ── Telling the Sign in page ────────────────────────────────────────────────────────────────────────────────────
function channels(origin: string) {
  const open = new Set<FakeChannel>();
  const posted: unknown[] = [];
  class FakeChannel {
    name: string;
    onmessage: ((event: MessageEvent) => void) | null = null;
    closed = false;
    constructor(name: string) { this.name = name; open.add(this); }
    postMessage(message: unknown) {
      posted.push(message);
      for (const other of open) if (other !== this && other.name === this.name && !other.closed) {
        const copy = structuredClone(message);
        queueMicrotask(() => other.onmessage?.({ data: copy, origin } as MessageEvent));
      }
    }
    close() { this.closed = true; open.delete(this); }
  }
  return { FakeChannel, posted, open };
}

test("the callback tells the opener and the channel what happened, never the token or nonce", () => {
  const pending = pendingFixture();
  const toOpener: { message: unknown; target: string }[] = [];
  const opener = { postMessage(message: unknown, target: string) { toOpener.push({ message, target }); } };
  const { FakeChannel, posted, open } = channels(GOOGLE_OWN_ORIGIN);
  announceGoogleResult({ opener }, GOOGLE_OWN_ORIGIN, googleSignal("done", pending.state), FakeChannel);
  assert.deepEqual(toOpener, [{ message: { type: "done", state: pending.state }, target: "https://salapi.app" }], "a locked origin, never *");
  assert.deepEqual(posted, [{ type: "done", state: pending.state }]);
  assert.equal(open.size, 0, "the channel is closed after one message");
  const wire = JSON.stringify([toOpener, posted]);
  for (const secret of [TOKEN, pending.raw, sha256(pending.raw)]) assert.ok(!wire.includes(secret));
  assert.deepEqual(Object.keys(googleSignal("failed", pending.state)), ["type", "state"]);

  // A severed opener (Google's opener policy) or none: the channel still carries it; nothing throws.
  const severed = channels(GOOGLE_OWN_ORIGIN);
  announceGoogleResult({ opener: null }, GOOGLE_OWN_ORIGIN, googleSignal("done", pending.state), severed.FakeChannel);
  assert.deepEqual(severed.posted, [{ type: "done", state: pending.state }]);
  assert.doesNotThrow(() => announceGoogleResult({ opener: { postMessage() { throw new Error("cross-origin"); } } }, GOOGLE_OWN_ORIGIN, googleSignal("done", pending.state), undefined));

  assert.equal(readGoogleSignal({ type: "done", state: pending.state }, pending.state), "done");
  for (const data of [{ type: "done", state: "0".repeat(32) }, { type: "done" }, { type: "token", state: pending.state }, "done", null]) {
    assert.equal(readGoogleSignal(data, pending.state), null, JSON.stringify(data));
  }
  assert.equal(readGoogleSignal({ type: "done", state: pending.state }, null), null);
});

// ── The Sign in page (opener) ───────────────────────────────────────────────────────────────────────────────────
function openerHarness(options: { mode?: "popup" | "redirect"; popup?: boolean; session?: boolean; completeFails?: boolean; channel?: boolean; ownOrigin?: string; framed?: boolean; storage?: ReturnType<typeof memoryStorage> } = {}) {
  const ownOrigin = options.ownOrigin ?? GOOGLE_OWN_ORIGIN;
  const listeners = new Map<string, Set<EventListener>>();
  const documentListeners = new Map<string, Set<() => void>>();
  const calls = { open: [] as { url: string; target: string; features: string }[], replace: [] as string[], topReplace: [] as string[],
    phases: [] as GooglePhase[], errors: 0, complete: [] as { next: string; by: string | null }[], sessions: 0 };
  const storage = options.storage ?? memoryStorage();
  const order: string[] = [];
  storage.setItem = ((original) => (key: string, value: string) => { order.push("store"); original(key, value); })(storage.setItem);
  const attempts: GoogleAttempt[] = [];
  const win = {
    open(url: string, target: string, features: string) { order.push("open"); calls.open.push({ url, target, features }); return options.popup === false ? null : {}; },
    location: { replace(url: string) { order.push("replace"); calls.replace.push(url); } },
    top: null as { location: { replace(url: string): void } } | null,
    document: {
      visibilityState: "visible",
      addEventListener(type: string, listener: () => void) { (documentListeners.get(type) ?? documentListeners.set(type, new Set()).get(type)!).add(listener); },
      removeEventListener(type: string, listener: () => void) { documentListeners.get(type)?.delete(listener); },
    },
    addEventListener(type: string, listener: EventListener) { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(listener); },
    removeEventListener(type: string, listener: EventListener) { listeners.get(type)?.delete(listener); },
  };
  win.top = options.framed ? { location: { replace(url: string) { calls.topReplace.push(url); } } } : win;
  const bus = channels(ownOrigin);
  const control = createGoogleOwnDomain({ clientId: CLIENT_ID, mode: options.mode ?? "popup", ownOrigin }, {
    win, storage, now: () => 1_800_000_000_000,
    prepare: async () => { const attempt = attemptFixture(); attempts.push(attempt); return attempt; },
    ...(options.channel === false ? { Channel: undefined } : { Channel: bus.FakeChannel }),
  }, {
    async hasSession() { calls.sessions++; return options.session ?? true; },
    async complete(next, by) { calls.complete.push({ next, by }); if (options.completeFails) throw new Error(`Provider said ${TOKEN}`); },
    onPhase(phase) { calls.phases.push(phase); },
    onError() { calls.errors++; },
  });
  const message = (data: unknown, origin = ownOrigin) => { for (const listener of listeners.get("message") ?? []) listener({ data, origin } as MessageEvent); };
  const broadcast = (data: unknown) => { const sender = new bus.FakeChannel(GOOGLE_SIGNIN_CHANNEL); sender.postMessage(data); sender.close(); };
  const returnToTab = () => { for (const listener of listeners.get("focus") ?? []) listener(new Event("focus")); };
  // Another window's localStorage write reaching this tab (the browser's "storage" event).
  const storageEvent = (key: string | null, newValue: string | null) => { for (const listener of listeners.get("storage") ?? []) listener({ type: "storage", key, newValue } as unknown as Event); };
  // What the callback stores in popup mode before it signals (GoogleSignInCallback).
  const popupResult = (outcome: GoogleResult["outcome"], state = attempts[0].state, next = "/learn", by: string | null = null) =>
    saveGoogleResult(storage, { state, outcome, next, by, ts: 1_800_000_000_000 });
  return { control, calls, storage, attempts, order, message, broadcast, returnToTab, storageEvent, popupResult, listeners, documentListeners, bus, win };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
const stored = (storage: ReturnType<typeof memoryStorage>) => JSON.parse(storage.data.get(GOOGLE_PENDING_KEY)!) as GooglePending;

test("the popup opens synchronously inside the click, after the attempt is stored, with nothing secret in the URL", async () => {
  const h = openerHarness();
  assert.equal(h.control.start("/learn", null), "not-ready", "nothing opens before an attempt is ready");
  assert.equal(h.calls.open.length, 0);
  assert.equal(await h.control.prepare(), true);
  const result = h.control.start("/learn", "rina_p");
  assert.equal(result, "popup", "a plain value, not a promise: no await between the click and window.open");
  assert.deepEqual(h.order, ["store", "open"]);
  const [{ url, target, features }] = h.calls.open;
  assert.equal(target, GOOGLE_POPUP_NAME);
  assert.equal(features, "popup,width=480,height=640");
  const params = new URL(url).searchParams;
  const attempt = h.attempts[0];
  assert.equal(params.get("redirect_uri"), "https://salapi.app/auth/google/callback", "the constant, whatever origin the page is on");
  assert.equal(params.get("state"), attempt.state);
  assert.equal(params.get("nonce"), attempt.nonce.hashed);
  assert.ok(!url.includes(attempt.nonce.raw));
  assert.deepEqual(stored(h.storage), { state: attempt.state, raw: attempt.nonce.raw, ts: 1_800_000_000_000, next: "/learn", mode: "popup", by: "rina_p" });
  assert.deepEqual(h.calls.phases, [], "the page stays usable while Google is open");
  assert.deepEqual(h.calls.replace, []);
  await settle();
  assert.equal(h.attempts.length, 2, "the next attempt is prepared at once for a retry");
  // A second press opens a fresh attempt in the same named window; the first one's answer is then refused.
  h.control.start("/learn", null);
  assert.equal(stored(h.storage).state, h.attempts[1].state);
  assert.notEqual(h.attempts[1].state, attempt.state);
});

test("a blocked popup goes to Google full page with the same attempt, replacing Sign in", async () => {
  const h = openerHarness({ popup: false });
  await h.control.prepare();
  assert.equal(h.control.start("/learn", null), "redirect");
  assert.equal(h.calls.open.length, 1);
  assert.deepEqual(h.calls.replace, [h.calls.open[0].url], "location.replace: Back never reopens Sign in");
  assert.equal(stored(h.storage).mode, "redirect");
  assert.equal(stored(h.storage).state, h.attempts[0].state);
  assert.deepEqual(h.calls.phases, ["opening"]);
  assert.equal(h.control.start("/learn", null), "not-ready", "locked while leaving");

  const framed = openerHarness({ popup: false, framed: true });
  await framed.control.prepare();
  framed.control.start("/", null);
  assert.deepEqual(framed.calls.replace, []);
  assert.equal(framed.calls.topReplace.length, 1, "the landing's phone frame hands Google the top window");
});

test("iOS (a Safari tab or the home-screen app) goes full page in the same tab without trying a popup", async () => {
  const h = openerHarness({ mode: "redirect" });
  await h.control.prepare();
  assert.equal(h.control.start("/send", "rina_p"), "redirect");
  assert.deepEqual(h.calls.open, [], "window.open is never called");
  assert.equal(h.calls.replace.length, 1);
  assert.deepEqual(h.order, ["store", "replace"], "the attempt is stored before Google replaces Sign in");
  const params = new URL(h.calls.replace[0]).searchParams;
  assert.equal(params.get("redirect_uri"), "https://salapi.app/auth/google/callback");
  assert.equal(params.get("state"), h.attempts[0].state);
  assert.equal(params.get("nonce"), h.attempts[0].nonce.hashed);
  assert.ok(!h.calls.replace[0].includes(h.attempts[0].nonce.raw), "Google never sees the raw nonce");
  assert.deepEqual(stored(h.storage), { state: h.attempts[0].state, raw: h.attempts[0].nonce.raw, ts: 1_800_000_000_000, next: "/send", mode: "redirect", by: "rina_p" });
  assert.deepEqual(h.calls.phases, ["opening"]);
  // Nothing on this page waits for a popup: no signal or stored result makes it run the post-login steps.
  h.broadcast(googleSignal("done", h.attempts[0].state));
  h.popupResult("signed-in");
  h.returnToTab();
  await settle();
  assert.deepEqual(h.calls.complete, [], "the callback finishes a full-page attempt, never this page");
});

test("iOS full page: the record stored before Google is what the callback finds after it, and `next` is honoured and guarded", async () => {
  for (const [next, expected] of [["/learn", "/learn"], ["/send?to=ariq", "/send?to=ariq"], ["https://evil.example/steal", "/app"], ["//evil.example", "/app"]] as const) {
    const h = openerHarness({ mode: "redirect" });
    await h.control.prepare();
    assert.equal(h.control.start(next, null), "redirect");
    const sent = new URL(h.calls.replace[0]).searchParams;
    // Google sends the same tab back to the callback; its storage is this page's localStorage.
    const signIns: [string, string][] = [];
    const outcome = await finishGoogleReturn({
      fragment: returnFragment({ state: sent.get("state")!, id_token: TOKEN }), storage: h.storage, now: 1_800_000_000_000 + 30_000,
      async signIn(token, raw) { signIns.push([token, raw]); return true; },
    });
    assert.equal(outcome.kind, "signed-in", next);
    assert.ok(outcome.kind === "signed-in");
    assert.equal(outcome.pending.mode, "redirect", "the callback finishes and replaces itself with the destination");
    assert.equal(outcome.pending.next, expected, next);
    assert.deepEqual(signIns, [[TOKEN, h.attempts[0].nonce.raw]]);
    assert.equal(sha256(signIns[0][1]), sent.get("nonce"));
    assert.equal(h.storage.data.has(GOOGLE_PENDING_KEY), false, "one attempt, one record");
  }
});

test("blocked storage cannot check the state on return, so Option B steps aside", async () => {
  const h = openerHarness();
  h.storage.setItem = () => { throw new Error("QuotaExceededError"); };
  await h.control.prepare();
  assert.equal(h.control.start("/learn", null), "unavailable");
  assert.deepEqual(h.calls.open, []);
  assert.deepEqual(h.calls.replace, []);
});

test("'done' for this attempt finishes once, however many ways it arrives; anything else is ignored", async () => {
  const h = openerHarness();
  await h.control.prepare();
  h.control.start("/learn", "rina_p");
  const state = h.attempts[0].state;
  h.message({ type: "done", state }, "https://evil.example");
  h.message({ type: "done", state: "0".repeat(32) });
  h.message("done");
  h.broadcast({ type: "done", state: "1".repeat(32) });
  await settle();
  assert.equal(h.calls.complete.length, 0);
  h.popupResult("signed-in", state, "/learn", "rina_p");
  h.message({ type: "done", state });
  h.broadcast({ type: "done", state });
  h.returnToTab();
  await settle();
  assert.deepEqual(h.calls.complete, [{ next: "/learn", by: "rina_p" }]);
  assert.equal(h.calls.sessions, 1, "the session is checked before the post-login steps");
  assert.deepEqual(h.calls.phases, ["signing"]);
  assert.equal(h.calls.errors, 0);
  // Sign in claimed the popup's result, so a popup that cannot close knows not to run the post-login steps again.
  assert.equal(h.storage.data.has(GOOGLE_RESULT_KEY), false);
  assert.equal(claimGoogleResult(h.storage, state, 1_800_000_000_000), null);
});

test("the channel alone finishes when Google's opener policy cut the popup off", async () => {
  const h = openerHarness();
  await h.control.prepare();
  h.control.start("/learn", null);
  h.broadcast({ type: "done", state: h.attempts[0].state });
  await settle();
  assert.deepEqual(h.calls.complete, [{ next: "/learn", by: null }]);
});

test("closing Google or saying no is not an error; a failed sign-in is one friendly error", async () => {
  const cancelled = openerHarness();
  await cancelled.control.prepare();
  cancelled.control.start("/learn", null);
  cancelled.message({ type: "cancelled", state: cancelled.attempts[0].state });
  await settle();
  assert.deepEqual([cancelled.calls.errors, cancelled.calls.complete.length, cancelled.calls.phases.length], [0, 0, 0]);

  const failed = openerHarness();
  await failed.control.prepare();
  failed.control.start("/learn", null);
  failed.message({ type: "failed", state: failed.attempts[0].state });
  await settle();
  assert.deepEqual([failed.calls.errors, failed.calls.complete.length], [1, 0]);
});

test("no session after 'done', or post-login steps that fail, unlock with one error and allow a retry", async () => {
  for (const options of [{ session: false }, { completeFails: true }]) {
    const h = openerHarness(options);
    await h.control.prepare();
    h.control.start("/learn", null);
    h.message({ type: "done", state: h.attempts[0].state });
    await settle();
    assert.equal(h.calls.errors, 1, JSON.stringify(options));
    assert.deepEqual(h.calls.phases, ["signing", "idle"]);
    assert.equal(h.control.start("/learn", null), "popup", "the prepared retry opens");
  }
});

test("back on the tab without a signal: finish only on this attempt's stored signed-in result, never on a session alone", async () => {
  const h = openerHarness({ channel: false });
  await h.control.prepare();
  h.control.start("/learn", null);
  h.returnToTab();
  await settle();
  assert.equal(h.calls.sessions, 0, "Google is still open");
  // The callback took the record but has not signed in yet (or failed, or was a forged visit), and an older session
  // is in the cookies: nothing shows this attempt succeeded, so nothing happens.
  takePending(h.storage, h.attempts[0].state, 1_800_000_000_000);
  h.returnToTab();
  await settle();
  assert.deepEqual([h.calls.sessions, h.calls.complete.length, h.calls.errors], [0, 0, 0]);
  // Another attempt's result is not ours.
  h.popupResult("signed-in", "0".repeat(32));
  h.returnToTab();
  await settle();
  assert.deepEqual(h.calls.complete, []);
  h.popupResult("signed-in", h.attempts[0].state, "/learn", "rina_p");
  h.returnToTab();
  await settle();
  assert.deepEqual(h.calls.complete, [{ next: "/learn", by: null }], "the attempt's own destination");
  assert.equal(h.storage.data.has(GOOGLE_RESULT_KEY), false, "claimed");

  // Cancelled or failed in the popup, with the signal lost: as the signal would have been, never a finish.
  for (const [outcome, errors] of [["cancelled", 0], ["failed", 1]] as const) {
    const lost = openerHarness({ channel: false });
    await lost.control.prepare();
    lost.control.start("/learn", null);
    lost.popupResult(outcome);
    lost.returnToTab();
    await settle();
    assert.deepEqual([lost.calls.sessions, lost.calls.complete.length, lost.calls.errors], [0, 0, errors], outcome);
    assert.equal(lost.storage.data.has(GOOGLE_RESULT_KEY), false, `${outcome}: claimed`);
    assert.equal(lost.control.start("/learn", null), "popup", `${outcome}: the button works again`);
  }

  // A hidden tab waits until it is shown.
  const hidden = openerHarness({ channel: false });
  await hidden.control.prepare();
  hidden.control.start("/learn", null);
  hidden.popupResult("signed-in");
  hidden.win.document.visibilityState = "hidden";
  hidden.returnToTab();
  await settle();
  assert.deepEqual(hidden.calls.complete, []);
  hidden.win.document.visibilityState = "visible";
  for (const listener of hidden.documentListeners.get("visibilitychange") ?? []) listener();
  await settle();
  assert.equal(hidden.calls.complete.length, 1);
});

test("a Sign in tab reloaded while Google was in front finishes from the popup's result, once", async () => {
  // iOS evicted the Sign in tab; the popup signed in, stored its result, signalled nobody and closed.
  const storage = memoryStorage();
  const state = "a".repeat(32);
  saveGoogleResult(storage, { state, outcome: "signed-in", next: "/send?to=ariq", by: "rina_p", ts: 1_800_000_000_000 });
  const h = openerHarness({ storage });
  h.control.resume();
  h.control.resume();
  await settle();
  assert.deepEqual(h.calls.complete, [{ next: "/send?to=ariq", by: "rina_p" }]);
  assert.equal(h.calls.sessions, 1, "a real session is required");
  assert.equal(storage.data.has(GOOGLE_RESULT_KEY), false);

  // Reloaded while Google was still open: the 'done' signal names a state this page never saw; the stored result
  // still finishes it.
  const later = openerHarness();
  later.broadcast({ type: "done", state });
  await settle();
  assert.deepEqual(later.calls.complete, [], "a bare signal is not enough");
  saveGoogleResult(later.storage, { state, outcome: "signed-in", next: "/learn", by: null, ts: 1_800_000_000_000 });
  later.broadcast({ type: "done", state });
  await settle();
  assert.deepEqual(later.calls.complete, [{ next: "/learn", by: null }]);

  // Only a signed-in result finishes a page with no attempt of its own; a lost cancel or failure leaves it idle.
  for (const outcome of ["cancelled", "failed"] as const) {
    const idle = memoryStorage();
    saveGoogleResult(idle, { state, outcome, next: "/learn", by: null, ts: 1_800_000_000_000 });
    const page = openerHarness({ storage: idle });
    page.control.resume();
    await settle();
    assert.deepEqual([page.calls.sessions, page.calls.complete.length, page.calls.errors], [0, 0, 0], outcome);
  }
  // No session (signed out since): one friendly error, never the post-login steps.
  const signedOut = memoryStorage();
  saveGoogleResult(signedOut, { state, outcome: "signed-in", next: "/learn", by: null, ts: 1_800_000_000_000 });
  const none = openerHarness({ storage: signedOut, session: false });
  none.control.resume();
  await settle();
  assert.deepEqual([none.calls.complete.length, none.calls.errors], [0, 1]);
});

test("'done' heard before the popup's result is readable here: the result reaching this tab's storage finishes, once", async () => {
  // The callback runs in another process (its COOP); localStorage reaches this tab apart from the channel, and a tab
  // that stays in front gets no focus or visibility event. A reloaded Sign in (no attempt of its own) first:
  const state = "a".repeat(32);
  const reloaded = openerHarness();
  reloaded.control.resume();
  reloaded.broadcast({ type: "done", state });
  await settle();
  assert.deepEqual(reloaded.calls.complete, [], "nothing readable yet");
  // The callback taking its record, or a result being removed, is no reason to look.
  reloaded.storageEvent(GOOGLE_PENDING_KEY, null);
  reloaded.storageEvent(GOOGLE_RESULT_KEY, null);
  await settle();
  assert.equal(reloaded.storage.log.filter(entry => entry === `get:${GOOGLE_RESULT_KEY}`).length, 2, "only resume and the signal looked");
  saveGoogleResult(reloaded.storage, { state, outcome: "signed-in", next: "/learn", by: "rina_p", ts: 1_800_000_000_000 });
  const wire = reloaded.storage.data.get(GOOGLE_RESULT_KEY)!;
  reloaded.storageEvent(GOOGLE_RESULT_KEY, wire);
  reloaded.storageEvent(GOOGLE_RESULT_KEY, wire);
  await settle();
  assert.deepEqual(reloaded.calls.complete, [{ next: "/learn", by: "rina_p" }]);
  assert.equal(reloaded.calls.sessions, 1, "a real session is still required");
  assert.equal(reloaded.storage.data.has(GOOGLE_RESULT_KEY), false, "claimed");

  // The tab that started the attempt, with the signal lost: its own result finishes it as it lands; another's does not.
  const opener = openerHarness({ channel: false });
  await opener.control.prepare();
  opener.control.start("/learn", null);
  opener.popupResult("signed-in", "0".repeat(32));
  opener.storageEvent(GOOGLE_RESULT_KEY, opener.storage.data.get(GOOGLE_RESULT_KEY)!);
  await settle();
  assert.deepEqual(opener.calls.complete, []);
  opener.popupResult("signed-in");
  opener.storageEvent(GOOGLE_RESULT_KEY, opener.storage.data.get(GOOGLE_RESULT_KEY)!);
  await settle();
  assert.deepEqual(opener.calls.complete, [{ next: "/learn", by: null }]);

  // A hidden tab still waits until it is shown.
  const hidden = openerHarness();
  hidden.win.document.visibilityState = "hidden";
  saveGoogleResult(hidden.storage, { state, outcome: "signed-in", next: "/learn", by: null, ts: 1_800_000_000_000 });
  hidden.storageEvent(GOOGLE_RESULT_KEY, hidden.storage.data.get(GOOGLE_RESULT_KEY)!);
  await settle();
  assert.deepEqual(hidden.calls.complete, []);
  hidden.win.document.visibilityState = "visible";
  for (const listener of hidden.documentListeners.get("visibilitychange") ?? []) listener();
  await settle();
  assert.equal(hidden.calls.complete.length, 1);
});

test("'done' that outruns the popup's result: Sign in marks the attempt taken, so a popup that cannot close hands over", async () => {
  const h = openerHarness();
  await h.control.prepare();
  h.control.start("/learn", "rina_p");
  const state = h.attempts[0].state;
  h.broadcast({ type: "done", state });
  await settle();
  assert.deepEqual(h.calls.complete, [{ next: "/learn", by: "rina_p" }], "finished with nothing readable here yet");
  const mark = h.storage.data.get(GOOGLE_TAKEN_KEY)!;
  assert.deepEqual(JSON.parse(mark), { state, ts: 1_800_000_000_000 }, "only the state and the time, never the token or nonce");
  // The popup still holds its result; Sign in's mark has reached it by the time "Return to Salapi" is pressed.
  const popup = memoryStorage({ [GOOGLE_TAKEN_KEY]: mark });
  saveGoogleResult(popup, { state, outcome: "signed-in", next: "/learn", by: "rina_p", ts: 1_800_000_000_000 });
  assert.equal(claimGoogleResult(popup, state, 1_800_000_000_000), null);
  // The result reaching this tab after it moved on finishes nothing again.
  h.popupResult("signed-in", state, "/learn", "rina_p");
  h.storageEvent(GOOGLE_RESULT_KEY, h.storage.data.get(GOOGLE_RESULT_KEY)!);
  await settle();
  assert.equal(h.calls.complete.length, 1);

  // Cancelling is taken over the same way: the popup hands back to this tab instead of opening Sign in again.
  const cancelled = openerHarness();
  await cancelled.control.prepare();
  cancelled.control.start("/learn", null);
  cancelled.broadcast({ type: "cancelled", state: cancelled.attempts[0].state });
  await settle();
  assert.equal(JSON.parse(cancelled.storage.data.get(GOOGLE_TAKEN_KEY)!).state, cancelled.attempts[0].state);
});

test("a removed button stops listening", async () => {
  const h = openerHarness();
  await h.control.prepare();
  h.control.start("/learn", null);
  h.control.dispose();
  assert.equal(h.listeners.get("message")?.size, 0);
  assert.equal(h.listeners.get("focus")?.size, 0);
  assert.equal(h.listeners.get("storage")?.size, 0);
  assert.equal(h.documentListeners.get("visibilitychange")?.size, 0);
  assert.equal(h.bus.open.size, 0);
  assert.equal(await h.control.prepare(), false);
});

// ── Which way to Google ─────────────────────────────────────────────────────────────────────────────────────────
test("the path: Salapi's own button everywhere on the canonical origin (every iOS browser and the home-screen app full page, a popup only on desktop), today's flows off it", () => {
  const plan = (userAgent: string, origin: string, standalone = false, maxTouchPoints = 5) => googleSignInPlan({ userAgent, maxTouchPoints, origin, standalone });
  const app = "https://salapi.app";
  // iOS/iPadOS: Salapi's own button, full page in the same tab. Never a popup tab (it cannot close itself, and Sign in
  // only finishes once it is back in front).
  const ios: [string, string, boolean, number][] = [
    ["iPhone Safari tab", UA.iphoneSafari, false, 5],
    ["Chrome on iPhone (CriOS)", UA.iphoneChrome, false, 5],
    ["Firefox on iPhone (FxiOS)", UA.iphoneFirefox, false, 5],
    ["Edge on iPhone (EdgiOS)", UA.iphoneEdge, false, 5],
    ["iPad Safari asking for the desktop site (a Mac with touch)", UA.ipad, false, 5],
    ["Chrome on iPad asking for the desktop site", UA.ipadChromeDesktop, false, 5],
    ["Chrome on iPad even with no touch points reported", UA.ipadChromeDesktop, false, 0],
    ["iOS home-screen app", UA.iphoneHomeScreen, true, 5],
    ["iOS home-screen app with Safari's user agent", UA.iphoneSafari, true, 5],
    ["iPad home-screen app", UA.ipad, true, 5],
  ];
  for (const [name, userAgent, standalone, touch] of ios) assert.deepEqual(plan(userAgent, app, standalone, touch), { button: "own", own: "redirect" }, name);
  // Desktop browsers: Salapi's own button (Chrome's sheet first where Chrome has it); Option B opens a popup window
  // beside the page, which closes itself.
  for (const [name, userAgent] of [["desktop Chrome", UA.desktopChrome], ["desktop Firefox", UA.desktopFirefox], ["desktop Safari", UA.desktopSafari], ["a real Mac", UA.ipad]]) {
    assert.deepEqual(plan(userAgent, app, false, 0), { button: "own", own: "popup" }, name);
  }
  // Android and other phones and tablets: the same button; Option B goes full page, like iOS.
  assert.deepEqual(plan(UA.androidChrome, app), { button: "own", own: "redirect" }, "Android Chrome: the sheet, Option B full page behind it");
  assert.deepEqual(plan(UA.androidTablet, app), { button: "own", own: "redirect" }, "an Android tablet");
  assert.deepEqual(plan(UA.androidChrome, app, true), { button: "own", own: "redirect" }, "an installed Android app");
  // An installed desktop app (a Safari web app keeps its own storage): full page, never a popup into another context.
  assert.deepEqual(plan(UA.desktopSafari, app, true, 0), { button: "own", own: "redirect" }, "an installed desktop app");
  assert.deepEqual(plan(UA.instagram, app), { button: "in-app", own: null }, "Google refuses app browsers");
  for (const origin of ["https://salapi-git-feature-ariq.vercel.app", "http://localhost:3000", "http://salapi.app", "https://www.salapi.app", "https://salapi.app.evil.example", "not a url"]) {
    assert.deepEqual(plan(UA.iphoneSafari, origin), { button: "fallback", own: null }, origin);
    assert.deepEqual(plan(UA.desktopChrome, origin, false, 0), { button: "identity", own: null }, origin);
  }
  for (const origin of ["https://admin.salapi.app", "http://admin.localhost:3000"]) {
    assert.deepEqual(plan(UA.iphoneSafari, origin), { button: "fallback", own: null }, origin);
    assert.deepEqual(plan(UA.desktopChrome, origin, false, 0), { button: "fallback", own: null }, origin);
    // Even if a harness named it the own origin, the admin host keeps the Supabase redirect.
    assert.deepEqual(googleSignInPlan({ userAgent: UA.desktopChrome, maxTouchPoints: 0, origin, standalone: false }, origin), { button: "fallback", own: null });
  }
  // The local/CI harness stands in for the canonical origin.
  assert.deepEqual(googleSignInPlan({ userAgent: UA.iphoneSafari, maxTouchPoints: 5, origin: "http://localhost:4747", standalone: false }, "http://localhost:4747"), { button: "own", own: "redirect" });
  assert.deepEqual(googleSignInPlan({ userAgent: UA.desktopSafari, maxTouchPoints: 0, origin: "http://localhost:4747", standalone: false }, "http://localhost:4747"), { button: "own", own: "popup" });
});

test("the home-screen app is recognised by navigator.standalone or display-mode", () => {
  const media = (matches: boolean) => () => ({ matches }) as MediaQueryList;
  assert.equal(isStandaloneDisplay({ navigator: { standalone: true } as unknown as Navigator }), true);
  assert.equal(isStandaloneDisplay({ navigator: {} as Navigator, matchMedia: media(true) }), true);
  assert.equal(isStandaloneDisplay({ navigator: { standalone: false } as unknown as Navigator, matchMedia: media(false) }), false);
  assert.equal(isStandaloneDisplay({ navigator: {} as Navigator, matchMedia: () => { throw new Error("no"); } }), false);
});

// ── Wiring ──────────────────────────────────────────────────────────────────────────────────────────────────────
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\/.*$/gm, "");

test("the callback page hands the token only to signInWithIdToken on the cookie client, and is never indexed", () => {
  const source = code("../components/GoogleSignInCallback.tsx");
  // Popup: the result (no token) is stored before the signal, and a popup that cannot close carries on only when no
  // Sign in tab claimed it, so the post-login steps never run twice.
  assert.match(source, /saveGoogleResult\(googlePendingStorage\(window\), \{ state: pending\.state, outcome: outcome\.kind, next: pending\.next, by: pending\.by, ts: Date\.now\(\) \}\);\s*announceGoogleResult\(/);
  assert.match(source, /const unclaimed = pending \? claimGoogleResult\(googlePendingStorage\(window\), pending\.state\) : null;\s*if \(!unclaimed\) \{ setView\("handed-over"\); return; \}\s*if \(unclaimed\.outcome === "signed-in" && pending\) void continueHere\(pending\);/);
  // Full page: "Back to sign in" replaces the callback entry, as the cancelled path does.
  assert.match(source, /<a className=\{styles\.action\} href=\{back\} onClick=\{backToSignIn\}>/);
  assert.match(source, /function backToSignIn\(event: MouseEvent<HTMLAnchorElement>\) \{\s*event\.preventDefault\(\);\s*window\.location\.replace\(back\);/);
  assert.match(source, /createSupabaseBrowser\(supabase\)\.auth\.signInWithIdToken\(\{ provider: "google", token, nonce: rawNonce \}\)/);
  assert.equal((source.match(/\btoken\b/g) ?? []).length, 2, "named once as a parameter and once in the call");
  assert.doesNotMatch(source, /console\.|localStorage|sessionStorage|id_token|location\.hash|postMessage|fetch\(|location\.assign|router\.push/);
  assert.match(source, /takeGoogleReturnFragment\(window\)/);
  assert.match(source, /announceGoogleResult\(window, ownOrigin, googleSignal\(/);
  assert.match(source, /window\.location\.replace\(result\.destination\)/, "full page: replaced, so Back never shows this URL");
  assert.match(source, /await completeGoogleSignIn\(pending\.next\)/);
  assert.match(source, /markSignInPending\(pending\.by\)/);
  const page = read("../app/auth/google/callback/page.tsx");
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /referrer: "no-referrer"/);
  assert.match(page, /ownOrigin=\{harness\?\.ownOrigin \?\? GOOGLE_OWN_ORIGIN\}/);
});

test("the root layout runs the fragment boot script in <head> under the CSP nonce, and the tab bar leaves the callback", async () => {
  const layout = read("../app/layout.tsx");
  assert.match(layout, /<head>[\s\S]*<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: GOOGLE_RETURN_BOOT_SCRIPT \}\} \/>[\s\S]*<\/head>/);
  const { tabBarHidden } = await import("../lib/ui/app-tabs.ts");
  assert.equal(tabBarHidden("/auth/google/callback", null, false), true);
});

test("Sign in's own button runs Chrome's sheet while it is ready, else Option B in the same tap; the Supabase redirect off the canonical origin", () => {
  const source = code("../components/GoogleSignIn.tsx");
  assert.match(source, /className=\{styles\.own\} onClick=\{tapOwn\}/);
  // No await before either request: both need the user's activation.
  assert.match(source, /const tapOwn = \(\) => \{\s*const sheet = sheetControl\.current;\s*if \(!sheet\?\.ready\(\)\) \{ startOwn\(\); return; \}\s*setSheetNote\(null\);\s*const slow = setTimeout\([^\n]+\s*void sheet\.run\(\)/);
  // The sheet only in front of Option B, and "Other way to sign in with Google" goes straight to Option B: shown once the
  // sheet was closed or failed, or is slow to come up (then it can be pressed while the button still waits).
  assert.match(source, /const sheetOn = useSyncExternalStore\(noSubscription, browserSheet, serverSheet\) && !!ownMode;/);
  assert.match(source, /\{sheetOn && \(otherWay === "shown" \|\| otherWay === "slow" && phase === "opening"\) \? <button type="button" className=\{styles\.other\} onClick=\{startOwn\}/);
  assert.match(source, /onClick=\{onRedirect\}/);
  // Leaving Sign in closes the sheet.
  assert.match(source, /return \(\) => \{ alive = false; sheet\.dispose\(\);/);
  // Real failures reach the page error log; closing the sheet never does (lib/auth/google-sheet).
  assert.match(source, /log\(reason\) \{ try \{ window\.reportError\(new Error\(reason\)\); \}/);
  assert.match(source, /if \(button === "own"\) return ownRoot \?\? <>\{fallback\}<\/>;/);
  assert.match(source, /if \(status === "unavailable"\) return <>\{fallback\}<\/>;/);
  assert.match(source, /const ownMode = own !== "none" \? own : null;/, "Sign in only: Home's card is a link to Sign in");
  assert.match(source, /data\.session\.user\.is_anonymous !== true/);
  assert.match(source, /ownControl\.current = control;[\s\S]*control\.resume\(\);\s*void control\.prepare\(\)/, "a reloaded Sign in finishes from the popup's result");
  // The click handler starts Option B with no await before it.
  assert.match(source, /const startOwn = \(\) => \{\s*setSheetNote\(null\);\s*sheetControl\.current\?\.skip\(\);[^\n]*\s*const result = ownControl\.current\?\.start\(latest\.current\.next, latest\.current\.invitedBy\);/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|id_token/);
  // The page's origin decides whether Option B is on and is the sheet's ss_domain (Google's own script sends
  // location.origin there too); Option B's redirect URI is the constant (googleCallbackUrl).
  assert.deepEqual(source.match(/[\w.]*location\.origin[^,]*/g), ["window.location.origin", "window.location.origin }"]);
  assert.match(source, /createGoogleSheet\(\{ clientId, origin: window\.location\.origin \}/);
  assert.match(source, /origin: window\.location\.origin, standalone: isStandaloneDisplay\(window\),\s*\}, ownOrigin\)/);
  // The standard four-colour G, unaltered.
  for (const colour of ["#EA4335", "#4285F4", "#FBBC05", "#34A853"]) assert.ok(source.includes(colour), colour);
  const css = read("../components/GoogleSignIn.module.css");
  // Sign in's Google button in the v4.2 source (52px, the screen's surface and line), the G always on a white field.
  assert.match(css, /\.own \{[^}]*height: 52px; min-height: 52px;[^}]*border: 1px solid var\(--sl-line\);[^}]*background: var\(--sl-surface\);/);
  assert.match(css, /\.gField \{[^}]*background: #fff;/);
});
