import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { HOME_MIN_ZOOM, homeFit } from "../lib/home-fit.ts";

test("Home fits compact and primary phone frames", () => {
  assert.deepEqual(homeFit(320, 568), { tier: "short", zoom: 0.887 });
  assert.deepEqual(homeFit(360, 640), { tier: "short", zoom: 1 });
  assert.deepEqual(homeFit(390, 844), { tier: "full", zoom: 1 });
  assert.deepEqual(homeFit(390, 844), homeFit(1440, 900));
  assert.deepEqual(homeFit(240, 320), { tier: "short", zoom: HOME_MIN_ZOOM });
  assert.deepEqual(homeFit(0, 0), { tier: "full", zoom: 1 });
});

const SHORT = "@container phone ((width >= 360px) and (height <= 700px)) or ((width < 360px) and (aspect-ratio >= 18 / 35)) {";
/** What a stylesheet draws on a short phone only. */
const shortFit = (css: string) => { const at = css.indexOf(SHORT); assert.ok(at >= 0, "missing the short phone's block"); return css.slice(at, css.indexOf("\n}", at)); };

// 27 Dec 2026: code measured the phone after the first paint, and the wallet card jumped 26 to 41 px on a short one. The
// stylesheets decide now, all three by the same words, and those words are homeFit's short tier.
test("the short phone is one rule in Home's three stylesheets, and it is homeFit's", () => {
  for (const file of ["screens/PrototypeHomeScreen", "HomeCausePicks", "HomeDonationTicker"]) {
    const css = readFileSync(new URL(`../components/${file}.module.css`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(shortFit(css), /\[data-fit\]/);
    assert.equal(css.split("[data-fit").length, shortFit(css).split("[data-fit").length, `${file}: a [data-fit] rule outside the short phone's block`);
  }
  for (let width = 280; width <= 480; width++) for (let height = 480; height <= 960; height++) {
    const short = (width >= 360 && height <= 700) || (width < 360 && width / height >= 18 / 35);
    assert.equal(short, homeFit(width, height).tier === "short", `${width}x${height}`);
  }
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
  assert.match(shortFit(picks), /\[data-fit\]\) \.state\[data-empty\] \.create \{ height:44px;/);
});

// The Causes title follows the source exactly: t-h5 (500 24px/32px, no letter-spacing) at the full fit, and the short
// fit's 20/24 (ariq-review.css `[data-fit='short'] > :has(> h2) > h2`) at every width.
test("the Causes title is t-h5 24/32 on a tall phone and 20/24 at the short fit", () => {
  const picks = readFileSync(new URL("../components/HomeCausePicks.module.css", import.meta.url), "utf8");
  assert.match(picks, /^\.heading h2 \{[^}]*font-size: 24px; font-weight: 500; line-height: 32px; letter-spacing: normal;/m);
  assert.match(shortFit(picks), /\[data-fit\]\) \.heading h2 \{ font-size:20px; line-height:24px; \}/);
  assert.doesNotMatch(picks, /@container \(max-width: 330px\)/);
});

// Owner, 7 Dec 2026: in the landing's "Try the App" handset Home scrolled by 1 px and a bar ran down the right edge.
// Home fills #app-content's room exactly (never 100cqh plus anything), and no scroller in the app draws a bar.
test("Home fills the handset without scrolling and no scroller draws a bar", () => {
  const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const home = readFileSync(new URL("../components/screens/PrototypeHomeScreen.module.css", import.meta.url), "utf8");

  assert.match(globals, /\n\.sl-main \{[^}]*scrollbar-width: none;/);
  assert.match(globals, /\n\.sl-app-frame, \.sl-app-frame \* \{ scrollbar-width: none; \}/);
  assert.match(globals, /\n\.sl-app-frame::-webkit-scrollbar, \.sl-app-frame ::-webkit-scrollbar \{ display: none; \}/);
  const visibleBars: string[] = [];
  const walk = (dir: URL) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(url);
      else if (entry.name.endsWith(".css") && /scrollbar-width:\s*(thin|auto)|scrollbar-color/.test(readFileSync(url, "utf8"))) visibleBars.push(url.pathname);
    }
  };
  walk(new URL("../app/", import.meta.url));
  walk(new URL("../components/", import.meta.url));
  assert.deepEqual(visibleBars, []);

  // The full fit is exactly the scroller's room, and the shell keeps 90 px of it for the tab bar.
  assert.match(home, /^\.liveHome \{ height:calc\(100cqh \/ var\(--home-zoom,1\)\); \}$/m);
  assert.doesNotMatch(home, /100cqh \+/);
  assert.match(globals, /\.sl-main:has\(\[data-testid="home-dashboard"\]\) \{ container:prototype-home-viewport \/ size; padding-bottom:calc\(env\(safe-area-inset-bottom,0px\) \+ 90px\); \}/);
  // 390 x 844 handset, on desktop (status bar 54, Home padding 2/12) and in the landing's iframe (status bar 56, padding
  // 0/12): the header starts at 56 and the tiles end at 742, 16 px over the tab bar at 758, as the source measures it.
  // The drawn handset is a computer's (mouse or trackpad); a touch screen shows the app itself (owner, 10 Dec 2026).
  const desktopBar = Number(/@media\(min-width:640px\) and \(pointer:fine\) \{[\s\S]*?\.sl-preview-status-spacer \{ height:(\d+)px; \}/.exec(globals)?.[1]);
  const framedBar = Number(/html\[data-landing-embed="framed"\] \.sl-preview-status-spacer \{ flex:none; height:(\d+)px; \}/.exec(globals)?.[1]);
  const desktopEnd = Number(/@media \(min-width:640px\) and \(pointer:fine\) \{\s*\.liveHome \{ padding-bottom:(\d+)px; \}/.exec(home)?.[1]);
  const framed = /:global\(html\[data-landing-embed="framed"\]\) \.liveHome \{ padding-top:(\d+); padding-bottom:(\d+)px; \}/.exec(home);
  assert.ok(framed, "missing the landing handset's Home padding");
  const basePaddingTop = Number(/^\.home \{[^}]*padding:(\d+)px 16px \d+px;/m.exec(home)?.[1]);
  const room = (bar: number) => 844 - bar - 90;
  assert.equal(desktopBar + basePaddingTop, 56);
  assert.equal(framedBar + Number(framed[1]), 56);
  assert.equal(desktopBar + room(desktopBar) - desktopEnd, 742);
  assert.equal(framedBar + room(framedBar) - Number(framed[2]), 742);
  assert.equal(844 - 22 - 64 - 742, 16);
});
