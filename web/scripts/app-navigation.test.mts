import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import { createAppNavigationTracker, safeAppFallback } from "../lib/ui/app-navigation.ts";
import { FLOW_EXITS, planFlowExit, type FlowExit } from "../lib/flow-exit.ts";

const ORIGIN = "https://salapi.example";
const NEXT_STATE = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ["app", "test"] }, custom: "keep" };
class Surface extends EventTarget {
  scrollTop = 0;
  scrollHeight = 2000;
  clientHeight = 700;
  firstElementChild = {};
  campaignListReady = true;
  positions: number[] = [];
  scrollTo({ top }: { top: number }) { this.scrollTop = Math.min(top, this.scrollHeight - this.clientHeight); this.positions.push(top); }
  querySelector(selector: string) { return selector === '[data-testnet-campaign-list-ready="true"]' && this.campaignListReady ? {} : null; }
}
class FakeDocument extends EventTarget {
  main = new Surface();
  getElementById(id: string) { return id === "app-content" ? this.main : null; }
  scroll(top: number) {
    this.main.scrollTop = top;
    const event = new Event("scroll");
    Object.defineProperty(event, "target", { value: this.main });
    this.dispatchEvent(event);
  }
}
function fakeWindow(path = "/", options: { deniedStorage?: boolean; externalPredecessor?: boolean; storage?: Map<string, string>; popup?: boolean } = {}) {
  const target = new EventTarget();
  const document = new FakeDocument();
  const storage = options.storage ?? new Map<string, string>();
  const entries = [{ url: options.externalPredecessor ? "https://outside.example/news" : ORIGIN + path, state: null as unknown }];
  if (options.externalPredecessor) entries.push({ url: ORIGIN + path, state: NEXT_STATE });
  let index = entries.length - 1;
  const win = {
    document, crypto: { randomUUID }, setTimeout: (run: () => void) => run(), requestAnimationFrame: (run: () => void) => run(),
    frameElement: options.popup ? { hasAttribute: (name: string) => name === "data-web-popup" } : null,
    get location() { return new URL(entries[index].url); },
    sessionStorage: {
      getItem(key: string) { if (options.deniedStorage) throw Error("Storage denied"); return storage.get(key) ?? null; },
      setItem(key: string, value: string) { if (options.deniedStorage) throw Error("Storage denied"); storage.set(key, value); },
    },
    addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    history: {
      get state() { return entries[index].state; },
      get length() { return entries.length; },
      pushState(data: unknown, _unused: string, url?: string | URL | null) {
        const destination = new URL(url ?? entries[index].url, entries[index].url);
        if (destination.origin !== new URL(entries[index].url).origin) throw Error("SecurityError");
        entries.splice(index + 1); entries.push({ state: structuredClone(data), url: destination.href }); index++;
      },
      replaceState(data: unknown, _unused: string, url?: string | URL | null) {
        const destination = new URL(url ?? entries[index].url, entries[index].url);
        if (destination.origin !== new URL(entries[index].url).origin) throw Error("SecurityError");
        entries[index] = { state: structuredClone(data), url: destination.href };
      },
      go(delta: number) {
        if (index + delta < 0 || index + delta >= entries.length) return;
        index += delta;
        const event = new Event("popstate");
        Object.defineProperty(event, "state", { value: entries[index].state });
        target.dispatchEvent(event);
      },
    },
  };
  // As instrumentation-client.ts: before every other listener.
  target.addEventListener("popstate", event => (win as { salapiBackStep?: (event: Event) => void }).salapiBackStep?.(event));
  return { win: win as unknown as Window, document, storage, entries, target,
    tracker: () => createAppNavigationTracker(win as unknown as Window) };
}
function commit(context: ReturnType<typeof fakeWindow>, tracker: ReturnType<typeof createAppNavigationTracker>) {
  return tracker.commit(context.win.location.pathname, context.win.location.search.slice(1));
}
function navigate(context: ReturnType<typeof fakeWindow>, tracker: ReturnType<typeof createAppNavigationTracker>, path: string) {
  context.document.dispatchEvent(new Event("click"));
  context.win.history.pushState(NEXT_STATE, "", path);
  return commit(context, tracker);
}

test("cold/external/unknown entry cannot Back out of the app even with browser history", () => {
  for (const externalPredecessor of [true, false]) {
    const context = fakeWindow("/circles/cebu/donate", { externalPredecessor });
    const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
    assert.equal(tracker.canGoBack(), false);
    assert.equal(context.win.history.length, externalPredecessor ? 2 : 1);
    context.win.history.replaceState(NEXT_STATE, "", "/circles/cebu");
    assert.equal(tracker.canGoBack(), false);
    assert.equal(context.win.history.length, externalPredecessor ? 2 : 1);
    stop();
  }
});

test("actual pushes record trusted predecessors while preserving Next flags and caller state", () => {
  const context = fakeWindow("/vaults"); const tracker = context.tracker(); const stop = tracker.start();
  commit(context, tracker);
  const input = structuredClone(NEXT_STATE);
  context.win.history.pushState(input, "", "/circles/cebu");
  assert.equal(tracker.canGoBack(), true);
  assert.deepEqual(input, NEXT_STATE);
  assert.equal(context.win.history.state.__NA, true);
  assert.equal(context.win.history.state.custom, "keep");
  assert.deepEqual(context.win.history.state.__PRIVATE_NEXTJS_INTERNALS_TREE, NEXT_STATE.__PRIVATE_NEXTJS_INTERNALS_TREE);
  assert.equal(commit(context, tracker)?.top, 0);
  assert.equal(context.win.history.length, 2);
  context.win.history.go(-1);
  assert.equal(context.win.location.pathname, "/vaults");
  assert.equal(tracker.canGoBack(), false);
  stop();
});

test("Back/forward restores each entry's scroll and harmless UI selection, new pushes start fresh", () => {
  const context = fakeWindow(); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  tracker.writeView("home-circles", { category: "animalCare", index: 2 });
  context.document.scroll(540);
  const pushed = navigate(context, tracker, "/circles/cebu");
  assert.equal(pushed?.top, 0); assert.equal(pushed?.restore, false);
  assert.equal(tracker.viewSnapshot("home-circles"), "");
  context.document.scroll(180);
  navigate(context, tracker, "/circles/cebu/organizer");
  context.win.history.go(-1);
  assert.deepEqual(commit(context, tracker)?.top, 180);
  context.win.history.go(-1);
  assert.equal(commit(context, tracker)?.top, 540);
  assert.deepEqual(JSON.parse(tracker.viewSnapshot("home-circles")), { category: "animalCare", index: 2 });
  context.win.history.go(1);
  assert.equal(commit(context, tracker)?.top, 180);
  navigate(context, tracker, "/");
  assert.equal(tracker.viewSnapshot("home-circles"), "");
  assert.equal(context.win.history.length, 3, "new push after Back drops the forward branch");
  stop();
});

test("a tap on Home lights its tab for one frame before it steps back to Home, which React draws in one go", () => {
  const context = fakeWindow("/app"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/causes");
  const frames: (() => void)[] = [];
  Object.assign(context.win, { requestAnimationFrame: (run: () => void) => frames.push(run) });
  tracker.openTab("/app", () => assert.fail("Home is stepped back to, not added"));
  tracker.openTab("/app", () => assert.fail("a second tap waits for the first"));
  assert.equal(context.win.location.pathname, "/causes");
  assert.equal(frames.length, 1);
  frames[0]();
  assert.equal(context.win.location.pathname, "/app");
  stop();
});

test("the tab bar brings a visited tab back at the place it was left; a link to the same screen opens at its top", () => {
  const context = fakeWindow("/causes"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  const tab = (path: string) => { let plan: ReturnType<typeof commit> = null; tracker.openTab(path, () => { plan = navigate(context, tracker, path); }); return plan as ReturnType<typeof commit>; };
  context.document.scroll(640);
  assert.deepEqual([tab("/activity")?.top, tab("/causes")?.top], [0, 640], "a tab not visited yet opens at its top");
  // A cause opened from there, then the bar's tab again: still the list where it was.
  assert.equal(navigate(context, tracker, "/organizer/GABC")?.top, 0);
  assert.equal(tab("/causes")?.top, 640);
  tab("/activity");
  assert.equal(navigate(context, tracker, "/causes")?.top, 0, "Home's own link is no tab tap");
  // Left with a filter on, which the tab bar opens without: another list, so its top.
  context.document.scroll(500);
  tab("/activity"); tab("/causes");
  context.win.history.replaceState(NEXT_STATE, "", "/causes?c=Health"); commit(context, tracker);
  context.document.scroll(300);
  tab("/activity");
  assert.equal(tab("/causes")?.top, 0);
  // Asked for, but another screen came first: the wish is not kept for later.
  context.document.scroll(200);
  tracker.openTab("/causes", () => {}); navigate(context, tracker, "/activity");
  assert.equal(navigate(context, tracker, "/causes")?.top, 0);
  stop();
});

// Owner, 28 Dec 2026: from a profile he tapped Home, pressed Back, and stood in the profile again.
test("Home is the ground floor: Back from Home never reopens a screen left long before, and Back from a tab is Home", () => {
  const context = fakeWindow("/app"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  const heard: string[] = []; context.target.addEventListener("popstate", () => heard.push(context.win.location.pathname));
  const pushed: string[] = [];
  const tap = (path: string, keep?: boolean) => tracker.openTab(path, () => { pushed.push(path); navigate(context, tracker, path); }, keep);
  const behind = () => [context.win.location.pathname, ...tracker.ancestors()];
  context.document.scroll(420);
  tap("/activity");
  assert.deepEqual(behind(), ["/activity", "/app"], "the first tab stands on Home");
  navigate(context, tracker, "/organizer/GABC");
  const closed: string[] = []; const drop = tracker.openLayer(() => { closed.push("sheet"); }); drop();
  tap("/app");
  assert.deepEqual([behind(), pushed], [["/app"], ["/activity"]], "Home itself, not another one on top; a closed sheet's entry is passed too");
  assert.equal(commit(context, tracker)?.top, 420, "where it was left");
  assert.equal(tracker.claimBack(), "fallback", "nothing of Salapi's behind Home");
  // From a tab to a tab: the step down to Home is made without anyone hearing of it, so Home is never drawn on the way.
  tap("/activity"); navigate(context, tracker, "/organizer/GABC"); heard.length = 0;
  tap("/causes");
  assert.deepEqual([behind(), heard], [["/causes", "/app"], []]);
  context.win.history.go(-1);
  assert.deepEqual([behind(), heard], [["/app"], ["/app"]], "a Back after it is an ordinary one");
  // A computer's Back walks the pages, as on every website.
  tap("/causes", true); tap("/activity", true); tap("/app", true);
  assert.deepEqual(behind(), ["/app", "/activity", "/causes", "/app"]);
  stop();
  // A shared link: no Home of ours lies behind, so the tab is added as before.
  const link = fakeWindow("/cause/v5-1"), other = link.tracker(), end = other.start(); commit(link, other);
  other.openTab("/app", () => navigate(link, other, "/app"));
  assert.deepEqual([link.win.location.pathname, ...other.ancestors()], ["/app", "/cause/v5-1"]);
  end();
});

// Review of 28 Dec 2026: stepping down to a Home that an earlier page load drew loads Home anew, and the tab tapped was lost with the page.
test("after a page was loaded anew (an update, a stalled tap) the first tab is added on top, and a tap on Home still goes down to it", () => {
  const context = fakeWindow("/app"); const first = context.tracker(); const stop = first.start(); commit(context, first);
  navigate(context, first, "/causes"); stop();
  const tracker = context.tracker(), end = tracker.start(); commit(context, tracker);
  const pushed: string[] = [];
  const tap = (path: string) => tracker.openTab(path, () => { pushed.push(path); navigate(context, tracker, path); });
  tap("/activity");
  assert.deepEqual([pushed, context.win.location.pathname, ...tracker.ancestors()], [["/activity"], "/activity", "/causes", "/app"]);
  tap("/app");
  assert.deepEqual([pushed, context.win.location.pathname, ...tracker.ancestors()], [["/activity"], "/app"]);
  end();
});

test("a screen first drawn knows whether the tab bar brings it back further down, before the address is its own", () => {
  const context = fakeWindow("/app"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  const drawn: boolean[] = [];
  const tap = (path: string) => tracker.openTab(path, () => { drawn.push(tracker.isReturn(path)); navigate(context, tracker, path); });
  tap("/causes"); context.document.scroll(700);
  tap("/app"); commit(context, tracker);
  assert.equal(tracker.isReturn(), true, "Home, stepped down to");
  tap("/causes"); context.document.scroll(0);
  tap("/activity"); tap("/causes");
  assert.deepEqual(drawn, [false, true, false, false], "left at 700, then at its top");
  stop();
});

test("only Back, Forward and a reload count as a return; a new screen or a restarted tracker does not", () => {
  const context = fakeWindow(); const tracker = context.tracker(); let stop = tracker.start();
  assert.equal(tracker.isReturn(), false, "a link opened in a new page");
  stop(); stop = tracker.start();
  assert.equal(tracker.isReturn(), false, "React mounts the effect twice in development");
  commit(context, tracker);
  navigate(context, tracker, "/circles/cebu");
  assert.equal(tracker.isReturn(), false);
  context.win.history.go(-1);
  assert.equal(tracker.isReturn(), true);
  navigate(context, tracker, "/circles/cebu");
  assert.equal(tracker.isReturn(), false, "the next screen is new, also right after a Back");
  stop();
  const reloaded = context.tracker(); stop = reloaded.start();
  assert.equal(reloaded.isReturn(), true, "a reload");
  stop();
});

test("Testnet campaign page count is harmless per-entry state and survives Back/forward", () => {
  const context = fakeWindow("/campaigns"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  tracker.writeView("testnet-campaigns", { pages: 2 });
  assert.equal(tracker.viewSnapshot("testnet-campaigns"), '{"pages":2}');
  navigate(context, tracker, "/campaigns?id=16");
  assert.equal(tracker.viewSnapshot("testnet-campaigns"), "", "detail entry must not inherit list pagination");
  context.win.history.go(-1);
  assert.equal(commit(context, tracker)?.restore, true);
  assert.equal(tracker.viewSnapshot("testnet-campaigns"), '{"pages":2}', "return restores the list entry's loaded-page count");
  context.win.history.go(1);
  assert.equal(tracker.viewSnapshot("testnet-campaigns"), "");

  for (const invalid of [{ pages: -1 }, { pages: 1.5 }, { pages: 101 }, { pages: 2, balance: 1 }])
    tracker.writeView("testnet-campaigns", invalid);
  assert.equal(tracker.viewSnapshot("testnet-campaigns"), "");
  stop();
});

test("replace keeps the previous entry, does not add a parent/detail back loop", () => {
  const context = fakeWindow(); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/arisan");
  navigate(context, tracker, "/arisan/room1");
  context.win.history.replaceState(NEXT_STATE, "", "/arisan"); commit(context, tracker);
  assert.equal(context.win.history.length, 3);
  context.win.history.go(-1);
  assert.equal(context.win.location.pathname, "/arisan");
  context.win.history.go(-1);
  assert.equal(context.win.location.pathname, "/");
  assert.equal(tracker.canGoBack(), false);
  stop();
});

test("same-route query/hash entries and POP still have unique history identities", () => {
  const context = fakeWindow("/circles"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  context.document.scroll(300);
  navigate(context, tracker, "/circles?sort=recent");
  context.document.scroll(100);
  const before = tracker.entrySnapshot();
  context.win.history.replaceState(NEXT_STATE, "", "/circles?sort=goal#causes");
  assert.notEqual(tracker.entrySnapshot(), before);
  assert.equal(commit(context, tracker)?.top, 0);
  context.win.history.go(-1);
  assert.equal(commit(context, tracker)?.top, 300);
  navigate(context, tracker, "/circles");
  context.win.history.go(-1);
  assert.equal(commit(context, tracker)?.restore, true, "same URL POP still restores");
  stop();
});

test("repeated Next tree replaces neither erase custom navigation data nor reset scroll", () => {
  const context = fakeWindow(); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/circles"); tracker.writeView("circles-discovery", { category: "medical", sort: "recent" });
  context.document.scroll(220);
  const before = tracker.entrySnapshot();
  context.win.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: "updated" } }, "", "/circles");
  assert.equal(tracker.entrySnapshot(), before);
  assert.equal(commit(context, tracker), null);
  assert.equal(tracker.canGoBack(), true);
  assert.equal(tracker.viewSnapshot("circles-discovery"), '{"category":"medical","sort":"recent"}');
  stop();
});

test("a reload restores registered current entry, predecessor, UI state and scroll without URL secrets", () => {
  const context = fakeWindow(); let tracker = context.tracker(); let stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/circles?code=AUTH_SECRET&amount=123456&recipient=PRIVATE_WALLET");
  tracker.writeView("circles-discovery", { category: "education", sort: "recent" }); context.document.scroll(260);
  context.win.dispatchEvent(new Event("pagehide")); stop();
  const stored = [...context.storage.values()].join("");
  for (const secret of ["AUTH_SECRET", "123456", "PRIVATE_WALLET", "?code="]) assert.equal(stored.includes(secret), false);
  tracker = context.tracker(); stop = tracker.start();
  assert.equal(tracker.canGoBack(), true);
  assert.equal(commit(context, tracker)?.top, 260);
  assert.equal(tracker.viewSnapshot("circles-discovery"), '{"category":"education","sort":"recent"}');
  stop();
});

test("storage denial retains safe in-memory behavior and StrictMode restart", () => {
  const context = fakeWindow("/vaults", { deniedStorage: true }); const tracker = context.tracker();
  let stop = tracker.start(); commit(context, tracker); navigate(context, tracker, "/circles");
  tracker.writeView("circles-discovery", { category: "medical", sort: "recent" }); stop(); stop();
  stop = tracker.start(); assert.equal(tracker.canGoBack(), true);
  assert.equal(tracker.viewSnapshot("circles-discovery"), '{"category":"medical","sort":"recent"}');
  navigate(context, tracker, "/circles/cebu"); context.win.history.go(-1);
  assert.equal(context.win.location.pathname, "/circles"); stop();
});

test("StrictMode/multiple owners clean up only their own wrapper and listeners", () => {
  const context = fakeWindow(); const tracker = context.tracker(); const original = context.win.history.pushState;
  const stop1 = tracker.start(), installed = context.win.history.pushState; const stop2 = tracker.start();
  stop1(); assert.equal(context.win.history.pushState, installed);
  stop2(); assert.equal(context.win.history.pushState, original);
  const stop3 = tracker.start();
  const captured = context.win.history.pushState;
  const later = (data: unknown, unused: string, url?: string | URL | null) => captured.call(context.win.history, data, unused, url);
  context.win.history.pushState = later;
  stop3(); assert.equal(context.win.history.pushState, later);
  const stop4 = tracker.start(); commit(context, tracker); navigate(context, tracker, "/send");
  assert.equal(context.win.history.length, 2, "wrapper chain does not recurse/double push");
  assert.equal(tracker.canGoBack(), true); stop4();
});

test("unknown/tampered metadata cannot create a trusted predecessor", () => {
  const context = fakeWindow(); const nativePush = context.win.history.pushState; const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/vaults");
  const nativeReplace = context.entries[1];
  nativeReplace.state = { ...NEXT_STATE, __salapiNavigation: { version: 1, session: "tampered-session-000000", entry: "tampered-entry-000000" } };
  assert.equal(tracker.canGoBack(), false);
  nativePush.call(context.win.history, NEXT_STATE, "", "/circles");
  context.win.history.go(-1);
  assert.equal(tracker.canGoBack(), false);
  assert.equal(commit(context, tracker)?.top, 0, "unknown POP starts a safe fresh entry");
  stop();
});

test("bounded registry evicts old predecessors conservatively and rejects malformed persisted data", () => {
  const context = fakeWindow(); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  for (let i = 0; i < 80; i++) navigate(context, tracker, `/circles/example${i}`);
  const raw = [...context.storage.values()][0];
  assert.equal(JSON.parse(raw).entries.length, 60);
  for (let i = 0; i < 59; i++) context.win.history.go(-1);
  assert.equal(tracker.canGoBack(), false, "pruned predecessor is not assumed safe"); stop();
  const data = JSON.parse(raw); data.entries[0].scroll = -100;
  context.storage.set("salapi-navigation-v1", JSON.stringify(data));
  const second = context.tracker(); const stopSecond = second.start(); assert.equal(second.canGoBack(), false); stopSecond();
});

test("only allowlisted harmless UI fields can be persisted or observed", async () => {
  const context = fakeWindow(); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  let changes = 0; const unsubscribe = tracker.subscribe(() => changes++);
  tracker.writeView("home-circles", { category: "animalCare", index: 1 });
  const snapshot = tracker.viewSnapshot("home-circles"); assert.equal(changes, 0, "listeners are deferred beyond the current commit");
  await Promise.resolve(); assert.equal(changes, 1);
  for (const forbidden of [{ amount: 500 }, { balance: 900 }, { email: "private" }, { category: "medical", kyc: true }, { index: -1 }, { index: NaN }, { index: 1.2 }, { category: "x".repeat(600) }]) tracker.writeView("home-circles", forbidden);
  tracker.writeView("financial-form", { amount: 500 }); tracker.writeView("circles-discovery", { index: 2 });
  await Promise.resolve();
  assert.equal(tracker.viewSnapshot("home-circles"), snapshot); assert.equal(changes, 1);
  tracker.writeView("home-circles", { category: "animalCare", index: 1 }); await Promise.resolve(); assert.equal(changes, 1, "stable serialized snapshots");
  unsubscribe(); tracker.writeView("home-circles", { category: "education", index: 0 }); await Promise.resolve(); assert.equal(changes, 1);
  stop();
});

test("Next insertion-effect history replacement never synchronously invokes an updating subscriber", async () => {
  const context = fakeWindow("/arisan/join"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  await Promise.resolve();
  let inInsertionEffect = false;
  let notifications = 0;
  const unsubscribe = tracker.subscribe(() => {
    assert.equal(inInsertionEffect, false, "React updates must not be scheduled from Next's insertion effect");
    notifications++;
  });
  const before = tracker.entrySnapshot();
  inInsertionEffect = true;
  context.win.history.replaceState(NEXT_STATE, "", "/arisan/1");
  assert.notEqual(tracker.entrySnapshot(), before, "history snapshot updates immediately");
  assert.equal(commit(context, tracker)?.top, 0, "scroll plan is available without waiting for subscribers");
  assert.equal(tracker.canGoBack(), false, "cold invite replacement must not invent a predecessor");
  assert.equal(notifications, 0);
  inInsertionEffect = false;
  await Promise.resolve();
  assert.equal(notifications, 1);
  unsubscribe(); stop();
});

test("a same-screen view change keeps the scroll; any other query replace still starts at the top", () => {
  const context = fakeWindow("/organizer/ana"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  context.document.scroll(400);
  const before = tracker.entrySnapshot();
  tracker.replaceView("/organizer/ana?tab=activity");
  assert.equal(context.win.location.search, "?tab=activity");
  assert.equal(tracker.entrySnapshot(), before, "the same entry, nothing to commit");
  assert.equal(commit(context, tracker), null, "no plan: the page stays where it is");
  context.win.history.replaceState(NEXT_STATE, "", "/organizer/ana?tab=trust");
  assert.equal(commit(context, tracker)?.top, 0, "a plain replace still resets");
  stop();
});

test("a turn's start, history and view writes coalesce into one notification of the latest synchronous state", async () => {
  const context = fakeWindow("/"); const tracker = context.tracker();
  const observed: { entry: string; view: string }[] = [];
  const unsubscribe = tracker.subscribe(() => observed.push({ entry: tracker.entrySnapshot(), view: tracker.viewSnapshot("circles-discovery") }));
  const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/circles");
  context.win.history.replaceState(NEXT_STATE, "", "/circles?sort=recent");
  tracker.writeView("circles-discovery", { category: "medical", sort: "recent" });
  tracker.writeView("circles-discovery", { category: "education", sort: "goal" });
  const latest = { entry: tracker.entrySnapshot(), view: '{"category":"education","sort":"goal"}' };
  assert.equal(tracker.viewSnapshot("circles-discovery"), latest.view); assert.equal(tracker.canGoBack(), true);
  assert.deepEqual(observed, []);
  await Promise.resolve(); assert.deepEqual(observed, [latest]);
  context.win.history.replaceState(NEXT_STATE, "", "/circles?sort=recent");
  tracker.writeView("circles-discovery", { category: "education", sort: "goal" });
  await Promise.resolve(); assert.deepEqual(observed, [latest], "same URL/tree and stable views do not republish");
  unsubscribe(); stop();
});

test("Back claims and POP reset remain synchronous while subscriber delivery is pending", async () => {
  const context = fakeWindow("/"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  let notifications = 0; const unsubscribe = tracker.subscribe(() => notifications++);
  navigate(context, tracker, "/arisan"); navigate(context, tracker, "/arisan/join");
  assert.equal(tracker.claimBack(), "back"); assert.equal(tracker.claimBack(), "pending");
  context.win.history.go(-1); assert.equal(tracker.claimBack(), "back", "confirmed POP immediately releases the prior claim");
  assert.equal(tracker.claimBack(), "pending");
  context.win.history.go(-1); assert.equal(tracker.claimBack(), "fallback", "root boundary remains protected before the microtask");
  assert.equal(notifications, 0);
  await Promise.resolve(); assert.equal(notifications, 1);
  unsubscribe(); stop();
});

test("unsubscribe before delivery or during an earlier subscriber callback suppresses the removed listener", async () => {
  const context = fakeWindow("/"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker); await Promise.resolve();
  let removedCalls = 0; let liveCalls = 0;
  const removed = tracker.subscribe(() => removedCalls++);
  tracker.writeView("home-circles", { category: "medical", index: 1 }); removed();
  await Promise.resolve(); assert.equal(removedCalls, 0);
  let unsubscribeSecond = () => {};
  const first = tracker.subscribe(() => { liveCalls++; unsubscribeSecond(); });
  unsubscribeSecond = tracker.subscribe(() => removedCalls++);
  tracker.writeView("home-circles", { category: "education", index: 2 });
  await Promise.resolve(); assert.equal(liveCalls, 1); assert.equal(removedCalls, 0);
  first(); stop();
});

test("final cleanup cancels queued notifications and StrictMode restart publishes only the new generation", async () => {
  const context = fakeWindow("/"); const tracker = context.tracker(); let notifications = 0;
  const unsubscribe = tracker.subscribe(() => notifications++);
  const stop = tracker.start(); navigate(context, tracker, "/circles"); stop();
  await Promise.resolve(); assert.equal(notifications, 0, "detached owners cannot deliver an already queued update");
  const stopRestart = tracker.start();
  tracker.writeView("circles-discovery", { category: "medical", sort: "recent" });
  await Promise.resolve(); assert.equal(notifications, 1, "restart's writes share one live delivery");
  const stopSecondOwner = tracker.start(); navigate(context, tracker, "/vaults"); stopRestart();
  await Promise.resolve(); assert.equal(notifications, 2, "one remaining owner keeps its queued delivery");
  navigate(context, tracker, "/settings"); stopSecondOwner();
  await Promise.resolve(); assert.equal(notifications, 2, "last owner cleanup cancels its pending delivery");
  unsubscribe();
});

test("fallback URL normalization rejects external/open-redirect/scheme/control paths", () => {
  for (const value of ["https://evil.example", "//evil.example", "javascript:alert(1)", "/\\evil.example", "/%5Cevil.example", "/%2F%2Fevil.example", "/%252F%252Fevil.example", "/x\nfoo", "/%0Aevil", "/auth/callback?code=token", "/tx/private", "/bad%ZZ", "/%2e%2e//evil.example"]) assert.equal(safeAppFallback(value), "/app", value);
  assert.equal(safeAppFallback("/"), "/app");
  assert.equal(safeAppFallback("/vaults"), "/vaults");
  assert.equal(safeAppFallback("/circles/cebu?tab=story#proof"), "/circles/cebu?tab=story#proof");
});

test("useGoBack calls true Back only for trusted history; direct fallback uses replace, never push", () => {
  let trusted = false;
  const calls: string[] = [];
  const { useGoBack } = appRequire({ stubs: {
    "next/navigation": { useRouter: () => ({ back: () => calls.push("back"), replace: (path: string) => calls.push(`replace:${path}`), push: () => { throw Error("Fallback must not push"); } }) },
    "@/lib/ui/app-navigation": { claimAppBack: () => trusted ? "back" : "fallback" },
  } })<{ useGoBack(path: string): () => void }>("@/lib/ui/useGoBack");
  const goBack = useGoBack("/vaults"); goBack(); trusted = true; goBack();
  assert.deepEqual(calls, ["replace:/vaults", "back"]);
  trusted = false; useGoBack("//evil.example")(); assert.equal(calls.at(-1), "replace:/app");
});

test("async rapid header Back claims only one traversal and stops at the in-app boundary", () => {
  const context = fakeWindow("/", { externalPredecessor: true }); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/circles");
  const traversals: (() => void)[] = [];
  const replacements: string[] = [];
  const { useGoBack } = appRequire({ stubs: {
    "@/lib/ui/app-navigation": { claimAppBack: tracker.claimBack },
    "next/navigation": { useRouter: () => ({ back() { traversals.push(() => context.win.history.go(-1)); }, replace(path: string) { replacements.push(path); context.win.history.replaceState(NEXT_STATE, "", path); } }) },
  } })<{ useGoBack(path: string): () => void }>("@/lib/ui/useGoBack");
  const click = useGoBack("/");
  click(); click();
  assert.equal(traversals.length, 1, "second click before async popstate is ignored");
  assert.deepEqual(replacements, [], "pending is not a fallback replacement");
  traversals.shift()!(); commit(context, tracker);
  assert.equal(context.win.location.pathname, "/");
  click();
  assert.equal(traversals.length, 0, "root has no trusted predecessor, cannot leave app");
  assert.deepEqual(replacements, ["/app"]);
  assert.equal(context.win.location.pathname, "/app");
  assert.equal(context.win.location.origin, ORIGIN);
  navigate(context, tracker, "/vaults"); click(); assert.equal(traversals.length, 1, "new transition clears the earlier claim");
  stop();
});

test("Back claim resets on successful push/replace/pop and final tracker cleanup", () => {
  const context = fakeWindow(); const tracker = context.tracker(); let stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/circles"); assert.equal(tracker.claimBack(), "back"); assert.equal(tracker.claimBack(), "pending");
  context.win.history.replaceState({ ...NEXT_STATE, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: "rerender" } }, "", "/circles");
  assert.equal(tracker.claimBack(), "pending", "same-URL Next tree replace must not unlock async Back");
  context.win.history.replaceState(NEXT_STATE, "", "/vaults"); commit(context, tracker); assert.equal(tracker.claimBack(), "back");
  navigate(context, tracker, "/settings"); assert.equal(tracker.claimBack(), "back");
  context.win.history.go(-1); commit(context, tracker); assert.equal(tracker.claimBack(), "back");
  stop(); stop = tracker.start(); assert.equal(tracker.claimBack(), "back"); stop();
});

test("Next-style wrapper installed before or after tracker preserves router internals", () => {
  for (const nextFirst of [true, false]) {
    const context = fakeWindow();
    const patchNext = () => {
      const original = context.win.history.pushState;
      context.win.history.pushState = function(data, unused, url) {
        if (data?.__NA || data?._N) return original.call(this, data, unused, url);
        return original.call(this, { ...data, __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: NEXT_STATE.__PRIVATE_NEXTJS_INTERNALS_TREE }, unused, url);
      };
    };
    if (nextFirst) patchNext();
    const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
    if (!nextFirst) patchNext();
    context.win.history.pushState(null, "", "/circles");
    assert.equal(tracker.canGoBack(), true); assert.equal(context.win.history.state.__NA, true);
    assert.deepEqual(context.win.history.state.__PRIVATE_NEXTJS_INTERNALS_TREE, NEXT_STATE.__PRIVATE_NEXTJS_INTERNALS_TREE);
    context.win.history.go(-1); assert.equal(tracker.canGoBack(), false); stop();
  }
});

test("persisted registry is sanitized, unexpected account fields never get re-persisted", () => {
  const context = fakeWindow(); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker); stop();
  const value = JSON.parse(context.storage.get("salapi-navigation-v1")!);
  value.account = "ACCOUNT_SECRET"; value.entries[0].wallet = "WALLET_SECRET";
  context.storage.set("salapi-navigation-v1", JSON.stringify(value));
  const second = context.tracker(); const stopSecond = second.start();
  assert.equal(context.storage.get("salapi-navigation-v1")?.includes("SECRET"), false); stopSecond();
});

function scrollComponent(path = "/", context = fakeWindow(path)) {
  const tracker = context.tracker();
  const frames = new Map<number, () => void>(), timers = new Map<number, () => void>();
  let sequence = 0, cursor = 0;
  type Effect = { dependencies: readonly unknown[]; callback: () => (() => void) | void; cleanup?: () => void };
  const hooks: unknown[] = [], scheduled: Effect[] = [];
  const observers: { active: boolean; callback: () => void }[] = [];
  const mutations: { active: boolean; callback: () => void }[] = [];
  Object.assign(context.win, { setTimeout: (callback: () => void) => { const id = ++sequence; timers.set(id, callback); return id; } });
  const { default: AppScrollReset } = appRequire({ globals: {
    document: context.document, window: context.win,
    requestAnimationFrame: (callback: () => void) => { const id = ++sequence; frames.set(id, callback); return id; },
    cancelAnimationFrame: (id: number) => frames.delete(id), clearTimeout: (id: number) => timers.delete(id),
    ResizeObserver: class {
      observation: { active: boolean; callback: () => void };
      constructor(callback: () => void) { this.observation = { active: false, callback }; observers.push(this.observation); }
      observe() { this.observation.active = true; }
      disconnect() { this.observation.active = false; }
    },
    MutationObserver: class {
      observation: { active: boolean; callback: () => void };
      constructor(callback: () => void) { this.observation = { active: false, callback }; mutations.push(this.observation); }
      observe() { this.observation.active = true; }
      disconnect() { this.observation.active = false; }
    },
  }, stubs: {
    "next/navigation": { usePathname: () => context.win.location.pathname, useSearchParams: () => new URLSearchParams(context.win.location.search) },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/ui/app-navigation": {
      commitAppNavigation: tracker.commit, getNavigationEntrySnapshot: tracker.entrySnapshot,
      installAppNavigation: tracker.start, subscribeNavigationViewState: tracker.subscribe,
    },
    react: {
      useSyncExternalStore(_subscribe: unknown, snapshot: () => string) { cursor++; return snapshot(); },
      useRef(initial: unknown) { const key = cursor++; return hooks[key] ??= { current: initial }; },
      useEffect(callback: () => (() => void) | void, dependencies: readonly unknown[]) {
        const key = cursor++, previous = hooks[key] as Effect | undefined;
        if (previous && dependencies.length === previous.dependencies.length && dependencies.every((item, index) => Object.is(item, previous.dependencies[index]))) return;
        previous?.cleanup?.(); const effect = { callback, dependencies }; hooks[key] = effect; scheduled.push(effect);
      },
    },
  } })<{ default(): void }>("@/components/AppScrollReset");
  return { ...context, tracker, frames, timers, observers, mutations,
    render() { cursor = 0; AppScrollReset(); for (const effect of scheduled.splice(0)) effect.cleanup = effect.callback() ?? undefined; },
    unmount() { for (const hook of hooks) (hook as Effect | undefined)?.cleanup?.(); },
    grow(height: number) { context.document.main.scrollHeight = height; for (const observer of observers) if (observer.active) observer.callback(); for (const observer of mutations) if (observer.active) observer.callback(); },
    mutate(height: number) { context.document.main.scrollHeight = height; for (const observer of mutations) if (observer.active) observer.callback(); },
  };
}

test("actual AppScrollReset tops new routes but restores POP scroll once content is tall enough", () => {
  const component = scrollComponent(); component.render(); component.render();
  component.document.scroll(820);
  component.win.history.pushState(NEXT_STATE, "", "/circles"); component.render();
  assert.equal(component.document.main.positions.at(-1), 0);
  component.win.history.go(-1); component.document.main.scrollHeight = 800; component.document.main.scrollTop = 100; component.render();
  assert.equal(component.document.main.positions.at(-1), 0, "a short loading screen must not consume the saved position");
  assert.equal(component.document.main.scrollTop, 100, "the restoration waits for enough content height");
  assert.equal(component.observers.some((observer) => observer.active), true);
  component.grow(2000);
  assert.equal(component.document.main.scrollTop, 820);
  assert.equal(component.frames.size, 0, "successful restoration cancels the queued RAF");
  assert.equal(component.timers.size, 0);
  component.unmount();
});

test("a screen's kept place is its own: none while Back is already on its way to another page", () => {
  const context = fakeWindow("/causes"), tracker = context.tracker(), stop = tracker.start(); commit(context, tracker);
  context.document.scroll(5000);
  navigate(context, tracker, "/app"); context.document.scroll(300);
  assert.equal(tracker.returnPlace("/app"), 0, "opened, not returned to");
  context.win.history.go(-1);
  assert.equal(tracker.returnPlace("/app"), 0, "Home is still drawn, but the place is Donate's");
  assert.equal(tracker.returnPlace("/causes"), 5000);
  context.win.history.go(1);
  assert.equal(tracker.returnPlace("/app"), 300);
  stop();
});

// 2 Jan 2027: Donate came back to its scroll place on All causes, so other cards stood there than the ones left.
test("the category chosen in Donate comes back with its place: on Back, on a reload and on the tab bar's way back, never on a new visit", () => {
  const context = fakeWindow("/causes"); let tracker = context.tracker(), stop = tracker.start(); commit(context, tracker);
  const view = () => tracker.viewSnapshot("donate"), education = '{"category":"education"}';
  tracker.writeView("donate", { category: "education" }); context.document.scroll(700);
  navigate(context, tracker, "/activity");
  assert.equal(view(), "", "another screen has none of it");
  context.win.history.go(-1);
  assert.equal(view(), education); assert.equal(commit(context, tracker)?.top, 700);
  navigate(context, tracker, "/activity");
  tracker.openTab("/causes", () => navigate(context, tracker, "/causes"), true);
  assert.equal(view(), education, "the tab bar keeps the place, so the view too");
  tracker.writeView("donate", { category: "all" });
  context.win.history.go(-2);
  assert.equal(view(), education, "each visit has its own");
  context.win.dispatchEvent(new Event("pagehide")); stop();
  tracker = context.tracker(); stop = tracker.start();
  assert.equal(view(), education);
  navigate(context, tracker, "/causes");
  assert.equal(view(), "", "a link opens Donate whole");
  tracker.writeView("donate", { category: "Care & meals" }); tracker.writeView("donate", { search: "my own words" });
  assert.equal(view(), "", "only a category's address form is kept, never what was typed");
  stop();
});

// 30 Dec 2026: on a load the tracker starts in this component's own first effect, which draws it again at once; that ended the
// wait for a saved place further down than what the page first shows (a reload in Donate, under the web Home).
test("actual AppScrollReset keeps waiting for a reload's place when it is drawn again", () => {
  const context = fakeWindow("/app"), before = scrollComponent("/app", context); before.render(); before.render(); before.document.scroll(2000); before.unmount();
  const component = scrollComponent("/app", context);
  component.document.main.scrollHeight = 1500; component.document.main.scrollTop = 0;
  component.render(); component.render();
  assert.equal(component.document.main.scrollTop, 0);
  component.grow(8000);
  assert.equal(component.document.main.scrollTop, 2000);
  component.unmount();
});

test("actual AppScrollReset restores after async list DOM mutations even without a wrapper resize", () => {
  const component = scrollComponent(); component.render(); component.render(); component.document.scroll(760);
  component.win.history.pushState(NEXT_STATE, "", "/campaigns?id=20"); component.render();
  component.win.history.go(-1); component.document.main.scrollHeight = 700; component.document.main.scrollTop = 0; component.render();
  assert.equal(component.document.main.scrollTop, 0);
  component.mutate(1800);
  assert.equal(component.document.main.scrollTop, 760);
  assert.equal(component.mutations.some(observer => observer.active), false);
  component.unmount();
});

test("actual AppScrollReset waits for Testnet campaign pages before restoring over a taller detail screen", () => {
  const component = scrollComponent("/campaigns?mode=testnet");
  component.render(); component.render(); component.document.scroll(2091);
  component.win.history.pushState(NEXT_STATE, "", "/campaigns?id=20"); component.render();
  component.document.main.scrollHeight = 4000;
  component.win.history.go(-1);
  component.document.main.scrollTop = 0;
  component.document.main.campaignListReady = false;
  component.render();
  assert.equal(component.document.main.scrollTop, 0, "old detail height must not satisfy the list restoration plan");
  component.document.main.campaignListReady = true;
  component.mutate(4000);
  assert.equal(component.document.main.scrollTop, 2091, "restore once the saved Testnet list is ready");
  component.unmount();
});

test("actual AppScrollReset stops waiting restoration on wheel/touch/key/pointer input or unmount", () => {
  for (const input of ["wheel", "touchstart", "pointerdown", "keydown", "unmount"]) {
    const component = scrollComponent(); component.render(); component.render(); component.document.scroll(850);
    component.win.history.pushState(NEXT_STATE, "", "/circles"); component.render();
    component.win.history.go(-1); component.document.main.scrollHeight = 800; component.render();
    // On the window: the menu stands outside the page (30 Dec 2026: a tap on Home there, then Donate came and threw the reader down).
    if (input === "unmount") component.unmount(); else component.win.dispatchEvent(new Event(input));
    const calls = component.document.main.positions.length;
    component.grow(2000);
    assert.equal(component.document.main.positions.length, calls, input);
    assert.equal(component.frames.size, 0); assert.equal(component.timers.size, 0);
    component.unmount();
  }
});

// ---- Leaving a finished flow (prototype `replace: true` hand-offs, `comeBack`, `useBack`) ----
// The test drives the real tracker over a fake History and runs `planFlowExit` exactly as `useExitFlow` does: pop
// `back` entries, then replace when the plan says so. Back is `claimBack` + go(-1), as `useGoBack` does.
function exitFlow(context: ReturnType<typeof fakeWindow>, tracker: ReturnType<typeof createAppNavigationTracker>, exit: FlowExit) {
  const plan = planFlowExit(tracker.ancestors(), exit);
  if (plan.back > 0) { assert.equal(tracker.claimBack(), "back"); context.win.history.go(-tracker.stepsBack(plan.back)); }
  const wanted = new URL(exit.dest, ORIGIN);
  if (plan.then === "replace" || wanted.search && wanted.search !== context.win.location.search)
    context.win.history.replaceState(NEXT_STATE, "", exit.dest);
  return plan;
}
function back(context: ReturnType<typeof fakeWindow>, tracker: ReturnType<typeof createAppNavigationTracker>) {
  const decision = tracker.claimBack();
  if (decision === "back") context.win.history.go(-1);
  return decision;
}
const where = (context: ReturnType<typeof fakeWindow>) => context.win.location.pathname + context.win.location.search;
const tx = "a".repeat(64);

test("donate Done collapses Amount, Review and Success into the cause; Back returns to where Donate was opened", () => {
  const context = fakeWindow("/causes"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/cause/v2-4");
  navigate(context, tracker, "/donate/v2-4");
  context.win.history.replaceState(NEXT_STATE, "", "/donate/v2-4?amount=5"); // typing keeps one Amount entry
  navigate(context, tracker, "/donate/v2-4/review?amount=5");
  context.win.history.replaceState(NEXT_STATE, "", `/donate/v2-4/success?tx=${tx}`); // Review → Success replaces
  assert.deepEqual(tracker.ancestors(), ["/donate/v2-4", "/cause/v2-4", "/causes"]);
  assert.deepEqual(exitFlow(context, tracker, FLOW_EXITS.donate("4")), { back: 2, then: "arrive" });
  assert.equal(where(context), "/cause/v2-4");
  assert.equal(back(context, tracker), "back");
  assert.equal(where(context), "/causes");
  assert.equal(context.entries.length, 4); // the popped steps stay only as forward entries until the next push
  stop();
});

test("before the fix, replacing Success with the cause left Amount behind the cause", () => {
  const context = fakeWindow("/causes"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/cause/v2-4"); navigate(context, tracker, "/donate/v2-4"); navigate(context, tracker, "/donate/v2-4/review");
  context.win.history.replaceState(NEXT_STATE, "", `/donate/v2-4/success?tx=${tx}`);
  context.win.history.replaceState(NEXT_STATE, "", "/cause/v2-4"); // the old <Link href=cause replace>
  back(context, tracker);
  assert.equal(where(context), "/donate/v2-4");
  stop();
});

test("donate opened from Home (or a peek) ends on the cause, and Back from the cause returns Home", () => {
  const context = fakeWindow("/app"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/donate/v2-4");
  navigate(context, tracker, "/donate/v2-4/review");
  context.win.history.replaceState(NEXT_STATE, "", `/donate/v2-4/success?tx=${tx}`);
  assert.deepEqual(exitFlow(context, tracker, FLOW_EXITS.donate("4")), { back: 1, then: "replace" });
  assert.equal(where(context), "/cause/v2-4");
  back(context, tracker);
  assert.equal(where(context), "/app");
  stop();
});

test("a guest's sign-in detour and a cold donate link never stay behind the cause", () => {
  // The gate replaced Donate with Sign in; signing in replaced Sign in with Amount (router/location replace).
  const context = fakeWindow("/causes"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/cause/v2-4");
  navigate(context, tracker, "/signin");
  context.win.history.replaceState(NEXT_STATE, "", "/donate/v2-4");
  navigate(context, tracker, "/donate/v2-4/review");
  context.win.history.replaceState(NEXT_STATE, "", `/donate/v2-4/success?tx=${tx}`);
  exitFlow(context, tracker, FLOW_EXITS.donate("4"));
  assert.equal(where(context), "/cause/v2-4");
  back(context, tracker);
  assert.equal(where(context), "/causes");
  stop();

  const cold = fakeWindow("/donate/v2-4"); const coldTracker = cold.tracker(); const stopCold = coldTracker.start(); commit(cold, coldTracker);
  navigate(cold, coldTracker, "/donate/v2-4/review");
  cold.win.history.replaceState(NEXT_STATE, "", `/donate/v2-4/success?tx=${tx}`);
  assert.deepEqual(exitFlow(cold, coldTracker, FLOW_EXITS.donate("4")), { back: 1, then: "replace" });
  assert.equal(where(cold), "/cause/v2-4");
  assert.equal(coldTracker.canGoBack(), false); // Back then uses the cause's own fallback (/causes)
  stopCold();
});

test("Review → Amount goes back to the amount entry instead of stacking a second Amount", () => {
  const context = fakeWindow("/cause/v2-4"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/donate/v2-4");
  context.win.history.replaceState(NEXT_STATE, "", "/donate/v2-4?amount=5");
  navigate(context, tracker, "/donate/v2-4/review?amount=5");
  assert.deepEqual(exitFlow(context, tracker, FLOW_EXITS.donateAmount("4", "/donate/v2-4?amount=5")), { back: 1, then: "arrive" });
  assert.equal(where(context), "/donate/v2-4?amount=5");
  back(context, tracker);
  assert.equal(where(context), "/cause/v2-4");
  stop();
});

test("vault Contribute Done pops back to the vault (Activity tab) and Back leaves the vault", () => {
  const context = fakeWindow("/app"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/vault");
  navigate(context, tracker, "/vault/contribute");
  assert.deepEqual(exitFlow(context, tracker, FLOW_EXITS.vault("/vault?tab=activity")), { back: 1, then: "arrive" });
  assert.equal(where(context), "/vault?tab=activity");
  back(context, tracker);
  assert.equal(where(context), "/app");
  stop();
  // Opened from an NGO page: Done returns there.
  const ngo = fakeWindow("/ngo/GABC"); const ngoTracker = ngo.tracker(); const stopNgo = ngoTracker.start(); commit(ngo, ngoTracker);
  navigate(ngo, ngoTracker, "/vault/contribute?from=%2Fngo%2FGABC");
  exitFlow(ngo, ngoTracker, FLOW_EXITS.vault("/ngo/GABC"));
  assert.equal(where(ngo), "/ngo/GABC");
  assert.equal(ngoTracker.canGoBack(), false);
  stopNgo();
});

test("Manage saves and the identity check return to the screen that opened them", () => {
  const context = fakeWindow("/manage/v2-4"); const tracker = context.tracker(); const stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/manage/v2-4/updates");
  navigate(context, tracker, "/manage/v2-4/updates/new");
  exitFlow(context, tracker, FLOW_EXITS.step("/manage/v2-4/updates", "/manage/v2-4/updates/new"));
  assert.equal(where(context), "/manage/v2-4/updates");
  back(context, tracker);
  assert.equal(where(context), "/manage/v2-4");
  navigate(context, tracker, "/manage/v2-4/edit");
  navigate(context, tracker, "/manage/v2-4/goal");
  exitFlow(context, tracker, FLOW_EXITS.step("/manage/v2-4/edit", "/manage/v2-4/goal"));
  assert.equal(where(context), "/manage/v2-4/edit");
  back(context, tracker);
  assert.equal(where(context), "/manage/v2-4");
  navigate(context, tracker, "/manage/v2-4/payout");
  navigate(context, tracker, "/you/kyc-tier");
  exitFlow(context, tracker, FLOW_EXITS.verify("/manage/v2-4/payout"));
  assert.equal(where(context), "/manage/v2-4/payout");
  back(context, tracker);
  assert.equal(where(context), "/manage/v2-4");
  stop();
});

test("planFlowExit: arrive, replace and cold cases", () => {
  const donate = FLOW_EXITS.donate("4");
  assert.deepEqual(planFlowExit([], donate), { back: 0, then: "replace" });
  assert.deepEqual(planFlowExit(["/cause/v2-4"], donate), { back: 1, then: "arrive" });
  assert.deepEqual(planFlowExit(["/donate/v2-4", "/signin", "/cause/v2-4", "/app"], donate), { back: 3, then: "arrive" });
  assert.deepEqual(planFlowExit(["/donate/v2-4", "/app"], donate), { back: 1, then: "replace" });
  assert.deepEqual(planFlowExit(["/donate/v2-4"], donate), { back: 1, then: "replace" });
  assert.deepEqual(planFlowExit(["/donate/v2-40", "/cause/v2-4"], donate), { back: 0, then: "replace" }); // another cause's steps
  assert.equal(donate.inFlow("/donate/v2-4/review"), true);
  assert.equal(donate.inFlow("/topup"), true);
  assert.equal(donate.inFlow("/causes"), false);
});

test("screens end their flows through useExitFlow and sign-in hands over by replacing", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const donate = read("../components/screens/CauseV2DonationScreen.tsx");
  assert.match(donate, /const toCause = \(\) => exitFlow\(FLOW_EXITS\.donate\(routeId\), \{ refresh: true \}\);/);
  assert.match(donate, /data-testid="cause-v2-donation-done" onClick=\{toCause\}/);
  assert.doesNotMatch(donate, /href=\{detailPath\} replace/);
  assert.match(donate, /exitFlow\(FLOW_EXITS\.donateAmount\(id, causeV2DonatePath\(id, "amount"\)\)\)/);
  assert.match(donate, /const addMoney = useAddMoney\(\(\) => \(\{ \.\.\.field\.carried, anonymous: anonymous \? "1" : "", tip: tipText, tipTyped \}\),/);
  const vault = read("../components/screens/TransparencyScreen.tsx");
  assert.match(vault, /exitFlow\(FLOW_EXITS\.vault\(from \?\? "\/vault\?tab=activity"\), \{ refresh: true \}\)/);
  assert.match(read("../components/screens/VaultContributionReceiptScreen.tsx"), /exitFlow\(FLOW_EXITS\.vault\(/);
  assert.match(read("../components/screens/KycTierScreen.tsx"), /const done = \(\) => exitFlow\(FLOW_EXITS\.verify\(returnTo \?\? "\/you"\), \{ refresh: true \}\);/);
  assert.match(read("../components/screens/CauseV2ActivityManageScreen.tsx"), /exitFlow\(FLOW_EXITS\.step\(listPath, window\.location\.pathname\), \{ refresh: true \}\)/);
  assert.match(read("../components/screens/CauseV2EditScreen.tsx"), /exitFlow\(FLOW_EXITS\.step\(`\$\{hubPath\}\/edit`, window\.location\.pathname\), \{ refresh: true \}\)/);
  assert.match(read("../components/screens/CauseV2ManageScreen.tsx"), /exitFlow\(FLOW_EXITS\.step\(payoutPath, window\.location\.pathname\), \{ refresh: true \}\)/);
  const signIn = read("../components/screens/SignInScreen.tsx");
  assert.match(signIn, /const enter = \(to: string\) => start\(\(\) => void router\.replace\(to\)\);/);
  assert.match(signIn, /window\.location\.replace\(destination\)/);
  assert.match(signIn, /target\.location\.replace\(data\.url\)/);
  assert.doesNotMatch(signIn, /router\.push\(|location\.assign\(/);
});

// ---- The phone's Back with a sheet open (lib/ui/useBackCloses.ts, iPhone; Android asks CloseWatcher) ----
// The phone's own Back is a plain history step, which no code claimed.
function phoneBack(context: ReturnType<typeof fakeWindow>) { context.win.history.go(-1); }
/** Next's own listener: it restores a screen on every popstate it hears of. */
function heardByNext(context: ReturnType<typeof fakeWindow>) { const heard: string[] = []; context.win.addEventListener("popstate", () => heard.push(where(context))); return heard; }
/** A sheet as `useBackCloses` holds it: `busy` keeps it open when asked to close. */
function sheet(tracker: ReturnType<typeof createAppNavigationTracker>) {
  const state = { open: true, busy: false, asked: 0, release: () => {}, x() { this.open = false; this.release(); } };
  state.release = tracker.openLayer(() => { state.asked++; if (!state.busy) state.x(); });
  return state;
}
function onDonate() {
  const context = fakeWindow("/causes"), heard = heardByNext(context), tracker = context.tracker(), stop = tracker.start(); commit(context, tracker);
  navigate(context, tracker, "/cause/v3-4"); navigate(context, tracker, "/donate/v3-4");
  return { context, tracker, heard, stop };
}

test("Back closes the open sheet and stays on the screen; the next Back leaves it", () => {
  const { context, tracker, heard } = onDonate(), fee = sheet(tracker);
  phoneBack(context);
  assert.equal(fee.open, false); assert.equal(where(context), "/donate/v3-4"); assert.deepEqual(heard, [], "the screen is never restored, so what was typed stays");
  phoneBack(context);
  assert.equal(where(context), "/cause/v3-4"); assert.deepEqual(heard, ["/cause/v3-4"]);
});

test("a sheet closed by its own button never costs a Back, and opening ten sheets leaves one entry", () => {
  const { context, tracker, heard } = onDonate(), length = context.win.history.length;
  for (let i = 0; i < 10; i++) sheet(tracker).x();
  assert.equal(context.win.history.length, length + 1);
  phoneBack(context);
  assert.deepEqual(heard, ["/cause/v3-4"]); assert.equal(where(context), "/cause/v3-4");
  // The app's own Back button, from the entry such a sheet left.
  const again = onDonate(); sheet(again.tracker).x();
  assert.equal(back(again.context, again.tracker), "back"); assert.equal(where(again.context), "/cause/v3-4"); assert.deepEqual(again.heard, ["/cause/v3-4"]);
});

test("of two sheets Back closes the top one first, also when the top one closed by itself", () => {
  const { context, tracker } = onDonate(), under = sheet(tracker), over = sheet(tracker);
  phoneBack(context); assert.deepEqual([under.open, over.open], [true, false]);
  const next = sheet(tracker); next.x();
  phoneBack(context); assert.equal(under.open, false); assert.equal(where(context), "/donate/v3-4");
  phoneBack(context); assert.equal(where(context), "/cause/v3-4");
});

test("a sheet that may not close while its transaction is sent keeps Back until it can", () => {
  const { context, tracker, heard } = onDonate(), review = sheet(tracker); review.busy = true;
  for (let i = 1; i <= 3; i++) { phoneBack(context); assert.equal(review.asked, i); assert.equal(review.open, true); assert.equal(where(context), "/donate/v3-4"); }
  assert.deepEqual(heard, []);
  review.busy = false; phoneBack(context); assert.equal(review.open, false);
  phoneBack(context); assert.equal(where(context), "/cause/v3-4");
});

test("a finished gift stays finished: the form under the Thank you does not come back after a sheet was read", () => {
  const { context, tracker } = onDonate(); sheet(tracker).x();
  context.win.history.replaceState(NEXT_STATE, "", "/donate/v3-4/success?tx=1"); // Donate shows its Thank you in place
  phoneBack(context); assert.equal(where(context), "/cause/v3-4", "never the form again");
  // Done, with a sheet read on the cause page, on Donate and on the Thank you.
  const far = fakeWindow("/causes"), walk = far.tracker(); walk.start(); commit(far, walk);
  navigate(far, walk, "/cause/v3-4"); sheet(walk).x(); navigate(far, walk, "/donate/v3-4"); sheet(walk).x(); navigate(far, walk, "/donate/v3-4/review"); sheet(walk).x();
  far.win.history.replaceState(NEXT_STATE, "", "/donate/v3-4/success?tx=1"); sheet(walk).x();
  assert.deepEqual(exitFlow(far, walk, FLOW_EXITS.donate("v3-4")).back, 2); assert.equal(where(far), "/cause/v3-4");
  phoneBack(far); assert.equal(where(far), "/causes");
});

test("a tab chosen on a sheet's entry stays chosen when Back closes the next sheet, and a reload keeps Back working", () => {
  const { context, tracker } = onDonate(); sheet(tracker).x();
  tracker.replaceView("/donate/v3-4?tab=fees"); const next = sheet(tracker);
  phoneBack(context); assert.equal(next.open, false); assert.equal(where(context), "/donate/v3-4?tab=fees");
  // Reloaded with a sheet open: the sheet is gone, its entry is not.
  const { context: held, tracker: before, stop } = onDonate(); sheet(before); stop(); held.tracker().start();
  phoneBack(held); assert.equal(where(held), "/cause/v3-4");
});

// The popup's frame lives as long as the page (lib/ui/ready-frame.ts) and is told to go after it: its list was saved over the page's.
test("a web popup's frame leaves the page's way back in place at a reload", () => {
  const storage = new Map<string, string>(), page = fakeWindow("/causes", { storage }), tracker = page.tracker(); tracker.start(); commit(page, tracker);
  const frame = fakeWindow("/donate/ready", { storage, popup: true }), inFrame = frame.tracker(); inFrame.start(); commit(frame, inFrame);
  navigate(page, tracker, "/people/rina_p"); navigate(page, tracker, "/activity");
  const kept = () => (JSON.parse([...storage.values()][0]) as { entries: { pathname: string }[] }).entries.map(entry => entry.pathname);
  for (const win of [page.win, frame.win]) win.dispatchEvent(new Event("pagehide"));
  assert.deepEqual(kept(), ["/causes", "/people/rina_p", "/activity"]);
});
