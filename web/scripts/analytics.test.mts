import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { appRequire } from "./app-require.ts";
import { analyticsConfig, campaignQuery, CAMPAIGN_KEYS, createAnalytics, donationParams, safeParams, sanitizePath, type AnalyticsWindow } from "../lib/analytics.ts";

const ON = { gaId: "G-TEST12345", pixelId: "1234567890", consentMode: "granted" as const };

function fakeWindow(path = "/", search = "", referrer = "") {
  const storage = new Map<string, string>();
  const win: AnalyticsWindow & { location: { origin: string; pathname: string; search: string; hash: string } } = {
    location: { origin: "https://salapi.app", pathname: path, search, hash: "" },
    document: { referrer },
    sessionStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: k => void storage.delete(k) },
  };
  return win;
}
/** gtag pushes Arguments objects; as arrays for assertions. */
const gaCalls = (win: AnalyticsWindow) => (win.dataLayer ?? []).map(entry => Array.from(entry as ArrayLike<unknown>));
const metaCalls = (win: AnalyticsWindow) => (win.fbq?.queue ?? []) as unknown[][];
/**
 * The page_view hits gtag.js sends for this queue, as observed against the live property (headless Chromium, /g/collect
 * captured): "config" sends one automatic page_view with the page fields "set" before "js" (`send_page_view: false`
 * does not stop it, a "set" after "js" does not reach it, with no "set" it carries the raw address bar), then one per
 * "event", "page_view".
 */
function pageViews(win: AnalyticsWindow): Record<string, unknown>[] {
  const views: Record<string, unknown>[] = [];
  let fields: Record<string, unknown> = {};
  let atJs: Record<string, unknown> | null = null;
  for (const call of gaCalls(win)) {
    if (call[0] === "set" && typeof call[1] === "object") fields = { ...fields, ...(call[1] as object) };
    if (call[0] === "js") atJs = { ...fields };
    if (call[0] === "config") views.push({ page_location: "RAW ADDRESS BAR", ...atJs });
    if (call[0] === "event" && call[1] === "page_view") views.push(call[2] as Record<string, unknown>);
  }
  return views;
}

test("disabled when no id is set, or in the local preview: no globals, no queue, no calls", () => {
  assert.equal(analyticsConfig({}), null);
  assert.equal(analyticsConfig({ ga: " ", pixel: "" }), null);
  assert.equal(analyticsConfig({ ga: "not-an-id", pixel: "abc" }), null);
  assert.equal(analyticsConfig({ ga: "G-TEST12345", localPreview: true }), null);
  const win = fakeWindow("/causes");
  const off = createAnalytics(null, () => win);
  assert.equal(off.enabled, false);
  assert.equal(off.pageView("/causes"), false);
  off.track("donate", { value: 5, currency: "USD" });
  off.trackOnce("x", "send");
  off.expect("x", "donate");
  assert.equal(win.dataLayer, undefined);
  assert.equal(win.gtag, undefined);
  assert.equal(win.fbq, undefined);
});

test("config: ids validated, consent defaults to granted and fails closed on other values", () => {
  assert.deepEqual(analyticsConfig({ ga: "G-ABC1234" }), { gaId: "G-ABC1234", pixelId: "", consentMode: "granted" });
  assert.deepEqual(analyticsConfig({ pixel: "123456789" }), { gaId: "", pixelId: "123456789", consentMode: "granted" });
  assert.equal(analyticsConfig({ ga: "G-ABC1234", consent: "denied-until-consent" })?.consentMode, "denied-until-consent");
  assert.equal(analyticsConfig({ ga: "G-ABC1234", consent: "yes please" })?.consentMode, "denied-until-consent");
});

test("page paths drop query strings and hashes, and redact personal segments", () => {
  const cases: [string, string | null][] = [
    ["/", "/"],
    ["/causes?category=health", "/causes"],
    ["/create?draft=abc123&step=2", "/create"],
    ["/send?to=alice", "/send"],
    ["/signin?next=%2Fsend%3Fto%3Dalice", "/signin"],
    ["/cause/v3-12", "/cause/v3-12"],
    ["/cause/v3-12/donate/review", "/cause/v3-12/donate/review"],
    ["/donate/v3-4/success?tx=" + "a".repeat(64), "/donate/v3-4/success"],
    ["/learn/fees#top", "/learn/fees"],
    ["/tx/" + "b".repeat(64), "/tx/:id"],
    ["/activity/9f1c2d3e-aaaa-bbbb-cccc-1234567890ab", "/activity/:id"],
    ["/organizer/alice", "/organizer/:id"],
    ["/organizer/alice/tip", "/organizer/:id/:id"],
    ["/r/INVITE42", "/r/:id"],
    ["/send/success/123", "/send/success/:id"],
    ["/topup/gcash/amount", "/topup/gcash/:id"],
    ["/topup/success/77", "/topup/success/:id"],
    ["/topup/order/0f8fad5b-d9cb-469f-a165-70867728950e?next=%2Fhome", "/topup/order/:id"],
    ["/withdraw/order/0f8fad5b-d9cb-469f-a165-70867728950e", "/withdraw/order/:id"],
    ["/arisan/room-8812", "/arisan/:id"],
    ["/arisan/new", "/arisan/new"],
    ["/arisan/scheduled/42", "/arisan/scheduled/:id"],
    ["/manage/12/stages", "/manage/:id/:id"],
    ["/create/live/v3-9", "/create/live/:id"],
    ["/vaults/rooms/5", "/vaults/rooms/:id"],
    ["/you/verify/preview/approved", "/you/verify/preview/:id"],
    ["/something/GABCDEFGHIJKLMNOPQRSTUVWXYZ234567", "/something/:id"],
    ["/something/me@example.com", "/something/:id"],
    ["/admin", null],
    ["/auth/google/callback#id_token=x", null],
    ["/auth/callback?code=abc", null],
    ["/donate/ready", null],
  ];
  for (const [input, expected] of cases) assert.equal(sanitizePath(input), expected, input);
});

test("event parameters: only the allowlist passes", () => {
  const dirty = { value: 12.345, currency: "USD", asset: "USDC", method: "username",
    email: "a@b.c", username: "alice", wallet: "GABC", user_id: "u1", tx: "f".repeat(64), causeId: "v3-1" } as never;
  assert.deepEqual(safeParams(dirty), { value: 12.35, currency: "USD", asset: "USDC", method: "username" });
  assert.deepEqual(safeParams({ currency: "USD" }), {});
  assert.deepEqual(safeParams({ value: Number.NaN, method: "Bad Method!" }), {});
  assert.deepEqual(donationParams({ amountUsd: "10.50", asset: "USDC", transactionHash: "x" } as never), { value: 10.5, currency: "USD", asset: "USDC" });
  assert.deepEqual(donationParams({ amountUsd: "10.50" }), { asset: "XLM" });
});

test("one page view per client navigation, sanitized, with GA privacy settings", () => {
  const win = fakeWindow("/causes");
  const a = createAnalytics(ON, () => win);
  assert.equal(a.pageView("/causes"), true);
  assert.equal(a.pageView("/causes"), true); // a re-render or StrictMode re-run of the same navigation
  win.location.pathname = "/cause/v3-1"; a.pageView("/cause/v3-1");
  win.location.pathname = "/send"; win.location.search = "?to=alice"; a.pageView("/send");
  win.location.pathname = "/causes"; win.location.search = ""; a.pageView("/causes");
  const views = pageViews(win).map(view => view.page_location);
  assert.deepEqual(views, ["https://salapi.app/causes", "https://salapi.app/cause/v3-1", "https://salapi.app/send", "https://salapi.app/causes"]);
  // The first page view is the Google tag's own: the sanitized page is set before "js", and no event duplicates it.
  assert.deepEqual(gaCalls(win).slice(0, 4).map(call => call[0]), ["consent", "set", "js", "config"]);
  assert.deepEqual(gaCalls(win)[1], ["set", { page_location: "https://salapi.app/causes", page_referrer: "", page_title: "/causes" }]);
  assert.equal(gaCalls(win).filter(call => call[0] === "config").length, 1);
  const config = gaCalls(win).find(call => call[0] === "config")!;
  assert.deepEqual(config, ["config", "G-TEST12345", { allow_google_signals: false, allow_ad_personalization_signals: false }]);
  const consent = gaCalls(win).find(call => call[0] === "consent")!;
  assert.equal((consent[2] as Record<string, string>).ad_personalization, "denied");
  // Meta: no advanced matching (init takes the id only), autoConfig and its own history PageView off.
  assert.deepEqual(metaCalls(win).slice(0, 2), [["set", "autoConfig", false, "1234567890"], ["init", "1234567890"]]);
  assert.equal(win.fbq?.disablePushState, true);
  assert.equal(win.fbq?.allowDuplicatePageViews, true);
  // Meta reads the address bar itself: no PageView while it held ?to=alice.
  assert.equal(metaCalls(win).filter(call => call[1] === "PageView").length, 3);
  for (const call of [...gaCalls(win), ...metaCalls(win)]) assert.doesNotMatch(JSON.stringify(call), /alice|\?to=/);
});

test("first load at a personal address: the automatic page view and earlier conversions carry only the sanitized page", () => {
  const win = fakeWindow("/activity/" + "f".repeat(64), "?code=abc", "https://salapi.app/r/INVITE123");
  const a = createAnalytics(ON, () => win);
  a.expect("f".repeat(64), "send");
  a.trackExpected("f".repeat(64), "send"); // a page effect that runs before the layout's first pageView
  assert.equal(win.dataLayer, undefined);
  a.pageView(win.location.pathname);
  assert.deepEqual(pageViews(win), [{ page_location: "https://salapi.app/activity/:id", page_referrer: "https://salapi.app/r/:id", page_title: "/activity/:id" }]);
  // The held conversion follows the start, so it carries the sanitized page too.
  const calls = gaCalls(win);
  assert.ok(calls.findIndex(call => call[1] === "send_money") > calls.findIndex(call => call[0] === "config"));
  for (const call of calls) assert.doesNotMatch(JSON.stringify(call), /f{64}|code=|INVITE/);
});

test("auth callbacks and admin: no page view and nothing loads before a tracked page", () => {
  const win = fakeWindow("/auth/google/callback");
  const a = createAnalytics(ON, () => win);
  assert.equal(a.pageView("/auth/google/callback"), false);
  assert.equal(win.dataLayer, undefined);
  assert.equal(a.pageView("/admin"), false);
  win.location.pathname = "/";
  assert.equal(a.pageView("/"), true);
  win.location.pathname = "/auth/callback"; a.pageView("/auth/callback");
  win.location.pathname = "/"; a.pageView("/"); // back from an excluded page counts again
  assert.equal(pageViews(win).length, 2);
});

test("conversions: GA and Meta names, once per key, held for Meta at a personal address", () => {
  const win = fakeWindow("/donate/v3-1/review");
  const a = createAnalytics(ON, () => win);
  a.pageView("/donate/v3-1/review");
  const hash = "c".repeat(64);
  a.trackOnce(hash, "donate", donationParams({ amountUsd: "5.00", asset: "USDC" }));
  a.trackOnce(hash, "donate", donationParams({ amountUsd: "5.00", asset: "USDC" }));
  a.expect(hash, "donate");
  a.trackExpected(hash, "donate", { value: 5, currency: "USD" }); // the Success check of the same donation
  assert.deepEqual(gaCalls(win).filter(call => call[1] === "donate"), [["event", "donate", { value: 5, currency: "USD", asset: "USDC" }]]);
  assert.deepEqual(metaCalls(win).filter(call => call[1] === "Donate"), [["track", "Donate", { value: 5, currency: "USD" }]]);
  // An old receipt opened later, never expected in this tab, is not a conversion.
  a.trackExpected("d".repeat(64), "donate", { value: 1, currency: "USD" });
  assert.equal(gaCalls(win).filter(call => call[1] === "donate").length, 1);
  // A send at /send?to=alice: GA now, Meta after the next clean page view.
  win.location.pathname = "/send"; win.location.search = "?to=alice"; a.pageView("/send");
  a.track("send");
  a.track("sign_up", { method: "username" });
  a.trackOnce("v3-9:9", "create_cause");
  assert.deepEqual(gaCalls(win).filter(call => call[0] === "event" && call[1] !== "page_view").map(call => call[1]),
    ["donate", "send_money", "sign_up", "create_cause"]);
  assert.equal(metaCalls(win).some(call => call[1] === "SendMoney"), false);
  win.location.pathname = "/"; win.location.search = ""; a.pageView("/");
  assert.deepEqual(metaCalls(win).slice(-4), [["track", "PageView"], ["trackCustom", "SendMoney", {}],
    ["track", "CompleteRegistration", {}], ["track", "SubmitApplication", {}]]);
  for (const call of [...gaCalls(win), ...metaCalls(win)]) assert.doesNotMatch(JSON.stringify(call), /c{64}|alice|v3-9/);
});

test("campaign parameters: only UTM tags and ad click ids with id-like values are kept", () => {
  assert.deepEqual(campaignQuery(""), { query: "", only: true });
  assert.deepEqual(campaignQuery("?utm_source=x&utm_medium=paid_social&twclid=26line9abc"),
    { query: "?utm_source=x&utm_medium=paid_social&twclid=26line9abc", only: true });
  assert.deepEqual(campaignQuery("?gclid=Cj0KCQiA_x-y.z&fbclid=IwAR2abc"), { query: "?gclid=Cj0KCQiA_x-y.z&fbclid=IwAR2abc", only: true });
  // Anything else is dropped, and the query no longer counts as campaign-only.
  assert.deepEqual(campaignQuery("?to=alice&utm_source=x"), { query: "?utm_source=x", only: false });
  assert.deepEqual(campaignQuery("?view=app&utm_campaign=year+end"), { query: "?utm_campaign=year+end", only: false });
  // A value that could carry an address or a path is not id-like.
  assert.deepEqual(campaignQuery("?utm_content=me%40example.com"), { query: "", only: false });
  assert.deepEqual(campaignQuery("?utm_term=%2Factivity%2Fabc"), { query: "", only: false });
});

test("ad clicks: GA keeps the campaign parameters, Meta sends at a campaign-only address", () => {
  const win = fakeWindow("/causes", "?utm_source=x&utm_campaign=usdc_launch&fbclid=IwAR2abc&to=alice");
  const a = createAnalytics(ON, () => win);
  a.pageView("/causes");
  assert.equal(pageViews(win)[0].page_location, "https://salapi.app/causes?utm_source=x&utm_campaign=usdc_launch&fbclid=IwAR2abc");
  assert.equal(metaCalls(win).some(call => call[1] === "PageView"), false); // ?to=alice is in the address bar
  const clean = fakeWindow("/cause/v3-5", "?utm_source=meta&fbclid=IwAR2abc", "https://salapi.app/");
  const b = createAnalytics(ON, () => clean);
  b.pageView("/cause/v3-5");
  assert.equal(metaCalls(clean).filter(call => call[1] === "PageView").length, 1);
  // A ?view=app referrer would hold Meta: so the landing frames the app with referrerpolicy="origin" (checked below).
  const framed = fakeWindow("/app", "?utm_source=x", "https://salapi.app/?view=app&utm_source=x");
  const c = createAnalytics(ON, () => framed);
  c.pageView("/app");
  assert.equal(metaCalls(framed).some(call => call[1] === "PageView"), false);
  for (const call of [...gaCalls(win), ...metaCalls(win)]) assert.doesNotMatch(JSON.stringify(call), /alice/);
});

test("X Pixel: id and event ids validated, Site Visit at start, conversions with value only", () => {
  assert.equal(analyticsConfig({ x: "O8Z2K" }), null);
  assert.equal(analyticsConfig({ x: "o8 z2k" }), null);
  assert.deepEqual(analyticsConfig({ x: "o8z2k", xEvents: "sign_up=tw-o8z2k-abcd1, donate = tw-o8z2k-abcd2,send=tw-other-abcd3,oops=tw-o8z2k-abcd4" }),
    { gaId: "", pixelId: "", consentMode: "granted", xPixelId: "o8z2k", xEvents: { sign_up: "tw-o8z2k-abcd1", donate: "tw-o8z2k-abcd2" } });
  const config = analyticsConfig({ x: "o8z2k", xEvents: "sign_up=tw-o8z2k-abcd1,donate=tw-o8z2k-abcd2" })!;
  const win = fakeWindow("/causes");
  const a = createAnalytics(config, () => win);
  a.track("donate", { value: 5, currency: "USD", asset: "USDC", method: "username" }); // before the first page view
  a.pageView("/causes");
  a.track("sign_up", { method: "username" });
  a.track("send"); // no X event id: not sent
  const xCalls = (win.twq?.queue ?? []) as unknown[][];
  assert.deepEqual(xCalls, [["config", "o8z2k"], ["event", "tw-o8z2k-abcd2", { value: 5, currency: "USD" }], ["event", "tw-o8z2k-abcd1", {}]]);
  assert.equal(win.dataLayer, undefined);
  assert.equal(win.fbq, undefined);
  // Nothing before consent in denied-until-consent mode.
  const waiting = fakeWindow("/causes");
  createAnalytics({ ...config, consentMode: "denied-until-consent" }, () => waiting).pageView("/causes");
  assert.equal(waiting.twq, undefined);
});

test("the landing passes on the same campaign parameters as the app keeps", () => {
  const landing = readFileSync(new URL("../public/landing/landing.js", import.meta.url), "utf8");
  const list = landing.match(/const campaignKeys = \[([^\]]+)\]/)?.[1].match(/"[a-z_]+"/g)?.map(key => key.slice(1, -1));
  assert.deepEqual(list, CAMPAIGN_KEYS);
  assert.match(readFileSync(new URL("../public/landing/index.html", import.meta.url), "utf8"), /class="live-app"[^>]*referrerpolicy="origin"/);
});

test("denied-until-consent: nothing until consent is granted", () => {
  const win = fakeWindow("/causes");
  const a = createAnalytics({ ...ON, consentMode: "denied-until-consent" }, () => win);
  let heard = 0;
  a.onConsent(() => heard++);
  assert.equal(a.pageView("/causes"), false);
  a.track("send");
  assert.equal(win.dataLayer, undefined);
  assert.equal(win.fbq, undefined);
  a.grantConsent();
  assert.equal(heard, 1);
  assert.equal(a.pageView("/causes"), true);
  assert.equal(pageViews(win).length, 1);
});

// The proxy, run as in account-photo-csp.test: the analytics hosts are added only when their id is set.
async function csp(env: Record<string, string>) {
  const { proxy } = appRequire({ globals: { process: { env: { NODE_ENV: "production", ...env } } }, stubs: {
    "next/server": { NextResponse: { next: (options?: object) => ({ headers: new Headers(), ...options }) } },
    "@/lib/supabase/env": { SUPABASE_URL: "", SUPABASE_ANON: "", supabaseConfigured: () => false },
    "@/lib/local-preview": { isLocalPreview: true },
    "@/lib/passkey-wallet": { passkeyWalletHostRoute: () => "pass", passkeyWalletOrigins: () => ({ wallet: "https://wallet.salapi.app", app: "https://salapi.app" }) },
    "@/lib/auth/google-identity": { googleWebClientId: () => "" },
  } })<{ proxy(request: unknown): Promise<{ headers: Headers }> }>("@/proxy");
  const response = await proxy({ nextUrl: { pathname: "/causes" }, headers: new Headers(), cookies: { get: () => undefined } });
  const policy = response.headers.get("Content-Security-Policy")!;
  return (name: string) => policy.split("; ").find(source => source.startsWith(name + " "))!;
}

test("CSP: analytics hosts only when their ids are set", async () => {
  const none = await csp({});
  assert.doesNotMatch([none("script-src"), none("connect-src"), none("img-src")].join(" "), /googletagmanager|google-analytics|analytics\.google|facebook/);
  const both = await csp({ NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-TEST12345", NEXT_PUBLIC_META_PIXEL_ID: "1234567890" });
  assert.match(both("script-src"), /'strict-dynamic' https:\/\/www\.googletagmanager\.com https:\/\/connect\.facebook\.net$/);
  assert.match(both("connect-src"), / https:\/\/\*\.google-analytics\.com https:\/\/\*\.analytics\.google\.com https:\/\/www\.googletagmanager\.com https:\/\/www\.google\.com https:\/\/www\.facebook\.com$/);
  assert.match(both("img-src"), / https:\/\/www\.google-analytics\.com https:\/\/www\.googletagmanager\.com https:\/\/www\.facebook\.com https:\/\/connect\.facebook\.net$/);
  assert.doesNotMatch(both("script-src"), /unsafe-inline|unsafe-eval|\*/);
  const gaOnly = await csp({ NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-TEST12345" });
  assert.doesNotMatch([gaOnly("script-src"), gaOnly("connect-src"), gaOnly("img-src")].join(" "), /facebook/);
  const bad = await csp({ NEXT_PUBLIC_GA_MEASUREMENT_ID: "x", NEXT_PUBLIC_META_PIXEL_ID: "y", NEXT_PUBLIC_X_PIXEL_ID: "NOT AN ID" });
  assert.doesNotMatch(bad("script-src"), /googletagmanager|google-analytics|analytics\.google|facebook|twitter/);
  assert.doesNotMatch([both("script-src"), both("connect-src"), both("img-src")].join(" "), /twitter|\/\/t\.co(\s|$)/);
  const x = await csp({ NEXT_PUBLIC_X_PIXEL_ID: "o8z2k" });
  assert.match(x("script-src"), /'strict-dynamic' https:\/\/static\.ads-twitter\.com$/);
  assert.match(x("connect-src"), / https:\/\/t\.co https:\/\/analytics\.twitter\.com https:\/\/ads-twitter\.com https:\/\/ads-api\.twitter\.com$/);
  assert.match(x("img-src"), / https:\/\/t\.co https:\/\/analytics\.twitter\.com https:\/\/ads-twitter\.com https:\/\/ads-api\.twitter\.com$/);
  assert.doesNotMatch(x("script-src"), /googletagmanager|facebook|unsafe-inline/);
});

test("conversions fire at the confirmed outcome only (source check of the call sites)", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const donate = read("../components/screens/CauseV2DonationScreen.tsx");
  assert.match(donate, /if \(result\.ok\) \{\s+trackOnce\(result\.hash, "donate", donationParams\(result\)\); toSuccess/);
  // The status read counts an expected donation once it confirms; Confirm own receipt shown at once counts nothing new.
  assert.match(donate, /const showConfirmed = useCallback\(\(confirmed: DonationReceipt\) => \{\n\s+setReceipt\(confirmed\); setReceiptState\("confirmed"\);/);
  assert.match(donate, /showConfirmed\(confirmed\);\n\s+\/\/[^\n]*\n\s+trackExpected\(tx, "donate", donationParams\(confirmed\)\)/);
  assert.equal(donate.match(/trackExpected\(/g)?.length, 1, "only the status read counts an expected donation");
  assert.match(read("../components/screens/SendScreen.tsx"), /if \(r\.ok\) \{\n\s+\/\/[^\n]*\n\s+track\("send"\);/);
  assert.match(read("../components/screens/PrototypeCreateCauseScreen.tsx"), /function launched\([^)]*\) \{\n\s+\/\/[^\n]*\n\s+trackOnce\(`\$\{routeId \?\? ""\}:\$\{campaignId\}`, "create_cause"\)/);
  const signUp = read("../components/UsernameOnboarding.tsx").match(/track\("sign_up"/g) ?? [];
  assert.equal(signUp.length, 2);
  assert.match(read("../components/UsernameOnboarding.tsx"), /if \(result\.ok && result\.ownerId === expected && normalizedUsername\(result\.handle\)\) \{ track\("sign_up"/);
  // Mounted only when an id is set; scripts load lazily, never before interaction.
  const layout = read("../app/layout.tsx");
  assert.match(layout, /\{ANALYTICS && <ThirdPartyAnalytics \/>\}/);
  const loader = read("../components/ThirdPartyAnalytics.tsx");
  assert.match(loader, /script\.async = true/);
  assert.doesNotMatch(loader, /from "next\/script"|dangerouslySetInnerHTML|innerHTML/);
});

test("the tags wait for the first screen, at most 8 s; an ad click does not, and Meta's waits for a clean address", () => {
  const code = ts.transpileModule(readFileSync(new URL("../components/ThirdPartyAnalytics.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  /** A tab: `open(path)` renders the component there, the way a client navigation does. */
  function tab(search = "", { framed = false } = {}) {
    const win = { ...fakeWindow("/", search), timers: [] as [() => void, number][], load: null as null | (() => void) };
    const added: string[] = [];
    const frames: (() => void)[] = [], tasks: (() => void)[] = [], document = { hidden: false };
    let settled = () => {};
    const exports = {} as { default: () => null };
    const analytics = createAnalytics({ ...ON, xPixelId: "o8z2k" }, () => win);
    runInNewContext(code, { exports, Boolean,
      window: Object.assign(win, { parent: framed ? {} : win, clearTimeout: () => {},
        setTimeout: (run: () => void, ms: number) => ms ? win.timers.push([run, ms]) : tasks.push(run),
        requestAnimationFrame: (run: () => void) => frames.push(run),
        addEventListener: (_name: string, run: () => void) => { win.load = run; } }),
      document: Object.assign(document, { readyState: "loading", querySelector: (query: string) => added.find(src => query.includes(src)) ?? null, createElement: () => ({}),
        body: { appendChild: (script: { src: string }) => added.push(script.src) } }),
      require: (name: string) => ({ react: { useEffect: (run: () => void) => run(), useState: (value: unknown) => [value, () => {}] },
        "next/navigation": { usePathname: () => win.location.pathname },
        "@/lib/analytics": { analytics, campaignQuery, GA_SCRIPT_SRC: (id: string) => `ga:${id}`, META_SCRIPT_SRC: "meta", X_SCRIPT_SRC: "x" },
        "@/lib/ui/screen-settled": { whenScreenSettled: (run: () => void) => { settled = run; } } })[name] });
    const go = (path: string) => { win.location.pathname = path; exports.default(); };
    /** The screen's first paint: its frame, then the task after it. */
    const frame = () => frames.splice(0).forEach(run => run()), task = () => tasks.splice(0).forEach(run => run()), counted = () => pageViews(win).map(view => view.page_location);
    return { win, document, added, go, frame, task, counted, open: (path: string) => { go(path); frame(); task(); }, settle: () => settled() };
  }
  const guest = tab();
  guest.open("/causes");
  assert.deepEqual(guest.added, [], "nothing while the first screen loads");
  assert.deepEqual(guest.win.timers.map(([, ms]) => ms), [8_000]);
  assert.equal(guest.win.load, null);
  guest.settle();
  assert.deepEqual(guest.added, ["ga:G-TEST12345", "meta", "x"]);
  guest.win.timers[0][0](); guest.open("/app");
  assert.equal(guest.added.length, 3, "each once");
  // A screen that never settles: the timer adds them.
  const busy = tab();
  busy.open("/causes"); busy.win.timers[0][0]();
  assert.equal(busy.added.length, 3);
  // The wait ends on a receipt: its address is never there for Meta to read. The next clean page adds it.
  const receipt = tab();
  receipt.open("/causes"); receipt.open("/tx/abcdef0123456789"); receipt.settle();
  assert.deepEqual(receipt.added, ["ga:G-TEST12345", "x"]);
  receipt.open("/app");
  assert.deepEqual(receipt.added, ["ga:G-TEST12345", "x", "meta"]);
  // An ad click: at the load event as before, whatever else the address holds, so its click id is read.
  const ad = tab("?ref=a&fbclid=AbC123");
  ad.go("/causes");
  assert.equal(ad.counted().length, 1, "counted before anything is painted");
  assert.deepEqual([ad.added.length, ad.win.timers.length], [0, 0]);
  ad.win.load!();
  assert.deepEqual(ad.added, ["ga:G-TEST12345", "meta", "x"]);
  // A later screen is painted first: not counted as it is drawn, nor in the frame, but in the task after it.
  const at = (path: string) => "https://salapi.app" + path, later = tab();
  later.go("/causes"); later.go("/app");
  assert.deepEqual(later.counted(), [at("/causes")]);
  later.frame();
  assert.deepEqual(later.counted(), [at("/causes")]);
  later.task();
  assert.deepEqual(later.counted(), [at("/causes"), at("/app")]);
  // One left before its paint, or between the frame and the task, is not counted; one come back to by then is, once.
  later.go("/send"); later.go("/you"); later.frame(); later.go("/learn"); later.go("/send"); later.go("/learn"); later.frame(); later.task();
  assert.deepEqual(later.counted().slice(2), [at("/learn")]);
  // Nothing is painted in a hidden tab, and the web version's popup goes away with its frame: both are counted at once.
  later.document.hidden = true; later.go("/causes");
  assert.deepEqual(later.counted().slice(3), [at("/causes")]);
  const popup = tab("", { framed: true });
  popup.go("/donate/v5-1"); popup.go("/cause/v5-1");
  assert.deepEqual(popup.counted(), [at("/donate/v5-1"), at("/cause/v5-1")]);
});
