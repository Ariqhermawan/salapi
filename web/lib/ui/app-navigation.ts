/** Navigation-only state. Never put account, payment, recipient or auth data here. */
const MARKER = "__salapiNavigation";
const STORAGE_KEY = "salapi-navigation-v1";
const MAX_ENTRIES = 60;
const VIEW_KEYS = new Set(["home-circles", "circles-discovery", "testnet-campaigns", "donate"]);
const ID = /^[a-zA-Z0-9-]{16,64}$/;
type Views = Record<string, string>;
/** `sheets`: how many history entries of sheets (`openLayer`) lie under this screen's place in the history. `into`: the screen
 *  that replaced this one from such an entry, so this one's own entry still lies under it. */
type Entry = { id: string; previous: string | null; pathname: string; scroll: number; views: Views; sheets: number; into?: string };
type Registry = { version: 1; session: string; entries: Entry[] };
type BackStepWindow = Window & { salapiBackStep?: (event: Event) => void };
export type NavigationScrollPlan = { entry: string; top: number; restore: boolean };
export type AppBackDecision = "back" | "fallback" | "pending";

function safePathname(pathname: string): boolean {
  // No auth tokens, search parameters, hashes or transaction results are persisted.
  return /^\/(?!\/)[^\\\u0000-\u0020?#]*$/.test(pathname) && pathname.length <= 240 &&
    !/^\/(?:api|auth|tx)(?:\/|$)/.test(pathname);
}

/** Relative, same-origin destinations only, including after URL normalization. */
export function safeAppFallback(value: string): string {
  if (typeof value !== "string" || value.length > 1000 || !/^\/(?!\/)[^\\\u0000-\u0020]*$/.test(value)) return "/app";
  try {
    const decoded = decodeURIComponent(value);
    if (!/^\/(?!\/)[^\\\u0000-\u0020]*$/.test(decoded) || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|20)/i.test(decoded)) return "/app";
    const url = new URL(value, "https://salapi.invalid");
    if (url.origin !== "https://salapi.invalid" || !safePathname(url.pathname)) return "/app";
    return (url.pathname === "/" ? "/app" : url.pathname) + url.search + url.hash;
  } catch { return "/app"; }
}

function viewSnapshot(viewKey: string, value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const allowedFields = viewKey === "home-circles" ? ["category", "index"]
    : viewKey === "circles-discovery" ? ["category", "sort"] : viewKey === "donate" ? ["category"] : ["pages"];
  const fields = Object.entries(value);
  if (fields.length > 2 || fields.some(([key, item]) => !allowedFields.includes(key) ||
    (key === "index" || key === "pages" ? !(typeof item === "number" && Number.isInteger(item) && item >= 0 && item <= (key === "pages" ? 100 : 10000)) :
      !(typeof item === "string" && /^[a-zA-Z0-9 _-]{0,48}$/.test(item))))) return "";
  const snapshot = JSON.stringify(Object.fromEntries(fields));
  return snapshot.length <= 512 ? snapshot : "";
}

function readRegistry(raw: string | null): Registry | null {
  try {
    if (!raw || raw.length > 70000) return null;
    const value = JSON.parse(raw) as Registry;
    if (value.version !== 1 || typeof value.session !== "string" || !ID.test(value.session) || !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES) return null;
    const ids = new Set<string>();
    const entries: Entry[] = [];
    for (const entry of value.entries) {
      if (!entry || typeof entry.id !== "string" || !ID.test(entry.id) || ids.has(entry.id) || !(entry.previous === null || typeof entry.previous === "string" && ID.test(entry.previous)) ||
        typeof entry.pathname !== "string" || !safePathname(entry.pathname) || !Number.isFinite(entry.scroll) || entry.scroll < 0 || entry.scroll > 1000000 ||
        !entry.views || typeof entry.views !== "object" || Array.isArray(entry.views) || entry.into !== undefined && !(typeof entry.into === "string" && ID.test(entry.into))) return null;
      ids.add(entry.id);
      const views: Views = {};
      for (const [key, snapshot] of Object.entries(entry.views)) {
        if (!VIEW_KEYS.has(key) || typeof snapshot !== "string") return null;
        const clean = viewSnapshot(key, JSON.parse(snapshot));
        if (!clean || clean !== snapshot) return null;
        views[key] = clean;
      }
      const sheets = Number.isInteger(entry.sheets) && entry.sheets > 0 && entry.sheets <= 20 ? entry.sheets : 0;
      entries.push({ id: entry.id, previous: entry.previous, pathname: entry.pathname, scroll: entry.scroll, views, sheets, ...(entry.into ? { into: entry.into } : {}) });
    }
    return { version: 1, session: value.session, entries };
  } catch { return null; }
}

/** Factory is exported for isolated History-API tests, not for per-screen use. */
export function createAppNavigationTracker(win: Window) {
  const listeners = new Set<() => void>();
  let registry: Registry;
  try { registry = readRegistry(win.sessionStorage.getItem(STORAGE_KEY)) ?? freshRegistry(); }
  catch { registry = freshRegistry(); }
  function newId() { return win.crypto.randomUUID(); }
  function freshRegistry(): Registry { return { version: 1, session: newId(), entries: [] }; }
  let active: Entry | null = null;
  let pending: NavigationScrollPlan | null = null;
  let revision = 0;
  let claimedBack: string | null = null;
  let owners = 0;
  let detach: (() => void) | undefined;
  let notificationQueued = false;
  let notificationGeneration = 0;
  const notify = () => {
    if (notificationQueued) return;
    notificationQueued = true;
    const generation = notificationGeneration;
    // Next updates history from useInsertionEffect. Keep the registry and Back
    // claim synchronous, but notify React subscribers after that commit exits.
    // Several history/view writes in one turn publish only their latest state.
    queueMicrotask(() => {
      if (generation !== notificationGeneration) return;
      notificationQueued = false;
      for (const listener of [...listeners]) if (listeners.has(listener)) listener();
    });
  };
  // A web popup's frame shares the tab's storage: its own list stays in memory, or the page's would be lost under it at a reload.
  const framed = !!win.frameElement?.hasAttribute("data-web-popup");
  const persist = () => { if (framed) return; try { win.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(registry)); } catch { /* Memory-only when storage is denied. */ } };
  const marker = (entry: Entry) => ({ version: 1, session: registry.session, entry: entry.id, ...(entry.sheets ? { sheets: entry.sheets } : {}) });
  function trusted(state: unknown = win.history.state): Entry | null {
    if (!state || typeof state !== "object") return null;
    const metadata = (state as Record<string, unknown>)[MARKER] as { version?: number; session?: string; entry?: string } | undefined;
    if (metadata?.version !== 1 || metadata.session !== registry.session) return null;
    return registry.entries.find((entry) => entry.id === metadata.entry && entry.pathname === win.location.pathname) ?? null;
  }
  function makeEntry(pathname: string, previous: string | null): Entry | null {
    if (!safePathname(pathname)) return null;
    const entry: Entry = { id: newId(), previous, pathname, scroll: 0, views: {}, sheets: 0 };
    registry.entries.push(entry);
    if (registry.entries.length > MAX_ENTRIES) registry.entries.shift();
    return entry;
  }
  function merged(data: unknown, entry: Entry | null) {
    // Preserve Next's __NA, _N and tree fields. No mutation of caller-owned data.
    const result = data && typeof data === "object" ? { ...data } as Record<string, unknown> : {};
    delete result[MARKER];
    if (entry) result[MARKER] = marker(entry);
    return result;
  }
  // Sheets open over this screen, the first opened first (lib/ui/useBackCloses.ts). Each stands on one history entry of its
  // own with the screen's URL, so the phone's Back leaves that entry, and the sheet with it, instead of the screen. A sheet
  // that closes by itself leaves its entry there: taking it away is a Back too, and it would race the screen that the
  // sheet's own button just opened. The next sheet uses the entry, and a Back with no sheet open passes over it.
  const layers: { close: () => void }[] = [];
  let pushEntry: History["pushState"] | undefined, replaceEntry: History["replaceState"] | undefined;
  /** The last state and URL written for this screen, which its lower entries may not have (a tab changes them in place). */
  let here: { state: unknown; url: string } = { state: null, url: "" };
  const keep = () => { here = { state: win.history.state, url: win.location.href }; };
  const sheetsHere = () => ((win.history.state as Record<string, { sheets?: number } | undefined> | null)?.[MARKER]?.sheets ?? 0);
  function cover() {
    const entry = trusted();
    if (!entry || entry !== active) return;
    while (pushEntry && entry.sheets < layers.length) { entry.sheets++; pushEntry.call(win.history, merged(win.history.state, entry), ""); }
    keep(); persist();
  }
  /** Before Next and the listeners below hear of it (instrumentation-client.ts calls this first): a step between a screen's
   *  own entry and its sheets' is no navigation. */
  function onStep(event: Event) {
    if (below) { const open = below; below = null; event.stopImmediatePropagation(); open(); return; }
    const landed = trusted(), top = active;
    let entry = landed;
    for (let hops = 0; entry?.into && hops < MAX_ENTRIES; hops++) entry = registry.entries.find((item) => item.id === entry!.into) ?? null;
    if (!entry || !top) return;
    if (entry !== top) {
      // Forward onto a screen that was replaced: the one in its place lies above it.
      if (landed !== entry) { event.stopImmediatePropagation(); win.history.go(1); }
      return;
    }
    event.stopImmediatePropagation();
    const depth = sheetsHere(), before = top.sheets;
    top.sheets = depth;
    replaceEntry?.call(win.history, merged(here.state, top), "", here.url);
    keep(); persist();
    // Forward onto a sheet's entry: past it, when there is anything there.
    if (depth > before) { win.history.go(1); return; }
    const open = claimedBack === null ? layers.length : 0;
    // The app's own Back, or a Back no sheet had a use for: go on, to the next sheet's entry or off this screen.
    if (depth >= open) { win.history.go(open - depth - 1); return; }
    for (const layer of layers.slice(depth).reverse()) layer.close();
    // A sheet that stays (its transaction is being sent) stands on an entry again.
    win.setTimeout(cover, 0);
  }
  /** Set while `openTab` steps back to Home's entry without showing Home: what opens the tab from there. */
  let below: (() => void) | null = null;
  // Set only while replaceView changes this screen's own view (a tab): that replace keeps the scroll.
  let keepView = false;
  let returned = false;
  // Where each screen was left and on which view, for the tab bar's own way back to it (`returnTo`): memory only, and the top
  // for one left with a query, as the bar opens a tab without one.
  const places = new Map<string, Pick<Entry, "scroll" | "views">>();
  let tab: string | null = null;
  /** Entries this document has shown. A step to any other loads a page anew, and what was to happen after it is lost with this one. */
  const shown = new Set<string>();
  function rememberScroll() {
    const current = trusted();
    if (!current || current !== active || pending) return;
    current.scroll = Math.min(1000000, Math.max(0, win.document.getElementById("app-content")?.scrollTop ?? 0));
    places.set(current.pathname, win.location.search ? { scroll: 0, views: {} } : { scroll: current.scroll, views: current.views });
  }
  function transition(entry: Entry | null, restore: boolean) {
    claimedBack = null;
    returned = restore;
    active = entry;
    if (entry) shown.add(entry.id);
    keep();
    pending = entry ? { entry: entry.id, top: restore ? entry.scroll : 0, restore } : null;
    revision++;
    persist();
    notify();
  }
  function start() {
    owners++;
    if (owners === 1) {
      const history = win.history;
      const originalPush = history.pushState;
      const originalReplace = history.replaceState;
      let attached = true;
      pushEntry = originalPush; replaceEntry = originalReplace;
      const initial = trusted() ?? makeEntry(win.location.pathname, null);
      if (initial) initial.sheets = sheetsHere();
      const restored = trusted() !== null;
      if (initial) originalReplace.call(history, merged(history.state, initial), "");
      // Started again on the same screen (React mounts effects twice in development): not a return.
      const again = !!initial && initial === active && !returned;
      transition(initial, restored);
      if (again) returned = false;
      cover(); // A sheet that opened with the page was there before this started.
      const change = (push: boolean, data: unknown, unused: string, destination?: string | URL | null) => {
        const original = push ? originalPush : originalReplace;
        if (!attached) return original.call(history, data, unused, destination);
        const url = new URL(destination ?? win.location.href, win.location.href);
        if (url.origin !== win.location.origin) return original.call(history, data, unused, destination);
        const current = trusted();
        const sameUrl = url.href === win.location.href;
        // The old scroll is already captured by the passive listener/click. At
        // Next's insertion effect the outgoing DOM may have been replaced.
        const samePath = current?.pathname === url.pathname;
        const entry = !push && samePath ? current : makeEntry(url.pathname, push ? current?.id ?? null : current?.previous ?? null);
        // Replaced from a sheet's entry: this screen's own entry still lies under the new one, and stands for it from now on.
        if (!push && entry && current && entry !== current && current.sheets) { entry.sheets = current.sheets; current.into = entry.id; }
        original.call(history, merged(data, entry), unused, destination);
        if (!push && entry === active && (sameUrl || keepView)) { keep(); persist(); return; }
        const left = push && entry && tab === url.pathname ? places.get(tab) : undefined;
        if (push) tab = null;
        if (left) Object.assign(entry!, { scroll: left.scroll, views: { ...left.views } });
        transition(entry, !!left?.scroll);
      };
      const push: History["pushState"] = (data, unused, url) => change(true, data, unused, url);
      const replace: History["replaceState"] = (data, unused, url) => change(false, data, unused, url);
      history.pushState = push;
      history.replaceState = replace;
      const onPop = () => {
        const known = trusted();
        const target = known ?? makeEntry(win.location.pathname, null);
        if (target) target.sheets = sheetsHere();
        if (target && !known) originalReplace.call(history, merged(history.state, target), "");
        transition(target, known !== null);
      };
      const onScroll = (event: Event) => { if (event.target === win.document.getElementById("app-content")) rememberScroll(); };
      const onClick = () => { rememberScroll(); persist(); };
      const onPageHide = () => { rememberScroll(); persist(); };
      const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) transition(trusted(), true); };
      (win as BackStepWindow).salapiBackStep = onStep;
      win.addEventListener("popstate", onPop);
      win.addEventListener("pagehide", onPageHide);
      win.addEventListener("pageshow", onPageShow);
      win.document.addEventListener("scroll", onScroll, { capture: true, passive: true });
      win.document.addEventListener("click", onClick, true);
      detach = () => {
        notificationGeneration++;
        notificationQueued = false;
        claimedBack = null;
        rememberScroll(); persist(); attached = false;
        // Do not remove a newer wrapper installed by Next or another owner.
        if (history.pushState === push) history.pushState = originalPush;
        if (history.replaceState === replace) history.replaceState = originalReplace;
        delete (win as BackStepWindow).salapiBackStep;
        win.removeEventListener("popstate", onPop);
        pushEntry = replaceEntry = undefined;
        win.removeEventListener("pagehide", onPageHide);
        win.removeEventListener("pageshow", onPageShow);
        win.document.removeEventListener("scroll", onScroll, true);
        win.document.removeEventListener("click", onClick, true);
      };
    }
    let stopped = false;
    return () => { if (!stopped) { stopped = true; owners--; if (owners === 0) detach?.(); } };
  }
  return {
    start,
    /** A same-screen view change (a tab on the page): the URL's query is replaced and the scroll stays where it is.
     *  Any other replace to a new URL starts the screen at the top, as before. */
    replaceView(url: string) {
      keepView = true;
      try { win.history.replaceState(null, "", url); } finally { keepView = false; }
    },
    /** The tab bar opens `path`: a tab already visited comes back at the place it was left. Home is the ground floor, as in
     *  a phone's own apps: a tap on it goes back down to it, and any other tab stands right on it, so Back from a tab is Home
     *  and Back from Home leaves the app. A tap used to add one more screen, so Back from Home reopened a profile left long
     *  before (owner, 28 Dec 2026). With no Home behind this screen (a shared link), or one of a page loaded before this one
     *  (an update, a stalled tap), the tab is added as before.
     *  `keep`: the web version on a computer, where Back walks the pages as every website's does. */
    openTab(path: string, push: () => void, keep = false) {
      if (claimedBack !== null || below) return;
      const chain: Entry[] = [];
      for (let entry = trusted(); entry && !chain.includes(entry); entry = registry.entries.find((item) => item.id === entry!.previous) ?? null) chain.push(entry);
      const floor = keep ? -1 : chain.findLastIndex((entry, at) => at > 0 && entry.pathname === "/app");
      if (floor < 0) { tab = path; push(); return; }
      const steps = this.stepsBack(floor), home = chain[floor];
      if (path !== home.pathname && !shown.has(home.id)) { tab = path; push(); return; }
      if (path === home.pathname) {
        home.scroll = places.get(path)?.scroll ?? home.scroll;
        claimedBack = chain[0].id;
        persist();
        // React draws a screen come back to in one go, before the browser can paint: Home's tab, lit by this tap, would be seen only
        // with Home itself. One frame for the tab first, then the step.
        win.requestAnimationFrame(() => { win.setTimeout(() => win.history.go(-steps), 0); });
        return;
      }
      const open = () => { tab = path; push(); };
      below = open;
      win.history.go(-steps);
      // The step is a browser's to make; without it the tab still opens.
      win.setTimeout(() => { if (below === open) { below = null; open(); } }, 1500);
    },
    canGoBack() { const current = trusted(); return !!current?.previous && registry.entries.some((entry) => entry.id === current.previous && entry.id !== current.id); },
    /** Pathnames of the in-app history entries behind the current one, nearest first (one per entry). */
    ancestors(): string[] {
      const out: string[] = [];
      const seen = new Set<string>();
      let entry = trusted();
      if (entry) seen.add(entry.id);
      while (entry?.previous && out.length < MAX_ENTRIES) {
        const previous = registry.entries.find((item) => item.id === entry!.previous);
        if (!previous || seen.has(previous.id)) break;
        seen.add(previous.id);
        out.push(previous.pathname);
        entry = previous;
      }
      return out;
    },
    /** How many history entries lie between here and the nth screen behind it, its sheets' included. */
    stepsBack(screens: number): number {
      let steps = 0;
      let entry = trusted();
      for (let left = screens; left > 0; left--) {
        steps += 1 + (entry?.sheets ?? 0);
        entry = registry.entries.find((item) => item.id === entry?.previous) ?? null;
      }
      return steps;
    },
    /** A sheet opened over this screen: the phone's Back calls `close`. The answer says that it is closed. */
    openLayer(close: () => void): () => void {
      const layer = { close };
      layers.push(layer);
      cover();
      return () => { const at = layers.indexOf(layer); if (at >= 0) layers.splice(at, 1); };
    },
    claimBack(): AppBackDecision {
      // router.back() completes asynchronously. Do not queue another traversal
      // against the same entry before popstate confirms the first one.
      if (claimedBack !== null) return "pending";
      const current = trusted();
      if (!current?.previous || !registry.entries.some((entry) => entry.id === current.previous && entry.id !== current.id)) return "fallback";
      claimedBack = current.id;
      return "back";
    },
    commit(pathname: string, query: string): NavigationScrollPlan | null {
      if (pathname !== win.location.pathname || new URLSearchParams(query).toString() !== new URLSearchParams(win.location.search).toString()) return null;
      const entry = trusted();
      if (!entry || pending?.entry !== entry.id) return null;
      const plan = pending; pending = null; return plan;
    },
    /** Whether this screen came from Back, Forward or a reload, so the reader's own place wins over a link's target.
     *  `path`: asked while the screen of that path is first drawn. One a tap opens is drawn before the address is its own,
     *  and it is a return only where the tab bar brings it back to a place further down. */
    isReturn(path?: string) { return path && path !== win.location.pathname ? tab === path && (places.get(path)?.scroll ?? 0) > 0 : returned; },
    /** Where the reader left the screen of `path`, when Back, Forward, a reload or the tab bar brought them back to it; 0 on a
     *  new one, and while that screen is on its way out (this then holds the next one's place). */
    returnPlace(path: string) { return returned && active?.pathname === path ? active.scroll : 0; },
    entrySnapshot() { return active ? `${active.id}:${revision}` : ""; },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    viewSnapshot(key: string) { return VIEW_KEYS.has(key) ? trusted()?.views[key] ?? "" : ""; },
    writeView(key: string, value: unknown) {
      if (!VIEW_KEYS.has(key)) return;
      const entry = trusted(), snapshot = viewSnapshot(key, value);
      if (!entry || !snapshot || entry.views[key] === snapshot) return;
      entry.views[key] = snapshot; persist(); notify();
    },
  };
}

let tracker: ReturnType<typeof createAppNavigationTracker> | undefined;
function clientTracker() { if (typeof window === "undefined") return undefined; return tracker ??= createAppNavigationTracker(window); }
export function installAppNavigation() { return clientTracker()?.start() ?? (() => {}); }
export function canGoBackInApp() { return clientTracker()?.canGoBack() ?? false; }
export function appHistoryAncestors(): string[] { return clientTracker()?.ancestors() ?? []; }
export function appHistorySteps(screens: number): number { return clientTracker()?.stepsBack(screens) ?? screens; }
export function openBackLayer(close: () => void): () => void { return clientTracker()?.openLayer(close) ?? (() => {}); }
export function claimAppBack(): AppBackDecision { return clientTracker()?.claimBack() ?? "fallback"; }
export function openTab(path: string, push: () => void, keep?: boolean) { const at = clientTracker(); if (at) at.openTab(path, push, keep); else push(); }
export function replaceAppView(url: string) { if (clientTracker()) clientTracker()!.replaceView(url); else window.history.replaceState(null, "", url); }
export function commitAppNavigation(pathname: string, query: string) { return clientTracker()?.commit(pathname, query) ?? null; }
export function isReturnNavigation(path?: string) { return clientTracker()?.isReturn(path) ?? false; }
export function returnPlace(path: string) { return clientTracker()?.returnPlace(path) ?? 0; }
export function getNavigationEntrySnapshot() { return clientTracker()?.entrySnapshot() ?? ""; }
export function getNavigationViewStateSnapshot(key: string) { return clientTracker()?.viewSnapshot(key) ?? ""; }
export function subscribeNavigationViewState(listener: () => void) { return clientTracker()?.subscribe(listener) ?? (() => {}); }
export function writeNavigationViewState(key: string, value: unknown) { clientTracker()?.writeView(key, value); }
