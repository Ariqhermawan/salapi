import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOME_MIN_ZOOM, homeFit, homeGreetingWraps } from "../lib/home-fit.ts";

test("Home fits compact and primary phone frames", () => {
  assert.deepEqual(homeFit(320, 568), { tier: "short", zoom: 0.887 });
  assert.deepEqual(homeFit(360, 640), { tier: "short", zoom: 1 });
  assert.deepEqual(homeFit(390, 844), { tier: "full", zoom: 1 });
  assert.deepEqual(homeFit(390, 844), homeFit(1440, 900));
  assert.deepEqual(homeFit(240, 320), { tier: "short", zoom: HOME_MIN_ZOOM });
  assert.deepEqual(homeFit(0, 0), { tier: "full", zoom: 1 });
});

test("long greetings may wrap only below the 390 px Home frame", () => {
  assert.equal(homeGreetingWraps(320), true);
  assert.equal(homeGreetingWraps(360), true);
  assert.equal(homeGreetingWraps(390), false);
  assert.equal(homeGreetingWraps(0), false);
});

// iPhone Safari with its toolbars (393x659) and 320x568: Home's box already stops at the tab bar, so it keeps none of
// the 90 px reserved for the bar (it left a ~100 px empty band), and the causes section and its empty card are never
// shorter than their content, so the Create cause button cannot slide under the tiles.
test("short Home fills the room to the tab bar and its empty card holds its buttons", () => {
  const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const picks = readFileSync(new URL("../components/HomeCausePicks.module.css", import.meta.url), "utf8");
  const short = /@media \(max-height:760px\) \{\s*\.sl-main:has\(\[data-testid="prototype-home"\]\),\s*\.sl-main:has\(\[data-testid="home-dashboard"\]\) \{([^}]*)\}/.exec(globals);
  assert.ok(short, "missing the short Home rule");
  assert.match(short[1], /height:calc\(100svh - 76px - env\(safe-area-inset-bottom,0px\)\)/);
  assert.match(short[1], /padding-bottom:0;/);
  assert.match(picks, /^\.causes \{[^}]*min-height:auto;/m);
  assert.match(picks, /^\.state\[data-empty\] \{[^}]*min-height:auto;/m);
  assert.doesNotMatch(picks, /^\.emptyContent \{[^}]*max-height/m);
  // The drawing takes only the room left over (flex basis 0), never the words' or buttons' room.
  assert.match(picks, /^\.emptyArt \{[^}]*flex:1 1 0; min-height:0; max-height:96px;/m);
  assert.match(picks, /\[data-fit="short"\]\) \.state\[data-empty\] \.create \{ height:44px;/);
});

// The Causes title is the source's t-h5 (500 24px/32px, no letter-spacing) at every fit from 375 px wide; only a row of
// 330 px or less (320/360 px phones) takes the source's short 20/24 so the longest languages still fit.
test("the Causes title is t-h5 24/32 and shrinks only on a 320/360 px row", () => {
  const picks = readFileSync(new URL("../components/HomeCausePicks.module.css", import.meta.url), "utf8");
  assert.match(picks, /^\.heading h2 \{[^}]*font-size: 24px; font-weight: 500; line-height: 32px; letter-spacing: normal;/m);
  assert.match(picks, /^\.heading \{[^}]*container-type: inline-size;/m);
  assert.match(picks, /@container \(max-width: 330px\) \{ \.heading h2 \{ font-size: 20px; line-height: 24px; \} \}/);
  assert.doesNotMatch(picks, /\[data-fit="short"\]\) \.heading h2/);
});
