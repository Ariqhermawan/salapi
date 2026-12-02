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
