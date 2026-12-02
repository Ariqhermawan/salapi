import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const landingUrl = new URL("../public/landing/index.html", import.meta.url);
const landing = readFileSync(landingUrl, "utf8");
const css = readFileSync(new URL("../public/landing/landing.css", import.meta.url), "utf8")
  + readFileSync(new URL("../public/landing/lp.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../public/landing/landing.js", import.meta.url), "utf8");

test("landing matches the prototype's page bar, three languages, sample figures, and responsive handset", () => {
  for (const [page, label] of [["hero", "tabHome"], ["app", "tabApp"]]) {
    assert.match(landing, new RegExp(`data-tab="${page}" data-copy="${label}"`));
  }
  assert.match(landing, /class="lp-bar">\s*<nav class="lp-tabs"/);
  assert.match(landing, /class="lp-lang" role="group"[^>]*data-copy-aria="language"/);
  assert.doesNotMatch(landing, /class="lp-try"/);
  for (const locale of ["en", "id", "tl"]) assert.match(js, new RegExp(`^    ${locale}:`, "m"));
  for (const label of ["statOrganizers", "statCauses", "statRaised", "statDonors", "statsNote"]) {
    assert.match(landing, new RegExp(`data-copy="${label}"`));
  }
  assert.match(landing, /class="live-app" src="\/app"/);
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
  assert.match(css, /--device-s: min\(0\.88, tan\(atan2\(100dvh - var\(--lp-bar\) - 32px, 868px\)\)/);
  assert.match(css, /margin-top: max\(0px, calc\(2 \* var\(--lp-bar\) - \(100dvh - 868px \* var\(--device-s\)\)\)\)/);
  assert.match(css, /#lp-veil \{ --s: min\(1, tan\(atan2\(100dvh - 112px, 868px\)\)\); padding-top: 64px; \}/);
});

test("landing links stay on production routes and map prototype documentation to /docs", () => {
  for (const route of ["app", "causes", "vaults", "send", "docs"]) {
    assert.ok(existsSync(new URL(`../app/${route}/page.tsx`, import.meta.url)), `missing /${route} route`);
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
