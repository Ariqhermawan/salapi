import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { instantTapStub } from "./instant-taps-stubs.mts";

type Element = { type: unknown; props: Record<string, unknown> };
type Fn = (...args: unknown[]) => unknown;
type HookSlot = { value?: unknown; setter?: (value: unknown) => void; deps?: unknown[]; cleanup?: () => void };
type Options = {
  storage?: Record<string, string>;
  cookie?: string;
  denyStorage?: boolean;
  denyReads?: boolean;
  denyWrites?: boolean;
  denyCookieRead?: boolean;
  denyCookieWrite?: boolean;
  standalone?: boolean;
  iosStandalone?: boolean;
  noMatchMedia?: boolean;
  pathname?: string;
  canInstall?: boolean;
};

const files = {
  i18n: "../components/I18nProvider.tsx",
  banner: "../components/InstallBanner.tsx",
  install: "../hooks/useInstallPrompt.ts",
};
const codes = Object.fromEntries(Object.entries(files).map(([name, path]) => [name,
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText,
])) as Record<keyof typeof files, string>;
const config = { DEFAULT_LOCALE: "en", LOCALE_COOKIE: "salapi_locale", CURRENCY_COOKIE: "salapi_currency", isLocale: (value: unknown) => ["en", "tl", "id", "vi"].includes(String(value)) };
const dictionaries = { DICTS: { en: { hello: "Hi {name}" }, id: { hello: "Halo {name}" }, tl: {}, vi: {} } };
const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });

// The real components/hooks run in a VM with isolated browser primitives.
// Effects and subscriptions are explicit.
// No browser, network, credentials, persistent storage or server action runs.
function setup(module: keyof typeof files, options: Options = {}) {
  const slots: HookSlot[] = [];
  // React discards effects from a render restarted by an own-state adjustment.
  // Keep only the latest uncommitted effect for each hook slot.
  const effects = new Map<number, () => void>();
  const storage = new Map(Object.entries(options.storage ?? {}));
  const events = new Map<string, Set<Fn>>();
  const media = new Map<string, { matches: boolean; listeners: Set<Fn>; addEventListener?: (type: string, fn: Fn) => void; removeEventListener?: (type: string, fn: Fn) => void; addListener: (fn: Fn) => void; removeListener: (fn: Fn) => void }>();
  const calls = { reads: 0, writes: 0, synchronousEffectUpdates: 0, notifications: 0 };
  let cookie = options.cookie ?? "";
  let cursor = 0;
  let dirty = false;
  let inEffect = false;
  let mode: "server" | "hydrate" | "client" = "client";
  let root: () => unknown;
  let tree: unknown;
  function sameDeps(a?: unknown[], b?: unknown[]) { return !!a && !!b && a.length === b.length && a.every((value, i) => Object.is(value, b[i])); }
  const hooks = {
    useState(initial: unknown) {
      const index = cursor++;
      if (!slots[index]) {
        slots[index] = { value: typeof initial === "function" ? (initial as () => unknown)() : initial };
        slots[index].setter = (next: unknown) => {
          if (inEffect) { calls.synchronousEffectUpdates++; throw new Error("Synchronous state update in effect"); }
          const value = typeof next === "function" ? (next as (previous: unknown) => unknown)(slots[index].value) : next;
          if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; }
        };
      }
      return [slots[index].value, slots[index].setter];
    },
    useRef(initial: unknown) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: { current: initial } };
      return slots[index].value;
    },
    useEffect(callback: () => void | (() => void), deps?: unknown[]) {
      const index = cursor++;
      const previous = slots[index];
      if (mode === "server" || mode === "hydrate") return;
      if (!previous || !sameDeps(previous.deps, deps)) {
        effects.set(index, () => {
          previous?.cleanup?.();
          const cleanup = callback();
          slots[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
        });
      }
    },
    useSyncExternalStore(subscribe: (notify: () => void) => () => void, getSnapshot: () => unknown, getServerSnapshot: () => unknown) {
      const index = cursor++;
      if (mode === "server" || mode === "hydrate") return getServerSnapshot();
      if (!slots[index]) slots[index] = { cleanup: subscribe(() => { calls.notifications++; dirty = true; }) };
      return getSnapshot();
    },
    useCallback(callback: unknown) { return callback; },
    useMemo(callback: () => unknown) { return callback(); },
    createContext: () => "Context",
    useContext: () => { throw new Error("Unexpected context consumer"); },
  };
  const browser = {
    navigator: { standalone: !!options.iosStandalone },
    addEventListener(name: string, callback: Fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name)!.add(callback); },
    removeEventListener(name: string, callback: Fn) { events.get(name)?.delete(callback); },
    matchMedia: options.noMatchMedia ? undefined : (query: string) => {
      if (!media.has(query)) {
        const listeners = new Set<Fn>();
        media.set(query, {
          matches: !!options.standalone,
          listeners,
          addEventListener: (_: string, callback: Fn) => listeners.add(callback),
          removeEventListener: (_: string, callback: Fn) => listeners.delete(callback),
          addListener: (callback: Fn) => { listeners.add(callback); },
          removeListener: (callback: Fn) => { listeners.delete(callback); },
        });
      }
      return media.get(query)!;
    },
  };
  const document = {
    documentElement: { lang: "en" },
    get cookie() { if (options.denyCookieRead) throw new Error("Cookie read denied"); return cookie; },
    set cookie(value: string) { if (options.denyCookieWrite) throw new Error("Cookie write denied"); cookie = value; },
  };
  const sandbox = {
    exports: {} as Record<string, Fn>, window: browser, document,
    get localStorage() {
      if (options.denyStorage) throw new Error("Storage access denied");
      return {
        getItem(key: string) { calls.reads++; if (options.denyReads) throw new Error("Read denied"); return storage.get(key) ?? null; },
        setItem(key: string, value: string) { if (options.denyWrites) throw new Error("Write denied"); calls.writes++; storage.set(key, value); },
        removeItem(key: string) { if (options.denyWrites) throw new Error("Write denied"); calls.writes++; storage.delete(key); },
      };
    },
    require(name: string) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "@/lib/i18n/config") return config;
      if (name === "@/lib/i18n/dictionaries") return dictionaries;
      if (name === "next/navigation") return { usePathname: () => options.pathname ?? "/send" };
      if (name === "@/hooks/useInstallPrompt") return { useInstallPrompt: () => ({ canInstall: options.canInstall ?? true, promptInstall: async () => "dismissed" }) };
      if (name === "@/components/ui/brand") return { SalapiMark: "SalapiMark" };
      if (name === "@/components/I18nProvider") return { useT: () => ({ t: (key: string) => key, locale: "en", currency: "tl" }) };
      if (instantTapStub(name)) return instantTapStub(name);
      throw new Error(`Unexpected dependency: ${name}`);
    },
  };
  runInNewContext(codes[module], sandbox);
  function render(nextMode = mode) {
    mode = nextMode;
    let attempts = 0;
    do {
      dirty = false; cursor = 0; tree = root();
      assert.ok(++attempts < 10, "Render state must converge");
    } while (dirty);
    return tree;
  }
  return {
    exports: sandbox.exports, calls, storage, media, events, document,
    get cookie() { return cookie; },
    get tree() { return tree; },
    mount(callback: () => unknown, nextMode: typeof mode = "client") { root = callback; return render(nextMode); },
    render,
    flushEffects() {
      while (effects.size) {
        const [index, callback] = effects.entries().next().value!;
        effects.delete(index); inEffect = true;
        try { callback(); } finally { inEffect = false; }
      }
    },
    event(name: string, event: unknown = {}) { for (const fn of [...events.get(name) ?? []]) fn(event); },
    changeMedia(query: string, matches: boolean) { const value = media.get(query)!; value.matches = matches; for (const fn of [...value.listeners]) fn(); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}
function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  return [node, ...nodes(node.props.children)];
}
function preferences(runtime: ReturnType<typeof setup>) { return (runtime.tree as Element).props.value as { locale: string; currency: string; currencyPref: string | null; setLocale(value: string): void; setCurrency(value: string | null): void; t(key: string, vars?: Record<string, string>): string }; }
const standaloneQuery = "(display-mode: standalone)";

test("preferences use identical SSR and hydration defaults before reading browser choices", () => {
  const runtime = setup("i18n", { storage: { salapi_locale: "id", salapi_currency: "vi" } });
  runtime.mount(() => runtime.exports.I18nProvider({ children: "Child" }), "server");
  assert.equal(preferences(runtime).locale, "en");
  assert.equal(runtime.calls.reads, 0);
  runtime.render("hydrate");
  assert.equal(preferences(runtime).locale, "en");
  assert.equal(runtime.calls.reads, 0);
  runtime.render("client"); runtime.flushEffects();
  assert.equal(preferences(runtime).locale, "id");
  assert.equal(preferences(runtime).currency, "vi");
  assert.equal(runtime.document.documentElement.lang, "id");
  assert.equal(runtime.calls.writes, 0);
  assert.equal(runtime.calls.synchronousEffectUpdates, 0);
});

// 17 Dec 2026: an Indonesian viewer's page came in English and switched at hydration. The root layout reads the language
// and currency cookies (preferencesFromCookies) and the server's HTML and hydration draw them; a choice kept only in
// localStorage is copied to the cookies once, and Default USD deletes the currency cookie.
test("the server and hydration draw the cookies' language and currency, and storage-only choices reach the cookies", () => {
  const runtime = setup("i18n", { storage: { salapi_locale: "id", salapi_currency: "vi" }, cookie: "salapi_locale=id" });
  runtime.mount(() => runtime.exports.I18nProvider({ children: "Child", serverPreferences: "id:vi" }), "server");
  assert.equal(preferences(runtime).locale, "id");
  assert.equal(preferences(runtime).currency, "vi");
  assert.equal(runtime.calls.reads, 0);
  runtime.render("hydrate");
  assert.equal(preferences(runtime).locale, "id");
  runtime.render("client"); runtime.flushEffects();
  assert.equal(preferences(runtime).locale, "id");
  assert.equal(preferences(runtime).currency, "vi");
  // The locale cookie already matched; the currency, kept only in storage, is copied for the next page load.
  assert.match(runtime.cookie, /^salapi_currency=vi; path=\/; max-age=31536000$/);
  assert.equal(runtime.calls.synchronousEffectUpdates, 0);
  preferences(runtime).setCurrency(null); runtime.render();
  assert.match(runtime.cookie, /^salapi_currency=; path=\/; max-age=0$/);
  // Without storage the cookies are the choice.
  const cookieOnly = setup("i18n", { denyStorage: true, cookie: "salapi_locale=tl; salapi_currency=id" });
  cookieOnly.mount(() => cookieOnly.exports.I18nProvider({ children: null })); cookieOnly.flushEffects();
  assert.equal(preferences(cookieOnly).locale, "tl");
  assert.equal(preferences(cookieOnly).currency, "id");
});

test("the root layout reads only known languages and currencies from the cookies", async () => {
  const { preferencesFromCookies } = await import("../lib/i18n/config.ts");
  assert.equal(preferencesFromCookies(undefined, undefined), "en:");
  assert.equal(preferencesFromCookies("id", "vi"), "id:vi");
  assert.equal(preferencesFromCookies("xx", "<script>"), "en:");
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /const i18nPreferences = preferencesFromCookies\(jar\.get\(LOCALE_COOKIE\)\?\.value, jar\.get\(CURRENCY_COOKIE\)\?\.value\);/);
  assert.match(layout, /lang=\{i18nPreferences\.split\(":"\)\[0\]\}/);
  assert.match(layout, /<I18nProvider serverPreferences=\{i18nPreferences\}>/);
});

test("invalid locale storage falls back to valid cookie without losing separate currency", () => {
  const runtime = setup("i18n", { storage: { salapi_locale: "invalid", salapi_currency: "tl" }, cookie: "x=1;salapi_locale=id" });
  runtime.mount(() => runtime.exports.I18nProvider({ children: null })); runtime.flushEffects();
  assert.equal(preferences(runtime).locale, "id");
  assert.equal(preferences(runtime).currency, "tl");
  assert.equal(preferences(runtime).t("hello", { name: "QA" }), "Halo QA");
});

test("denied storage still restores cookie and independently persists language to cookie", () => {
  const runtime = setup("i18n", { denyStorage: true, cookie: "salapi_locale=tl" });
  runtime.mount(() => runtime.exports.I18nProvider({ children: null })); runtime.flushEffects();
  assert.equal(preferences(runtime).locale, "tl");
  preferences(runtime).setLocale("id"); runtime.render(); runtime.flushEffects();
  assert.equal(preferences(runtime).locale, "id");
  assert.equal(runtime.document.documentElement.lang, "id");
  assert.match(runtime.cookie, /^salapi_locale=id; path=\/; max-age=31536000$/);
  preferences(runtime).setCurrency("vi"); runtime.render();
  assert.equal(preferences(runtime).currency, "vi");
  preferences(runtime).setCurrency(null); runtime.render();
  assert.equal(preferences(runtime).currency, "en");
});

test("cookie denial does not block valid storage or in-memory choices", () => {
  const runtime = setup("i18n", { storage: { salapi_locale: "id" }, denyCookieRead: true, denyCookieWrite: true });
  runtime.mount(() => runtime.exports.I18nProvider({ children: null }));
  assert.equal(preferences(runtime).locale, "id");
  preferences(runtime).setLocale("vi"); runtime.render();
  assert.equal(preferences(runtime).locale, "vi");
  assert.equal(runtime.storage.get("salapi_locale"), "vi");
});

test("language and explicit currency persist separately and Default USD removes its key", () => {
  const runtime = setup("i18n");
  runtime.mount(() => runtime.exports.I18nProvider({ children: null }));
  preferences(runtime).setCurrency("tl"); preferences(runtime).setLocale("id"); runtime.render();
  assert.equal(preferences(runtime).currency, "tl");
  assert.equal(runtime.storage.get("salapi_currency"), "tl");
  assert.equal(runtime.storage.get("salapi_locale"), "id");
  preferences(runtime).setCurrency(null); runtime.render();
  assert.equal(preferences(runtime).currencyPref, null);
  assert.equal(preferences(runtime).currency, "en");
  assert.equal(runtime.storage.has("salapi_currency"), false);
});

test("preference subscriptions accept relevant storage events and clean up", () => {
  const runtime = setup("i18n");
  runtime.mount(() => runtime.exports.I18nProvider({ children: null }));
  runtime.event("storage", { key: "unrelated" }); assert.equal(runtime.calls.notifications, 0);
  runtime.storage.set("salapi_locale", "vi"); runtime.event("storage", { key: "salapi_locale" }); runtime.render();
  assert.equal(preferences(runtime).locale, "vi");
  runtime.event("storage", { key: null }); assert.equal(runtime.calls.notifications, 2);
  runtime.unmount(); assert.equal(runtime.events.get("storage")?.size, 0);
});

// 23 Dec 2026: Home's balance pill kept its own currency, so someone who picked IDR there still saw USD in Settings, Send
// and Donate. The pill is the Currency now, and what it last kept becomes the Currency once.
const OLD_PILL = "salapi_home_balance_currency.v1";
function mounted(options: Options) {
  const runtime = setup("i18n", options);
  runtime.mount(() => runtime.exports.I18nProvider({ children: null })); runtime.flushEffects(); runtime.render();
  return runtime;
}

test("the balance pill's old pick becomes the Currency once, and its old key goes", () => {
  for (const [pill, locale] of [["PHP", "tl"], ["IDR", "id"], ["VND", "vi"]]) {
    const runtime = mounted({ storage: { [OLD_PILL]: pill } });
    assert.equal(preferences(runtime).currency, locale);
    assert.equal(preferences(runtime).currencyPref, locale);
    assert.deepEqual([...runtime.storage], [["salapi_currency", locale]]);
    assert.match(runtime.cookie, new RegExp(`^salapi_currency=${locale};`), "the next page comes from the server in it");
    assert.equal(runtime.calls.synchronousEffectUpdates, 0);
    // Only once: a later choice of USD stays USD.
    preferences(runtime).setCurrency("en"); runtime.render();
    assert.equal(preferences(mounted({ storage: Object.fromEntries(runtime.storage) })).currency, "en");
  }
  // USDC and XLM were never a Currency choice.
  for (const pill of ["USDC", "XLM", "???"]) {
    const runtime = mounted({ storage: { [OLD_PILL]: pill } });
    assert.equal(preferences(runtime).currencyPref, null);
    assert.equal(runtime.storage.size, 0);
  }
});

test("hydration first draws the server's currency, then the pill's old pick, without losing it", () => {
  const runtime = setup("i18n", { storage: { [OLD_PILL]: "IDR" } });
  runtime.mount(() => runtime.exports.I18nProvider({ children: null, serverPreferences: "en:" }), "server");
  runtime.render("hydrate");
  assert.equal(preferences(runtime).currency, "en");
  runtime.render("client"); runtime.flushEffects(); runtime.render();
  assert.equal(preferences(runtime).currency, "id");
  assert.equal(runtime.storage.get("salapi_currency"), "id");
});

test("a Currency chosen in Settings wins over the pill's old pick, kept in storage or only in the cookie", () => {
  for (const options of [{ storage: { salapi_currency: "en", [OLD_PILL]: "IDR" } }, { storage: { [OLD_PILL]: "IDR" }, cookie: "salapi_currency=en" }] as Options[]) {
    const runtime = mounted(options);
    assert.equal(preferences(runtime).currency, "en");
    assert.equal(runtime.storage.has(OLD_PILL), false);
    assert.equal(runtime.storage.get("salapi_currency"), "en");
  }
});

test("blocked storage neither breaks the pill's move nor the choice made in this visit", () => {
  for (const options of [{ denyStorage: true }, { denyReads: true }, { denyWrites: true, storage: { [OLD_PILL]: "VND" } }] as Options[]) {
    const runtime = mounted(options);
    assert.equal(preferences(runtime).currency, options.denyWrites ? "vi" : "en");
    preferences(runtime).setCurrency("id"); runtime.render(); runtime.flushEffects();
    assert.equal(preferences(runtime).currency, "id");
  }
});

test("another tab's currency or language shows here even after a choice was made in this tab", () => {
  const runtime = mounted({});
  preferences(runtime).setCurrency("tl"); preferences(runtime).setLocale("tl"); runtime.render();
  runtime.storage.set("salapi_currency", "id"); runtime.event("storage", { key: "salapi_currency" }); runtime.render();
  assert.equal(preferences(runtime).currency, "id");
  assert.equal(preferences(runtime).locale, "tl");
  runtime.storage.set("salapi_locale", "vi"); runtime.event("storage", { key: "salapi_locale" }); runtime.render();
  assert.equal(preferences(runtime).locale, "vi");
  assert.equal(preferences(runtime).currency, "id");
});

test("banner stays hidden in SSR/hydration and respects persisted dismissal and hidden routes", () => {
  const runtime = setup("banner");
  runtime.mount(() => runtime.exports.default(), "server"); assert.equal(runtime.tree, null);
  runtime.render("hydrate"); assert.equal(runtime.tree, null);
  runtime.render("client"); assert.ok(runtime.tree);
  runtime.storage.set("salapi_install_dismissed", "1"); runtime.render(); assert.equal(runtime.tree, null);
  for (const pathname of ["/", "/vaults", "/activity"]) {
    const hidden = setup("banner", { pathname }); hidden.mount(() => hidden.exports.default()); assert.equal(hidden.tree, null);
  }
});

test("banner dismissal works for this visit even when storage getter or writes are denied", () => {
  for (const options of [{ denyStorage: true }, { denyWrites: true }, { denyReads: true }]) {
    const runtime = setup("banner", options); runtime.mount(() => runtime.exports.default());
    const dismiss = nodes(runtime.tree).find(node => node.props["aria-label"] === "install.dismiss")!;
    assert.ok(dismiss); (dismiss.props.onClick as () => void)(); runtime.render();
    assert.equal(runtime.tree, null);
  }
});

test("banner normal dismissal persists its established key", () => {
  const runtime = setup("banner"); runtime.mount(() => runtime.exports.default());
  (nodes(runtime.tree).find(node => node.props["aria-label"] === "install.dismiss")!.props.onClick as () => void)();
  runtime.render(); assert.equal(runtime.storage.get("salapi_install_dismissed"), "1"); assert.equal(runtime.tree, null);
  runtime.unmount(); assert.equal(runtime.events.get("storage")?.size, 0);
});

test("install prompt is single-use and accepted is not falsely called installed", async () => {
  const runtime = setup("install"); runtime.mount(() => runtime.exports.useInstallPrompt()); runtime.flushEffects();
  let prompted = 0; let prevented = 0; let resolvePrompt!: () => void;
  runtime.event("beforeinstallprompt", { preventDefault() { prevented++; }, prompt() { prompted++; return new Promise<void>(resolve => { resolvePrompt = resolve; }); }, userChoice: Promise.resolve({ outcome: "accepted" }) });
  runtime.render();
  type State = { canInstall: boolean; installed: boolean; promptInstall(): Promise<string> };
  const current = runtime.tree as State; assert.equal(current.canInstall, true);
  const pending = current.promptInstall();
  assert.equal(await current.promptInstall(), "unavailable");
  assert.equal(prompted, 1); assert.equal(prevented, 1);
  resolvePrompt(); assert.equal(await pending, "accepted"); runtime.render();
  assert.equal((runtime.tree as State).canInstall, false); assert.equal((runtime.tree as State).installed, false);
  runtime.event("appinstalled"); runtime.render(); runtime.flushEffects();
  assert.equal((runtime.tree as State).installed, true);
  runtime.unmount(); assert.equal(runtime.events.get("beforeinstallprompt")?.size, 0); assert.equal(runtime.events.get("appinstalled")?.size, 0);
});

test("rejected or dismissed install prompts resolve safely and cannot reuse their event", async () => {
  for (const reject of [true, false]) {
    const runtime = setup("install"); runtime.mount(() => runtime.exports.useInstallPrompt()); runtime.flushEffects();
    runtime.event("beforeinstallprompt", { preventDefault() {}, prompt: async () => { if (reject) throw new Error("Denied prompt"); }, userChoice: Promise.resolve({ outcome: "dismissed" }) }); runtime.render();
    const state = runtime.tree as { promptInstall(): Promise<string> };
    assert.equal(await state.promptInstall(), reject ? "unavailable" : "dismissed"); runtime.render();
    assert.equal(await (runtime.tree as typeof state).promptInstall(), "unavailable");
  }
});

test("standalone browser and iOS installs use SSR-safe snapshots without effect state writes", () => {
  for (const options of [{ standalone: true }, { iosStandalone: true }, { iosStandalone: true, noMatchMedia: true }]) {
    const runtime = setup("install", options); runtime.mount(() => runtime.exports.useInstallPrompt(), "server");
    assert.equal((runtime.tree as { installed: boolean }).installed, false);
    runtime.render("hydrate"); assert.equal((runtime.tree as { installed: boolean }).installed, false);
    runtime.render("client"); runtime.flushEffects(); assert.equal((runtime.tree as { installed: boolean }).installed, true);
    runtime.event("beforeinstallprompt", { preventDefault() {}, prompt: async () => {}, userChoice: Promise.resolve({ outcome: "accepted" }) }); runtime.render();
    assert.equal((runtime.tree as { canInstall: boolean }).canInstall, false);
    assert.equal(runtime.calls.synchronousEffectUpdates, 0);
  }
  const runtime = setup("install"); runtime.mount(() => runtime.exports.useInstallPrompt()); runtime.flushEffects();
  runtime.changeMedia(standaloneQuery, true); runtime.render(); assert.equal((runtime.tree as { installed: boolean }).installed, true);
});
