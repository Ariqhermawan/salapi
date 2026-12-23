import test from "node:test";
import assert from "node:assert/strict";
import { GOOGLE_SHEET_CONFIG_URL, GOOGLE_SHEET_INSTANT_MS, createGoogleSheet, detectGoogleSheet, googleSheetRequest, readSheetToken } from "../lib/auth/google-sheet.ts";
import type { GooglePhase } from "../lib/auth/google-own-domain.ts";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const JWT = "test-header.test-payload.test-signature"; // JWT-shaped, not a token.

// A browser: `readsMode` is whether its FedCM reads identity.mode (active mode support); `brands` its UA-CH brands.
const CHROME_BRANDS = ["Not:A-Brand", "Google Chrome", "Chromium"];
function browser(userAgent: string, { identityCredential = true, readsMode = true, throws = false, brands = CHROME_BRANDS as string[] | null } = {}) {
  const calls: unknown[] = [];
  const credentials = {
    get(options: { identity?: { mode?: unknown } }) {
      calls.push(options);
      if (throws) throw new TypeError("no");
      if (readsMode) void options.identity?.mode;
      return Promise.reject(new TypeError("providers required"));
    },
  };
  const userAgentData = brands ? { brands: brands.map((brand) => ({ brand, version: "143" })) } : undefined;
  const win = { navigator: { userAgent, credentials, userAgentData } as unknown as Navigator, ...(identityCredential ? { IdentityCredential: class {} } : {}) };
  return { win, calls };
}

test("the sheet is offered only in Google Chrome (by its brand) with FedCM's active mode", () => {
  assert.equal(detectGoogleSheet(browser(CHROME).win), true, "Chrome desktop");
  assert.equal(detectGoogleSheet(browser(ANDROID_CHROME).win), true, "Chrome on Android");
  assert.equal(detectGoogleSheet(browser(CHROME, { readsMode: false }).win), false, "a Chrome without active mode");
  assert.equal(detectGoogleSheet(browser(CHROME, { identityCredential: false }).win), false, "no FedCM at all");
  assert.equal(detectGoogleSheet(browser(CHROME, { throws: true }).win), false, "a throwing FedCM");
  // Chromium browsers whose user agent says Chrome/ but that are not Google Chrome: no "Google Chrome" brand.
  for (const [name, ua, brands] of [
    ["the Claude desktop browser pane (Electron)", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/19.9903.1 Chrome/156.0.8078.129 Safari/537.36 MSIX", ["Not:A-Brand", "Chromium"]],
    ["Playwright's Chromium", CHROME, ["Chromium", "Not:A-Brand"]],
    ["Edge with Chrome's user agent", CHROME, ["Microsoft Edge", "Chromium", "Not:A-Brand"]],
    ["Brave", CHROME, ["Brave", "Chromium", "Not:A-Brand"]],
    ["Opera", CHROME, ["Opera", "Chromium", "Not:A-Brand"]],
    ["no client hints at all", CHROME, null],
  ] as [string, string, string[] | null][]) {
    const { win, calls } = browser(ua, { brands });
    assert.equal(detectGoogleSheet(win), false, name);
    assert.equal(calls.length, 0, `${name}: no probe outside Chrome`);
  }
  for (const ua of [
    `${CHROME} Edg/143.0.0.0`, `${ANDROID_CHROME} EdgA/143.0.0.0`, `${CHROME} OPR/120.0.0.0`,
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1",
  ]) {
    const { win, calls } = browser(ua, { brands: /Edg/.test(ua) ? ["Microsoft Edge", "Chromium"] : /OPR/.test(ua) ? ["Opera", "Chromium"] : /SamsungBrowser/.test(ua) ? ["Samsung Internet", "Chromium"] : null });
    assert.equal(detectGoogleSheet(win), false, ua);
    assert.equal(calls.length, 0, "no probe outside Chrome");
  }
});

test("the request is Google's button request: active mode, its config, the nonce's hash, this origin", () => {
  const signal = new AbortController().signal;
  const options = googleSheetRequest("123-abc.apps.googleusercontent.com", "https://salapi.app", "hashed", signal) as unknown as {
    signal: AbortSignal; mediation: string; identity: { context: string; mode: string; providers: Record<string, unknown>[] };
  };
  assert.equal(options.signal, signal);
  assert.equal(options.mediation, "required");
  assert.equal(options.identity.mode, "active", "at the identity level: inside a provider Chrome quietly uses passive mode");
  assert.equal(options.identity.context, "signin");
  assert.deepEqual(options.identity.providers, [{
    configURL: "https://accounts.google.com/gsi/fedcm/config/active.json",
    clientId: "123-abc.apps.googleusercontent.com",
    nonce: "hashed",
    params: { response_type: "id_token", scope: "email profile openid", ss_domain: "https://salapi.app", nonce: "hashed" },
    fields: ["name", "email", "picture"],
  }]);
  assert.equal(GOOGLE_SHEET_CONFIG_URL, "https://accounts.google.com/gsi/fedcm/config/active.json");
});

test("the ID token is read from a bare JWT or Google's JSON, and nothing else passes", () => {
  assert.equal(readSheetToken({ token: JWT }), JWT);
  assert.equal(readSheetToken({ token: JSON.stringify({ id_token: JWT }) }), JWT);
  for (const credential of [null, undefined, {}, { token: 42 }, { token: "" }, { token: "not a jwt" }, { token: JSON.stringify({ id_token: 7 }) },
    { token: JSON.stringify({ access_token: JWT }) }, { token: `${JWT}<script>` }, { token: "a.b" }]) {
    assert.equal(readSheetToken(credential), null, JSON.stringify(credential));
  }
});

// The sheet behind the button, with a FedCM whose answer each test decides.
// `answerMs`: how long each answer takes on the sheet's clock (a person reading the sheet, unless set lower).
function sheet({ answers = [] as (() => Promise<unknown>)[], exchange = async () => {}, ceilingMs = 90_000, answerMs = 2_000 } = {}) {
  const requests: { hashed: string; signal: AbortSignal }[] = [];
  const phases: GooglePhase[] = [];
  const logs: string[] = [];
  const exchanged: [string, string][] = [];
  let n = 0;
  let clock = 0;
  const control = createGoogleSheet({ clientId: "123-abc.apps.googleusercontent.com", origin: "https://salapi.app" }, {
    credentials: {
      get(options) {
        const { identity, signal } = options as unknown as { identity: { providers: { nonce: string }[] }; signal: AbortSignal };
        requests.push({ hashed: identity.providers[0].nonce, signal });
        clock += answerMs;
        const answer = answers.shift();
        return answer ? answer() : new Promise((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      },
    },
    makeNonce: async () => { n++; return { raw: `raw-${n}`, hashed: `hashed-${n}` }; },
    ceilingMs,
    now: () => clock,
  }, {
    async exchange(token, raw) { exchanged.push([token, raw]); await exchange(); },
    onPhase: (phase) => phases.push(phase),
    log: (reason) => logs.push(reason),
  });
  return { control, requests, phases, logs, exchanged };
}
const closed = () => Promise.reject(new DOMException("closed", "NetworkError"));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a chosen account signs in once with the raw nonce, asked for inside the click, and the button stays locked", async () => {
  const s = sheet({ answers: [async () => ({ token: JWT })] });
  assert.equal(s.control.ready(), false, "no nonce yet: the tap runs Option B");
  assert.equal(await s.control.prepare(), true);
  assert.equal(s.control.ready(), true);
  const running = s.control.run();
  assert.equal(s.requests.length, 1, "FedCM was asked before run() awaited anything");
  assert.equal(s.requests[0].hashed, "hashed-1");
  assert.equal(await s.control.run(), null, "a double tap starts nothing");
  assert.equal(await running, "signed-in");
  assert.deepEqual(s.exchanged, [[JWT, "raw-1"]]);
  assert.deepEqual(s.phases, ["opening", "signing"]);
  assert.deepEqual(s.logs, []);
  await tick();
  assert.equal(s.control.ready(), false, "navigation has begun: nothing else starts");
  assert.equal(s.requests.length, 1);
});

test("closed once: offer the sheet again with a new nonce; closed again: the next tap opens Google's page; neither is logged", async () => {
  const s = sheet({ answers: [closed, closed] });
  await s.control.prepare();
  assert.equal(await s.control.run(), "again");
  await tick();
  assert.equal(s.control.ready(), true);
  assert.equal(await s.control.run(), "page");
  await tick();
  assert.equal(s.control.ready(), false, "the next tap runs Option B");
  assert.equal(await s.control.run(), null);
  assert.deepEqual(s.requests.map((r) => r.hashed), ["hashed-1", "hashed-2"], "one nonce, one attempt");
  assert.deepEqual(s.phases, ["opening", "idle", "opening", "idle"]);
  assert.deepEqual(s.logs, []);
  assert.deepEqual(s.exchanged, []);
});

test("a sheet left open past the ceiling counts as closed, not as an error", async () => {
  const s = sheet({ ceilingMs: 5 });
  await s.control.prepare();
  assert.equal(await s.control.run(), "again");
  assert.equal(s.requests[0].signal.aborted, true);
  assert.deepEqual(s.logs, []);
});

test("a failure after the sheet, or a refused sheet, is logged by name and sends the next tap to Google's page", async () => {
  const cases: [string, Partial<Parameters<typeof sheet>[0]>, string][] = [
    ["no token", { answers: [async () => ({ token: "" })] }, "Google sign-in sheet failed: token:EmptyToken"],
    ["no credential", { answers: [async () => null] }, "Google sign-in sheet failed: token:EmptyToken"],
    ["Supabase refused the token", { answers: [async () => ({ token: JWT })], exchange: async () => { throw Object.assign(new Error("secret detail"), { name: "Supabase_bad_jwt" }); } }, "Google sign-in sheet failed: exchange:Supabase_bad_jwt"],
    ["Chrome refused the sheet", { answers: [() => Promise.reject(new DOMException("blocked", "NotAllowedError"))] }, "Google sign-in sheet failed: sheet:NotAllowedError"],
    ["Google changed something", { answers: [() => Promise.reject(new DOMException("idp", "IdentityCredentialError"))] }, "Google sign-in sheet failed: sheet:IdentityCredentialError"],
    ["a thrown non-error", { answers: [() => Promise.reject("weird")] }, "Google sign-in sheet failed: sheet:Error"],
  ];
  for (const [name, setup, reason] of cases) {
    const s = sheet(setup);
    await s.control.prepare();
    assert.equal(await s.control.run(), "page", name);
    await tick();
    assert.deepEqual(s.logs, [reason], name);
    assert.ok(!s.logs.join(" ").includes(JWT) && !s.logs.join(" ").includes("secret detail"), "never the token or a message");
    assert.equal(s.control.ready(), false, `${name}: the next tap opens Google's page`);
    assert.equal(s.phases.at(-1), "idle", name);
  }
});

test("a sheet refused before anyone could see it sends this same tap to Google's page, logged by name", async () => {
  for (const [name, answer] of [
    ["the Claude pane's instant NetworkError", closed],
    ["an instant NotAllowedError", () => Promise.reject(new DOMException("blocked", "NotAllowedError"))],
  ] as [string, () => Promise<unknown>][]) {
    const s = sheet({ answers: [answer], answerMs: 5 });
    await s.control.prepare();
    assert.equal(await s.control.run(), "page-now", name);
    await tick();
    assert.equal(s.control.ready(), false, `${name}: never offered again on this page`);
    assert.equal(await s.control.run(), null);
    assert.equal(s.requests.length, 1, name);
    assert.match(s.logs[0] ?? "", /^Google sign-in sheet failed: sheet:(NetworkError|NotAllowedError)$/, name);
    assert.deepEqual(s.phases, ["opening", "idle"], name);
  }
  const slow = sheet({ answers: [closed], answerMs: GOOGLE_SHEET_INSTANT_MS });
  await slow.control.prepare();
  assert.equal(await slow.control.run(), "again", "a close after the instant window is a person closing it");
  assert.deepEqual(slow.logs, []);
});

test("leaving Sign in closes an open sheet and its outcome says nothing", async () => {
  const s = sheet();
  await s.control.prepare();
  const running = s.control.run();
  s.control.dispose();
  assert.equal(s.requests[0].signal.aborted, true);
  assert.equal(await running, null);
  assert.deepEqual(s.phases, ["opening"], "no idle, no message after the screen is gone");
  assert.deepEqual(s.logs, []);
  assert.equal(await s.control.prepare(), false);
  assert.equal(s.control.ready(), false);
});

test("an account chosen just as Sign in goes away is not exchanged", async () => {
  let answer!: (value: unknown) => void;
  const s = sheet({ answers: [() => new Promise((resolve) => { answer = resolve; })] });
  await s.control.prepare();
  const running = s.control.run();
  s.control.dispose();
  answer({ token: JWT });
  assert.equal(await running, null);
  assert.deepEqual(s.exchanged, []);
});

test("a sheet that never came up gives way to Google's page: the button is free at once, nothing is said or logged, and it is not asked again", async () => {
  const s = sheet();
  s.control.skip();
  assert.deepEqual(s.phases, [], "nothing asked yet: nothing to skip");
  await s.control.prepare();
  const running = s.control.run();
  s.control.skip();
  assert.deepEqual(s.phases, ["opening", "idle"], "free inside the same tap, before Google's page opens");
  assert.equal(s.requests[0].signal.aborted, true, "the request is let go");
  assert.equal(await running, null);
  assert.deepEqual(s.phases, ["opening", "idle"]);
  assert.deepEqual(s.logs, []);
  assert.equal(s.control.ready(), false, "the next tap opens Google's page");
});

test("an account chosen just as the person took Google's page is not exchanged, and once Chrome answered there is nothing to skip", async () => {
  let answer!: (value: unknown) => void;
  const late = sheet({ answers: [() => new Promise((resolve) => { answer = resolve; })] });
  await late.control.prepare();
  const running = late.control.run();
  late.control.skip();
  answer({ token: JWT });
  assert.equal(await running, null);
  assert.deepEqual(late.exchanged, []);

  let finish!: () => void;
  const signing = sheet({ answers: [async () => ({ token: JWT })], exchange: () => new Promise<void>((resolve) => { finish = resolve; }) });
  await signing.control.prepare();
  const done = signing.control.run();
  await tick();
  signing.control.skip();
  assert.deepEqual(signing.phases, ["opening", "signing"], "the exchange goes on, the button stays locked");
  finish();
  assert.equal(await done, "signed-in");
});
