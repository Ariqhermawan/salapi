import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { runInNewContext } from "node:vm";
import { MEDIA_WIDTHS, isOptimizableMedia, mediaSources, optimizedMediaUrl, publicMediaOrigin } from "../lib/ui/optimized-media.ts";
import { WAVES_BOOT_SCRIPT, WAVES_KEPT_MS } from "../lib/ui/waves.ts";

// Performance pass 2 (5 Dec 2026): cause photos were drawn from their ~1500 px, 180–350 KB uploads on a 393 px phone
// (Home's picks and the LIVE strip's 46 px thumbnails alone pulled ~3 MB). These tests pin the resize path, its
// limits (only the configured public bucket, only widths Next serves) and its fallback, and keep Home's small assets
// small.

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const ORIGIN = "https://project-ref.supabase.co";
const COVER = `${ORIGIN}/storage/v1/object/public/cause-campaign-v1-media/public/a/b.jpg`;

test("only https photos in the configured project's public Storage are optimized", () => {
  assert.equal(publicMediaOrigin(ORIGIN), ORIGIN);
  assert.equal(publicMediaOrigin(""), null);
  assert.equal(publicMediaOrigin(undefined), null);
  assert.equal(publicMediaOrigin("http://project-ref.supabase.co"), null);
  assert.equal(publicMediaOrigin("https://user:pw@project-ref.supabase.co"), null);
  assert.equal(publicMediaOrigin("not a url"), null);

  assert.equal(isOptimizableMedia(COVER, ORIGIN), true);
  for (const other of [
    "/prototype-causes/cause.jpg",                                         // same-origin file: already served by us
    "https://other.supabase.co/storage/v1/object/public/x/y.jpg",          // another project
    `${ORIGIN}/storage/v1/object/sign/x/y.jpg?token=abc`,                  // a signed (private) object
    `${ORIGIN}/rest/v1/whatever`,                                          // not Storage
    // A proof photo the team may hide: the optimizer would go on serving its copy, so its own route makes the small one.
    `/api/public/cause-campaign-v5/1/proof/${"ab".repeat(32)}/0`, `https://salapi.app/api/public/cause-campaign-v5/1/proof/${"ab".repeat(32)}/0`,
    `${COVER}?v=2`,                                                        // a query: next.config's pattern has search ""
    "blob:https://salapi.app/123", "data:image/png;base64,AAAA", "", null, undefined,
  ]) assert.equal(isOptimizableMedia(other, ORIGIN), false, String(other));
  assert.equal(isOptimizableMedia(COVER, null), false, "no configured origin, nothing is rewritten");
});

test("an optimized cover offers only widths Next's optimizer serves, at its one allowed quality", () => {
  // Next 16 defaults: deviceSizes + imageSizes, qualities [75]. Any other width or quality is a 400 from /_next/image.
  const allowed = new Set([640, 750, 828, 1080, 1200, 1920, 2048, 3840, 32, 48, 64, 96, 128, 256, 384]);
  for (const width of MEDIA_WIDTHS) assert.ok(allowed.has(width), `width ${width}`);
  assert.equal(optimizedMediaUrl(COVER, 640), `/_next/image?url=${encodeURIComponent(COVER)}&w=640&q=75`);

  const full = mediaSources(COVER, "100vw", { min: 384 }, ORIGIN);
  assert.equal(full.sizes, "100vw");
  assert.equal(full.src, optimizedMediaUrl(COVER, 1080));
  assert.deepEqual(full.srcSet?.split(", ").map(entry => entry.split(" ")[1]), ["384w", "640w", "828w", "1080w"]);

  const thumb = mediaSources(COVER, "46px", { max: 256 }, ORIGIN);
  assert.deepEqual(thumb.srcSet?.split(", ").map(entry => entry.split(" ")[1]), ["128w", "256w"]);

  // Anything else is returned exactly as given, with no srcset.
  assert.deepEqual(mediaSources("/prototype-causes/cause.jpg", "100vw", {}, ORIGIN), { src: "/prototype-causes/cause.jpg" });
  assert.deepEqual(mediaSources(COVER, "100vw", {}, null), { src: COVER });
});

test("next.config allows exactly the public Storage path of the configured project", () => {
  const config = source("../next.config.ts");
  assert.match(config, /images:\s*\{\s*remotePatterns:\s*publicMediaPattern\(\)\s*\}/);
  assert.match(config, /pathname: "\/storage\/v1\/object\/public\/\*\*"/);
  assert.match(config, /process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(config, /url\.protocol !== "https:"/);
});

test("cause photos on Home, the peek, the LIVE strip and the cause page are drawn resized, with a fallback", () => {
  const media = source("../components/ui/MediaImg.tsx");
  assert.match(media, /setFailed\(src\)/, "a failed optimized load falls back to the original file");
  assert.match(media, /sizes=\{sources\.sizes\} srcSet=\{sources\.srcSet\} src=\{sources\.src\}/, "srcset before src");
  for (const [file, pattern] of [
    // Each pick's photo frame (Opsi 3 Kolase) draws every photo in it, the cover first, through MediaImg.
    ["../components/HomeCausePicks.tsx", /photos=\{\[cause\.coverSrc, \.\.\.cause\.morePhotos \?\? \[\]\]\} draw=\{\(src, sizes\) =>\s*<MediaImg className=\{styles\.cover\} src=\{src\}/],
    ["../components/CausePeek.tsx", /drawn\(i\) && <MediaImg src=\{src\}/],
    ["../components/HomeDonationTicker.tsx", /<MediaImg src=\{cause\.coverSrc\}[^>]*sizes="46px" maxWidth=\{256\}/],
    ["../components/screens/CauseV2DetailScreen.tsx", /<MediaImg className=\{styles\.heroImage\} src=\{media\.cover\}/],
  ] as const) {
    const text = source(file);
    assert.match(text, pattern, file);
    assert.doesNotMatch(text, /<img[^>]*src=\{(?:cause\.coverSrc|media\.cover)\}/, `${file} draws the original upload`);
  }
  const cards = source("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(cards, /const optimize = !live \|\| \(isOptimizableMedia\(src\) && !failed\)/);
  // A file of ours drawn as given: through next/image its address gets the deployment's number, which Home's never has.
  assert.match(cards, /if \(!optimize\) return <img src=\{src\} alt=""/, "one address for a picture on Home and on Donate");
});

// C50 (tester feedback, 19 Dec 2026): on a phone the first pick's cover is the Donate list's largest paint, and it waited
// as a lazy image behind the rest. Only that one cover is eager and high priority; every other photo stays lazy.
test("the Donate list's first pick asks for its cover at once and ahead of the rest, and only that cover", () => {
  const cards = source("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(cards, /<Image src=\{src\} fill sizes=\{sizes\} alt="" loading=\{first \? "eager" : undefined\} fetchPriority=\{priority\}/);
  assert.match(cards, /<img src=\{src\} alt="" loading=\{first \? "eager" : "lazy"\} decoding="async" fetchPriority=\{priority\}/);
  assert.match(cards, /const priority = first \? "high" as const : undefined;/);
  // The cover only (the collage's other panels get their own width as sizes), and only the first slide of the picks.
  assert.match(cards, /<CardImage src=\{src\} sizes=\{[^}]*\} live=\{live\} first=\{first && sizes === null\} \/>/);
  assert.match(cards, /<CausePhoto cause=\{cause\} width=\{[^}]*\} live=\{live\} first=\{first\} far=\{far\} \/>/);
  assert.match(cards, /reason=\{current\.reasons\?\.get\(cause\.id\)\} first=\{index === 0\} \/>/);
  // The picks' first card, and the first result of a search or a category; no other card is marked first.
  assert.equal((cards.match(/first=\{index === 0\}/g) ?? []).length, 2);
  assert.equal((cards.match(/first=\{/g) ?? []).length, 4);
  assert.doesNotMatch(cards, /<Image[^>]*\spriority[\s/>=]/, "Next 16 deprecates priority");
});

test("no screen downloads a public Storage photo at its upload size (Supabase egress, 3 and 9 Dec 2026)", () => {
  // Cached egress hit 12.71 GB on 3 Dec and 27.14 GB on 9 Dec, almost all of it cause photos fetched whole from
  // Supabase. Every photo that can be in the public bucket goes through the optimizer, with a fallback to the original.
  const image = source("../components/ui/MediaImage.tsx");
  assert.match(image, /const optimize = isOptimizableMedia\(src\) && failed !== src;/);
  assert.match(image, /unoptimized=\{!optimize\}/);
  assert.match(image, /if \(optimize\) setFailed\(src\); else onError\?\.\(event\);/, "only a failed original reaches onError");
  for (const [file, pattern, count] of [
    ["../components/screens/CauseV1DetailScreen.tsx", /<MediaImage [^>]*src=\{(?:photo\.url|hero|proof\.url)\}/g, 5],
    ["../components/screens/CauseV1DonationScreen.tsx", /<MediaImage src=\{cover\}/g, 2],
    ["../components/D4CampaignGallery.tsx", /<MediaImage [^>]*src=\{(?:selectedPhoto|photo)\.src\}/g, 2],
    ["../components/screens/OrganizerProfileScreen.tsx", /<MediaImage src=\{card\.image\}/g, 1],
    ["../components/cause/CauseParts.tsx", /<MediaImg src=\{src\}/g, 1],
    ["../components/cause/CauseActivityFeed.tsx", /<MediaImg key=\{item\.url\} src=\{item\.url\}/g, 1],
    ["../components/screens/TransparencyScreen.tsx", /<MediaImg src=\{disaster\.coverSrc\}/g, 2],
    ["../components/screens/CauseCreateLiveScreen.tsx", /<MediaImg src=\{coverSrc\}/g, 1],
    ["../components/screens/PrototypeCreateCauseScreen.tsx", /<MediaImg src=\{(?:file\.url|photo\.url|photos\[effectiveMainPhotoIndex\]\.url)\}/g, 3],
  ] as const) {
    const text = source(file);
    assert.equal(text.match(pattern)?.length ?? 0, count, file);
    // A remaining `unoptimized` is only for a same-origin asset or a local preview (blob) URL.
    for (const line of text.split("\n").filter(line => /\bunoptimized\b/.test(line)))
      assert.match(line, /src="\/|src=\{src\} alt=\{`\$\{copy\.photo\}/, `${file}: ${line.trim()}`);
    assert.doesNotMatch(text, /<img [^>]*src=\{(?:src|item\.url|coverSrc|featured\.media\[photoIndex\]\.url|photo\.url|file\.url)\}/, file);
  }
});

test("the small vault art in Activity and on its receipt is its 288 px copy, not the 1080 px poster", () => {
  for (const file of ["../components/screens/ActivityScreen.tsx", "../components/screens/TransferActivityDetail.tsx"])
    assert.match(source(file), /"\/prototype-ui\/disaster-vault-funded-288\.webp"/, file);
  assert.ok(statSync(new URL("../public/prototype-ui/disaster-vault-funded-288.webp", import.meta.url)).size < 40_000);
});

test("the cause page reads the market quote beside the cause record, not after it", () => {
  const page = source("../app/cause/[id]/page.tsx");
  const quote = page.indexOf("const marketRead = getMarketPrices();");
  const cause = page.indexOf("const result = await readCauseV2(route.routeId);");
  assert.ok(quote > 0 && cause > quote, "the quote starts before the cause read is awaited");
  assert.match(page, /readCauseDisplay\(route\.routeId, result\.campaign, result\.contractId\), marketRead\]\)/);
  const v2 = page.slice(page.indexOf("if (route) {"), page.indexOf('if (id.startsWith("v1-"))'));
  assert.equal((v2.match(/= getMarketPrices\(\)/g) ?? []).length, 1, "one quote read per Cause v2 page");
});

test("category drawings drawn at 32 px or less use their 96 px copies; the photo-less pick keeps the full drawing", async () => {
  const picks = source("../components/HomeCausePicks.tsx");
  assert.match(picks, /const thumb = !full && size <= 32;/);
  assert.match(picks, /srcSet=\{thumb \? `\$\{src\.replace\(\/\\\.png\$\/, "-96\.png"\)\} 96w, \$\{src\} 192w` : undefined\}/);
  assert.match(picks, /<CategoryArt name=\{cause\.category\} full \/>/, "drawn 40–88 px by its CSS");
  const { PROTOTYPE_CATEGORY_ASSETS } = await import("../lib/prototype-causes.ts");
  for (const [name, path] of Object.entries(PROTOTYPE_CATEGORY_ASSETS)) {
    const small = statSync(new URL(`../public${path.replace(/\.png$/, "-96.png")}`, import.meta.url)).size;
    assert.ok(small < 12_000, `${name}: ${small} bytes`);
  }
});

test("a phone does not download the computer's Home and Donate or a welcome it does not show", () => {
  // Each loads in its own file, still drawn by the server (22 Dec 2026: about 150 KB less before a phone's Home works).
  // The warm-up fetches Home and Donate by the import their `dynamic` holds: one written anywhere else gets files of its own.
  const screens = { "web/WebHome": "../app/page.tsx", "web/WebCauses": "../components/screens/CauseV1CausesScreen.tsx", "welcome/Welcome": "../app/page.tsx" };
  for (const [part, screen] of Object.entries(screens)) {
    const file = part === "welcome/Welcome" ? screen : "../components/WebView.tsx", name = part === "web/WebHome" ? "home" : "donate";
    assert.ok(source(file).includes(file === screen ? `dynamic(() => orReload(import("@/components/${part}")));`
      : `dynamic((${name} = () => import("@/components/${part}"), () => orReload(${name}())));`), `${file} loads ${part} where it shows`);
    if (file !== screen) assert.match(source(file), new RegExp(`whenScreenSettled\\(\\(\\) => \\{[^}]*\\b${name}\\(\\)`), `${part} is fetched ahead`);
    for (const each of [file, screen]) assert.ok(!source(each).includes(`from "@/components/${part}"`), `${each} never imports ${part} with the page`);
    if (file !== screen) assert.ok(!source(screen).includes(`import("@/components/${part}")`), `${screen} takes ${part} from WebView`);
  }
  // What draws Donate under Home is 1 KB and comes with the page: a file of its own held the first tap on Home. Donate itself does not.
  assert.match(source("../app/page.tsx"), /^import WebHomeDonate from "@\/components\/web\/WebHomeDonate";$/m);
  assert.match(source("../components/web/WebHomeDonate.tsx"), /dynamic\(\(\) => orReload\(import\("@\/components\/screens\/CauseV1CausesScreen"\)\)\)/);
});

test("a part whose file cannot be fetched loads the page again, once in 30 seconds", async () => {
  const { orReload } = await import("../lib/ui/or-reload.ts");
  const kept = new Map<string, string>();
  let reloads = 0;
  const before = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } },
    location: { reload: () => { reloads++; } },
  } });
  try {
    assert.equal(await orReload(Promise.resolve("part")), "part");
    assert.equal(reloads, 0);
    // The page is on its way out: nothing resolves, so no error screen shows.
    const gone = await Promise.race([orReload(Promise.reject(new Error("gone"))), new Promise(done => setTimeout(done, 20, "waiting"))]);
    assert.deepEqual([gone, reloads], ["waiting", 1]);
    await assert.rejects(orReload(Promise.reject(new Error("still gone"))), /still gone/);
    assert.equal(reloads, 1);
  } finally {
    if (before) Object.defineProperty(globalThis, "window", before); else Reflect.deleteProperty(globalThis, "window");
  }
});

test("the shell's pattern is the PNG's drawing in a light WebP, and no stylesheet still asks for the PNG", async () => {
  const { default: sharp } = await import("sharp");
  const pixels = (name: string) => sharp(readFileSync(new URL(`../public/illustrations/${name}`, import.meta.url))).ensureAlpha().raw().toBuffer();
  const [png, webp] = await Promise.all([pixels("home-card-pattern.png"), pixels("home-card-pattern.webp")]);
  assert.equal(webp.length, png.length);
  // 17 steps of transparency for the PNG's 68 (22 Dec 2026): at most 2 of 255 off, which no eye sees, for half the bytes.
  // Every screen draws a wave picture before its photos, so their weight is a wait on a slow phone.
  let off = 0;
  for (let i = 3; i < png.length; i += 4) {
    off = Math.max(off, Math.abs(png[i] - webp[i]));
    if (webp[i] && (webp[i - 3] & webp[i - 2] & webp[i - 1]) !== 255) assert.fail("the waves are white");
  }
  assert.ok(off <= 2, `${off} of 255 off`);
  for (const [name, kb] of [["home-card-pattern", 70], ["page-pattern", 85], ["page-pattern-light", 85], ["page-pattern-dark", 85]] as const) {
    const size = statSync(new URL(`../public/illustrations/${name}.webp`, import.meta.url)).size;
    assert.ok(size < kb * 1024, `${name}: ${size} bytes`);
  }
  // Sign in and KYC draw no copy of the mesh: the frame's one (globals.css `.sl-app-frame::before`) shows through them.
  for (const css of ["../components/screens/PrototypeHomeScreen.module.css",
    "../components/screens/PrototypeArisanListScreen.module.css", "../components/screens/PrototypeArisanRoomScreen.module.css",
    "../components/screens/TransferActivityDetail.module.css"]) {
    const text = source(css);
    assert.doesNotMatch(text, /home-card-pattern\.png/, css);
    assert.match(text, /home-card-pattern\.webp/, css);
  }
});

test("the page's mesh is the shell's pattern over its mirror image, so its tile repeats down the page without a break", async () => {
  const { default: sharp } = await import("sharp");
  const file = (name: string) => readFileSync(new URL(`../public/illustrations/${name}`, import.meta.url));
  // Lossless WebP may rewrite the colour of fully transparent pixels, so the drawing is compared by its alpha.
  const alpha = (image: ReturnType<typeof sharp>) => image.ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const band = await alpha(sharp(file("home-card-pattern.webp")));
  const mirror = await alpha(sharp(file("home-card-pattern.webp")).flip());
  const page = await alpha(sharp(file("page-pattern.webp")));
  assert.deepEqual([page.info.width, page.info.height], [band.info.width, band.info.height * 2]);
  assert.ok(page.data.equals(Buffer.concat([band.data, mirror.data])), "lossless: the band, then the band flipped upside down");
  // Light and Dark each draw that same mesh already in the source's colour, one colour throughout.
  for (const [name, colour] of [["page-pattern-light.webp", [0x33, 0x5c, 0xff]], ["page-pattern-dark.webp", [0x9d, 0xb0, 0xff]]] as const) {
    assert.ok((await alpha(sharp(file(name)))).data.equals(page.data), `${name} is the same drawing`);
    const { data } = await sharp(file(name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let off = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] && colour.some((value, channel) => data[i + channel] !== value)) off++;
    assert.equal(off, 0, `${name} has one colour`);
  }
  const globals = source("../app/globals.css");
  assert.match(globals, /\[data-waves\] \.sl-app-frame::before \{ background:url\('\/illustrations\/page-pattern-light\.webp'\) 0 0 \/ 100% 640px repeat-y; \}/);
  assert.match(globals, /:where\(\[data-waves\]\)\[data-theme="dark"\] \.sl-app-frame::before \{ background-image:url\('\/illustrations\/page-pattern-dark\.webp'\); \}/);
  // A mask file over a solid colour showed the whole page in that colour until the file arrived (22 Dec 2026).
  assert.doesNotMatch(globals, /mask:[^;]*url\('\/illustrations\/page-pattern/);
  assert.doesNotMatch(globals, /url\('\/illustrations\/home-card-pattern/);
});

test("a first visit installs the service worker only after the screen settles; a controlled page registers at once", () => {
  const pwa = source("../components/PwaRegister.tsx");
  assert.match(pwa, /if \(navigator\.serviceWorker\.controller\) \{\s+register\(\);\s+return whenScreenSettled\(\(\) => navigator\.serviceWorker\.controller\?\.postMessage\("save-missing"\)\);/,
    "and asks for the offline pictures still missing once the screen settles");
  assert.match(pwa, /const cancel = whenScreenSettled\(register\);/);
  assert.match(pwa, /window\.setTimeout\(register, 30_000\)/, "never later than 30 s");
  assert.match(pwa, /if \(done\) return;/, "registers once");
});

test("a cause's cover photos play as a story, each photo resized and fetched one step before it shows (owner, 16 Dec 2026)", () => {
  const screen = source("../components/screens/CauseV2DetailScreen.tsx");
  // Only a cause with a cover and more than one photo; a showcase disaster keeps its clip.
  assert.match(screen, /const storyOn = !showcase && Boolean\(media\.cover\) && storyCount > 1;/);
  // It loops both ways, and the next photo is mounted one step ahead, through MediaImg at a low priority.
  assert.match(screen, /const at = \(\(current\.at < storyCount \? current\.at : 0\) \+ step \+ storyCount\) % storyCount;/);
  // None is asked for before the cover is in, so the three never share a slow line (22 Dec 2026).
  assert.match(screen, /\{storyOn && loaded\.has\(0\) && media\.photos\.map\(\(src, index\) => index > 0 && \(index <= slide\.far \+ 1 \|\| index === storyCount - 1\)\s*\? <MediaImg key=\{`\$\{src\}-\$\{index\}`\} className=\{styles\.storySlide\}[^>]*fetchPriority="low"/);
  assert.match(screen, /if \(image\?\.complete\) startTransition\(\(\) => photoIn\(0\)\);/, "a cover that loaded before React started counts");
  // The bar's own 5 s animation moves it on; the pause button, the open gallery and a next photo still on its way hold it.
  assert.match(screen, /onAnimationEnd=\{event => \{ if \(event\.target === event\.currentTarget\) storyGo\(1\); \}\}/);
  assert.match(screen, /data-paused=\{storyPaused \|\| photo !== null \|\| !loaded\.has\(\(storyAt \+ 1\) % storyCount\) \|\| undefined\}/);
  // A tap opens the gallery on the photo shown, never right after a swipe.
  assert.match(screen, /if \(swiped\.current\) \{ swiped\.current = false; if \(event\.detail !== 0\) return; \}\s*setPhoto\(storyOn \? storyAt : 0\);/);
  const css = source("../components/cause/CauseSource.module.css");
  assert.match(css, /\.storyBars i\.storyNow \{ animation: causeStoryFill 5s linear forwards; \}/);
  assert.match(css, /\.storyBars\[data-paused\] i\.storyNow \{ animation-play-state: paused; \}/);
  // Reduced motion: no auto-advance and no pause button; a swipe still moves it.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.storySlide \{ transition: none; \}\s*\.storyBars i\.storyNow \{ animation: none; transform: none; \}\s*\.storyPause \{ display: none; \}/);
});

// Phone check, 25 Dec 2026: the browser asked for 19 covers at the start, most of them below or beside the screen, and they
// shared a slow line with the app's own code: Donate answered its first tap seconds later.
test("the Donate page the server sends carries the covers of the first screen, and the rest wait for the app", () => {
  const draw = (search: string) => {
    const { default: Donate } = appRequire({ stubs: {
      "@/components/I18nProvider": { useT: () => ({ locale: "en", t: (key: string) => key }) },
      "next/navigation": { useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }), usePathname: () => "/causes", useSearchParams: () => new URLSearchParams(search) },
    } })<{ default: ComponentType }>("@/components/screens/PrototypeCausesScreen");
    return renderToStaticMarkup(createElement(Donate));
  };
  const cards = (html: string) => html.split("<li>").slice(1), covers = (html: string) => cards(html).map(card => /data-nimg="fill"/.test(card) ? 1 : 0);
  const [picks, first, second] = draw("").split("<ul").slice(1);
  assert.deepEqual(covers(picks).slice(0, 3), [1, 1, 0], "the pick on screen and the one that shows its edge");
  assert.ok(covers(first).slice(0, 2).every(Boolean) && covers(first).slice(2).every(cover => !cover), "the first category's row");
  assert.ok(cards(second).length > 0 && covers(second).every(cover => !cover), "no row further down");
  assert.match(picks, /<img[^>]*sizes="312px"/, "a pick asks for its own width, not the page's");
  const list = covers(draw("q=a"));
  assert.ok(list.length > 5);
  assert.equal(list.reduce<number>((sum, cover) => sum + cover, 0), 3, "a search draws the first three");
});

test("a first visit asks for the waves only after the page has loaded; a phone that has them draws them at once", () => {
  // No rule outside `data-waves` may name a wave picture: the browser would fetch it beside the code and the first photo.
  for (const css of ["../app/globals.css", "../components/screens/PrototypeHomeScreen.module.css"])
    for (const rule of source(css).replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]+\{[^{}]*(?:page-pattern-(?:light|dark)|home-card-pattern)[^{}]*\}/g) ?? [])
      assert.match(rule, /^\s*(?::global\(|:where\()?\[data-waves\]/, rule);
  const visit = (stored: string | null, theme = "light") => {
    const page = { attrs: { "data-theme": theme } as Record<string, string>, asked: [] as string[], stored, load: () => {}, arrive: () => {} };
    runInNewContext(WAVES_BOOT_SCRIPT, {
      document: { documentElement: { setAttribute: (name: string, value: string) => { page.attrs[name] = value; }, getAttribute: (name: string) => page.attrs[name] } },
      localStorage: { getItem: () => page.stored, setItem: (_: string, value: unknown) => { page.stored = String(value); } },
      addEventListener: (name: string, run: () => void) => { if (name === "load") page.load = run; },
      Image: class { onload = () => {}; set src(url: string) { page.asked.push(url); page.arrive = () => this.onload(); } },
    });
    return page;
  };
  const first = visit(null, "dark");
  assert.deepEqual([first.attrs["data-waves"], first.asked], [undefined, []], "nothing before the page has loaded");
  first.load();
  assert.deepEqual([first.attrs["data-waves"], first.asked], [undefined, ["/illustrations/page-pattern-dark.webp"]], "nothing shows until it is there");
  first.arrive();
  assert.equal(first.attrs["data-waves"], "in", "then it fades in");
  const next = visit(first.stored);
  assert.deepEqual([next.attrs["data-waves"], next.asked], ["", []], "there with the first paint, no fade");
  assert.equal(visit(String(Date.now() - WAVES_KEPT_MS - 1000)).attrs["data-waves"], undefined, "a phone that may have dropped them starts over");
  assert.match(source("../app/layout.tsx"), /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: WAVES_BOOT_SCRIPT \}\} \/>/);
});
