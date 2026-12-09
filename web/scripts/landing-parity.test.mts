import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const landingUrl = new URL("../public/landing/index.html", import.meta.url);
const landing = readFileSync(landingUrl, "utf8");
const css = readFileSync(new URL("../public/landing/landing.css", import.meta.url), "utf8")
  + readFileSync(new URL("../public/landing/lp.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../public/landing/landing.js", import.meta.url), "utf8");

test("landing matches the prototype's page bar, three languages, four figures, and responsive handset", () => {
  for (const [page, label] of [["hero", "tabHome"], ["app", "tabApp"]]) {
    assert.match(landing, new RegExp(`data-tab="${page}" data-copy="${label}"`));
  }
  assert.match(landing, /class="lp-bar">\s*<nav class="lp-tabs"/);
  assert.match(landing, /class="lp-lang" role="group"[^>]*data-copy-aria="language"/);
  assert.doesNotMatch(landing, /class="lp-try"/);
  for (const locale of ["en", "id", "tl"]) assert.match(js, new RegExp(`^    ${locale}:`, "m"));
  for (const label of ["statOrganizers", "statCauses", "statRaised", "statDonors"]) {
    assert.match(landing, new RegExp(`data-copy="${label}"`));
  }
  // The app loads into the phone from landing.js: once on the phone page, and on the hero only where the hand shows it.
  assert.match(landing, /class="live-app" data-src="\/app"/);
  assert.doesNotMatch(landing, /class="live-app" src=/);
  assert.match(js, /device\.inert = true/);
  assert.match(css, /@media \(max-width: 639px\)/);
  assert.match(css, /@media \(min-width: 1024px\)/);
  assert.match(css, /\.lp-bar \{/);
  assert.match(css, /\[data-lp='app'\] \.lp-lang \{/);
});

// The bar is 72 tall from 640 px wide, so the 40 px EN | ID | PH pill has 16 px over it and the tabs sit on the same
// middle line (prototype 29091d4 and 6cc0540, 2026-12-02; Imam: "terlalu mepet ke atas, rounded style tapi mepet keatas").
test("the bar is 72 tall from 640 wide and the phone and the veil follow it", () => {
  assert.match(css, /@media \(min-width: 640px\) \{\s*html\[data-site='lp'\] \{ --lp-bar: 72px; \}\s*\.lp-bar \.lp-tabs \{ align-self: center; height: 48px; \}/);
  assert.match(css, /html\[data-site='lp'\] \{ --lp-bar: 48px; \}/);
  assert.match(css, /\[data-lp='app'\] \.stage \{ padding-top: calc\(var\(--lp-bar\) \+ 16px\)/);
  assert.match(css, /--device-s: min\(0\.88, \(var\(--vh-n\) - 72 - 32\) \/ 868, \(var\(--vw-n\) - 620\) \/ 700\)/);
  assert.match(css, /margin-top: max\(0px, calc\(2 \* var\(--lp-bar\) - \(100dvh - 868px \* var\(--device-s\)\)\)\)/);
  assert.match(css, /#lp-veil \{ --s: min\(1, \(var\(--vh-n\) - 112\) \/ 868\); padding-top: 64px; \}/);
});

// iPad Safari (owner, 2026-12-06) read tan(atan2(<length>, <length>))'s angle in degrees as radians: the phone came out
// tiny and upside down. The scale is plain arithmetic on the window's size as numbers, written by index.html's head.
test("the phone's scale never uses the tan(atan2()) length-to-number trick", () => {
  const appCss = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.doesNotMatch((css + appCss).replace(/\/\*[\s\S]*?\*\//g, ""), /atan2\(/);
  assert.match(landing, /<head>[\s\S]*setProperty\("--vw-n"[\s\S]*setProperty\("--vh-n"[\s\S]*<\/head>/);
  assert.match(landing, /addEventListener\("resize", size\)/);
});

// From 1280 px wide the hero's switch leaves the bar and stands beside the hand, and the gaps between the figures open
// up (prototype 2259e41, 2026-12-02). The figures are real Stellar Testnet counts (owner decision, 2026-12-02), so the
// sample note is gone, as in the prototype.
test("from 1280 the hero's switch stands beside the hand and the real figures carry no sample note", () => {
  assert.match(css, /\.lp-stats \.lp-lang \{ display: none; \}/);
  assert.match(css, /@media \(min-width: 1280px\) \{\s*\[data-lp='hero'\] \.lp-bar \.lp-lang \{ display: none; \}/);
  assert.match(css, /\.lp-stats \.lp-lang \{ display: flex; position: absolute;/);
  // Two switches in the markup, one in the bar and one after the figures; CSS shows exactly one at every width.
  assert.equal(landing.match(/class="lp-lang"/g)?.length, 2);
  assert.match(landing, /<\/dl>\s*(?:<!--[^]*?-->\s*)?<div class="lp-lang"/);
  for (const words of ["statsNote", "Sample figures", "Angka contoh", "Halimbawa lang", "lp-stats-note"]) {
    assert.ok(!landing.includes(words) && !js.includes(words) && !css.includes(words), `sample note left: ${words}`);
  }
  // No figure is written into the page: each starts empty and hidden until /api/public/landing-stats answers.
  assert.match(landing, /class="lp-stats"[^>]*data-state="loading"/);
  for (const stat of ["organizers", "causes", "raised", "donors"]) assert.match(landing, new RegExp(`<div data-stat="${stat}"><dt[^>]*>[^<]+</dt><dd>&nbsp;</dd></div>`));
  assert.doesNotMatch(landing, /\$186,420|4,816|>128<|>342</);
  assert.match(js, /fetch\("\/api\/public\/landing-stats"/);
  assert.match(css, /\.lp-stats\[data-state='loading'\] dl \{ visibility: hidden; \}/);
  assert.match(css, /\.lp-stats\[data-state='off'\] dl \{ display: none; \}/);
  assert.match(css, /\.lp-stats dl > div\[hidden\] \{ display: none; \}/);
  // Wider gaps between the four figures: 48 from 640 wide, 40 on a short laptop, 32 on a small one.
  for (const [query, gap] of [
    ["\\(min-width: 640px\\)", 48],
    ["\\(min-width: 1024px\\) and \\(max-height: 820px\\)", 40],
    ["\\(min-width: 1024px\\) and \\(max-width: 1279px\\)", 32],
  ] as const) {
    assert.match(css, new RegExp(`@media ${query}[^@]*\\.lp-stats dl \\{[^}]*column-gap: ${gap}px;`));
  }
});

test("landing links stay on production routes and map prototype documentation to /docs", () => {
  // Send's page sits in its `(form)` route group (the group is not part of the URL).
  for (const page of ["app", "causes", "vaults", "send/(form)", "docs"]) {
    assert.ok(existsSync(new URL(`../app/${page}/page.tsx`, import.meta.url)), `missing app/${page}/page.tsx`);
  }
  assert.match(landing, /href="\/landing\?view=app#\/causes"/);
  assert.match(landing, /href="\/landing\?view=app#\/vaults"/);
  assert.match(landing, /href="\/landing\?view=app#\/send"/);
  assert.match(landing, /href="\/landing\?view=app#\/docs"/);
  assert.doesNotMatch(landing, /(?:href|src)="(?:\/lp|[^\"]*\?lp(?:=|"))/);
  assert.doesNotMatch(landing, /href="\/learn"/);
});

test("phone transitions retain the prototype timing and reduced-motion path", () => {
  for (const timing of ["LEAVE_MS = 200", "FLOOR_MS = 1300", "BACK_FLOOR_MS = 850", "REDUCED_FLOOR_MS = 500", "MAX_WAIT_MS = 3000"]) {
    assert.ok(js.includes(timing), `missing ${timing}`);
  }
  assert.ok(js.includes("sessionStorage.setItem(veilKey"));
  assert.ok(landing.includes("sessionStorage.getItem('salapi-lp-veil')"));
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.lp-veil-text \{[^}]*clip-path: none/);
});

test("the production page uses the prototype's landing artwork and mark", () => {
  for (const asset of ["assets/salapi-mark.svg", "assets/heart-art-line.png", "assets/hand-blue.webp", "assets/stellar.png", "assets/outfit-latin.woff2"]) {
    assert.ok(existsSync(new URL(`../public/landing/${asset}`, import.meta.url)), `missing ${asset}`);
  }
  assert.match(css, /hand-blue\.webp/);
});

// Owner, 10 Dec 2026 (iPad Safari and Android Chrome): Try the App drew the app inside a phone on an iPad and under the
// landing's bar on a phone. A touch screen (pointer: coarse) opens the app itself, full screen; the drawn phone and the
// phone page are for a computer. The landing and the app's own frame use the same test.
test("a phone or tablet opens the app itself, full screen, and only a computer draws the phone", () => {
  assert.ok(js.includes('const handheld = window.matchMedia?.("(pointer: coarse)").matches ?? false;'));
  assert.match(js, /const appHref = \(screen = ""\) => handheld \? withCampaign\(/);
  assert.match(js, /if \(appPage && handheld\) \{ location\.replace\(withCampaign\(appRouteFromHash\(\)\)\); return; \}/);
  assert.match(js, /if \(frame && appPage && !handheld\) \{/);
  const app = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(app, /@media\(min-width:640px\) and \(pointer:fine\) \{\n {2}\.sl-shell-preview \{/);
  assert.match(app, /@media\(max-width:639px\),\(pointer:coarse\) \{\n {2}\.sl-marketing \{ display:none; \}/);
  assert.doesNotMatch(app, /@media\(min-width:640px\) \{\n {2}\.sl-shell-preview/);
  // Every rule made for the drawn phone (a lifted bar, Home's padding) asks for the same fine pointer.
  const bare: string[] = [];
  const walk = (dir: URL) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(url);
      else if (entry.name.endsWith(".css") && /@media ?\(min-width: ?640px\) ?\{/.test(readFileSync(url, "utf8"))) bare.push(entry.name);
    }
  };
  walk(new URL("../app/", import.meta.url));
  walk(new URL("../components/", import.meta.url));
  assert.deepEqual(bare, []);
});
