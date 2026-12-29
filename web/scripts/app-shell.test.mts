import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activeTab, routeEnter, routeRank, tabBarHidden } from "../lib/ui/app-tabs.ts";
import { compareStamp } from "../lib/app-update.ts";
import { SHELL_COPY, shellCopy } from "../lib/i18n/app-shell.ts";
import ts from "typescript";
import { runInNewContext } from "node:vm";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the tab bar leaves every task flow, cause page and receipt the source's `inFlow` names", () => {
  const hidden = [
    "/cause/v2-4", "/cause/v2-4/donate", "/create", "/create/live/9", "/donate/v2-4", "/donate/v2-4/review", "/donate/v2-4/success",
    "/send", "/send/success/abc", "/receive", "/topup", "/topup/qris/pay", "/topup/success/abc", "/withdraw", "/withdraw/success/abc",
    "/username", "/onboarding/username", "/you/verify", "/you/verify/preview/approved", "/you/kyc-tier", "/you/invite", "/signin",
    "/wallet-setup", "/wallet/setup", "/heard", "/you/heard", "/vault/contribute", "/vault/success/abc", "/vaults/room", "/vaults/join",
    "/arisan/new", "/arisan/join", "/arisan/funding", "/manage/v2-4/edit", "/manage/v2-4/release", "/manage/v2-4/claim", "/manage/v2-4/updates/new",
    `/activity/${"a".repeat(64)}.25791987282128897.payment`, "/vaults/sample/activity/a1", "/onboarding", "/offline", "/docs", "/circles/mei",
    // Owner report (5 Dec 2026): the tab bar showed behind the tip review's pinned "Review tip".
    "/organizer/jamamam/tip", "/organizer/jamamam/tip/",
    // The settlement page people reach from the Sprint 2 record: a page of its own (Ariq, 26 Dec 2026).
    "/sprint-2/settlement",
  ];
  for (const path of hidden) assert.equal(tabBarHidden(path, null, false), true, path);
  const shown = ["/", "/app", "/causes", "/causes/medical", "/activity", "/notifications", "/learn", "/learn/fund", "/you", "/you/feedback",
    "/settings/language", "/terms", "/privacy", "/manage", "/manage/v2-4", "/manage/v2-4/payout", "/vault", "/vaults", "/vaults/rooms/3",
    "/arisan", "/arisan/7", "/organizer/jamamam", "/organizer/jamamam/", "/organizer/tipper", `/tx/${"a".repeat(64)}`, "/campaigns", "/saved"];
  for (const path of shown) assert.equal(tabBarHidden(path, null, false), false, path);
  assert.equal(tabBarHidden("/campaigns", new URLSearchParams("id=4"), false), true);
  assert.equal(tabBarHidden("/vaults/rooms/3", null, true), true, "the preview's sample room pins its own bar");
  // The per-screen CSS that used to hide the bar is gone: BottomNav owns the rule.
  for (const path of ["../components/screens/CauseCreateLiveScreen.module.css", "../components/screens/PrototypeCreateCauseScreen.module.css", "../components/wallet/WalletKit.module.css"])
    assert.doesNotMatch(read(path), /sl-tabbar/, path);
});

test("the scroller keeps a pinned bar's room once, and only while that bar is drawn", () => {
  // The owner's report (4 Dec 2026): Create step 1 fit the phone yet scrolled, over 90 px kept for a tab bar it hides.
  const main = read("../app/layout.tsx").match(/<main id="app-content"[^>]*>/)?.[0] ?? "";
  assert.ok(main, "the shell's scroller");
  assert.doesNotMatch(main, /\bpb-|padding/, "no bottom room on every screen");
  const css = read("../app/globals.css");
  assert.match(css, /\n\.sl-main \{ padding-bottom:env\(safe-area-inset-bottom,0px\); \}/);
  assert.match(css, /\n:where\(\.sl-app-frame:has\(> \.sl-tabbar, \[data-dock\]\)\) > \.sl-main \{ padding-bottom:calc\(env\(safe-area-inset-bottom,0px\) \+ 90px\); \}/);
  // Bars whose screens keep less than the bar's room are marked, so the shell keeps it for them.
  for (const path of ["../components/UsernameOnboarding.tsx", "../components/screens/HeardScreen.tsx", "../components/VaultParts.tsx"])
    assert.match(read(path), /createPortal\(<div className=\{styles\.(?:ctaBar|cta)\} data-dock>/, path);
  // On a computer both entry steps are a card on Sign in's stage: their button follows the field, so no bar is pinned.
  for (const path of ["../components/UsernameOnboarding.tsx", "../components/screens/HeardScreen.tsx"]) {
    assert.match(read(path), /\{web && <div className=\{styles\.webActions\}>/, path);
    assert.match(read(path), /\{!web && layer && createPortal\(/, path);
    assert.match(read(path), /return web \? <WebEntryCard>\{screen\}<\/WebEntryCard> : screen;/, path);
  }
  assert.match(read("../components/web/WebEntryCard.tsx"), /dynamic\(\(\) => import\("@\/components\/web\/WebSignInStage"\)\)/, "the phone never loads the stage");
  // Create keeps its own 112 px for Continue, so its bar is not marked and the room is kept once.
  assert.match(read("../components/screens/PrototypeCreateCauseScreen.module.css"), /\n\.screen \{[^}]*padding:16px 16px 112px;/);
  assert.doesNotMatch(read("../components/screens/PrototypeCreateCauseScreen.tsx"), /data-dock/);
  // Under the tab bar the shell already keeps the bar's room, so Notifications adds only its end space.
  assert.match(read("../components/screens/NotificationsScreen.module.css"), /\n\.screen \{ min-height: 100%; padding: 0 16px 24px;/);
});

test("Create's title bar and step bar float as one top bar, with the app's blur grown to their height", () => {
  const screen = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  const css = read("../components/screens/PrototypeCreateCauseScreen.module.css");
  // One block holds both bars and names itself a top bar, so the shell's blur grows behind it once the page scrolls.
  assert.match(screen, /<div className=\{styles\.top\} data-top-bar="" data-scrolled=\{scrolled\}>\n\s*<header className=\{styles\.header\}>[\s\S]*?<div className=\{styles\.stepHeader\}[\s\S]*?<\/div>\n\s*<\/div>\n\s*<\/div>\n\s*\{signInRequired/);
  // flow-root keeps the bar's bottom margin inside, so the block is the 108 px the blur and the scroller are told.
  assert.match(css, /\n\.top \{ position:sticky; top:0; z-index:3; display:flow-root; \}/);
  assert.match(css, /\n:global\(\.sl-main\):has\(\.top\) \{ scroll-padding-top:108px; \}/);
  assert.match(css, /\n:global\(\.sl-app-frame\):has\(\.top\) \{ --sl-top-bar-h:108px; \}/);
  assert.match(read("../app/globals.css"), /\.sl-app-frame:has\(\[data-top-bar\]\[data-scrolled="true"\]\) \.sl-top-fade \{ height:calc\(8px \+ var\(--sl-top-bar-h, 48px\) \+ 48px\); \}/);
});

test("Create's address follows the step it shows, even when useSearchParams still holds an older one", () => {
  // 17 Dec 2026 check: after Back from step 2 to 1 the address stayed at step=2, because the step was compared with a
  // stale useSearchParams copy (step=1) instead of the address bar. Run the effect's own body against both.
  const screen = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  const body = screen.match(/if \(!live \|\| !sessionReady \|\| !draftId\) return;\n([\s\S]*?)\n  \}, \[live, sessionReady, draftId, step/)?.[1];
  assert.ok(body, "Create's address effect");
  const run = (address: string, step: number) => {
    const replaced: string[] = [];
    const window = { location: { search: address }, history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); } } };
    runInNewContext(`(() => {${body}})()`, { window, URLSearchParams, draftId: "d1", step, searchParams: new URLSearchParams("draft=d1&step=1") });
    return replaced;
  };
  assert.deepEqual(run("?draft=d1&step=2", 1), ["/create?draft=d1&step=1"], "Back to step 1 rewrites an address still at step 2");
  assert.deepEqual(run("?draft=d1&step=3", 3), [], "an address already at the step is left alone");
  assert.deepEqual(run("?draftId=d1&step=1", 2), ["/create?step=2&draft=d1"], "the old draftId key gives way to draft");
});

test("Create's web version is one window: the form card with its buttons in it, and the cause card it will make beside it", () => {
  // Owner report (16 Dec 2026): Create stayed a phone column with a phone-wide Continue bar on a computer.
  const screen = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  const css = read("../components/screens/PrototypeCreateCauseScreen.module.css");
  // On a computer the step's buttons sit at the foot of its card; the phone keeps its pinned bar, the same button in it.
  assert.match(screen, /const actionsInCard = useWebLayoutShown\(\);/);
  assert.match(screen, /\{actionsInCard && <div className=\{styles\.webActions\}>/);
  // One Back at a time (owner, 17 Dec 2026): once the card has its Back, the title bar keeps only the button's room.
  // Both go to the same place (previous), and the phone keeps its title-bar Back on every step.
  assert.match(screen, /const backInCard = actionsInCard && \(step > 1 \|\| fromReview\);/);
  assert.match(screen, /\{backInCard \? <span className=\{styles\.backSlot\} aria-hidden="true" \/> : <IconButton ariaLabel=\{c\("Back"\)\} onClick=\{previous\}>/);
  assert.match(screen, /\{backInCard && <Btn kind="secondary" full=\{false\} onClick=\{previous\}>\{c\("Back"\)\}<\/Btn>\}/);
  assert.match(css, /\.screen\[data-web-create\] \.backSlot \{ flex:none; width:40px; height:40px; \}/);
  assert.match(screen, /\{frame && !actionsInCard && createPortal\(<div className=\{styles\.cta\}>\{action\}<\/div>, frame\)\}/);
  assert.match(screen, /<WebColumn className=\{styles\.webCard\}>/);
  // The page is the window; a long step scrolls inside its card.
  assert.match(css, /\.screen\[data-web-create\] \{[^}]*height:100dvh;[^}]*overflow:hidden; \}/);
  assert.match(css, /\.screen\[data-web-create\] \.stepBody \{[^}]*overflow-y:auto;/);
  // The preview is the Galeri's own card, loaded only for the web version, a picture nothing in it opens. The server
  // draws it with the form, so a hard load does not grow it in once the JS comes (17 Dec 2026).
  assert.match(screen, /const WebCreatePreview = dynamic\(\(\) => import\("@\/components\/web\/WebCreatePreview"\)\);/);
  assert.match(screen, /\{actionsInCard && <WebCreatePreview /);
  const preview = read("../components/web/WebCreatePreview.tsx");
  assert.match(preview, /import \{ WebCauseCard \} from "@\/components\/web\/WebCauseParts";/);
  assert.match(preview, /data-web-only=""/);
  assert.match(preview, /<div className=\{styles\.card\} inert>/);
  // The launched screen does the same with Share and Done.
  const live = read("../components/screens/CauseCreateLiveScreen.tsx");
  assert.match(live, /\{actionsInCard && <div className=\{styles\.webActions\}>\{actions\}<\/div>\}/);
  assert.match(live, /\{frame && !actionsInCard && createPortal\(<div className=\{styles\.cta\}>\{actions\}<\/div>, frame\)\}/);
  assert.match(read("../components/screens/CauseCreateLiveScreen.module.css"), /\.screen\[data-web-live\] \{[^}]*height:100dvh;/);
});

test("a pushed screen keeps its parent tab lit; no screen with the bar has nothing selected", () => {
  const expected: Record<string, string> = {
    "/": "/app", "/app": "/app", "/learn": "/app", "/learn/fund": "/app", "/docs": "/app", "/notifications": "/app", "/vault": "/app",
    "/vaults": "/app", "/arisan/7": "/app", "/ngo/tulong": "/app", "/causes": "/causes", "/causes/medical": "/causes",
    "/organizer/jamamam": "/causes", "/activity": "/activity", [`/tx/${"a".repeat(64)}`]: "/activity", "/you": "/you",
    "/you/feedback": "/you", "/settings/language": "/you", "/terms": "/you", "/privacy": "/you", "/manage": "/you",
    "/manage/v2-4/payout": "/you", "/saved": "/you", "/campaigns": "/create", "/no-such-page": "/app", "/r/JAM4X7QP": "/app",
  };
  for (const [path, tab] of Object.entries(expected)) assert.equal(activeTab(path), tab, path);
});

test("screen changes slide forward into deeper screens, back out of them, and fade between tabs", () => {
  assert.equal(routeRank("/app"), 0);
  assert.equal(routeRank("/you"), 0);
  assert.equal(routeEnter("/you", "/settings/language"), "forward");
  assert.equal(routeEnter("/settings/language", "/you"), "back");
  assert.equal(routeEnter("/app", "/activity"), "fade");
  assert.equal(routeEnter("/donate/v2-4/review", "/donate/v2-4/success"), "forward", "a success screen sits one deeper");
  const route = read("../components/RouteMotion.tsx");
  assert.match(route, /useRef<Motion>\(\{ last: pathname, key: pathname \}\)/, "nothing animates on a direct load");
  // Donate's Thank you opens in place after Confirm: the announced path keeps the mounted screen (same key, no slide).
  assert.match(route, /if \(inPlacePath !== pathname\) \{\s+motion\.change = routeEnter\(motion\.last, pathname\);[^}]+motion\.key = pathname;\s+\}/);
  // Ariq, 29 Dec 2026: on a computer the cards come in on a page's first visit only; the page change itself always plays.
  assert.match(route, /motion\.enter = web && shown\.has\(pathname\) && typeof document\.startViewTransition === "function" \? undefined : motion\.change;/);
  // null, as Next documents: passing Next's own state (__NA) would skip the usePathname sync.
  assert.match(route, /window\.history\.replaceState\(null, "", url\)/);
});

test("the update check compares this build's stamp with the deployment's /version.json", () => {
  const running = { version: "v4.2.217", build: "dpl_old123" };
  assert.equal(compareStamp(running, { version: "v4.2.217", build: "dpl_old123" }), "none");
  assert.equal(compareStamp(running, { version: "v4.2.218", build: "dpl_new456" }), "ready");
  // A deployment with no release note keeps the number, and is still a newer build.
  assert.equal(compareStamp(running, { version: "v4.2.217", build: "dpl_new456" }), "ready");
  // A page and a deployment from either side of 23 Dec 2026, when the commit left the version, understand each other.
  assert.equal(compareStamp({ version: "4.2.0 · abc1234", build: "dpl_old123" }, { version: "v4.2.219", commit: "def5678", build: "dpl_new456", notes: [] }), "ready");
  assert.equal(compareStamp(running, { version: "4.2.0 · abc1234", build: "dpl_rolled_back" }), "ready");
  for (const bad of [null, "", {}, { build: 1, version: "4.2.0" }, { build: "<script>", version: "4.2.0" }, { build: "x".repeat(65), version: "4" }])
    assert.equal(compareStamp(running, bad), "offline", JSON.stringify(bad));
  const route = read("../app/version.json/route.ts");
  assert.match(route, /Cache-Control": "no-store/);
  assert.match(route, /appBuild\(\)/);
  assert.match(read("../proxy.ts"), /version\\\\\.json\$/, "the public stamp skips the session refresh");
  // The You row asks the server; it never claims "up to date" without a check.
  const settings = read("../components/screens/SettingsScreen.tsx");
  assert.match(settings, /appUpdate\.check\(\)/);
  assert.doesNotMatch(settings, /4\.2\.0 · \$\{c\.upToDate\}|setUpdateMessage\(c\.salapiUpToDate\)/);
});

test("offline, update and not-found lines exist in all four languages", () => {
  for (const [en, row] of Object.entries(SHELL_COPY)) {
    assert.equal(row.length, 3, en);
    const holes = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(",");
    for (const text of row) { assert.ok(text.trim().length > 0, en); assert.equal(holes(text), holes(en), `${en} → ${text}`); }
  }
  assert.equal(shellCopy("tl", "You're offline"), "Offline ka");
  assert.equal(shellCopy("id", "Updated to {version}", { version: "v4.2.217" }), "Sudah update ke v4.2.217");
  assert.match(read("../app/not-found.tsx"), /NotFoundScreen/, "an unknown path gets the translated page, not Next's English default");
});

test("the shell mounts the offline screen, the update strip and the top fade in the phone frame", () => {
  const layout = read("../app/layout.tsx");
  for (const part of ["<TopFade />", "<UpdateStrip stamp=", "<OfflineOverlay />"]) assert.ok(layout.includes(part), part);
  const shell = read("../components/AppShell.tsx");
  assert.match(shell, /role="alertdialog"/);
  assert.match(shell, /Still offline\. Check your connection\./);
  assert.match(shell, /pathname === "\/app" \|\| pathname === "\/"/, "the update strip shows on Home only");
  const css = read("../app/globals.css");
  assert.match(css, /\.sl-tabbar \{[^}]*background:var\(--sl-nav-fill\)/, "the tab bar's glass has its tint");
  assert.match(css, /--sl-nav-fill: #ffffffd9;/, "85% white in Light");
  assert.match(css, /--sl-nav-fill: #1c1c1ce0;/, "the card colour at 88% in Dark");
  // Hover only where a pointer hovers (DESIGN.md "Motion").
  const outside = css.replace(/@media \(hover:hover\) and \(pointer:fine\) \{[\s\S]*?\n\}/g, "").replace(/@media \(hover: hover\) and \(pointer: fine\) \{[\s\S]*?\n  \}/g, "");
  assert.doesNotMatch(outside, /:hover/);
  assert.match(css, /\.sl-btn:active:not\(:disabled\) \{ scale:\.96; \}/);
  assert.match(css, /\.sl-row\[role=button\]:active \{ opacity:\.7; \}/);
});

// Tab label colours, held to the v4.2 source (sawargy/salapi-app@ffc854b, src/index.css:143-151): an idle tab's word is
// the sub grey, the lit tab's word is primary on the 10% primary pill, and the centre (+) word is primary whether lit or
// not, with no pill when lit (`.tab-campaign { color: var(--primary-base) }`, `.tab-campaign[aria-current='page']
// { background: none }`). The centre word stays on one line (`white-space: nowrap`). Owner report (7 Dec 2026): the blue
// "Galang dana" under the + matches the source, so it is kept until a decision in plan-v42.md says otherwise.
test("the tab bar's labels take the source's idle, lit and centre colours", () => {
  const css = read("../app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = css.match(new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`));
    assert.ok(match, selector);
    return match[1];
  };
  assert.match(rule(".sl-tabbar-tab"), /color:var\(--sl-sub\)/, "an idle tab is grey");
  const lit = rule('.sl-tabbar-tab[aria-current="page"]');
  assert.match(lit, /color:var\(--sl-primary\)/, "the lit tab is primary");
  assert.match(lit, /background:var\(--sl-primary-10\)/, "on the 10% primary pill");
  const centre = rule(".sl-tabbar-tab[data-create]");
  assert.match(centre, /color:var\(--sl-primary\)/, "the centre word is primary, lit or not");
  assert.match(centre, /background:none/, "no pill under the centre word");
  assert.match(centre, /white-space:nowrap/, "one line");
  assert.ok(css.indexOf(".sl-tabbar-tab[data-create] {") > css.indexOf('.sl-tabbar-tab[aria-current="page"] {'), "the centre rule wins over the lit pill");
  const kit = read("../components/ui/kit.tsx");
  assert.match(kit, /className="sl-tabbar-tab" data-create=\{it\.fab \|\| undefined\} aria-current=\{isActive \? "page" : undefined\}/);
});

test("the skip link reads in the reader's language and stays the first thing the keyboard reaches", () => {
  const layout = read("../app/layout.tsx");
  assert.doesNotMatch(layout, /Skip to content/, "no English-only link in the layout");
  assert.match(layout, /<I18nProvider serverPreferences=\{i18nPreferences\}>\s*<SkipLink \/>/, "first inside the language provider");
  assert.equal(shellCopy("id", "Skip to content"), "Langsung ke konten");
  assert.match(read("../components/AppShell.tsx"), /className="sl-skip" href="#app-content">\{shellCopy\(locale, "Skip to content"\)\}/);
});

// Owner, 10 Dec 2026 ("only real changes"): what an entering screen already shows is marked to rise in, a list's rows on
// screen in order (from the sixth on with the sixth); nothing else is marked, so data that arrives later stays still.
// You (10 Dec): its screen-reader heading took the first place and its Preferences rows, on screen, popped in.
test("an entering screen marks its cards and every row on screen, in order, and nothing else", () => {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(read("../components/RouteMotion.tsx"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const animated = new Set<unknown>();
  const nested = new Set<unknown>();
  runInNewContext(code, { exports, require: () => ({}), window: { innerHeight: 800 }, getComputedStyle: (box: unknown) => ({ animationName: animated.has(box) ? "sl-skel" : "none" }) });
  const markEntering = exports.markEntering as (root: unknown) => void;
  type Done = (event: { target: unknown; animationName: string }) => void;
  const node = (laidOut = true, top = 0, size = 40) => {
    const props = new Map<string, string>(); const attrs = new Set<string>(); const ends = new Set<Done>();
    return { props, attrs, ends, classList: { contains: (name: string) => name === "sl-stagger" && nested.has(props) }, style: { setProperty: (key: string, value: string) => props.set(key, value) },
      getClientRects: () => laidOut ? [{}] : [], getBoundingClientRect: () => ({ top, width: laidOut ? size : 0, height: laidOut ? size : 0 }), setAttribute: (name: string) => attrs.add(name), removeAttribute: (name: string) => attrs.delete(name),
      addEventListener: (_: string, done: Done) => ends.add(done), removeEventListener: (_: string, done: Done) => ends.delete(done) };
  };
  const card = node();
  // A heading for screen readers only (1 px), eight rows on screen, one below the fold (800 px), and a list of its own.
  const list = node(true, 40); nested.add(list.props);
  const rows = [node(true, 0, 1), ...Array.from({ length: 8 }, (_, index) => node(true, 50 + index * 90)), node(true, 820)];
  const hidden = node(false);
  const shimmer = node(); animated.add(shimmer);
  markEntering({ querySelectorAll: (selector: string) => selector === ".sl-enter-rise" ? [card, hidden, shimmer] : selector === ".sl-stagger" ? [{ children: [list, ...rows] }] : [] });
  assert.ok(card.attrs.has("data-rise"));
  assert.deepEqual(rows.map(row => row.props.get("--rise") ?? null), [null, "0", "1", "2", "3", "4", "5", "5", "5", null]);
  assert.deepEqual(rows.map(row => row.attrs.has("data-rise")), [false, true, true, true, true, true, true, true, true, false]);
  assert.equal(hidden.attrs.size + shimmer.attrs.size, 0, "a box not laid out, or with its own animation, is left alone");
  assert.equal(list.attrs.size, 0, "a list inside a list is left to its own rows");
  // A child's animation ending does not end the rise; the rise's own end takes the mark away, once.
  for (const done of [...card.ends]) done({ target: rows[1], animationName: "sl-rise-in" });
  assert.ok(card.attrs.has("data-rise"));
  for (const done of [...card.ends]) done({ target: card, animationName: "sl-rise-in" });
  assert.equal(card.attrs.has("data-rise"), false);
  assert.equal(card.ends.size, 0);
  // Owner (13 Dec 2026, the Disaster Vault): a page that replaces its loading frame 30 ms into the rise joins it 30 ms in
  // (a negative delay), so its card does not jump; once the rise is over (480 ms) nothing new is marked.
  const joinEntering = exports.joinEntering as (root: unknown, elapsed: number) => void;
  const page = node(); const late = node();
  joinEntering({ querySelectorAll: (selector: string) => selector === ".sl-enter-rise:not([data-rise])" ? [page] : [] }, 30);
  assert.equal(page.props.get("--rise"), "-0.6");
  assert.ok(page.attrs.has("data-rise"));
  joinEntering({ querySelectorAll: () => [late] }, 480);
  assert.equal(late.attrs.size, 0);
});
