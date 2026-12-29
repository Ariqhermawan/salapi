import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { formatStroops } from "../lib/format-stroops.ts";
import * as appTabs from "../lib/ui/app-tabs.ts";
import { flightFrom } from "../lib/ui/fly-photo.ts";
import { pullCloses } from "../lib/ui/pull-down.ts";
import { isNew } from "../lib/ui/useNewReads.ts";
import * as screenSettled from "../lib/ui/screen-settled.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import { donateTabWord } from "../lib/i18n/revamp-home.ts";
import { appRequire } from "./app-require.ts";
import { appPath, compileAppFile, resolveAppFile } from "./seed/app-modules.ts";

type Element = { type: unknown; props: Record<string, unknown> };
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(source(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const jsx = (type: unknown, props: Record<string, unknown>): Element => ({ type, props });
function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const element = value as Element;
  return [element, ...nodes(element.props.children)];
}

// 25 Dec 2026: what the browser downloads before a screen answers. `forbid` follows every static import; an import() in a
// client file is a download of its own, but in a server file Next sends that screen with the page all the same.
const SCREENS = ["@/components/screens/CauseV1DetailScreen", "@/components/screens/CauseV2DetailScreen", "@/components/screens/PrototypeCauseDetailScreen",
  "@/components/screens/CauseV2DonationScreen", "@/components/screens/PrototypeDonationScreen", "@/components/cause-v5/DonorScreen",
  "@/components/cause-v5/DonateScreen", "@/components/cause-v5/GivePreview"];
for (const [entry, ...apart] of [
  ["@/app/page", "@/components/screens/SettingsScreen"],
  ["@/components/cause/CauseScreens", ...SCREENS],
  ...["@/app/cause/[id]/page", "@/app/cause/_lib/cause-v5-detail", "@/app/donate/[id]/(amount)/page", "@/app/donate/[id]/success/page", "@/app/donate/[id]/review/page",
    "@/components/cause-v5/DonateRoute", "@/components/screens/CauseV2DonationRoute"].map(route => [route, ...SCREENS]),
  ["@/components/cause-v5/DonateScreen", "@/lib/i18n/cause-organizer", "@/lib/i18n/disaster-vault"],
  ["@/components/cause-v5/DonorScreen", "@/lib/i18n/cause-organizer", "@/lib/i18n/disaster-vault"],
  ["@/components/screens/CauseV2DonationScreen", "@/lib/i18n/cause-organizer", "@/lib/i18n/disaster-vault"],
]) test(`${entry} does not bring what it does not draw first`, () => {
  assert.doesNotThrow(() => appRequire({ forbid: apart })(entry));
  if (entry.startsWith("@/app/cause") || entry.startsWith("@/app/donate") || entry.endsWith("Route"))
    assert.doesNotMatch(source(`../${entry.slice(2)}.tsx`), /import\("[^"]*(?:Screen|Preview)"\)/);
});

test("rounded display formatter loads with a throwing require, like the exact one", () => {
  const exports = {} as { formatXlmDisplay(amount: string | bigint, digits?: number, locale?: string): string };
  runInNewContext(compile("../lib/format-stroops-display.ts"), {
    exports, require(name: string) { throw Error(`Display formatter cannot load a runtime dependency: ${name}`); },
  });
  for (const [input, digits, output] of [["113052379262", 2, "11,305.24"], ["892307692", 2, "89.23"],
    ["16006000", 0, "2"], ["0", 2, "0.00"]] as const)
    assert.equal(exports.formatXlmDisplay(input, digits), output);
});

test("exact formatter has no SDK, provider, auth or other runtime imports", () => {
  assert.doesNotMatch(source("../lib/format-stroops.ts"), /^\s*import\b/m);
  const exports = {} as { formatStroops(value: string | bigint): string };
  runInNewContext(compile("../lib/format-stroops.ts"), {
    exports, require(name: string) { throw Error(`Formatter cannot load a runtime dependency: ${name}`); },
  });
  for (const [input, output] of [
    ["0", "0"], ["1", "0.0000001"], ["10000000", "1"], ["10000001", "1.0000001"],
    ["500000000", "50"], ["100000000000001", "10000000.0000001"],
    ["170141183460469231731687303715884105727", "17014118346046923173168730371588.4105727"],
  ]) {
    assert.equal(formatStroops(input), output);
    assert.equal(exports.formatStroops(BigInt(input)), output);
  }
});

test("display-only UI imports the pure formatter instead of the SDK-backed validator", () => {
  for (const path of [
    "../components/screens/CampaignScreen.tsx", "../components/CircleTestnetDonate.tsx",
  ]) {
    const code = source(path);
    assert.match(code, /import \{ formatStroops \} from "@\/lib\/format-stroops";/, path);
    assert.doesNotMatch(code, /import \{[^}]*formatStroops[^}]*\} from "@\/lib\/disaster";/, path);
  }
  // The Vault screen now shows only rounded summary figures, through the pure display helpers.
  const vaultScreen = source("../components/screens/TransparencyScreen.tsx");
  assert.match(vaultScreen, /from "@\/lib\/format-stroops-display";/);
  assert.doesNotMatch(vaultScreen, /import \{[^}]*formatStroops[^}]*\} from "@\/lib\/disaster";/);
  assert.match(source("../lib/disaster.ts"), /export \{ formatStroops \} from "\.\/format-stroops\.ts";/);
  assert.match(source("../lib/disaster.ts"), /StrKey\.isValidEd25519PublicKey/, "The transaction validator is not weakened");
});

type PageState = { connection?: { saveData?: boolean; effectiveType?: string }; readyState: string; busy: number; now: number; lastResponse: number };
/** A tapped element: an `a` with an href and attributes, inside nothing, or a child of such a link. */
class FakeElement {
  readonly attrs: Record<string, string>;
  readonly parent: FakeElement | null;
  constructor(attrs: Record<string, string>, parent: FakeElement | null = null) { this.attrs = attrs; this.parent = parent; }
  get href() { return new URL(this.attrs.href ?? "", "https://isolated.invalid").href; }
  closest(selector: string): FakeElement | null {
    const attr = /^a\[([\w-]+)\]$/.exec(selector)?.[1];
    assert.ok(attr, `unexpected selector ${selector}`);
    if (this.attrs.tag === "a" && attr in this.attrs) return this;
    return this.parent ? this.parent.closest(selector) : null;
  }
}

function mountNavigation(initialHref = "/", pageState: Partial<PageState> = {}, i18n: { t(key: string): string; locale: string } = { t: (key: string) => key, locale: "en" }, webLayout = false) {
  const initial = new URL(initialHref, "https://isolated.invalid");
  // The page the bar sits on: loaded, no busy section, last response long ago — unless a test says otherwise.
  const page: PageState = { readyState: "complete", busy: 0, now: 20_000, lastResponse: 1_000, ...pageState };
  let path = initial.pathname;
  const assigns: string[] = [];
  const location = { origin: "https://isolated.invalid", pathname: path, search: initial.search, hash: initial.hash, assign: (href: string) => { assigns.push(href); } };
  const pushes: string[] = [], prefetched: string[] = [];
  const replacements: string[] = [];
  const history = [initial.pathname + initial.search + initial.hash];
  let historyIndex = 0;
  function updateLocation(href: string) {
    const next = new URL(href, "https://isolated.invalid");
    path = next.pathname;
    location.pathname = next.pathname;
    location.search = next.search;
    location.hash = next.hash;
  }
  const invalidations = new Map<string, () => void>();
  const refs = [{ current: new Set<string>() }, { current: new Set<string>() }];
  let refIndex = 0;
  // useState keeps its values across renders, by call order (the bar holds one: the tab just tapped).
  const states: unknown[] = [];
  let stateIndex = 0;
  const effects: (() => void | (() => void))[] = [];
  const timers: (() => void)[] = [];
  const warmed: string[] = [];
  // The window's click listeners (the bar reads a marked link's tap there).
  const clickListeners = new Set<(event: unknown) => void>();
  /** The tabs asked back at the place they were left, and where the open screen was scrolled to. */
  const returned: string[] = [], scrolled: unknown[] = [];
  const BottomNav = appRequire({
    globals: {
      window: {
        location, setTimeout: (run: () => void) => timers.push(run), clearTimeout() {},
        addEventListener: (type: string, run: (event: unknown) => void) => { if (type === "click") clickListeners.add(run); },
        removeEventListener: (type: string, run: (event: unknown) => void) => { if (type === "click") clickListeners.delete(run); },
      },
      Element: FakeElement,
      navigator: { get connection() { return page.connection; } },
      document: { get readyState() { return page.readyState; }, getElementById: () => ({ querySelectorAll: () => ({ length: page.busy }), scrollTo: (to: unknown) => { scrolled.push(to); } }) },
      performance: { now: () => page.now, getEntriesByType: () => [{ responseEnd: page.lastResponse }] },
    },
    stubs: {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: { useRef: () => refs[refIndex++ % refs.length], useState: (initial: unknown) => {
        const index = stateIndex++;
        if (!(index in states)) states[index] = initial;
        return [states[index], (value: unknown) => { states[index] = value; }];
      }, useEffect: (effect: () => void | (() => void)) => { effects.push(effect); } },
      "next/navigation": {
        usePathname: () => path,
        useSearchParams: () => new URLSearchParams(location.search),
        useRouter: () => ({
          push(id: string) {
            pushes.push(id); history.splice(historyIndex + 1); history.push(id); historyIndex++;
            updateLocation(id);
          },
          replace(id: string) { replacements.push(id); history[historyIndex] = id; updateLocation(id); },
          prefetch: (id: string, options: { kind: string; onInvalidate(): void }) => {
            if (options.kind === "full") { warmed.push(id); invalidations.set(`full:${id}`, options.onInvalidate); return; }
            assert.equal(options.kind, "auto"); prefetched.push(id); invalidations.set(id, options.onInvalidate);
          },
        }),
      },
      "@/components/ui/kit": { TabBar: "TabBar" },
      "@/components/I18nProvider": { useT: () => i18n },
      "@/components/WebView": { useWebView: () => false, useWebLayoutShown: () => webLayout },
      "@/lib/i18n/revamp-home": { homeCopy: (_locale: string, key: string) => key },
      // No newer build is known here, so every tab tap stays a client move (lib/ui/auto-update.ts).
      "@/lib/ui/auto-update": { navigateFreshIfReady: () => false },
      "@/lib/ui/app-navigation": { openTab: (id: string, push: () => void) => { returned.push(id); push(); } },
    },
  })<{ default(): Element | null }>("@/components/BottomNav");
  return {
    render: () => { refIndex = 0; stateIndex = 0; effects.length = 0; return BottomNav.default(); }, pushes, replacements, prefetched, invalidations, location, history, assigns,
    warmed, page, runEffects: () => { for (const effect of effects.splice(0)) effect(); },
    runTimers: (rounds = 1) => { for (let round = 0; round < rounds; round++) for (const run of timers.splice(0)) run(); },
    setPath: updateLocation, clickListeners, returned, scrolled,
    /** A tap on a link, as the window sees it after the page's own handlers: `handled` is Next's Link taking it. */
    click(target: FakeElement, handled = true) { for (const run of [...clickListeners]) run({ defaultPrevented: handled, target }); },
    back() { if (historyIndex > 0) updateLocation(history[--historyIndex]); },
  };
}

// 25 Dec 2026: on a computer a receipt is a card under the menu, so the menu stays; a phone's receipt pins Share and Done
// where the tab bar sits, and every other task flow leaves the bar on both.
test("the web version keeps its menu over a receipt, and only there", () => {
  const receipt = `/activity/${"a".repeat(64)}.25791987282128897.payment`;
  assert.equal(mountNavigation(receipt).render(), null);
  assert.equal(mountNavigation(receipt, {}, undefined, true).render()?.props.active, "/activity");
  assert.equal(mountNavigation("/send", {}, undefined, true).render(), null);
});

// Ariq, 17 Dec 2026 (tester D7): the tab at /you is named Profile in every language, never the pronoun "You"; the route
// stays /you so old links keep working.
test("the /you tab is labelled Profile in each language and still goes to /you", () => {
  const expected = { en: "Profile", tl: "Profile", id: "Profil", vi: "Hồ sơ" } as const;
  for (const [locale, word] of Object.entries(expected) as [keyof typeof expected, string][]) {
    const dict = DICTS[locale] as unknown as Record<string, Record<string, string>>;
    const t = (key: string) => { const [group, name] = key.split("."); return dict[group]?.[name] ?? key; };
    const ui = mountNavigation("/app", {}, { t, locale });
    const items = ui.render()!.props.items as { id: string; label: string }[];
    assert.equal(items.find(item => item.id === "/you")?.label, word, locale);
    // Donate keeps the word Home's section and the Donate page share (board farreledwin/salapi#18).
    assert.equal(items.find(item => item.id === "/causes")?.label, donateTabWord(locale), locale);
    assert.ok(!["You", "Ikaw", "Kamu", "Akun", "Bạn"].includes(items.at(-1)!.label), locale);
    (ui.render()!.props.onNav as (id: string) => void)("/you");
    assert.deepEqual(ui.pushes, ["/you"], locale);
  }
});

test("a tap on another tab asks for the place it was left; one on the open tab goes to its top", () => {
  const ui = mountNavigation("/causes");
  const tap = (id: string) => (ui.render()!.props.onNav as (id: string) => void)(id);
  tap("/causes");
  assert.deepEqual([ui.pushes, ui.returned, ui.scrolled], [[], [], [{ top: 0 }]]);
  tap("/activity");
  assert.deepEqual([ui.pushes, ui.returned, ui.scrolled.length], [["/activity"], ["/activity"], 1]);
});

// Owner report, 12 Dec 2026: Next holds a tap until a prefetch of its screen that is still on the way has arrived. A
// prefetch on hover or press was still waiting behind Donate's photos on a busy connection, so Home stayed lit over
// Donate. Only the idle warm-up prefetches, once the screen has settled.
test("the tab bar never prefetches a tab on hover, focus or press; a tap pushes it once", () => {
  const ui = mountNavigation();
  const tree = ui.render()!;
  assert.equal(tree.type, "TabBar");
  assert.equal(tree.props.onPrefetch, undefined, "No intent prefetch for a tap to wait on");
  (tree.props.onNav as (id: string) => void)("/app");
  assert.deepEqual(ui.pushes, [], "Clicking the current tab must not remount its reads");
  (tree.props.onNav as (id: string) => void)("/you");
  assert.deepEqual(ui.pushes, ["/you"]);
  assert.deepEqual(ui.prefetched, []);
  assert.doesNotMatch(source("../components/BottomNav.tsx"), /kind: "auto"/);
});

// Owner report, 14 Dec 2026: the landing's phone opened on You, Home was tapped and stayed lit over You. With no copy
// of Home kept yet, Next held the tap until the idle warm-up's prefetch of Home landed, however long that took.
test("a tab whose screen has not come 2 s after the tap loads as a new page, with no second tap", () => {
  const ui = mountNavigation("/you");
  (ui.render()!.props.onNav as (id: string) => void)("/app");
  assert.deepEqual(ui.pushes, ["/app"]);
  ui.setPath("/you"); // the router has not moved: You is still on screen under a lit Home
  assert.equal(ui.render()!.props.active, "/app");
  (ui.render()!.props.onNav as (id: string) => void)("/app");
  ui.setPath("/you"); // tapped again, still held
  assert.deepEqual(ui.assigns, [], "Never a new page before the wait is over");
  ui.runEffects(); ui.runTimers();
  assert.deepEqual(ui.assigns, ["/app"]);
  assert.match(source("../components/BottomNav.tsx"), /const STALLED_TAP_MS = 2_000;/);
});

test("a tap whose screen has come, or that only closed its own tab's query, never loads a new page", () => {
  const ui = mountNavigation("/causes");
  (ui.render()!.props.onNav as (id: string) => void)("/app");
  ui.render(); ui.runEffects(); ui.runTimers();
  assert.deepEqual(ui.assigns, [], "Home came: the wait ends with nothing to do");
  const peek = mountNavigation("/app?pick=new&cause=v3-7");
  (peek.render()!.props.onNav as (id: string) => void)("/app");
  assert.deepEqual(peek.pushes, ["/app"]);
  peek.render(); peek.runEffects(); peek.runTimers();
  assert.deepEqual(peek.assigns, [], "Home's peek closed in place");
  peek.setPath("/app?pick=almost&cause=v3-8"); peek.render();
  (peek.render()!.props.onNav as (id: string) => void)("/app");
  assert.deepEqual(peek.pushes, ["/app", "/app"], "A later peek closes with a Home tap again");
});

test("a tapped tab lights at once and stays lit until the path moves, then the path decides again", () => {
  const ui = mountNavigation("/app");
  const tree = ui.render()!;
  assert.equal(tree.props.active, "/app");
  (tree.props.onNav as (id: string) => void)("/you");
  ui.setPath("/app"); // the router has not moved yet: the You screen is still loading
  assert.equal(ui.render()!.props.active, "/you", "The tap lights its tab before the new screen arrives");
  assert.equal(ui.render()!.props.active, "/you");
  ui.setPath("/you");
  assert.equal(ui.render()!.props.active, "/you");
  ui.setPath("/app"); // Back
  assert.equal(ui.render()!.props.active, "/app", "Once the path has moved, the old tap never lights a tab again");
  // A colour that eases in is painted on every frame, just while the phone draws the screen the tap asked for.
  assert.doesNotMatch(source("../app/globals.css"), /\n\.sl-tabbar-tab \{[^}]*transition:/);
});

// Tester D4 (board farreledwin/salapi#18, 17 Dec 2026): Home's "See all" opened Donate while Home stayed lit, so it
// felt like being sent away from Home to another feature. A link marked data-tab-link lights its tab as it is tapped.
test("Home's See all lights Donate as it is tapped, before the Donate screen arrives", () => {
  const ui = mountNavigation("/app?cat=Medical");
  ui.render(); ui.runEffects();
  assert.equal(ui.clickListeners.size, 1);
  const seeAll = new FakeElement({ tag: "a", href: "/causes?c=Medical", "data-tab-link": "" });
  ui.click(new FakeElement({ tag: "span" }, seeAll));
  assert.equal(ui.render()!.props.active, "/causes", "The Donate tab lights while Home is still on screen");
  // Its screen still has not come 2 s on: it loads as a new page, at the link's own address.
  ui.runEffects(); ui.runTimers();
  assert.deepEqual(ui.assigns, ["/causes?c=Medical"]);
  ui.setPath("/causes?c=Medical");
  assert.equal(ui.render()!.props.active, "/causes");
  ui.setPath("/app"); // Back
  assert.equal(ui.render()!.props.active, "/app", "Once the path has moved, the old tap never lights a tab again");

  // A link without the mark, a click Next's Link left to the browser (a new tab) and a link off the site light nothing.
  const plain = mountNavigation("/app");
  plain.render(); plain.runEffects();
  plain.click(new FakeElement({ tag: "a", href: "/causes" }));
  plain.click(seeAll, false);
  plain.click(new FakeElement({ tag: "a", href: "https://example.com/causes", "data-tab-link": "" }));
  assert.equal(plain.render()!.props.active, "/app");
  plain.runEffects(); plain.runTimers();
  assert.deepEqual(plain.assigns, []);

  // Screens without the bar do not listen.
  const flow = mountNavigation("/send");
  assert.equal(flow.render(), null); flow.runEffects();
  assert.equal(flow.clickListeners.size, 0);
});

test("after the screen's own reads go out, the other data-free tab screens are warmed in full once", () => {
  const ui = mountNavigation("/app");
  ui.render();
  assert.deepEqual(ui.warmed, [], "Rendering warms nothing");
  ui.runEffects();
  assert.deepEqual(ui.warmed, [], "Mounting waits before warming, so the screen's reads go first");
  ui.runTimers(2);
  assert.deepEqual(ui.warmed, ["/causes", "/activity", "/you"], "Create (a session-checked screen) and the current tab are never warmed");
  assert.deepEqual(ui.prefetched, []);
  // A tab already warmed is not warmed again on the next screen.
  ui.setPath("/causes");
  ui.render(); ui.runEffects(); ui.runTimers(2);
  assert.deepEqual(ui.warmed, ["/causes", "/activity", "/you", "/app"]);
  // When Next drops a warmed entry it is warmed again on the next screen.
  ui.invalidations.get("full:/you")!();
  ui.setPath("/activity");
  ui.render(); ui.runEffects(); ui.runTimers(2);
  assert.deepEqual(ui.warmed.slice(4), ["/you"]);
});

test("the warm-up waits until the screen's own sections and responses have settled", () => {
  const ui = mountNavigation("/app", { busy: 2 });
  ui.render(); ui.runEffects(); ui.runTimers(4);
  assert.deepEqual(ui.warmed, [], "Never while a section is still marked busy");
  ui.page.busy = 0; ui.page.lastResponse = ui.page.now - 200;
  ui.runTimers(2);
  assert.deepEqual(ui.warmed, [], "Nor while responses are still arriving");
  ui.page.readyState = "interactive"; ui.page.lastResponse = 1_000;
  ui.runTimers(2);
  assert.deepEqual(ui.warmed, [], "Nor before the page has loaded");
  ui.page.readyState = "complete";
  ui.runTimers(2);
  assert.deepEqual(ui.warmed, ["/causes", "/activity", "/you"]);
});

test("Data Saver and 2G/3G-class connections skip the warm-up entirely", () => {
  for (const connection of [{ saveData: true, effectiveType: "4g" }, { effectiveType: "3g" }, { effectiveType: "2g" }, { effectiveType: "slow-2g" }]) {
    const ui = mountNavigation("/app", { connection });
    ui.render(); ui.runEffects(); ui.runTimers(4);
    assert.deepEqual(ui.warmed, [], JSON.stringify(connection));
  }
  const fast = mountNavigation("/app", { connection: { saveData: false, effectiveType: "4g" } });
  fast.render(); fast.runEffects(); fast.runTimers(2);
  assert.deepEqual(fast.warmed, ["/causes", "/activity", "/you"]);
  assert.equal(appTabs.canWarmTabs(undefined), true, "A browser that does not report its connection warms");
  assert.equal(appTabs.screenSettled({ loaded: true, busySections: 0, msSinceLastResponse: 999 }), false);
  assert.equal(appTabs.screenSettled({ loaded: true, busySections: 0, msSinceLastResponse: 1_000 }), true);
});

test("screens without the tab bar warm nothing", () => {
  for (const path of ["/signin", "/cause/v2-6", "/send"]) {
    const ui = mountNavigation(path);
    assert.equal(ui.render(), null);
    ui.runEffects(); ui.runTimers(3);
    assert.deepEqual(ui.warmed, []);
  }
});

test("same-path Home click clears an entry query via push without replacing its prior history entry", () => {
  const entry = "/app?entry=back-regression-same-path";
  const ui = mountNavigation(entry);
  const navigate = ui.render()!.props.onNav as (id: string) => void;
  navigate("/app");
  assert.deepEqual(ui.pushes, ["/app"]);
  assert.deepEqual(ui.replacements, []);
  assert.deepEqual(ui.history, [entry, "/app"]);
  assert.equal(ui.location.search, ""); assert.equal(ui.location.hash, "");
  navigate("/app");
  assert.deepEqual(ui.pushes, ["/app"], "Once the query is cleared, the exact same path must be a no-op");
  ui.back();
  assert.equal(ui.location.pathname, "/app"); assert.equal(ui.location.search, "?entry=back-regression-same-path");
  (ui.render()!.props.onNav as (id: string) => void)("/app");
  assert.deepEqual(ui.pushes, ["/app", "/app"]);
  assert.deepEqual(ui.history, [entry, "/app"]);
});

test("same-path tab click clears a fragment without replacing the fragment history entry", () => {
  for (const path of ["/app", "/causes", "/activity", "/you"]) {
    const entry = `${path}#campaign-donors`;
    const ui = mountNavigation(entry);
    (ui.render()!.props.onNav as (id: string) => void)(path);
    assert.deepEqual(ui.pushes, [path]); assert.deepEqual(ui.replacements, []);
    assert.equal(ui.location.hash, ""); assert.equal(ui.location.search, "");
    assert.deepEqual(ui.history, [entry, path]);
    ui.back(); assert.equal(ui.location.hash, "#campaign-donors");
  }
});

test("same-path query and fragment are both cleared by one tab navigation", () => {
  const entry = "/causes?filter=mine#campaign-donors";
  const ui = mountNavigation(entry);
  (ui.render()!.props.onNav as (id: string) => void)("/causes");
  assert.deepEqual(ui.pushes, ["/causes"]); assert.deepEqual(ui.replacements, []);
  assert.deepEqual(ui.history, [entry, "/causes"]);
  assert.equal(ui.location.search, ""); assert.equal(ui.location.hash, "");
});

test("an exact same-path tab click with no query or fragment does not push or replace", () => {
  for (const path of ["/app", "/causes", "/activity", "/you"]) {
    const ui = mountNavigation(path);
    const navigate = ui.render()!.props.onNav as (id: string) => void;
    navigate(path); navigate(path);
    assert.deepEqual(ui.pushes, []); assert.deepEqual(ui.replacements, []);
    assert.deepEqual(ui.history, [path]); assert.deepEqual(ui.prefetched, []);
  }
});

test("different-route tab navigation still pushes the clean destination with or without source query and fragment", () => {
  for (const sourceHref of ["/vaults", "/vaults?filter=mine", "/vaults#rooms", "/vaults?filter=mine#rooms"]) {
    const ui = mountNavigation(sourceHref);
    (ui.render()!.props.onNav as (id: string) => void)("/you");
    assert.deepEqual(ui.pushes, ["/you"]); assert.deepEqual(ui.replacements, []);
    assert.deepEqual(ui.history, [sourceHref, "/you"]);
    assert.equal(ui.location.pathname, "/you"); assert.equal(ui.location.search, ""); assert.equal(ui.location.hash, "");
    (ui.render()!.props.onNav as (id: string) => void)("/you");
    assert.deepEqual(ui.pushes, ["/you"]);
    ui.back();
    assert.equal(ui.location.pathname + ui.location.search + ui.location.hash, sourceHref);
  }
});

test("standalone auth/docs/offline routes keep navigation and speculative tab requests absent", () => {
  for (const path of ["/signin", "/onboarding", "/offline", "/docs", "/docs/faq"]) {
    const ui = mountNavigation(path);
    assert.equal(ui.render(), null);
    assert.deepEqual(ui.prefetched, []);
  }
});

// 25 Dec 2026: the tabs were buttons, so a tap before the app's code had arrived (5 to 8 s on a slow line) was lost.
test("every tab is a link with its own address, and a plain click on it is the app's own move", () => {
  const exports = {} as { TabBar(props: Record<string, unknown>): Element };
  runInNewContext(compile("../components/ui/kit.tsx"), {
    exports, require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "@/lib/ui/tokens") return { T: { action: "blue", slate: "gray", surface: "white", hairline: "gray", fontSans: "sans-serif" } };
      if (name === "@/components/ui/icons") return { Ico: {} };
      if (name === "@/components/I18nProvider") return { useT: () => ({ currency: "en" }) };
      if (name === "@/lib/ui/currency") return { formatParts() {}, formatUsdc() {} };
      if (name === "@/components/ui/brand") return {};
      throw Error(`Unexpected TabBar dependency: ${name}`);
    },
  });
  const clicks: string[] = [];
  const items = ["/app", "/causes", "/send", "/activity", "/settings"].map(id => ({ id, label: id, icon: () => null, fab: id === "/send" }));
  const tree = exports.TabBar({ active: "/send", items, label: "Main navigation", onNav: (id: string) => clicks.push(id) });
  const links = nodes(tree).filter(element => element.type === "a");
  assert.equal(links.length, 5);
  let taken = 0;
  const click = (link: Element, extra = {}) => (link.props.onClick as (event: unknown) => void)({ preventDefault() { taken++; }, ...extra });
  for (const [index, link] of links.entries()) {
    assert.equal(link.props.href, items[index].id);
    assert.equal(link.props.className, "sl-tabbar-tab");
    assert.equal((link.props.children as unknown[])[1], items[index].label);
    for (const event of ["onPointerEnter", "onFocus", "onPointerDown"]) assert.equal(link.props[event], undefined, event);
    click(link);
  }
  assert.deepEqual(clicks, items.map(item => item.id));
  assert.equal(taken, 5, "the browser does not open the address as well");
  for (const extra of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) click(links[0], extra);
  assert.equal(taken, 5, "a click for a new tab is the browser's");
  assert.equal(clicks.length, 5);
  assert.equal(links[2].props["aria-current"], "page");
});

// 24 Dec 2026: the Home bell read its dot from lib/inbox.ts, so every page's first download carried the example causes'
// texts in four languages, which only Notifications shows.
test("no component the root layout loads brings the example causes' texts into every page's first download", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const directive = (file: string) => /^(?:\s|\/\/.*|\/\*[^]*?\*\/)*["'](use client|use server)["']/.exec(readFileSync(file, "utf8"))?.[1];
  // Each file's own imports that load with it: no type-only import, no `import()`, no package.
  const imports = (file: string) => /\.tsx?$/.test(file) ? [...compileAppFile(file).matchAll(/^(?:(?:const|var) \w+ = )?(?:__\w+\()?require\("([^"]+)"\)/gm)]
    .flatMap(([, name]) => resolveAppFile(root, name, file) ?? []) : [];
  const reached = new Map<string, string>(); // a file in the browser's download → how the layout gets to it
  const walked = new Set<string>();
  const walk = (file: string, path: string, inBrowser: boolean) => {
    const kind = directive(file);
    if (kind === "use server") return; // the browser gets only its actions' names
    const client = inBrowser || kind === "use client";
    if (client ? reached.has(file) : walked.has(file)) return;
    if (client) reached.set(file, path); else walked.add(file);
    for (const next of imports(file)) walk(next, `${path} > ${appPath(root, next)}`, client);
  };
  walk(resolveAppFile(root, "@/app/layout", root)!, "app/layout", false);
  const names = new Map([...reached].map(([file, path]) => [appPath(root, file), path]));
  assert.ok(names.has("components/InboxBell") && names.has("lib/inbox-mark"), "the walk reaches the Home bell");
  assert.equal(names.get("lib/i18n/cause-seed-content"), undefined);
});

// 27 Dec 2026: the cause popup fetches Donate before its tap, and Next keeps that page for five minutes.
test("what a page fetched ahead says of money is used for ten seconds only, on a phone whose clock is wrong too", () => {
  const now = 1_798_000_000_000;
  assert.ok(isNew(now - 9_000, now));
  assert.ok(!isNew(now - 11_000, now), "older: read again");
  assert.ok(!isNew(now + 11_000, now), "a phone behind the server: read again");
  for (const file of ["../components/screens/CauseV2DonationScreen.tsx", "../components/cause-v5/DonateScreen.tsx"]) {
    const screen = source(file);
    assert.match(screen, /initialReads: early = null/, file);
    assert.match(screen, /const initialReads = useNewReads\(early\);/, file);
    assert.equal(screen.match(/\bearly\b(?=[?.)])/g)?.filter(Boolean).length, screen.match(/useNewReads\(early\)|early \?\?/g)?.length, `${file}: nothing else reads them`);
  }
  for (const file of ["../components/screens/CauseV2DonationRoute.tsx", "../components/cause-v5/DonateRoute.tsx"]) assert.match(source(file), /\{\s*readAt: (?:Date\.now|serverNow)\(\),\s*spending: readAccountBalances/, file);
});

test("the card's photo starts its way into the popup on the card itself, unsqueezed", () => {
  const card = { left: 20, top: 400, width: 200, height: 150 }, place = { left: 12, top: 100, width: 360, height: 210 };
  const { x, y, scale } = flightFrom(card, place);
  assert.equal(place.width * scale, card.width);
  assert.equal(place.left + x, card.left);
  assert.equal(place.top + y + place.height * scale / 2, card.top + card.height / 2, "centre on centre");
});

test("a pull closes the popup when it went far or fast, never for a finger that only slipped", () => {
  for (const [pulled, speed, closes] of [[100, 0, true], [40, 0.6, true], [40, 0.1, false], [10, 2, false], [96, 0.2, false]] as const)
    assert.equal(pullCloses(pulled, speed), closes, `${pulled} px at ${speed} px/ms`);
});
