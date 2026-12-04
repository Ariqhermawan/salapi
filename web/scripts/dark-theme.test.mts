import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

// The Dark theme's foundation (app/globals.css): every --sl-* token carries a Light and a Dark value, the Dark values
// are the v4.2 source's (salapi-prototype src/tokens.css, read 2026-12-04), the tab bar's glass keeps its grey labels
// readable over any page in both themes (source src/lib/tabBarContrast.test.ts), and the shell's shared parts draw
// with tokens only, so a theme switch reaches them.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../app/globals.css");
const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
const block = (selector: RegExp) => {
  const match = uncommented.match(selector);
  assert.ok(match, String(selector));
  return match[1];
};
const LIGHT = block(/:root, \[data-theme="light"\] \{([\s\S]*?)\n\}/);
const DARK = block(/\n\[data-theme="dark"\] \{([\s\S]*?)\n\}/);
const tokens = (body: string) => new Map([...body.matchAll(/(--sl-[a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const light = tokens(LIGHT);
const dark = tokens(DARK);

test("every --sl-* token has a Light and a Dark value", () => {
  assert.ok(light.size >= 50, `${light.size} Light tokens`);
  assert.deepEqual([...dark.keys()].sort(), [...light.keys()].sort(), "the two themes name the same tokens");
  assert.match(LIGHT, /color-scheme: light;/);
  assert.match(DARK, /color-scheme: dark;/, "form controls and scrollbars follow the theme");
});

// Each Dark token and the source token whose Dark value it carries (src/tokens.css, `:root, [data-theme='dark']`).
const SOURCE_DARK: Record<string, [source: string, value: string]> = {
  "--sl-stage": ["--stage", "#0d0d0d"],
  "--sl-canvas": ["--page", "#171717"],
  "--sl-page-top": ["--page-top", "#171717"],
  "--sl-base": ["--bg-white-0", "#171717"],
  "--sl-surface": ["--card", "#1c1c1c"],
  "--sl-surface-alt": ["--bg-weak-50", "#262626"],
  "--sl-fill": ["--bg-soft-200", "#333333"],
  "--sl-well": ["--well", "#171717"],
  "--sl-ink": ["--text-strong-950", "#ffffff"],
  "--sl-sub": ["--text-sub-600", "#a3a3a3"],
  "--sl-soft": ["--text-soft-400", "#7b7b7b"],
  "--sl-disabled": ["--icon-disabled-300", "#5c5c5c"],
  "--sl-line": ["--stroke-soft-200", "#262626"],
  "--sl-primary": ["--primary-base", "#4d82ff"],
  "--sl-grad-top": ["--grad-top", "#2547d0"],
  "--sl-grad-bottom": ["--grad-bottom", "#4d82ff"],
  "--sl-tint": ["--information-lighter", "#476cff29"],
  "--sl-primary-10": ["--alpha-primary-10", "#476cff1a"],
  "--sl-white-16": ["--alpha-white-16", "#ffffff29"],
  "--sl-success": ["--success-base", "#1daf61"],
  "--sl-success-tint": ["--success-lighter", "#1fc16b1a"],
  "--sl-warning-base": ["--warning-base", "#e16614"],
  "--sl-warning-tint": ["--warning-lighter", "#fa731929"],
  "--sl-away": ["--away-base", "#f6b51e"],
  "--sl-away-tint": ["--away-lighter", "#fbc64b29"],
  "--sl-faded-tint": ["--faded-lighter", "#a3a3a31a"],
  "--sl-overlay": ["--overlay-gray", "#0000008f"],
  "--sl-glass-fill": ["--glass-fill", "#1c1c1ccc"],
  "--sl-glass-hair": ["--glass-hair", "transparent"],
  "--sl-glass-rim": ["--glass-rim", "#ffffff29"],
  "--sl-glass-line": ["--nav-border", "#ffffff14"],
  "--sl-nav-fill": ["--nav-fill", "#1c1c1ce0"],
  "--sl-glass-shadow": ["--nav-shadow", "0 10px 28px -10px rgb(0 0 0 / 0.6), 0 2px 6px rgb(0 0 0 / 0.3)"],
  "--sl-card-shadow": ["--card-shadow", "0 1px 1px -0.5px rgb(0 0 0 / 0.24), 0 3px 3px -1.5px rgb(0 0 0 / 0.24), 0 6px 6px -3px rgb(0 0 0 / 0.2), 0 10px 10px -5px rgb(0 0 0 / 0.12)"],
  "--sl-shadow-sm": ["--xs-shadow", "0 1px 2px rgb(10 13 20 / 0.03)"],
  "--sl-segmented-shadow": ["--segmented-shadow", "0 6px 10px #0e121b0f, 0 2px 4px #0e121b08"],
  "--sl-title-end": ["--title-end", "#d1d1d1"],
  "--sl-trust": [".og-trust (ariq-review.css)", "#16224a"],
  "--sl-pattern": [".phone::before (ariq-review.css)", "#9db0ff"],
  "--sl-field": [".input in Dark (ariq-review.css): --bg-white-0", "#171717"],
  "--sl-field-line": [".input in Dark (ariq-review.css): --bg-soft-200", "#333333"],
  "--sl-toast": [".toast in Dark (ariq-review.css): --bg-soft-200", "#333333"],
};

test("the Dark values are the source's", () => {
  for (const [name, [source, value]] of Object.entries(SOURCE_DARK)) {
    assert.equal(dark.get(name)?.toLowerCase(), value.toLowerCase(), `${name} carries the source's Dark ${source}`);
  }
  assert.match(dark.get("--sl-alert-shadow")!, /^0 96px 96px -32px rgb\(0 0 0 \/ 0\.32\)/, "--alert-shadow, in black in Dark");
});

test("Dark cards sit one step above the page, with the 1px inside border and card-shadow/small-dark (DESIGN.md Elevation)", () => {
  assert.notEqual(dark.get("--sl-surface"), dark.get("--sl-canvas"), "a card is not the page colour");
  assert.equal(dark.get("--sl-line"), "#262626");
  for (const file of ["../components/screens/SettingsRevamp.module.css", "../components/wallet/WalletKit.module.css", "../components/wallet/AmountCard.module.css"]) {
    const card = read(file).match(/\n\.(?:card|profile) \{([^}]*)\}/)![1];
    assert.match(card, /border: 1px solid var\(--sl-line\)/, file);
    assert.match(card, /background: var\(--sl-surface\)/, file);
    assert.match(card, /box-shadow: var\(--sl-card-shadow\)/, file);
  }
});

/** `#rrggbb` or `#rrggbbaa` as [r, g, b] (0 to 255) and its alpha (0 to 1). */
function parse(hex: string): [number[], number] {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [[n(1), n(3), n(5)], hex.length === 9 ? n(7) / 255 : 1];
}
const over = (tint: string, backdrop: number[]) => {
  const [rgb, a] = parse(tint);
  return rgb.map((c, i) => c * a + backdrop[i] * (1 - a));
};
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(c => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const rule = (sheet: string, selector: string) =>
  [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(m => m[1].trim().replace(/\s+/g, " ") === selector)?.[2] ?? "";

test("the tab bar draws with the glass tint and the grey label colour, at its size and place", () => {
  const bar = rule(uncommented, ".sl-tabbar");
  assert.match(bar, /background:var\(--sl-nav-fill\)/);
  assert.match(bar, /backdrop-filter:blur\(20px\)/);
  assert.match(bar, /height:64px/);
  assert.match(bar, /inset:auto 16px calc\(12px \+ env\(safe-area-inset-bottom, 0px\)\) 16px/);
  assert.match(bar, /box-shadow:inset 0 1px var\(--sl-glass-rim\)/, "the rim, both themes");
  assert.match(rule(uncommented, ".sl-tabbar-tab"), /color:var\(--sl-sub\)/);
  assert.match(rule(uncommented, '.sl-tabbar-tab[aria-current="page"]'), /background:var\(--sl-primary-10\)/);
});

for (const [name, theme] of [["Light", light], ["Dark", dark]] as const) {
  test(`the ${name} tab bar keeps its inactive labels at 4.5 to 1 over a white page and over a black one`, () => {
    const fill = theme.get("--sl-nav-fill")!;
    const label = parse(theme.get("--sl-sub")!)[0];
    assert.match(fill, /^#[0-9a-f]{8}$/i, "a tint, not transparent");
    assert.ok(contrast(label, over(fill, WHITE)) >= 4.5, `${name} over white: ${contrast(label, over(fill, WHITE)).toFixed(2)}`);
    assert.ok(contrast(label, over(fill, BLACK)) >= 4.5, `${name} over black: ${contrast(label, over(fill, BLACK)).toFixed(2)}`);
  });

  test(`the ${name} tab bar glass stays see-through`, () => {
    assert.ok(parse(theme.get("--sl-nav-fill")!)[1] < 0.92);
  });
}

test("the pinned bars share the tab bar's glass in both themes (DESIGN.md: the pinned bar is the tab bar's capsule)", () => {
  assert.match(read("../components/wallet/WalletKit.module.css"), /background: var\(--sl-nav-fill\)/);
  assert.match(read("../components/cause/CauseSource.module.css"), /\.ctaBar \{[^}]*background: var\(--sl-nav-fill\)/);
  assert.match(read("../components/VaultParts.module.css"), /\.cta \{[^}]*background: var\(--sl-nav-fill\)/);
});

test("text on the page, the card and a field keeps 4.5 to 1 in Dark", () => {
  const solid = (hex: string) => parse(hex)[0];
  for (const ground of ["--sl-canvas", "--sl-surface", "--sl-field"]) {
    for (const ink of ["--sl-ink", "--sl-sub"]) {
      const ratio = contrast(solid(dark.get(ink)!), solid(dark.get(ground)!));
      assert.ok(ratio >= 4.5, `${ink} on ${ground}: ${ratio.toFixed(2)}`);
    }
  }
  const warning = contrast(solid(dark.get("--sl-warning")!), over(dark.get("--sl-warning-tint")!, solid(dark.get("--sl-surface")!)));
  assert.ok(warning >= 4.5, `warning text on its tint: ${warning.toFixed(2)}`);
  const danger = contrast(solid(dark.get("--sl-danger")!), solid(dark.get("--sl-surface")!));
  assert.ok(danger >= 4.5, `error text on a card: ${danger.toFixed(2)}`);
});

// The shell and its shared parts: a colour typed into one of these would hold in one theme only. White text and
// marks on the blue gradient, the glass's inner shading (the same in both themes, DESIGN.md "Glass") and mask
// gradients are not theme colours.
const SHARED = [
  "../components/AppShell.module.css",
  "../components/EntryToast.module.css",
  "../components/CausePeek.module.css",
  "../components/screens/AccountKit.module.css",
  "../components/screens/PickerScreens.module.css",
  "../components/screens/SettingsRevamp.module.css",
  "../components/screens/EntryFlow.module.css",
  "../components/screens/SignInPreview.module.css",
  "../components/wallet/WalletKit.module.css",
  "../components/wallet/AmountCard.module.css",
  "../components/ui/FloatingCauseHeader.module.css",
  "../components/ui/SuccessMotion.module.css",
  "../components/ui/LoadingSkeleton.module.css",
  "../components/ui/CauseOrganizerRow.module.css",
  "../components/route-loading/RouteLoading.module.css",
];
const NOT_THEME = [
  /#fff(?:fff)?\b/gi, /#000\b/g, /rgb\(14 18 27 \/ [\d.]+\)/g,
  /#ffffff66/g, // the spinner's track on the blue Retry button
  /#ee4d2d/g, // a payment brand's own colour on its white tile
  /#ffb347|#1fc16b|#f87525/g, // the Trending flame, the Almost there flag and the category chip, on photos
  /#476cff26/g, // the tint button's hover, the same blue tint in both themes
];
test("the shell's shared parts type no theme colour", () => {
  for (const file of SHARED) {
    let body = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const allowed of NOT_THEME) body = body.replace(allowed, "");
    const left = body.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? [];
    assert.deepEqual(left, [], file);
  }
  const shellCss = uncommented.replace(LIGHT, "").replace(DARK, "");
  for (const selector of [".sl-tabbar", ".sl-tabbar-tab", ".sl-skel", ".sl-skip", ".sl-app-frame", ".sl-main"]) {
    const body = rule(shellCss, selector).replace(/rgb\(14 18 27 \/ [\d.]+\)|rgb\(0 7 20 \/ \.65\)/g, "");
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, selector);
  }
  assert.match(rule(shellCss, ":where(a,button,input,select,textarea,[tabindex]):focus-visible"), /outline:3px solid var\(--sl-focus\)/);
});

test("the skeleton shimmer and the toast take their Dark colours from tokens", () => {
  assert.match(rule(uncommented, ".sl-skel"), /var\(--sl-skel\) 0%,var\(--sl-skel-shine\) 50%/);
  assert.equal(dark.get("--sl-skel"), "#262626");
  assert.match(read("../components/EntryToast.module.css"), /background: var\(--sl-toast\); color: var\(--sl-toast-ink\); box-shadow: var\(--sl-toast-shadow\)/);
  assert.match(read("../components/screens/AccountKit.module.css"), /\.toast \{[^}]*background: var\(--sl-toast\)/);
  // The update strip is the text colour with the base colour on it: dark in Light, white in Dark (source .up-strip).
  assert.match(read("../components/AppShell.module.css"), /background: var\(--sl-ink\); color: var\(--sl-base\)/);
});

test("each empty-state drawing has its -dark file, and Dark swaps every one", () => {
  const dir = new URL("../public/illustrations/", import.meta.url);
  const drawings = readdirSync(dir).filter(name => /^empty-[a-z]+\.png$/.test(name));
  assert.ok(drawings.length >= 10, drawings.join(", "));
  for (const name of drawings) {
    const darkName = name.replace(".png", "-dark.png");
    assert.ok(existsSync(new URL(darkName, dir)), darkName);
    assert.ok(css.includes(`[data-theme="dark"] img[src*="${name}"] { content: url("/illustrations/${darkName}"); }`), name);
  }
  const sw = read("../public/sw.js");
  assert.match(sw, /empty-offline-dark\.png/, "the offline screen has its Dark drawing offline too");
});
