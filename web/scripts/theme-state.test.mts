import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_THEME_CHOICE, THEME_BOOT_SCRIPT, THEME_CHOICES, THEME_COLOR, THEME_KEY, isOfferedThemeChoice, isThemeChoice, resolveTheme,
  serverTheme, themeChoiceFromCookies, themeChoiceName, themeCookie,
} from "../lib/ui/theme.ts";
import {
  ThemeChoiceProvider, readThemeChoice, resetThemeStateForTests, setThemeChoice, subscribeTheme, themeSnapshot,
  useThemeChoice, watchThemeRoot,
} from "../lib/ui/theme-store.ts";

// The look in You › Appearance (lib/ui/theme.ts, lib/ui/theme-store.ts), after the v4.2 source's src/state/theme.ts,
// held to Light only (CLAUDE.md §2, plan-v42.md "Mode visual"): Device and Dark are listed but not offered, a dark phone
// changes nothing, and a Dark or Device choice kept by an earlier build reads as, and is rewritten to, Light.

type Listener = (event: { matches: boolean }) => void;

/** A browser just big enough for the theme store: <html>, the theme-color metas, a cookie jar, localStorage and the
 *  phone's colour scheme. */
function fakeBrowser({ dark = false, kept = null as string | null, cookie = "", storage = true, https = false } = {}) {
  const attrs = new Map<string, string>();
  const metas = [new Map<string, string>([["content", THEME_COLOR.light]])];
  const jar = new Map<string, string>();
  for (const part of cookie.split(";").map(p => p.trim()).filter(Boolean)) {
    const [name, ...rest] = part.split("=");
    jar.set(name, rest.join("="));
  }
  const setCookies: string[] = [];
  const store = new Map<string, string>(kept === null ? [] : [[THEME_KEY, kept]]);
  const media = { matches: dark, listeners: new Set<Listener>() };
  const observers: Array<() => void> = [];
  const windowListeners = new Map<string, Set<(event: unknown) => void>>();
  const meta = (m: Map<string, string>) => ({
    getAttribute: (name: string) => m.get(name) ?? null,
    setAttribute: (name: string, value: string) => { m.set(name, value); },
  });
  const documentElement = {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attrs.set(name, value); },
    removeAttribute: (name: string) => { attrs.delete(name); },
  };
  const document = {
    documentElement,
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; "); },
    set cookie(value: string) {
      setCookies.push(value);
      const [pair] = value.split(";");
      const [name, ...rest] = pair.split("=");
      jar.set(name.trim(), rest.join("=").trim());
    },
    querySelectorAll: (selector: string) => {
      assert.equal(selector, 'meta[name="theme-color"]');
      return metas.map(meta);
    },
  };
  const localStorage = {
    getItem: (key: string) => { if (!storage) throw new Error("SecurityError"); return store.get(key) ?? null; },
    setItem: (key: string, value: string) => { if (!storage) throw new Error("QuotaExceededError"); store.set(key, value); },
  };
  const matchMedia = (query: string) => {
    assert.equal(query, "(prefers-color-scheme: dark)");
    return {
      get matches() { return media.matches; },
      addEventListener: (_: string, listener: Listener) => media.listeners.add(listener),
      removeEventListener: (_: string, listener: Listener) => media.listeners.delete(listener),
    };
  };
  const window = {
    matchMedia,
    addEventListener: (type: string, fn: (event: unknown) => void) => { (windowListeners.get(type) ?? windowListeners.set(type, new Set()).get(type)!).add(fn); },
    removeEventListener: (type: string, fn: (event: unknown) => void) => { windowListeners.get(type)?.delete(fn); },
  };
  class MutationObserver {
    readonly callback: () => void;
    constructor(callback: () => void) { this.callback = callback; }
    observe() { observers.push(this.callback); }
    disconnect() { const i = observers.indexOf(this.callback); if (i >= 0) observers.splice(i, 1); }
  }
  return {
    attrs, metas, jar, setCookies, store, media, observers, document, localStorage, window, MutationObserver,
    location: { protocol: https ? "https:" : "http:" },
    /** The phone switches between light and dark. */
    flip(next: boolean) { media.matches = next; for (const l of [...media.listeners]) l({ matches: next }); },
    /** Another tab of this site wrote the key. */
    storageEvent(key: string, newValue: string | null) { for (const l of [...(windowListeners.get("storage") ?? [])]) l({ key, newValue }); },
  };
}

type Browser = ReturnType<typeof fakeBrowser>;
const g = globalThis as Record<string, unknown>;
const GLOBALS = ["window", "document", "localStorage", "location", "MutationObserver", "requestAnimationFrame"] as const;

function install(browser: Browser) {
  g.window = browser.window;
  g.document = browser.document;
  g.localStorage = browser.localStorage;
  g.location = browser.location;
  g.MutationObserver = browser.MutationObserver;
  g.requestAnimationFrame = (fn: () => void) => { fn(); return 0; };
  resetThemeStateForTests();
  return browser;
}

beforeEach(() => {
  resetThemeStateForTests();
  for (const name of GLOBALS) delete g[name];
});

test("Light only (CLAUDE.md §2): every choice comes to Light, and only Light is offered", () => {
  for (const choice of ["device", "light", "dark"] as const) for (const deviceDark of [true, false]) {
    assert.equal(resolveTheme(choice, deviceDark), "light", `${choice} on a ${deviceDark ? "dark" : "light"} phone`);
  }
  assert.deepEqual(THEME_CHOICES.map(option => option.id), ["device", "light", "dark"], "the source's order");
  assert.deepEqual(THEME_CHOICES.filter(option => option.available).map(option => option.id), ["light"]);
  assert.equal(isOfferedThemeChoice("light"), true);
  for (const value of ["device", "dark", "", "system", null, undefined]) assert.equal(isOfferedThemeChoice(value), false, String(value));
  assert.equal(themeChoiceName("device"), "themeDevice");
  assert.equal(themeChoiceName("dark"), "themeDark");
  assert.equal(DEFAULT_THEME_CHOICE, "light");
  for (const value of ["device", "light", "dark"]) assert.ok(isThemeChoice(value));
  for (const value of ["", "Dark", "system", null, undefined, 1]) assert.equal(isThemeChoice(value), false, String(value));
});

test("the server renders Light whatever the cookie holds", () => {
  assert.equal(themeChoiceFromCookies("a=1; salapi-theme=light; b=2"), "light");
  assert.equal(themeChoiceFromCookies("a=1; salapi-theme=dark; b=2"), null, "Dark is not offered");
  assert.equal(themeChoiceFromCookies("salapi-theme=device"), null, "Device is not offered");
  assert.equal(themeChoiceFromCookies("xsalapi-theme=light"), null, "only the exact name");
  assert.equal(themeChoiceFromCookies("salapi-theme=midnight"), null);
  assert.equal(themeChoiceFromCookies(""), null);
  assert.equal(themeChoiceFromCookies(null), null);
  for (const cookie of [undefined, "dark", "light", "device", "<script>"]) {
    assert.deepEqual(serverTheme(cookie), { choice: "light", theme: "light" }, String(cookie));
  }
});

test("the cookie is a year-long, site-wide preference, Secure on https", () => {
  assert.equal(themeCookie("light", false), "salapi-theme=light; Path=/; Max-Age=31536000; SameSite=Lax");
  assert.equal(themeCookie("light", true), "salapi-theme=light; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
  assert.doesNotMatch(themeCookie("light", true), /HttpOnly/, "the boot script reads it before paint");
});

test("the browser bar takes each theme's page colour", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const light = css.match(/:root, \[data-theme="light"\] \{([\s\S]*?)\n\}/)![1];
  const dark = css.match(/\n\[data-theme="dark"\] \{([\s\S]*?)\n\}/)![1];
  assert.equal(light.match(/--sl-canvas:\s*(#[0-9a-f]+)/i)![1], THEME_COLOR.light);
  assert.equal(dark.match(/--sl-canvas:\s*(#[0-9a-f]+)/i)![1], THEME_COLOR.dark);
});

test("with nothing kept the app is Light, even on a dark phone", () => {
  const browser = install(fakeBrowser({ dark: true }));
  assert.equal(readThemeChoice(), "light");
  assert.deepEqual(themeSnapshot(), { choice: "light", theme: "light" });
  assert.equal(browser.store.size, 0, "reading never writes");
});

test("Light is kept in localStorage and the cookie and applied to <html>; Dark and Device are refused", () => {
  const browser = install(fakeBrowser({ https: true }));
  let calls = 0;
  const stop = subscribeTheme(() => { calls += 1; });
  setThemeChoice("dark");
  setThemeChoice("device");
  assert.equal(calls, 0, "a look the app does not offer changes nothing");
  assert.equal(browser.store.size, 0);
  assert.equal(browser.setCookies.length, 0);
  setThemeChoice("light");
  assert.equal(browser.store.get(THEME_KEY), "light");
  assert.match(browser.setCookies.at(-1)!, /^salapi-theme=light; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
  assert.equal(browser.attrs.get("data-theme"), "light");
  assert.equal(browser.attrs.get("data-theme-choice"), "light");
  assert.equal(browser.metas[0].get("content"), THEME_COLOR.light);
  assert.deepEqual(themeSnapshot(), { choice: "light", theme: "light" });
  assert.equal(calls, 1);
  stop();
});

test("a dark phone never turns the app Dark", () => {
  const browser = install(fakeBrowser({ dark: false }));
  const stop = subscribeTheme(() => {});
  setThemeChoice("device");
  browser.flip(true);
  assert.equal(browser.attrs.get("data-theme") ?? "light", "light");
  assert.deepEqual(themeSnapshot(), { choice: "light", theme: "light" });
  stop();
});

test("a Dark or Device choice kept by an earlier build reads as Light", () => {
  install(fakeBrowser({ kept: "dark", cookie: "salapi-theme=dark" }));
  assert.equal(readThemeChoice(), "light");
  install(fakeBrowser({ kept: "device", dark: true }));
  assert.deepEqual(themeSnapshot(), { choice: "light", theme: "light" });
  install(fakeBrowser({ cookie: "salapi-theme=device" }));
  assert.equal(readThemeChoice(), "light");
  install(fakeBrowser({ kept: "light", cookie: "salapi-theme=dark" }));
  assert.equal(readThemeChoice(), "light");
});

test("another tab's Dark does not carry over", () => {
  const browser = install(fakeBrowser());
  const stop = subscribeTheme(() => {});
  browser.storageEvent(THEME_KEY, "dark");
  browser.storageEvent(THEME_KEY, "device");
  assert.equal(browser.attrs.has("data-theme"), false, "nothing applied");
  browser.storageEvent(THEME_KEY, "light");
  assert.equal(browser.attrs.get("data-theme"), "light");
  stop();
});

test("ThemeController puts <html> and the metas back on Light", () => {
  const browser = install(fakeBrowser({ kept: "dark" }));
  // As an earlier build left it.
  browser.attrs.set("data-theme", "dark");
  browser.attrs.set("data-theme-choice", "dark");
  browser.metas[0].set("content", THEME_COLOR.dark);
  const stop = watchThemeRoot();
  assert.equal(browser.attrs.get("data-theme"), "light");
  assert.equal(browser.attrs.get("data-theme-choice"), "light");
  assert.equal(browser.metas[0].get("content"), THEME_COLOR.light);
  browser.attrs.set("data-theme", "dark");
  browser.observers.forEach(callback => callback());
  assert.equal(browser.attrs.get("data-theme"), "light");
  stop();
  assert.equal(browser.observers.length, 0);
});

/** Runs the inline boot script as the browser would, before any app code. */
function boot(browser: Browser) {
  runInNewContext(THEME_BOOT_SCRIPT, {
    document: browser.document, localStorage: browser.localStorage, location: browser.location,
    window: browser.window, matchMedia: browser.window.matchMedia,
  });
}

test("the boot script puts <html> on Light before the first paint and clears a kept Dark or Device", () => {
  let browser = fakeBrowser({ dark: true });
  boot(browser);
  assert.equal(browser.attrs.get("data-theme"), "light", "never chose: Light, even on a dark phone");
  assert.equal(browser.attrs.get("data-theme-choice"), "light");
  assert.equal(browser.setCookies.length, 0, "nothing written for someone who never chose");

  browser = fakeBrowser({ dark: true, cookie: "salapi-theme=device" });
  boot(browser);
  assert.equal(browser.attrs.get("data-theme"), "light", "Device on a dark phone stays Light");
  assert.equal(browser.jar.get(THEME_KEY), "light", "the cookie is turned back to Light");

  browser = fakeBrowser({ dark: false, kept: "dark", https: true });
  boot(browser);
  assert.equal(browser.attrs.get("data-theme"), "light");
  assert.equal(browser.store.get(THEME_KEY), "light", "localStorage is turned back to Light");
  assert.equal(browser.jar.get(THEME_KEY), "light");
  assert.match(browser.setCookies[0], /; Secure$/);

  browser = fakeBrowser({ storage: false, cookie: "salapi-theme=dark" });
  boot(browser);
  assert.equal(browser.attrs.get("data-theme"), "light", "a private window too");

  browser = fakeBrowser({ kept: "light", cookie: "salapi-theme=light" });
  boot(browser);
  assert.equal(browser.setCookies.length, 0, "Light kept: nothing written");

  browser = fakeBrowser({ kept: "dark" });
  boot(browser);
  assert.equal(browser.metas[0].get("content"), THEME_COLOR.light, "the metas wait for hydration (React matches them by content)");
});

test("the boot script survives a browser without matchMedia or storage", () => {
  const browser = fakeBrowser({ cookie: "salapi-theme=device", storage: false });
  runInNewContext(THEME_BOOT_SCRIPT, { document: browser.document, localStorage: browser.localStorage, location: browser.location, window: {} });
  assert.equal(browser.attrs.get("data-theme"), "light");
  assert.doesNotThrow(() => runInNewContext(THEME_BOOT_SCRIPT, {}));
});

test("the server and hydration render Light in You › Appearance, whatever the cookie held", () => {
  function Probe() {
    const { choice, theme } = useThemeChoice();
    return React.createElement("span", null, `${choice}:${theme}`);
  }
  assert.equal(renderToStaticMarkup(React.createElement(Probe)), "<span>light:light</span>");
  for (const choice of ["dark", "device", "light"] as const) {
    assert.equal(renderToStaticMarkup(React.createElement(ThemeChoiceProvider, { choice }, React.createElement(Probe))), "<span>light:light</span>");
  }
});

test("the root layout renders the cookie's theme and runs the boot script under the CSP nonce", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /serverTheme\(\(await cookies\(\)\)\.get\(THEME_KEY\)\?\.value\)/);
  assert.match(layout, /data-theme=\{theme\}/);
  assert.match(layout, /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: THEME_BOOT_SCRIPT \}\} \/>/);
  assert.match(layout, /<ThemeController choice=\{themeChoice\}>/);
  assert.doesNotMatch(layout, /theme-store/, "a Server Component must not import the React store hook");
  assert.match(layout, /colorScheme: device \? "light dark" : theme/);
  const theme = readFileSync(new URL("../lib/ui/theme.ts", import.meta.url), "utf8");
  assert.doesNotMatch(theme, /from "react"/, "lib/ui/theme.ts stays importable by the server layout");
});
