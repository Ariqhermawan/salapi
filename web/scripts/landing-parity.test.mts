import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { WEB_VIEW_COOKIE, WEB_VIEW_SCREENS, webViewTarget } from "../lib/web-view.ts";

const landingUrl = new URL("../public/landing/index.html", import.meta.url);
const landing = readFileSync(landingUrl, "utf8");
const css = readFileSync(new URL("../public/landing/landing.css", import.meta.url), "utf8")
  + readFileSync(new URL("../public/landing/lp.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../public/landing/landing.js", import.meta.url), "utf8");

test("landing matches the prototype's page bar, three languages, four figures, and responsive handset", () => {
  assert.match(landing, /data-tab="hero" data-copy="tabHome"/);
  assert.match(landing, /data-tab="app"><span class="lp-tab-app" data-copy="tabApp">/);
  assert.match(landing, /class="lp-bar">\s*<nav class="lp-tabs"/);
  assert.match(landing, /class="lp-lang" role="group"[^>]*data-copy-aria="language"/);
  assert.doesNotMatch(landing, /class="lp-try"/);
  for (const locale of ["en", "id", "tl"]) assert.match(js, new RegExp(`^    ${locale}:`, "m"));
  for (const label of ["statOrganizers", "statCauses", "statRaised", "statDonors"]) {
    assert.match(landing, new RegExp(`data-copy="${label}"`));
  }
  // The app loads into the phone from landing.js, on the phone page alone. The first page has drawings in the phone's
  // place (Ariq, 23 Dec 2026), so it never loads the app.
  assert.match(landing, /class="live-app" title="Interactive Salapi app preview"/);
  assert.doesNotMatch(landing, /class="live-app"[^>]* (?:data-)?src=/);
  assert.match(css, /\[data-lp='hero'\] \.stage-lp \.device-slot \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 639px\)/);
  assert.match(css, /@media \(min-width: 1024px\)/);
  assert.match(css, /\.lp-bar \{/);
  assert.match(css, /\[data-lp='app'\] \.lp-lang \{/);
});

// WhatsApp and X read the first HTML only: the landing carries its own card (full addresses, a static file has no
// metadataBase), and every app page is named by its own title, so the layout must not set one for all of them.
test("a shared link names the page it opens, with a picture, and never Arisan", () => {
  for (const tag of ['property="og:title" content="Salapi · Community giving, traced on-chain"', 'property="og:image" content="https://salapi.app/opengraph-image.png"',
    'property="og:description"', 'property="og:url" content="https://salapi.app/"', 'name="twitter:card" content="summary_large_image"']) assert.ok(landing.includes(`<meta ${tag}`), tag);
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /openGraph: \{ type: "website", siteName: "Salapi" \},\s*twitter: \{ card: "summary_large_image" \},/);
  for (const source of [layout, landing]) assert.doesNotMatch(source, /Arisan/);
  assert.match(readFileSync(new URL("../app/vault/(home)/page.tsx", import.meta.url), "utf8"), /url: "\/og\/disaster-vault\.jpg"/);
  assert.ok(existsSync(new URL("../public/og/disaster-vault.jpg", import.meta.url)));
});

// The bar is 72 tall from 640 px wide, so the 40 px EN | ID | PH pill has 16 px over it and the tabs sit on the same
// middle line (prototype 29091d4 and 6cc0540, 2026-12-02; Imam: "terlalu mepet ke atas, rounded style tapi mepet keatas").
test("the bar is 72 tall from 640 wide and the phone and the veil follow it", () => {
  assert.match(css, /@media \(min-width: 640px\) \{\s*html\[data-site='lp'\] \{ --lp-bar: 72px; \}\s*\.lp-bar \.lp-tabs \{ align-self: center; height: 48px; \}/);
  assert.match(css, /html\[data-site='lp'\] \{ --lp-bar: 48px; \}/);
  assert.match(css, /\[data-lp='app'\] \.stage \{ padding-top: calc\(var\(--lp-bar\) \+ 16px\)/);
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

// Variant B "Editorial" (handoff SALAPI-LANDING-REVAMP, 10 Dec 2026): one flag switch in the bar (the chosen flag a
// pill with its code, no globe), the AIBC badge a link to the finalists' news, two action cards (Give, Send), and the
// real Stellar Testnet figures (owner decision, 2026-12-02), so no sample note and no figure written into the page.
test("the hero keeps one flag switch, links the AIBC badge out, and shows only real figures", () => {
  assert.equal(landing.match(/class="lp-lang"/g)?.length, 1);
  assert.match(landing, /<div class="lp-bar">[\s\S]*<div class="lp-lang"[\s\S]*<\/div>\s*<\/div>\s*<div class="device-slot">/);
  for (const [lang, code] of [["en", "EN"], ["id", "ID"], ["tl", "PH"]]) {
    assert.match(landing, new RegExp(`<button type="button" lang="${lang}" aria-label="[^"]+" title="[^"]+" aria-pressed="(?:true|false)" data-language="${lang}"><span class="lp-flag" aria-hidden="true"><svg[^]*?</svg></span><span class="lp-code">${code}</span></button>`));
  }
  assert.doesNotMatch((landing + css).replace(/<!--[^]*?-->|\/\*[^]*?\*\//g, ""), /globe/i);
  assert.match(css, /\[data-lp='app'\] \.lp-flag \{ display: none; \}/);
  // The finalist badge opens the news in a new tab and is not one of the app's own links.
  const award = 'href="https://aibc.world/news/aibc-startup-pitch-2026-finalists-announced/" target="_blank" rel="noopener noreferrer"';
  assert.equal(landing.split(award).length - 1, 2, "the chip and the phone eyebrow both link out");
  assert.doesNotMatch(landing, /<a[^>]*aibc\.world[^>]*data-leave/);
  // Owner, 10 Dec 2026: the Stellar Instawards badge stands beside AIBC's, in the badge row and over the phone's
  // headline, and opens the announcement on X; Powered by Stellar moves to the bar (from 768 px) or the foot.
  const insta = 'href="https://x.com/salapiapp/status/2124381294864056560" target="_blank" rel="noopener noreferrer"';
  assert.equal(landing.split(insta).length - 1, 2, "the chip and the phone eyebrow both link out");
  assert.doesNotMatch(landing, /<a[^>]*x\.com[^>]*data-leave/);
  assert.match(landing, /<div class="lp-bar">[\s\S]*<span class="lp-bar-powered">[\s\S]*<div class="lp-lang"/);
  assert.doesNotMatch(landing, /class="lp-chip lp-(?:powered|docs)"/);
  assert.match(css, /\.lp-bar-powered \{ display: none; \}\n@media \(min-width: 768px\) \{/);
  // The headline, in four parts so the first word of each line can be dimmed in every language.
  for (const key of ["headDim1", "headRest1", "headDim2", "headRest2", "lead1", "lead2", "linkCauses", "linkSend", "awardLink",
    "awardShortBefore", "awardShortAfter", "instaBefore", "instaAfter", "instaShortAfter", "instaLink"]) {
    for (const locale of ["en", "id", "tl"]) {
      const block = js.split(`    ${locale}:`)[1].split(/\n    (?:en|id|tl):/)[0];
      assert.match(block, new RegExp(`\\b${key}: "`), `${locale}.${key}`);
    }
  }
  assert.match(landing, /<title>Salapi · Community giving, traced on-chain<\/title>/);
  for (const words of ["save together", "Money for everyone", "Technology, invisible", "linkVaults"]) {
    assert.ok(!landing.includes(words) && !js.includes(words), `old copy left: ${words}`);
  }
  for (const words of ["statsNote", "Sample figures", "Angka contoh", "Halimbawa lang", "lp-stats-note"]) {
    assert.ok(!landing.includes(words) && !js.includes(words) && !css.includes(words), `sample note left: ${words}`);
  }
  // No figure is written into the page: each starts empty, its place shimmering, until /api/public/landing-stats answers.
  assert.match(landing, /class="lp-stats"[^>]*data-state="loading"/);
  for (const stat of ["signups", "organizers", "causes", "raised", "donors"]) {
    assert.match(landing, new RegExp(`<div(?: class="lp-stat-hero")? data-stat="${stat}"><dt data-copy="stat\\w+">[^<]+</dt><dd>(?:<img[^>]*>)?<span class="lp-n">&nbsp;</span>`));
  }
  assert.doesNotMatch(landing, /\$186,420|4,816|>128<|>342<|\$12,345|\$39\.53/);
  assert.match(js, /fetch\("\/api\/public\/landing-stats"/);
  assert.match(css, /\.lp-stats\[data-state='loading'\] \{ visibility: hidden; \}/);
  assert.match(css, /\.lp-stats\[data-state='off'\] \{ display: none; \}/);
  // Owner decision (10 Dec 2026, q1): the figure is donations plus confirmed USDC Sends, under "Donation & send volume",
  // only when all three (donations, Sends, vault contributions) were read in full; otherwise it stays donations alone.
  assert.match(js, /statRaised: "Total raised", statVolume: "Donation & send volume"/);
  for (const locale of ["id", "tl"]) assert.match(js.split(`    ${locale}:`)[1], /statRaised: "[^"]+", statVolume: "[^"]+"/);
  const volumeUnits = new Function(`const UNITS = /^(?:0|[1-9]\\d{0,38})$/;
    ${js.match(/function volumeUnits\(stats\) \{[^]*?\n {2}\}/)![0]} return volumeUnits;`)() as (stats: object) => string | null;
  assert.equal(volumeUnits({ raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000", vaultUsdcUnits: "0" }), "611100000");
  assert.equal(volumeUnits({ raisedUsdcUnits: "395300000", sentUsdcUnits: "0", vaultUsdcUnits: "0" }), "395300000");
  // A Disaster Vault contribution adds like a donation or a Send (owner, 10 Dec 2026).
  assert.equal(volumeUnits({ raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000", vaultUsdcUnits: "50000000" }), "661100000");
  for (const stats of [{ raisedUsdcUnits: "395300000" }, { raisedUsdcUnits: "395300000", sentUsdcUnits: null },
    { raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000" }, { raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000", vaultUsdcUnits: null },
    { raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000", vaultUsdcUnits: "-1" },
    { raisedUsdcUnits: "395300000", sentUsdcUnits: "1.5" }, { raisedUsdcUnits: null, sentUsdcUnits: "215800000" },
    { raisedStroops: "395300000", sentUsdcUnits: "215800000" }]) assert.equal(volumeUnits(stats), null, JSON.stringify(stats));
  assert.match(js, /raised: volume !== null \? usdFlow\(volume\)/);
  assert.match(js, /label\.dataset\.copy = volume !== null \? "statVolume" : "statRaised";/);
  // The USDC tag shows only for a USDC figure.
  assert.match(js, /unit\.hidden = !\(typeof stats\.raisedUsdcUnits === "string"/);
});

test("Docs is the bar's third tab, beside Try the App, in short words that fit a 320 px phone", () => {
  // Owner, 10 Dec 2026: Docs moves from the logo row to the tab bar at every size, so Indonesian and Filipino take
  // shorter tab words. On the phone page the Docs tab only changes the phone's screen (no veil, no page load).
  assert.match(landing, /<a class="lp-tab lp-tab-web" href="\/web" data-leave data-copy="tabWeb">Try with Web Version<\/a>\s*<a class="lp-tab" href="\/landing\?view=app" data-tab="app"><span class="lp-tab-app" data-copy="tabApp">Try the App<\/span><span class="lp-tab-mobile" data-copy="tabMobile">Try with Mobile Version<\/span><\/a>\s*<a class="lp-tab" href="\/landing\?view=app#\/docs" data-leave data-copy="docs">Docs<\/a>\s*<\/nav>/);
  // The web version tab (owner, 16 Dec 2026) shows on a computer only, so a phone keeps three tabs on one row.
  assert.match(css, /@media \(max-width: 1023px\), \(pointer: coarse\) \{ \.lp-tab-web \{ display: none; \} \}/);
  // Farrel, 18 Dec 2026: a computer has two ways in, "Try with Web Version" and "Try with Mobile Version" (the phone
  // page); everywhere else the app tab stays "Try the App", the only way in.
  assert.match(css, /\.lp-tab-mobile \{ display: none; \}\n@media \(min-width: 1024px\) and \(pointer: fine\) \{ \.lp-tab-mobile \{ display: inline; \} \.lp-tab-app \{ display: none; \} \}/);
  assert.match(js, /tabApp: "Try the App", tabMobile: "Try with Mobile Version", tabWeb: "Try with Web Version",/);
  assert.match(js, /tabMobile: "Coba Versi Mobile", tabWeb: "Coba Versi Web",/);
  assert.match(js, /tabMobile: "Subukan sa Mobile", tabWeb: "Subukan sa Web",/);
  assert.doesNotMatch(landing, /lp-docs-sm/);
  assert.match(js.split("    id:")[1], /tabApp: "Coba App"[\s\S]*?docs: "Docs"|docs: "Docs"[\s\S]*?tabApp: "Coba App"/);
  assert.match(js.split("    tl:")[1], /tabApp: "Subukan"/);
  assert.match(js, /if \(appPage && next\.pathname === location\.pathname && next\.search === location\.search\) \{\s*location\.hash = next\.hash;/);
});

test("landing links stay on production routes and map prototype documentation to /docs", () => {
  // The two panels, "Start a cause" and Docs carry data-leave, so a touch screen opens the app itself (appHref) rather than the phone page.
  for (const screen of ["causes", "send", "create", "docs"]) assert.match(landing, new RegExp(`href="/landing\\?view=app#/${screen}" data-leave`));
  // Send's page sits in its `(form)` route group (the group is not part of the URL).
  for (const page of ["app", "causes", "vaults", "send/(form)", "create", "docs"]) {
    assert.ok(existsSync(new URL(`../app/${page}/page.tsx`, import.meta.url)), `missing app/${page}/page.tsx`);
  }
  assert.match(landing, /href="\/landing\?view=app#\/causes"/);
  assert.doesNotMatch(landing, /#\/vaults"/);
  assert.match(landing, /href="\/landing\?view=app#\/send"/);
  assert.match(landing, /href="\/landing\?view=app#\/docs"/);
  assert.doesNotMatch(landing, /(?:href|src)="(?:\/lp|[^\"]*\?lp(?:=|"))/);
  assert.doesNotMatch(landing, /href="\/learn"/);
});

test("phone transitions retain the prototype timing and reduced-motion path", () => {
  for (const timing of ["LEAVE_MS = 200", "FLOOR_MS = 1300", "REDUCED_FLOOR_MS = 500", "MAX_WAIT_MS = 3000"]) {
    assert.ok(js.includes(timing), `missing ${timing}`);
  }
  assert.ok(js.includes("sessionStorage.setItem(veilKey"));
  assert.ok(landing.includes("sessionStorage.getItem('salapi-lp-veil')"));
  assert.match(css, /prefers-reduced-motion: reduce/);
  // Owner, 10 Dec 2026 ("Hapus di HP"): no veil on a phone-sized window, no floor of its own on a cold visit, and the
  // font blocks rather than swaps, so the text never changes face after it is drawn. A computer keeps its veil.
  assert.match(landing, /removeItem\('salapi-lp-veil'\);\s*\} catch \{\}\s*(?:\/\/[^\n]*\n\s*)?if \(window\.matchMedia\?\.\('\(max-width: 639px\)'\)\.matches\) return;[\s\S]*insertAdjacentHTML/);
  assert.doesNotMatch(js, /COLD_(?:MARK|FLOOR)_MS/);
  assert.match(js, /return since !== null \? Math\.max\(readyAt, since \+ floor\) : readyAt;/);
  assert.match(css, /font-display: block;/);
  assert.doesNotMatch(css, /font-display: swap/);
  assert.match(css, /\.lp-veil-text \{[^}]*clip-path: none/);
});

// 24 Dec 2026 (Ariq's recording): the drawn phone stood under the way to the web version and back to the landing, pages
// that have no phone. It belongs to Try with Mobile Version, whose veil is the light one; only that way has a time to fill.
test("the loading veil draws a phone, and waits for the drawing, only before the page with a phone in it", () => {
  assert.match(css, /#lp-veil:not\(\[data-tone="light"\]\) \.lp-veil-art svg \{ display: none; \}/);
  assert.match(landing, /\(document\.documentElement\.dataset\.lp === 'app' \? ' data-tone="light"' : ''\)/);
  assert.match(js, /const phone = !away && next\.searchParams\.get\("view"\) === "app";/);
  assert.match(js, /if \(phone\) try \{ sessionStorage\.setItem\(veilKey,/);
  assert.equal(js.split("sessionStorage.setItem(veilKey").length, 2, "no other way leaves a time to wait for");
  assert.match(js, /veil\.dataset\.tone = phone \? "light" : "dark";/);
});

// 24 Dec 2026: /web answers with a redirect only, about 0.2 s of nothing. A browser that already keeps the web version goes
// straight to the screen /web would have opened; the first time still goes through /web, whose cookie lasts a year.
test("a click on a /web link skips /web once the web version is kept, and lands where /web would", () => {
  const code = js.slice(js.indexOf("  function direct(href) {"), js.indexOf("  function leaveTo("));
  const go = (cookie: string, href: string, campaign = "") => new Function("document", "location", "withCampaign", `${code}\nreturn direct;`)(
    { cookie }, { href: "https://salapi.app/" }, (path: string) => (campaign ? `${path}${path.includes("?") ? "&" : "?"}${campaign}` : path))(href) as string;
  const kept = `salapi_locale=id; ${WEB_VIEW_COOKIE}=web`;
  for (const search of ["", ...WEB_VIEW_SCREENS.map(screen => `?screen=${screen}`)]) {
    assert.equal(go(kept, `/web${search}`), webViewTarget(search));
    assert.equal(go("salapi_locale=id", `/web${search}`), `/web${search}`);
  }
  assert.equal(go(kept, "/web?screen=/causes&utm_source=x", "utm_source=x"), webViewTarget("?screen=/causes&utm_source=x"));
  assert.equal(go(kept, "/landing?view=app#/send"), "/landing?view=app#/send");
  assert.equal(go(`${WEB_VIEW_COOKIE}=website`, "/web"), "/web");
});

test("the production page uses the prototype's landing artwork and mark", () => {
  for (const asset of ["assets/salapi-mark.svg", "assets/stellar.png", "assets/outfit-latin.woff2"]) {
    assert.ok(existsSync(new URL(`../public/landing/${asset}`, import.meta.url)), `missing ${asset}`);
  }
  // The hand with the phone and the two cards' art left with Ariq's pick of 23 Dec 2026 (two panels and a comic).
  assert.doesNotMatch(landing + css, /hand-blue|heart-art-line|doodle-send/);
});

// Owner, 10 Dec 2026 (iPad Safari and Android Chrome): Try the App drew the app inside a phone on an iPad and under the
// landing's bar on a phone. A touch screen (pointer: coarse) opens the app itself, full screen; the drawn phone and the
// phone page are for a computer. The landing and the app's own frame use the same test.
test("a phone or tablet opens the app itself, full screen, and only a computer draws the phone", () => {
  assert.ok(js.includes('const handheld = window.matchMedia?.("(pointer: coarse)").matches ?? false;'));
  assert.match(js, /const appHref = \(screen = "", web = true\) => \{\n {4}const named = [^\n]*\n {4}if \(handheld\) return withCampaign\(named \|\| "\/app"\);/);
  assert.match(js, /if \(appPage && handheld\) \{ location\.replace\(withCampaign\(appRouteFromHash\(\)\)\); return; \}/);
  assert.match(js, /if \(frame && appPage && !handheld\) \{/);
  assert.doesNotMatch(js, /min-width: 640px/);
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

test("the figures stay live, come back after Back, and roll with number-flow only when they change", async () => {
  // Owner, 10 Dec 2026: a gift, a Send or a new cause shows while the page is open, and Back never leaves the row empty.
  assert.match(js, /const STATS_EVERY_MS = 30000;/);
  assert.match(js, /setInterval\(\(\) => \{ if \(document\.visibilityState === "visible"\) loadStats\(\); \}, STATS_EVERY_MS\);/);
  assert.match(js, /addEventListener\("visibilitychange", \(\) => \{\s*if \(document\.visibilityState === "visible"\) \{ loadStats\(\); live\?\.open\(\); \} else live\?\.close\(\);/);
  assert.match(js, /window\.addEventListener\("pageshow", \(event\) => \{\s*if \(!event\.persisted\) return;[^]*?loadStats\(\);\s*live\?\.open\(\);\s*\}\);/);
  // Only the newest read draws, and a failed read keeps the figures already shown.
  assert.match(js, /if \(read !== statsRead\) return;\s*const at = Number\(body\?\.asOf\) \|\| 0;\s*if \(body\?\.ok === true && body\.stats && typeof body\.stats === "object" && at >= statsAt\) \{ stats = body\.stats; statsAt = at; \}\s*else missedStats\(\);/);
  // Owner, 11 Dec 2026 (the row sometimes never showed): a failed first read is tried again in 2, 4 and 8 s with the
  // row keeping its place, and only then gives the place up.
  assert.match(js, /function missedStats\(\) \{\s*if \(stats\) return;\s*if \(statsMisses < 3\) \{ setTimeout\(loadStats, 2000 \* 2 \*\* statsMisses\+\+\); return; \}\s*stats = \{\};\s*\}/);
  assert.match(js, /\}\)\.catch\(\(\) => \{\s*if \(read !== statsRead\) return;\s*missedStats\(\);\s*renderStats\(\);/);
  // Live (owner, 11 Dec 2026): the page follows the figures' row over Supabase Realtime while in view, never steps back
  // to an older count, and closes the socket when hidden or left, so the back/forward cache keeps the page.
  assert.match(js, /table: "landing_stats_snapshot"/);
  assert.match(js, /if \(!row\?\.stats \|\| typeof row\.stats !== "object" \|\| !\(at > statsAt\)\) return;/);
  assert.match(js, /\/\^https:\\\/\\\/\[a-z0-9-\]\+\\\.supabase\\\.co\$\//);
  assert.match(js, /window\.addEventListener\("pagehide", \(\) => live\?\.close\(\)\);/);
  // No count from zero: the first figure and a language switch are drawn in place, a changed value rolls.
  assert.match(js, /flow\.animated = !fresh && flow\.value !== figure\.value;/);
  assert.match(js, /import\("\/landing\/number-flow\/index\.js"\)/);
  // number-flow's fade room above and below each figure is taken back, so the panel is as tall as with plain text.
  assert.match(css, /\.lp-n number-flow \{ margin-block: calc\(-2 \* round\(nearest, calc\(var\(--number-flow-mask-height, 0\.25em\) \/ 2\), 1px\)\); \}/);
  // The copy in public/landing/number-flow is number-flow's own browser build, as the vendor script makes it.
  const { NUMBER_FLOW_FILES, target, vendored } = await import("./vendor-landing-number-flow.mjs");
  for (const name of NUMBER_FLOW_FILES) {
    assert.equal(readFileSync(new URL(name.replace(/\.mjs$/, ".js"), target), "utf8"), vendored(name),
      `public/landing/number-flow/${name} is stale: run node scripts/vendor-landing-number-flow.mjs`);
  }
  assert.ok(existsSync(new URL("LICENSE.md", target)));
});

// Farrel, 18 Dec 2026 (farreledwin/salapi#24, Neet: Try the App on a desktop still opened the phone picture): on a
// computer (from 1024 px with a mouse or trackpad, the web version's own test) Try the App, the hero's two panels, the
// comic's button and Docs open the web version at the screen they name; a phone or tablet opens the app itself as before;
// a narrower window and the phone page itself ("Phone version", a shared link) keep the phone page.
test("the hero's links open the web version on a computer, the app on a touch screen, and the phone page elsewhere", () => {
  const start = js.indexOf("  const computer = window.matchMedia");
  const end = js.indexOf("  document.querySelectorAll('[data-tab=\"hero\"], .lp-back')");
  assert.ok(start > 0 && end > start);
  assert.ok(js.includes('const computer = window.matchMedia?.("(min-width: 1024px) and (pointer: fine)") ?? null;'));
  const make = (handheld: boolean, wide: boolean, appPage: boolean, campaign = "") => new Function(
    "window", "handheld", "appPage", "home", "campaign", "withCampaign",
    `${js.slice(start, end)}\nreturn appHref;`,
  )({ matchMedia: () => ({ matches: wide }) }, handheld, appPage, "/landing", campaign,
    (path: string) => (campaign ? `${path}${path.includes("?") ? "&" : "?"}${campaign}` : path)) as (screen?: string, web?: boolean) => string;
  const computer = make(false, true, false, "utm_source=x");
  assert.equal(computer(), "/web?utm_source=x");
  assert.equal(computer("/causes"), "/web?screen=/causes&utm_source=x");
  // The bar's "Try with Mobile Version" keeps the phone page on a computer (Farrel, 18 Dec 2026); a phone still opens the app.
  assert.equal(computer("", false), "/landing?view=app&utm_source=x");
  assert.equal(make(true, false, false)("", false), "/app");
  assert.match(js, /document\.querySelector\('\[data-tab="app"\]'\)\?\.setAttribute\("href", appHref\("", false\)\);/);
  assert.equal(make(true, false, false)("/send"), "/send");
  assert.equal(make(true, false, false)(), "/app");
  assert.equal(make(false, false, false)("/docs"), "/landing?view=app#/docs");
  assert.equal(make(false, true, true)("/docs"), "/landing?view=app#/docs", "the phone page keeps its links in the phone");
  // Each link keeps the screen its HTML names, and follows the window across 1024 px.
  assert.match(js, /if \(target\.searchParams\.get\("view"\) === "app"\) link\.dataset\.screen = target\.hash\.slice\(1\);/);
  assert.match(js, /computer\?\.addEventListener\?\.\("change", pointAppLinks\);/);
  // /web opens only the screens the landing names; anything else opens Home, never a path from the address.
  assert.deepEqual([...WEB_VIEW_SCREENS], ["/causes", "/send", "/create", "/docs"]);
  for (const screen of WEB_VIEW_SCREENS) assert.ok(landing.includes(`href="/landing?view=app#${screen}" data-leave`), screen);
  assert.equal(webViewTarget("?screen=/causes&utm_source=x"), "/causes?utm_source=x");
  for (const screen of ["//evil.example", "https://evil.example", "/admin", "/causes/../admin", "causes", "/web"])
    assert.equal(webViewTarget(`?screen=${encodeURIComponent(screen)}`), "/app", screen);
  assert.equal(webViewTarget("?version=phone&screen=/send"), "/landing?view=app");
});

// farreledwin/salapi#28 (18 Dec 2026, Android tablet in landscape): a touch screen 1024 px wide or more held sideways no
// longer stretches the phone layout across the screen; it draws a 480 px column in the middle, after the full-width
// touch rule so it wins, and upright tablets keep the full width (owner, 11 Dec 2026).
test("a touch screen 1024 px wide in landscape draws the app as a 480 px column; upright keeps the full width", () => {
  const app = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const full = app.indexOf("@media(max-width:639px),(pointer:coarse) {");
  const column = app.indexOf("@media (pointer:coarse) and (min-width:1024px) and (orientation:landscape) {\n  .sl-app-frame-preview { width:480px; margin-inline:auto;");
  assert.ok(full > 0 && column > full, "the landscape column comes after the full-width touch rule");
  assert.match(app.slice(full, column), /\.sl-app-frame-preview \{ position:relative; width:100%;/);
});
