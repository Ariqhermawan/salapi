import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { shellCopy } from "../lib/i18n/app-shell.ts";

const ORIGIN = "https://salapi.example";
const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
type FetchEvent = {
  request: { url: string; method: string; mode: string };
  respondWith(response: Promise<Response>): void;
};
type LifecycleEvent = { waitUntil(promise: Promise<unknown>): void; data?: unknown };

function setup(options: { offline?: boolean; status?: number; cacheFailure?: boolean } = {}) {
  let offline = options.offline ?? false;
  let silent = false;
  const missing = new Set<string>(); // files the server does not hand out
  const timers = new Map<number, { run: () => void; ms: number }>();
  const stores = new Map<string, Map<string, Response>>();
  const fetches: { url: string; cache?: string }[] = [];
  const writes: { cache: string; url: string }[] = [];
  const deleted: string[] = [];
  const lifecycle: string[] = [];
  const handlers = {} as Record<string, (event: FetchEvent & LifecycleEvent) => void>;
  const key = (value: string | { url: string }) => new URL(typeof value === "string" ? value : value.url, ORIGIN).href;
  const storeFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };
  runInNewContext(source, {
    URL, Response, Headers,
    Request: class { url: string; cache?: string; constructor(path: string, init?: { cache?: string }) { this.url = key(path); this.cache = init?.cache; } },
    setTimeout(run: () => void, ms: number) { timers.set(timers.size + 1, { run, ms }); return timers.size; },
    clearTimeout(id: number) { timers.delete(id); },
    self: {
      location: { origin: ORIGIN },
      addEventListener(name: string, handler: typeof handlers[string]) { handlers[name] = handler; },
      skipWaiting() { lifecycle.push("skipWaiting"); },
      clients: { claim() { lifecycle.push("claim"); } },
    },
    fetch: async (request: { url: string }, init?: { cache?: string }) => {
      fetches.push({ url: request.url, cache: init?.cache });
      if (offline) throw new Error("network unavailable");
      if (silent) return new Promise<Response>(() => {});
      return new Response("fresh public response", { status: options.status ?? 200 });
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
  async function fetchEvent(path: string, requestOptions: { mode?: string; method?: string } = {}) {
    let response: Promise<Response> | undefined;
    handlers.fetch({
      request: { url: new URL(path, ORIGIN).href, method: requestOptions.method ?? "GET", mode: requestOptions.mode ?? "cors" },
      respondWith(value) { response = value; },
      waitUntil() { throw new Error("Unexpected fetch lifecycle extension"); },
    });
    return response ? await response : null;
  }
  async function runLifecycle(name: "install" | "activate" | "message", data?: unknown) {
    let pending: Promise<unknown> | undefined;
    handlers[name]({ data, waitUntil(value) { pending = value; } } as FetchEvent & LifecycleEvent);
    await pending;
  }
  return {
    stores, missing, fetches, writes, deleted, lifecycle, timers, fetchEvent, runLifecycle,
    setSilent(value: boolean) { silent = value; },
    setOffline(value: boolean) { offline = value; },
    seed(name: string, path: string, body: string) { storeFor(name).set(key(path), new Response(body)); },
  };
}

const ASSETS = ["/icon.svg", "/icon-maskable.svg", "/manifest.webmanifest", "/illustrations/empty-offline.webp", "/illustrations/empty-offline-dark.webp"];
const [LIGHT, DARK] = ASSETS.slice(3);
const saved = (sw: ReturnType<typeof setup>, name = "salapi-v8") => Array.from(sw.stores.get(name)?.keys() ?? [], url => new URL(url).pathname).sort();
const all = [...ASSETS].sort();

test("v8 precaches only the three public install assets and the offline drawing (Light and Dark), and takes over the worker", async () => {
  const sw = setup();
  await sw.runLifecycle("install");
  assert.deepEqual([Array.from(sw.stores.keys()), saved(sw)], [["salapi-v8"], all]);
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
  for (const path of ASSETS) sw.seed("salapi-v7", path, "v7 " + path);
  sw.missing.add(DARK);
  await sw.runLifecycle("install");
  await sw.runLifecycle("activate");
  assert.deepEqual([sw.deleted, saved(sw)], [["salapi-v7"], all]);
  sw.setOffline(true);
  const shown = async (path: string) => (await sw.fetchEvent(path))!.text();
  assert.deepEqual([await shown(DARK), await shown(LIGHT)], ["v7 " + DARK, "fresh " + LIGHT]);
  await sw.runLifecycle("message", "save-missing");
  assert.equal(await shown(DARK), "v7 " + DARK, "a second failure keeps the copy too");
  sw.setOffline(false);
  sw.missing.clear();
  await sw.runLifecycle("message", "save-missing");
  assert.equal(await shown(DARK), "fresh " + DARK, "the older copy is not kept for good");
  sw.stores.get("salapi-v8")!.set(ORIGIN + DARK, new Response("saved " + DARK));
  await sw.runLifecycle("message", "save-missing");
  assert.equal(await shown(DARK), "saved " + DARK, "a current file is not downloaded again");
});

test("without any storage the worker still installs", async () => {
  await setup({ cacheFailure: true }).runLifecycle("install");
});

test("activation retires old Salapi cache versions and keeps v8", async () => {
  const sw = setup();
  sw.seed("salapi-v1", "/manifest.webmanifest", "old v1");
  sw.seed("salapi-v2", "/manifest.webmanifest", "old v2");
  sw.seed("salapi-v6", "/manifest.webmanifest", "old v6");
  sw.seed("salapi-v7", "/manifest.webmanifest", "old v7");
  sw.seed("salapi-v8", "/icon.svg", "current icon");
  await sw.runLifecycle("activate");
  assert.deepEqual(sw.deleted, ["salapi-v1", "salapi-v2", "salapi-v6", "salapi-v7"]);
  assert.deepEqual(Array.from(sw.stores.keys()), ["salapi-v8"]);
  assert.deepEqual(sw.lifecycle, ["claim"]);
});

test("a cached manifest cannot mask fresh install metadata", async () => {
  const sw = setup();
  sw.seed("salapi-v8", "/manifest.webmanifest", "older description");
  const response = await sw.fetchEvent("/manifest.webmanifest");
  assert.ok(response);
  assert.equal(await response.text(), "fresh public response");
  assert.deepEqual(sw.fetches, [{ url: ORIGIN + "/manifest.webmanifest", cache: "no-store" }]);
  assert.deepEqual(sw.writes, [{ cache: "salapi-v8", url: ORIGIN + "/manifest.webmanifest" }]);
  sw.setOffline(true);
  assert.equal(await (await sw.fetchEvent("/manifest.webmanifest"))!.text(), "fresh public response");
});

test("offline manifest fallback uses only the cached public response", async () => {
  const sw = setup({ offline: true });
  sw.seed("salapi-v8", "/manifest.webmanifest", "cached public metadata");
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
  sw.seed("salapi-v8", "/manifest.webmanifest", "older description");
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
  timer.run();
  assert.match(await (await page)!.text(), /You're offline/);
  assert.deepEqual(sw.writes, []);
});

test("the remaining static icons retain cache-first behavior", async () => {
  const sw = setup();
  sw.seed("salapi-v8", "/icon.svg", "cached public icon");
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
