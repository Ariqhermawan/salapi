import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appLinkTarget, foregroundUpdate, hasUnsavedInput, LONG_HIDE_MS, readGuards, routeChangeUpdate, watchAutoUpdate } from "../lib/ui/auto-update.ts";
import { appUpdate } from "../lib/app-update.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const safe = { localPreview: false, pendingAction: false, sheetOpen: false };
const long = LONG_HIDE_MS + 1;

test("update ready + a route change → a full page load of the destination", () => {
  for (const [from, to] of [["/app", "/activity"], ["/app", "/cause/v3-5"], ["/causes", "/donate/v3-5"], ["/donate/v3-5/success", "/app"], ["/you", "/settings/language"]])
    assert.equal(routeChangeUpdate({ ...safe, ready: true, from, to }), "full", `${from} → ${to}`);
});

test("no update → the router's normal client move", () => {
  assert.equal(routeChangeUpdate({ ...safe, ready: false, from: "/app", to: "/activity" }), "client");
  assert.equal(foregroundUpdate({ ...safe, ready: false, hiddenMs: long, path: "/app", unsavedInput: false }), "stay");
});

test("a step inside a task flow and a filter on the same screen stay client moves", () => {
  for (const [from, to] of [["/donate/v3-5", "/donate/v3-5/review"], ["/cause/v3-5", "/donate/v3-5"], ["/send", "/send/success/abc"], ["/organizer/ana/tip", "/organizer/ana/tip/review"], ["/topup", "/topup/qris"]])
    assert.equal(routeChangeUpdate({ ...safe, ready: true, from, to }), "client", `${from} → ${to}`);
  assert.equal(routeChangeUpdate({ ...safe, ready: true, from: "/app", to: "/app", toSearch: new URLSearchParams("cat=Medical") }), "client");
});

test("update ready + back to the front after a long hide on a screen outside a task flow → reload", () => {
  for (const path of ["/app", "/causes", "/activity", "/you", "/organizer/ana"])
    assert.equal(foregroundUpdate({ ...safe, ready: true, hiddenMs: long, path, unsavedInput: false }), "reload", path);
  assert.equal(foregroundUpdate({ ...safe, ready: true, hiddenMs: LONG_HIDE_MS - 1, path: "/app", unsavedInput: false }), "stay", "a short hide waits for a route change");
});

test("in a task flow or with typed input, coming back never reloads (the next route change applies it)", () => {
  for (const path of ["/donate/v3-5/review", "/send", "/topup/qris/pay", "/withdraw", "/organizer/ana/tip", "/create", "/manage/v3-5/edit", "/signin"])
    assert.equal(foregroundUpdate({ ...safe, ready: true, hiddenMs: long, path, unsavedInput: false }), "stay", path);
  assert.equal(foregroundUpdate({ ...safe, ready: true, hiddenMs: long, path: "/campaigns", search: new URLSearchParams("create=1"), unsavedInput: false }), "stay");
  assert.equal(foregroundUpdate({ ...safe, ready: true, hiddenMs: long, path: "/you", unsavedInput: true }), "stay");
});

test("a pending action, an open sheet or the local preview never reloads and never turns a move into a page load", () => {
  for (const guard of [{ pendingAction: true }, { sheetOpen: true }, { localPreview: true }]) {
    const g = { ...safe, ...guard };
    assert.equal(routeChangeUpdate({ ...g, ready: true, from: "/app", to: "/activity" }), "client", JSON.stringify(guard));
    assert.equal(foregroundUpdate({ ...g, ready: true, hiddenMs: long, path: "/app", unsavedInput: false }), "stay", JSON.stringify(guard));
  }
});

type FakeEl = { matches: (s: string) => boolean; getClientRects: () => unknown[]; value?: string; disabled?: boolean; readOnly?: boolean; textContent?: string };
const el = (kinds: string[], extra: Partial<FakeEl> = {}, shown = true): FakeEl =>
  ({ matches: s => kinds.some(kind => s.includes(kind)), getClientRects: () => (shown ? [{}] : []), ...extra });
function doc(map: Record<string, FakeEl[]>, active: FakeEl | null = null) {
  return {
    activeElement: active,
    querySelectorAll: (selector: string) => Object.entries(map).filter(([key]) => selector.includes(key)).flatMap(([, list]) => list),
  } as unknown as Document;
}
const store = (keys: string[]) => ({ length: keys.length, key: (i: number) => keys[i] ?? null });

test("the guards read busy buttons, unresolved submissions and shown sheets from the page", () => {
  assert.deepEqual(readGuards(doc({}), store([]), false), safe);
  assert.equal(readGuards(doc({ 'button[aria-busy="true"]': [el([])] }), store([]), false).pendingAction, true);
  assert.equal(readGuards(doc({}), store(["salapi:testnet:unresolved:v1:cause:5"]), false).pendingAction, true);
  assert.equal(readGuards(doc({ "dialog[open]": [el([])] }), store([]), false).sheetOpen, true);
  assert.equal(readGuards(doc({ '[role="dialog"]': [el([], {}, false)] }), store([]), false).sheetOpen, false, "a hidden dialog does not count");
  assert.equal(readGuards(doc({}), store([]), true).localPreview, true);
});

test("typed input is a focused field or a shown text field that holds something", () => {
  assert.equal(hasUnsavedInput(doc({})), false);
  assert.equal(hasUnsavedInput(doc({}, el(["textarea"]))), true);
  assert.equal(hasUnsavedInput(doc({ textarea: [el(["textarea"], { value: "Hello" })] })), true);
  assert.equal(hasUnsavedInput(doc({ textarea: [el(["textarea"], { value: "  " })] })), false);
  assert.equal(hasUnsavedInput(doc({ textarea: [el(["textarea"], { value: "x", disabled: true })] })), false);
});

test("only a plain click on a link inside the app is taken over", () => {
  const location = { href: "https://salapi.app/app", origin: "https://salapi.app" };
  const anchor = (attrs: Record<string, string>) => ({
    closest: () => ({ hasAttribute: (n: string) => n in attrs, getAttribute: (n: string) => attrs[n] ?? null }),
  });
  const click = (attrs: Record<string, string>, extra = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, target: anchor(attrs), ...extra }) as unknown as MouseEvent;
  assert.equal(appLinkTarget(click({ href: "/activity" }), location)?.pathname, "/activity");
  assert.equal(appLinkTarget(click({ href: "https://example.com/x" }), location), null);
  assert.equal(appLinkTarget(click({ href: "/x", target: "_blank" }), location), null);
  assert.equal(appLinkTarget(click({ href: "/x", download: "" }), location), null);
  assert.equal(appLinkTarget(click({ href: "/x", "aria-disabled": "true" }), location), null);
  assert.equal(appLinkTarget(click({ href: "/activity", class: "sl-tabbar-tab" }), location), null, "a tab asks by itself, once it is lit");
  assert.equal(appLinkTarget(click({ href: "/x" }, { metaKey: true }), location), null);
  assert.equal(appLinkTarget(click({ href: "/x" }, { defaultPrevented: true }), location), null);
});

test("the shell and the tab bar use the rules; the strip and the update check stay as they were", () => {
  const shell = read("../components/AppShell.tsx");
  assert.match(shell, /watchAutoUpdate\(\)/);
  assert.match(shell, /reloadAfterRouteChange\(from, pathname\)/);
  assert.match(shell, /return appUpdate\.apply\(\)/, "the Home strip still updates at once");
  assert.match(read("../components/BottomNav.tsx"), /if \(navigateFreshIfReady\(id\)\) return;\s*\/\/[^\n]*\s*if \(id === "\/create"\) \{ router\.push\(id\); return; \}/);
  const update = read("../lib/app-update.ts");
  assert.match(update, /const EVERY_MS = 15 \* 60_000;/, "no extra polling");
  assert.match(update, /if \(!inFlight\) inFlight = ask\(\)/, "the foreground check shares the watcher's request");
  const rules = read("../lib/ui/auto-update.ts");
  assert.match(rules, /typeof window === "undefined" \|\| isLocalPreview\) return \(\) => \{\};/, "nothing is wired in the local preview");
});

test("back after a long while: the strip never flashes before the automatic reload, and shows when the app stays", async () => {
  // Owner report 11 Dec 2026: the old "Update ready" strip showed for about a second right before the reload.
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, document: g.document, fetch: g.fetch, now: Date.now };
  const session = new Map<string, string>();
  let reloads = 0, now = 1_000_000, build = "e2e-new-1", sheet = false, reading = false;
  const listeners = new Map<string, () => void>();
  const doc = {
    visibilityState: "visible", activeElement: null,
    addEventListener: (type: string, run: () => void) => { listeners.set(type, run); },
    removeEventListener: () => {},
    querySelectorAll: (selector: string) => (sheet && selector.includes("role=\"dialog\"") || reading && selector.includes("update-notes") ? [{ getClientRects: () => [1] }] : []),
  };
  g.window = {
    location: { pathname: "/app", search: "", reload: () => { reloads++; } },
    sessionStorage: { get length() { return session.size; }, key: (i: number) => [...session.keys()][i] ?? null,
      getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => { session.set(k, v); }, removeItem: (k: string) => { session.delete(k); } },
  };
  g.document = doc;
  g.fetch = async () => ({ ok: true, json: async () => ({ version: "v4.2.2", build }) });
  Date.now = () => now;
  const comeBack = async () => {
    doc.visibilityState = "hidden"; listeners.get("visibilitychange")!();
    now += LONG_HIDE_MS + 1_000;
    doc.visibilityState = "visible"; listeners.get("visibilitychange")!();
    for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0));
  };
  const states: string[] = [];
  const stop = appUpdate.subscribe(() => states.push(appUpdate.state()));
  const unwatch = watchAutoUpdate();
  try {
    appUpdate.init({ version: "v4.2.1", build: "e2e-old" });
    await comeBack();
    assert.equal(reloads, 1, "a newer build on Home reloads by itself");
    assert.ok(!states.includes("ready"), `the strip never showed before that reload: ${states.join(", ")}`);

    // An open sheet keeps the app on this build: then the strip shows, once the decision is made.
    states.length = 0; build = "e2e-new-2"; sheet = true;
    await comeBack();
    assert.equal(reloads, 1, "no reload over an open sheet");
    assert.equal(appUpdate.state(), "ready");
    assert.equal(states[0], "hidden", "held while deciding");

    // The card's notes are unfolded: the page stays and the card never blinks, until they are folded again.
    states.length = 0; sheet = false; reading = true;
    await comeBack();
    assert.equal(reloads, 1, "no reload while the notes are read");
    assert.deepEqual(states, [], "the card stays where it is");
    reading = false;
    await comeBack();
    assert.equal(reloads, 2, "folded again, the safe moment works as before");
  } finally {
    stop(); unwatch();
    Object.assign(g, { window: saved.window, document: saved.document, fetch: saved.fetch });
    Date.now = saved.now;
  }
});
