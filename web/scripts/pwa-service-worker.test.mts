import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { shellCopy } from "../lib/i18n/app-shell.ts";
import { COLD_START_BOOT_SCRIPT } from "../lib/ui/cold-start.ts";

const ORIGIN = "https://salapi.example";
const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
type Navigation = { mode?: string; method?: string; destination?: string; cache?: string; referrer?: string };
type FetchEvent = {
  request: Navigation & { url: string };
  clientId: string;
  resultingClientId: string;
  respondWith(response: Promise<Response>): void;
};
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36";
type LifecycleEvent = { waitUntil(promise: Promise<unknown>): void; data?: unknown };

/** `windows`: the pages of ours that are open, by id. One is on screen unless a test says otherwise. */
function setup(options: { offline?: boolean; status?: number; cacheFailure?: boolean; windows?: Record<string, "visible" | "hidden">; userAgent?: string; answer?: () => Response; windowsSlow?: boolean } = {}) {
  let offline = options.offline ?? false;
  let silent = false;
  const missing = new Set<string>(); // files the server does not hand out
  const timers = new Map<number, { run: () => void; ms: number }>();
  let timerId = 0;
  const windows = new Map(Object.entries(options.windows ?? { open: "visible" }));
  const clock = { now: 1_000_000 };
  const answers: Response[] = [];
  const kept: Promise<unknown>[] = [];
  const stores = new Map<string, Map<string, Response>>();
  const fetches: { url: string; cache?: string }[] = [];
  const asked: unknown[] = [];
  const writes: { cache: string; url: string }[] = [];
  const deleted: string[] = [];
  const letGo: string[] = []; // requests given up on, so the next one for that address is not held behind them
  const lifecycle: string[] = [];
  const handlers = {} as Record<string, (event: FetchEvent & LifecycleEvent) => void>;
  const key = (value: string | { url: string }) => new URL(typeof value === "string" ? value : value.url, ORIGIN).href;
  const storeFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };
  runInNewContext(source, {
    URL, Response, Headers, AbortController,
    Request: class { url: string; cache?: string; constructor(path: string, init?: { cache?: string }) { this.url = key(path); this.cache = init?.cache; } },
    setTimeout(run: () => void, ms: number) { timers.set(++timerId, { run, ms }); return timerId; },
    Date: { now: () => clock.now },
    clearTimeout(id: number) { timers.delete(id); },
    self: {
      location: { origin: ORIGIN },
      addEventListener(name: string, handler: typeof handlers[string]) { handlers[name] = handler; },
      skipWaiting() { lifecycle.push("skipWaiting"); },
      navigator: { userAgent: options.userAgent ?? ANDROID },
      clients: {
        claim() { lifecycle.push("claim"); },
        // As the browser does: the page a navigation is opening is not among them yet.
        async matchAll(query: unknown) {
          assert.equal(JSON.stringify(query), '{"type":"window","includeUncontrolled":true}');
          if (options.windowsSlow) for (let i = 0; i < 5; i++) await new Promise(setImmediate);
          return Array.from(windows, ([id, visibilityState]) => ({ id, visibilityState }));
        },
        async get(id: string) { return windows.has(id) ? { id, visibilityState: windows.get(id) } : undefined; },
      },
    },
    fetch: async (request: { url: string }, init?: { cache?: string; signal?: AbortSignal }) => {
      fetches.push({ url: request.url, cache: init?.cache });
      asked.push(request);
      // A network never answers, or fails, before the browser has named its windows.
      await new Promise(setImmediate);
      if (offline) throw new Error("network unavailable");
      init?.signal?.throwIfAborted(); // a real one says so at once, too
      if (silent) return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => { letGo.push(request.url); reject(init.signal!.reason); }));
      const response = options.answer?.() ?? new Response("fresh public response", { status: options.status ?? 200 });
      answers.push(response);
      return response;
    },
    caches: {
      async open(name: string) {
        if (options.cacheFailure) throw new Error("storage unavailable");
        const store = storeFor(name);
        // As the browser does: nothing is kept unless every file of the call arrived.
        const addAll = async (requests: (string | { url: string; cache?: string })[]) => {
          const files = requests.map(request => ({ path: new URL(key(request)).pathname, checked: typeof request !== "string" && request.cache === "no-cache" }));
          if (offline || files.some(({ path }) => missing.has(path))) throw new TypeError("Failed to fetch");
          // Without "no-cache" the browser may hand out the copy it kept for a day instead of the server's file.
          for (const { path, checked } of files) store.set(key(path), new Response((checked ? "fresh " : "a day old ") + path));
        };
        return {
          addAll, add: (request: string | { url: string }) => addAll([request]),
          async match(request: string | { url: string }) { return store.get(key(request))?.clone(); },
          async put(request: string | { url: string }, response: Response) {
            writes.push({ cache: name, url: key(request) });
            store.set(key(request), response);
          },
        };
      },
      async keys() { return Array.from(stores.keys()); },
      async delete(name: string) { deleted.push(name); return stores.delete(name); },
      async match(request: string | { url: string }) {
        for (const store of stores.values()) {
          const hit = store.get(key(request));
          if (hit) return hit.clone();
        }
        return undefined;
      },
    },
  });
  let opened = 0;
  /** A navigation as an Android phone sends it from the app's icon or a typed address, unless `navigation` says otherwise. */
  async function fetchEvent(path: string, { clientId = "", resultingClientId = `page-${++opened}`, ...navigation }: Navigation & { clientId?: string; resultingClientId?: string } = {}) {
    let response: Promise<Response> | undefined;
    const url = new URL(path, ORIGIN).href;
    handlers.fetch({
      request: { url, method: "GET", mode: "cors", destination: navigation.mode === "navigate" ? "document" : "", cache: "default", referrer: "", ...navigation },
      clientId, resultingClientId,
      respondWith(value) { response = value; },
      waitUntil(value) {
        if (url !== ORIGIN + "/app") throw new Error("Unexpected fetch lifecycle extension");
        kept.push(value);
      },
    });
    return response ? await response : null;
  }
  async function runLifecycle(name: "install" | "activate" | "message", data?: unknown) {
    let pending: Promise<unknown> | undefined;
    handlers[name]({ data, waitUntil(value) { pending = value; } } as FetchEvent & LifecycleEvent);
    await pending;
  }
  return {
    stores, missing, fetches, asked, answers, writes, deleted, letGo, lifecycle, timers, windows, clock, kept, fetchEvent, runLifecycle,
    setSilent(value: boolean) { silent = value; },
    setOffline(value: boolean) { offline = value; },
    seed(name: string, path: string, body: string) { storeFor(name).set(key(path), new Response(body)); },
  };
}

const ASSETS = ["/icon.svg", "/icon-maskable.svg", "/manifest.webmanifest", "/illustrations/empty-offline.webp", "/illustrations/empty-offline-dark.webp"];
const [LIGHT, DARK] = ASSETS.slice(3);
const saved = (sw: ReturnType<typeof setup>, name = "salapi-v9") => Array.from(sw.stores.get(name)?.keys() ?? [], url => new URL(url).pathname).sort();
const all = [...ASSETS].sort();

test("v9 precaches only the three public install assets and the offline drawing (Light and Dark), and takes over the worker", async () => {
  const sw = setup();
  await sw.runLifecycle("install");
  assert.deepEqual([Array.from(sw.stores.keys()), saved(sw)], [["salapi-v9"], all]);
  assert.deepEqual(sw.lifecycle, ["skipWaiting"]);
});

test("every precached path, and every picture the offline page asks for, is a file the app serves", async () => {
  for (const path of ASSETS) {
    const file = path === "/manifest.webmanifest" ? "../app/manifest.ts" : `../public${path}`;
    assert.ok(existsSync(new URL(file, import.meta.url)), path);
  }
  const pictures = Array.from((await offlinePage()).matchAll(/src='([^']+)'/g), match => match[1]);
  assert.deepEqual(pictures.sort(), [DARK, LIGHT].sort());
});

test("one file that fails to arrive does not lose the others, and is fetched later", async () => {
  const sw = setup();
  sw.missing.add(LIGHT);
  await sw.runLifecycle("install");
  assert.deepEqual(saved(sw), all.filter(path => path !== LIGHT));
  await sw.runLifecycle("message", "something else");
  await sw.runLifecycle("message", "save-missing");
  assert.deepEqual(saved(sw), all.filter(path => path !== LIGHT), "still missing, and nothing else is lost");
  sw.missing.clear();
  await sw.runLifecycle("message", "something else");
  assert.equal(saved(sw).includes(LIGHT), false, "only the app's own message asks");
  await sw.runLifecycle("message", "save-missing");
  assert.deepEqual(saved(sw), all);
  sw.setOffline(true);
  assert.equal(await (await sw.fetchEvent(LIGHT))!.text(), "fresh " + LIGHT);
});

test("an update whose files do not arrive still installs, keeps the copies of the version before, and replaces them later", async () => {
  const sw = setup();
  for (const path of ASSETS) sw.seed("salapi-v8", path, "v8 " + path);
  sw.missing.add(DARK);
  await sw.runLifecycle("install");
  await sw.runLifecycle("activate");
  assert.deepEqual([sw.deleted, saved(sw)], [["salapi-v8"], all]);
  sw.setOffline(true);
  const shown = async (path: string) => (await sw.fetchEvent(path))!.text();
  assert.deepEqual([await shown(DARK), await shown(LIGHT)], ["v8 " + DARK, "fresh " + LIGHT]);
  await sw.runLifecycle("message", "save-missing");
  assert.equal(await shown(DARK), "v8 " + DARK, "a second failure keeps the copy too");
  sw.setOffline(false);
  sw.missing.clear();
  await sw.runLifecycle("message", "save-missing");
  assert.equal(await shown(DARK), "fresh " + DARK, "the older copy is not kept for good");
  sw.stores.get("salapi-v9")!.set(ORIGIN + DARK, new Response("saved " + DARK));
  await sw.runLifecycle("message", "save-missing");
  assert.equal(await shown(DARK), "saved " + DARK, "a current file is not downloaded again");
});

test("without any storage the worker still installs", async () => {
  await setup({ cacheFailure: true }).runLifecycle("install");
});

test("activation retires old Salapi cache versions and keeps v9", async () => {
  const sw = setup();
  sw.seed("salapi-v1", "/manifest.webmanifest", "old v1");
  sw.seed("salapi-v2", "/manifest.webmanifest", "old v2");
  sw.seed("salapi-v6", "/manifest.webmanifest", "old v6");
  sw.seed("salapi-v7", "/manifest.webmanifest", "old v7");
  sw.seed("salapi-v8", "/manifest.webmanifest", "old v8");
  sw.seed("salapi-v9", "/icon.svg", "current icon");
  await sw.runLifecycle("activate");
  assert.deepEqual(sw.deleted, ["salapi-v1", "salapi-v2", "salapi-v6", "salapi-v7", "salapi-v8"]);
  assert.deepEqual(Array.from(sw.stores.keys()), ["salapi-v9"]);
  assert.deepEqual(sw.lifecycle, ["claim"]);
});

test("a cached manifest cannot mask fresh install metadata", async () => {
  const sw = setup();
  sw.seed("salapi-v9", "/manifest.webmanifest", "older description");
  const response = await sw.fetchEvent("/manifest.webmanifest");
  assert.ok(response);
  assert.equal(await response.text(), "fresh public response");
  assert.deepEqual(sw.fetches, [{ url: ORIGIN + "/manifest.webmanifest", cache: "no-store" }]);
  assert.deepEqual(sw.writes, [{ cache: "salapi-v9", url: ORIGIN + "/manifest.webmanifest" }]);
  sw.setOffline(true);
  assert.equal(await (await sw.fetchEvent("/manifest.webmanifest"))!.text(), "fresh public response");
});

test("offline manifest fallback uses only the cached public response", async () => {
  const sw = setup({ offline: true });
  sw.seed("salapi-v9", "/manifest.webmanifest", "cached public metadata");
  assert.equal(await (await sw.fetchEvent("/manifest.webmanifest"))!.text(), "cached public metadata");
  assert.deepEqual(sw.writes, []);
});

test("a manifest without a cached fallback honestly rejects when offline", async () => {
  const sw = setup({ offline: true });
  await assert.rejects(sw.fetchEvent("/manifest.webmanifest"), /network unavailable/);
  assert.deepEqual(sw.writes, []);
});

test("server errors do not become successful cached manifests", async () => {
  const sw = setup({ status: 503 });
  sw.seed("salapi-v9", "/manifest.webmanifest", "older description");
  assert.equal((await sw.fetchEvent("/manifest.webmanifest"))!.status, 503);
  assert.deepEqual(sw.writes, []);
});

test("cache storage failure does not hide a fresh manifest", async () => {
  const sw = setup({ cacheFailure: true });
  assert.equal(await (await sw.fetchEvent("/manifest.webmanifest"))!.text(), "fresh public response");
});

test("auth, non-GET, account fetch and RSC requests are not intercepted", async () => {
  const sw = setup();
  for (const path of ["/auth/callback", "/auth/other"]) {
    assert.equal(await sw.fetchEvent(path, { mode: "navigate" }), null);
  }
  assert.equal(await sw.fetchEvent("/send", { method: "POST", mode: "navigate" }), null);
  for (const path of ["/settings", "/activity", "/settings?_rsc=example", "/api/private-account"]) {
    assert.equal(await sw.fetchEvent(path), null);
  }
  assert.deepEqual(sw.fetches, []);
  assert.deepEqual(sw.writes, []);
});

test("account and activity navigations are network-only, never cached", async () => {
  const sw = setup();
  for (const path of ["/settings", "/activity", "/send", "/circles/supported"]) {
    assert.equal(await (await sw.fetchEvent(path, { mode: "navigate" }))!.text(), "fresh public response");
  }
  assert.deepEqual(sw.writes, []);
  assert.equal(sw.stores.size, 0);
});

test("offline navigation is a truthful reconnect shell, not a cached account or receipt", async () => {
  const sw = setup({ offline: true });
  const response = await sw.fetchEvent("/activity", { mode: "navigate" });
  assert.ok(response);
  const body = await response.text();
  assert.match(body, /You're offline/);
  assert.match(body, /Reconnect to use Salapi/);
  assert.doesNotMatch(body, /account|wallet|donation|balance|success|transaction hash/i);
  assert.deepEqual(sw.writes, []);
});

test("/signin opened without a connection gets the offline page; its own answer always comes through, is never cached and has no time limit", async () => {
  const sw = setup({ offline: true });
  const page = await sw.fetchEvent("/signin?next=%2Fsend", { mode: "navigate" });
  assert.ok(page, "without an answer here the browser shows its own error page");
  assert.match(await page.text(), /You're offline/);
  for (const status of [200, 500, 503]) {
    const answered = setup({ status });
    const response = await answered.fetchEvent("/signin?error=auth", { mode: "navigate" });
    assert.deepEqual([response!.status, await response!.text()], [status, "fresh public response"]);
    assert.deepEqual([answered.writes, answered.stores.size, answered.timers.size], [[], 0, 0]);
  }
  assert.deepEqual(sw.writes, []);
});

test("a page request that is never answered ends in the reconnect shell after 15 s; an answered one leaves no timer", async () => {
  const sw = setup();
  assert.equal(await (await sw.fetchEvent("/app", { mode: "navigate" }))!.text(), "fresh public response");
  assert.equal(sw.timers.size, 0);
  sw.setSilent(true);
  const page = sw.fetchEvent("/app", { mode: "navigate" });
  const [timer] = sw.timers.values();
  assert.equal(timer?.ms, 15_000, "without a timer the start screen waits for good");
  await new Promise(setImmediate);
  assert.deepEqual(sw.letGo, []);
  timer.run();
  assert.match(await (await page)!.text(), /You're offline/);
  assert.deepEqual(sw.letGo, [ORIGIN + "/app"], "Try again waits behind a request that is still open");
  assert.deepEqual(sw.writes, []);
});

test("the remaining static icons retain cache-first behavior", async () => {
  const sw = setup();
  sw.seed("salapi-v9", "/icon.svg", "cached public icon");
  assert.equal(await (await sw.fetchEvent("/icon.svg"))!.text(), "cached public icon");
  assert.deepEqual(sw.fetches, []);
  assert.deepEqual(sw.writes, []);
});

test("foreign or query-bearing manifest URLs cannot enter the public manifest cache", async () => {
  const sw = setup();
  assert.equal(await sw.fetchEvent("https://other.example/manifest.webmanifest?extra=1"), null);
  assert.equal(await sw.fetchEvent("/manifest.webmanifest?extra=1"), null);
  assert.deepEqual(sw.fetches, []);
  assert.deepEqual(sw.writes, []);
});

// The offline page follows the look chosen in You › Appearance (lib/ui/theme.ts): its one inline script reads the
// choice as THEME_BOOT_SCRIPT does and turns the page, the browser bar and the drawing Dark before the first paint.
async function offlinePage() {
  const response = await setup({ offline: true }).fetchEvent("/", { mode: "navigate" });
  assert.ok(response);
  return response.text();
}
function runOfflineScript(body: string, env: { stored?: string | null; cookie?: string; deviceDark?: boolean }) {
  const script = body.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "one inline script");
  const attrs: Record<string, string> = {};
  const meta = { content: "#f7f7f7", setAttribute(_name: string, value: string) { meta.content = value; } };
  const matchMedia = (query: string) => ({ matches: query === "(prefers-color-scheme: dark)" && !!env.deviceDark });
  runInNewContext(script, {
    self: { matchMedia }, matchMedia,
    localStorage: { getItem: (key: string) => (key === "salapi-theme" ? env.stored ?? null : null) },
    document: {
      cookie: env.cookie ?? "",
      documentElement: { setAttribute(name: string, value: string) { attrs[name] = value; } },
      querySelector: (selector: string) => (selector === "meta[name=theme-color]" ? meta : null),
    },
  });
  return { theme: attrs["data-theme"] ?? "light", bar: meta.content };
}

test("the offline page carries Dark colours and the Dark drawing, keyed on data-theme", async () => {
  const body = await offlinePage();
  assert.match(body, /<meta name=theme-color content='#f7f7f7'>/, "Light is the page's own default");
  assert.match(body, /html\[data-theme=dark\] body\{background:#171717;color:#fff\}/);
  assert.match(body, /html\[data-theme=dark\] p\{color:#a3a3a3\}/);
  assert.match(body, /img\[src\*=dark\],html\[data-theme=dark\] img\{display:none\}html\[data-theme=dark\] img\[src\*=dark\]\{display:block\}/);
  assert.deepEqual(body.match(/<img [^>]*>/g), [LIGHT, DARK].map(src => `<img src='${src}' width=240 height=240 alt='' onerror='this.remove()'>`),
    "a drawing that is not saved leaves the page instead of an empty frame with a broken-picture mark");
  assert.ok(body.indexOf("<script>") < body.indexOf("<style>") && body.indexOf("<script>") < body.indexOf("<main>"), "the theme is set before anything paints");
  assert.doesNotMatch(body, /<script[^>]*\bsrc=/, "no network");
});

test("the offline page turns Dark for Dark, and for Device on a dark phone, and stays Light otherwise", async () => {
  const body = await offlinePage();
  assert.deepEqual(runOfflineScript(body, { stored: "dark" }), { theme: "dark", bar: "#171717" });
  assert.deepEqual(runOfflineScript(body, { cookie: "a=1; salapi-theme=dark" }), { theme: "dark", bar: "#171717" }, "the cookie when storage is empty");
  assert.deepEqual(runOfflineScript(body, { stored: "device", deviceDark: true }), { theme: "dark", bar: "#171717" });
  assert.deepEqual(runOfflineScript(body, { stored: "device", deviceDark: false }), { theme: "light", bar: "#f7f7f7" });
  assert.deepEqual(runOfflineScript(body, { stored: "light", cookie: "salapi-theme=dark", deviceDark: true }), { theme: "light", bar: "#f7f7f7" }, "the stored choice wins");
  assert.deepEqual(runOfflineScript(body, { deviceDark: true }), { theme: "light", bar: "#f7f7f7" }, "someone who never chose keeps Light");
  assert.deepEqual(runOfflineScript(body, { stored: "purple" }), { theme: "light", bar: "#f7f7f7" });
});

test("the offline page speaks the app's language in the app's own words, and leaves once the connection is back", async () => {
  const body = await offlinePage();
  const script = body.match(/<\/main><script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "a second inline script, once the words are on the page");
  const open = (cookie: string) => {
    const words: Record<string, string> = { h1: "You're offline", p: "Reconnect to use Salapi. Your money is safe on-chain.", a: "Try again" };
    const page = { lang: "en", reloads: 0 };
    let online = () => {};
    runInNewContext(script, {
      addEventListener(name: string, run: () => void) { if (name === "online") online = run; },
      location: { reload() { page.reloads++; } },
      document: { cookie, documentElement: page, querySelector: (tag: string) => ({ set textContent(text: string) { words[tag] = text; } }) },
    });
    return { page, words, online: () => online() };
  };
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const shown = open(`salapi-theme=dark; salapi_locale=${locale}; other=1`);
    assert.equal(shown.page.lang, locale);
    assert.deepEqual(shown.words, { h1: shellCopy(locale, "You're offline"), p: shellCopy(locale, "Reconnect to use Salapi. Your money is safe on-chain."), a: shellCopy(locale, "Try again") });
  }
  const never = open("");
  assert.deepEqual([never.page.lang, never.words.h1, never.page.reloads], ["en", "You're offline", 0]);
  never.online();
  assert.equal(never.page.reloads, 1);
});

// Cold start (owner, 27 Dec 2026): /app opened from the phone's icon with nothing of ours on screen is answered at once with
// a page that moves (BOOT_HTML), while the real page is fetched once; that page opens /app again and gets the one answer.
const APP = { mode: "navigate" };
const isBoot = (body: string) => /<img [^>]*alt=Salapi>/.test(body);
const cold = (options: Parameters<typeof setup>[0] = {}) => setup({ windows: {}, ...options });
/** The app opened from its icon; `page` is what came first, on screen as the window `boot`. */
async function start(sw: ReturnType<typeof setup>, navigation: Navigation = {}) {
  const page = await (await sw.fetchEvent("/app", { ...APP, resultingClientId: "boot", ...navigation }))!.text();
  sw.windows.set("boot", "visible");
  return page;
}
/** What the boot page does next: the same address again, in its own window. */
const again = (sw: ReturnType<typeof setup>, navigation: Navigation & { clientId?: string } = {}) =>
  sw.fetchEvent("/app", { ...APP, referrer: ORIGIN + "/app", clientId: "boot", ...navigation });

test("a cold start shows the moving page at once, and the page itself is fetched once and handed over untouched", async () => {
  for (const clientId of ["boot", ""]) { // Browsers that do not name the page a navigation replaces say "".
    const sw = cold({ answer: () => new Response("Home", { headers: { "Content-Security-Policy": "script-src 'nonce-1'" } }) });
    assert.ok(isBoot(await start(sw)));
    assert.equal(sw.kept.length, 1, "the worker stays up for the answer");
    const page = await again(sw, { clientId });
    assert.equal(page, sw.answers[0], "the very answer: its policy, nonce and body as the server sent them");
    assert.deepEqual([sw.fetches.length, sw.answers.length, sw.stores.size, sw.writes], [1, 1, 0, []], "one request, nothing stored");
  }
});

test("a page that is here before the worker knows its windows comes itself, with no boot page before it", async () => {
  const sw = cold({ windowsSlow: true });
  assert.equal(await (await sw.fetchEvent("/app", APP))!.text(), "fresh public response");
  assert.deepEqual([sw.fetches.length, sw.timers.size], [1, 0]);
});

test("the held answer is used once, by the boot page it was fetched for, and never by a later visit", async () => {
  const sw = cold();
  await start(sw);
  assert.equal(await again(sw), sw.answers[0]);
  assert.equal(await again(sw), sw.answers[1], "a second time is a request of its own");

  // Closed before it went on: a visit that comes later, from the icon or from a page of ours, gets a page of its own.
  const closed = cold();
  await start(closed);
  closed.windows.delete("boot");
  assert.equal(await closed.fetchEvent("/app", APP), closed.answers[1], "opened again at once, as every page opens");
  closed.windows.set("other", "visible");
  for (const clientId of ["other", ""])
    assert.notEqual(await closed.fetchEvent("/app", { ...APP, referrer: ORIGIN + "/app", clientId }), closed.answers[0], `from another window (${clientId || "unnamed"})`);
  assert.equal(closed.fetches.length, 4);

  // The boot page is still open, but another window asks.
  const two = cold();
  await start(two);
  two.windows.set("other", "visible");
  assert.notEqual(await again(two, { clientId: "other" }), two.answers[0]);
  assert.notEqual(await two.fetchEvent("/app", APP), two.answers[0], "a second tab");
  assert.equal(await again(two), two.answers[0], "and the boot page still gets its own");
});

test("a held answer is dropped after 20 s, by the timer or, on a phone that slept, by the clock", async () => {
  const sw = cold();
  await start(sw);
  const [timer] = [...sw.timers.values()].filter(({ ms }) => ms === 20_000);
  timer.run();
  assert.equal(await again(sw), sw.answers[1]);

  const slept = cold();
  await start(slept);
  slept.clock.now += 20_000;
  assert.equal(await again(slept), slept.answers[1], "its timer has not run yet");

  // Only its own: an older start's timer leaves a newer answer alone.
  const next = cold();
  await start(next);
  const [first] = [...next.timers.values()].filter(({ ms }) => ms === 20_000);
  await again(next);
  next.windows.clear();
  assert.ok(isBoot(await start(next)));
  first.run();
  assert.equal(await again(next), next.answers[1]);
});

test("a worker that was stopped in between fetches the page, and no start ever shows the boot page twice", async () => {
  const restarted = cold({ windows: { boot: "visible" } });
  assert.equal(await again(restarted), restarted.answers[0]);
  // Not even in a browser that sends no referrer, or with the boot page out of sight.
  for (const visibility of ["visible", "hidden"] as const) for (const navigation of [{}, { referrer: "" }, { referrer: "", clientId: "" }]) {
    const sw = cold();
    await start(sw);
    sw.windows.set("boot", visibility);
    assert.equal(isBoot(await (await again(sw, navigation))!.text()), false, JSON.stringify({ visibility, navigation }));
  }
});

test("only a certain cold start gets the boot page: every other way to /app is answered as before", async () => {
  const open: [string, Navigation, Parameters<typeof setup>[0]?][] = [
    ["a window of ours on screen", {}, { windows: { one: "hidden", two: "visible" } }],
    ["a link in the app", { referrer: ORIGIN + "/causes" }],
    ["the landing page", { referrer: ORIGIN + "/" }],
    ["a link on another site, whose name must reach the page", { referrer: "https://t.co/" }],
    ["a reload", { cache: "no-cache" }],
    ["a hard reload", { cache: "reload" }],
    ["Back, or a tab the phone brings back", { cache: "force-cache" }],
    ["the landing page's phone", { destination: "iframe" }],
    ["a browser that names no window", { resultingClientId: "" } as Navigation],
    ["a computer", {}, { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36" }],
    ["an iPhone, until someone has tried it there", {}, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1" }],
  ];
  for (const [name, navigation, options] of open) {
    const sw = cold(options);
    assert.equal(await sw.fetchEvent("/app", { ...APP, ...navigation }), sw.answers[0], name);
    assert.deepEqual([sw.fetches.length, sw.timers.size, sw.kept.length], [1, 0, 0], name);
  }
  for (const path of ["/", "/app?update=ready", "/app#x", "/app/", "/send", "/causes", "/activity"]) {
    const sw = cold();
    assert.equal(await sw.fetchEvent(path, APP), sw.answers[0], path);
    assert.equal(sw.fetches.length, 1, path);
  }
  // Hidden windows of ours, and Android's own name for the app that opened it, are a cold start.
  assert.ok(isBoot(await start(cold({ windows: { behind: "hidden" } }))));
  assert.ok(isBoot(await start(cold(), { referrer: "android-app://app.salapi/" })));
});

test("sign-in and its callback never meet the boot page, and are asked for once", async () => {
  const sw = cold();
  assert.equal(await sw.fetchEvent("/auth/callback?code=once", APP), null, "the browser itself asks");
  assert.deepEqual(sw.fetches, []);
  assert.equal(await sw.fetchEvent("/signin", APP), sw.answers[0]);
  assert.deepEqual([sw.fetches.length, sw.timers.size], [1, 0]);
});

test("a redirect and an error status come through the boot page as the server sent them", async () => {
  for (const answer of [() => Response.redirect(ORIGIN + "/signin", 307), () => new Response("sorry", { status: 503 }), () => new Response("gone", { status: 404 })]) {
    const sw = cold({ answer });
    assert.ok(isBoot(await start(sw)));
    assert.equal(await again(sw), sw.answers[0]);
    // The navigation's own request, with nothing changed on it: so a redirect stays the browser's to follow.
    assert.equal((sw.asked[0] as { mode: string }).mode, "navigate");
    assert.deepEqual(sw.fetches, [{ url: ORIGIN + "/app", cache: undefined }]);
  }
});

test("without a connection, and after 15 s of silence, the boot page leads to the offline page", async () => {
  const offline = cold({ offline: true });
  assert.ok(isBoot(await start(offline)));
  assert.match(await (await again(offline))!.text(), /You're offline/);

  const silent = cold();
  silent.setSilent(true);
  assert.ok(isBoot(await start(silent)));
  const page = again(silent);
  const [timer] = [...silent.timers.values()].filter(({ ms }) => ms === 15_000);
  timer.run();
  assert.match(await (await page)!.text(), /You're offline/);
  assert.deepEqual([offline.fetches.length, silent.fetches.length], [1, 1]);
});

test("if naming the windows fails, the page opens as it always did", async () => {
  const sw = cold();
  sw.windows[Symbol.iterator] = () => { throw new Error("no windows"); };
  assert.equal(await sw.fetchEvent("/app", APP), sw.answers[0]);
  const later = cold();
  await start(later);
  later.windows.has = () => { throw new Error("no windows"); };
  assert.equal(await again(later), later.answers[1]);
});

const bootPage = () => start(cold());

test("the boot page is whole in itself: no words, no request, nothing of an account, both themes, still for Reduce motion", async () => {
  const body = await bootPage();
  assert.doesNotMatch(body, /(?:src|href)=["']?(?!["']?data:)/, "nothing to fetch");
  assert.equal(body.replace(/<(style|script|title)>[\s\S]*?<\/\1>/g, "").replace(/<[^>]*>/g, "").trim(), "", "no words to translate");
  assert.match(body, /<meta name=theme-color content='#f7f7f7'>/);
  assert.match(body, /html\{color-scheme:light;background:#f7f7f7\}html\[data-theme=dark\]\{color-scheme:dark;background:#171717\}/);
  assert.deepEqual(runOfflineScript(body, { stored: "dark" }), { theme: "dark", bar: "#171717" });
  assert.deepEqual(runOfflineScript(body, { stored: "device", deviceDark: true }), { theme: "dark", bar: "#171717" });
  assert.deepEqual(runOfflineScript(body, { deviceDark: true }), { theme: "light", bar: "#f7f7f7" });
  // Every animation stands inside the no-preference block, and moves nothing but transform and opacity.
  const style = /<style>([\s\S]*?)<\/style>/.exec(body)![1];
  const motion = /@media \(prefers-reduced-motion:no-preference\)\{((?:[^{}]*\{[^{}]*\})*)\}/.exec(style)![1];
  assert.equal(motion.match(/animation/g)!.length, 3);
  assert.doesNotMatch(style.replace(motion, "").replace(/animation-timing-function/g, ""), /animation|transition/);
  for (const [, frame] of style.slice(style.indexOf("@keyframes")).matchAll(/[\d%,]+\{([^{}]*)\}/g))
    for (const rule of frame.split(";")) assert.match(rule, /^(?:transform|opacity|animation-timing-function):/);
  // The app's own opener policy, so the next page opens in the same process; and never kept.
  const { headers } = (await cold().fetchEvent("/app", APP))!;
  assert.deepEqual([headers.get("Cache-Control"), headers.get("Cross-Origin-Opener-Policy")], ["no-store", "same-origin-allow-popups"]);
  assert.match(readFileSync(new URL("../proxy.ts", import.meta.url), "utf8"), /"Cross-Origin-Opener-Policy", "same-origin-allow-popups"/);
});

/** Runs the boot page's own script; `frame` draws one, `wait` lets a timer of that length run out. */
function runBootScript(body: string, storage: { setItem(key: string, value: number): void }) {
  const script = [...body.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1];
  const did: string[] = [], frames: (() => void)[] = [], timers: [() => void, number][] = [];
  runInNewContext(script, {
    sessionStorage: storage, Date: { now: () => 5_000 },
    document: { documentElement: { setAttribute: (name: string) => did.push(name) } },
    location: { pathname: "/app", replace: (to: string) => did.push("replace " + to), reload: () => did.push("reload") },
    requestAnimationFrame: (run: () => void) => frames.push(run),
    setTimeout: (run: () => void, ms: number) => timers.push([run, ms]),
  });
  return { did, frame: () => frames.shift()!(), wait: (ms: number) => timers.find(([, each]) => each === ms)![0]() };
}

test("the boot page goes on once, after its second frame or 100 ms, and asks again if it is still there after 20 s", async () => {
  const body = await bootPage(), marks: [string, number][] = [];
  const page = runBootScript(body, { setItem: (key, value) => { marks.push([key, value]); } });
  page.frame();
  assert.deepEqual(page.did, [], "its first frame is the still logo of Android's start screen");
  page.frame();
  page.wait(100);
  assert.deepEqual([page.did, marks], [["data-go", "replace /app"], [["salapi-boot", 5_000]]]);
  page.wait(20_000);
  assert.equal(page.did.at(-1), "reload");
  const hidden = runBootScript(body, { setItem() { throw new Error("no storage"); } });
  hidden.wait(100);
  assert.deepEqual(hidden.did, ["data-go", "replace /app"], "with no frame drawn and no storage too");
});

test("the real page takes over from the boot page that opened it, and from nothing else", () => {
  const open = (mark: string | null, timeOrigin: number | undefined, storageFails = false) => {
    const root = { boot: false, turn: "" }, later: (() => void)[] = [];
    runInNewContext(COLD_START_BOOT_SCRIPT, {
      sessionStorage: { getItem: (key: string) => { if (storageFails) throw new Error("no storage"); return key === "salapi-boot" ? mark : null; } },
      performance: { timeOrigin }, Date: { now: () => 1_004_500 },
      document: { documentElement: {
        style: { setProperty: (name: string, value: string) => { assert.equal(name, "--boot-t"); root.turn = value; } },
        setAttribute: (name: string) => { root.boot = name === "data-boot"; }, removeAttribute: (name: string) => { if (name === "data-boot") root.boot = false; },
      } },
      requestAnimationFrame: (run: () => void) => later.push(run), setTimeout: (run: () => void) => later.push(run),
    });
    return { root, end: () => { while (later.length) later.shift()!(); } };
  };
  const page = open("1000000", 1_000_003.4);
  assert.deepEqual(page.root, { boot: true, turn: "-900ms" }, "4.5 s after the boot page left: one turn of 3.6 s and 0.9 s of the next");
  page.end();
  assert.equal(page.root.boot, false);
  assert.equal(open(null, 1_000_000).root.boot, false, "no boot page");
  assert.equal(open("1000000", 1_003_000).root.boot, false, "a reload, or Try again on the offline page");
  assert.equal(open("1000000", undefined).root.boot, false, "a browser that does not say when the load began");
  assert.equal(open("1000000", 1_000_000, true).root.boot, false, "no storage");
});

test("one logo from Android's start screen to Home: the boot page and the fade draw the icon Android draws, and rock as one", async () => {
  const body = await bootPage(), css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf("/* Cold start (public/sw.js"), css.indexOf("/* end of cold start */"));
  const logo = /<img src="([^"]+)"/.exec(body)![1];
  assert.equal(/url\("([^"]+)"\)/.exec(block)![1], logo);
  const drawing = (svg: string) => [/<g [^>]*>[\s\S]*<\/g>/.exec(svg)![0].replace(/\s+/g, " ").replace(/"/g, "'").replace(/> </g, "><"), /fill=["'](#[0-9a-f]{6})/.exec(svg)![1]];
  assert.deepEqual(drawing(decodeURIComponent(logo)), drawing(readFileSync(new URL("../public/icon-maskable.svg", import.meta.url), "utf8")));
  const frames = (text: string, name: string) => text.slice(text.indexOf(`@keyframes ${name}`)).replace(/\s|;(?=\s*\})/g, "").match(/^@keyframes[\w-]+\{((?:[^{}]*\{[^{}]*\})*)\}/)![1];
  assert.equal(frames(block, "sl-boot-rock"), frames(body, "rock"));
  assert.match(block, /width:240px; height:240px; margin:auto;/);
  assert.match(block, /sl-boot-rock 3600ms var\(--boot-t, 0ms\) infinite/);
  assert.match(body, /animation:rock 3600ms infinite/);
  // The cover never catches a tap, and is see-through unless its 240 ms run: so not under Reduce motion, whose rule is !important.
  assert.match(block, /inset:0; opacity:0; content:""; pointer-events:none; animation:sl-boot-out 240ms ease-out;/);
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//g, ""), /!important|forwards|both|transition/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important;/);
  assert.match(readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: COLD_START_BOOT_SCRIPT \}\} \/>/);
});
