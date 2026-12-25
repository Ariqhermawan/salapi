import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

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
    // You's row cards are .sheet and .support; its account card is the blue Home card (owner pick P1, 10 Dec 2026).
    const card = read(file).match(/\n\.(?:card|sheet, \.support) \{([^}]*)\}/)![1];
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

// Owner decision 9 Dec 2026: the pinned action bars (Share/Done, Continue, Donate) take a fill darker than the page so
// their buttons stand off it; the tab bar keeps the see-through --sl-nav-fill.
test("the pinned action bars draw with --sl-cta-fill, darker than the page in both themes", () => {
  const bars: Array<[file: string, selector: string]> = [
    ["../components/wallet/WalletKit.module.css", "ctaBar"], ["../components/cause/CauseSource.module.css", "ctaBar"],
    ["../components/VaultParts.module.css", "cta"], ["../components/screens/EntryFlow.module.css", "ctaBar"],
    ["../components/CausePeek.module.css", "actions"],
    ["../components/screens/PrototypeDonationScreen.module.css", "actionBar"],
    ["../components/screens/PrototypeCauseDetailScreen.module.css", "actionBar"],
    ["../components/screens/CauseV1DetailSource.module.css", "actionBar"],
  ];
  for (const [file, selector] of bars) {
    assert.match(read(file), new RegExp(`\\n\\.${selector} \\{[^}]*background: ?var\\(--sl-cta-fill\\)`), file);
  }
  for (const theme of [light, dark]) {
    const page = parse(theme.get("--sl-canvas")!)[0];
    assert.ok(luminance(over(theme.get("--sl-cta-fill")!, page)) < luminance(page), "darker than the page");
  }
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

// Blue text is the source's --primary-base in both themes (src/tokens.css; src/index.css .link, .btn-tint, .filter,
// .preset). In Dark that is #4d82ff, about 4.1 to 1 on the 10% tint over a card: the source's own pairing, kept for parity.
test("blue text (--sl-primary-ink) is the source's --primary-base in each theme", () => {
  assert.equal(light.get("--sl-primary-ink"), light.get("--sl-primary"));
  assert.equal(dark.get("--sl-primary-ink"), "#4d82ff");
  assert.equal(dark.get("--sl-primary-ink"), dark.get("--sl-primary"));
  // Light keeps the blue it had: on the opaque tint it holds 4.5 (#335cff on #ebf1ff).
  const lightRatio = contrast(parse(light.get("--sl-primary-ink")!)[0], parse(light.get("--sl-field-tint")!)[0]);
  assert.ok(lightRatio >= 4.5, `Light field tint: ${lightRatio.toFixed(2)}`);
  assert.equal(light.get("--sl-field-tint"), light.get("--sl-tint"), "Light's controls keep the tint they had");
  assert.equal(dark.get("--sl-field-tint"), "#476cff1a", "Dark draws them at the source's --alpha-primary-10");
  // Readable on the Dark page and card themselves.
  for (const ground of ["--sl-surface", "--sl-canvas"]) {
    const ratio = contrast(parse(dark.get("--sl-primary-ink")!)[0], parse(dark.get(ground)!)[0]);
    assert.ok(ratio >= 4.5, `Dark blue text on ${ground}: ${ratio.toFixed(2)}`);
  }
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
  // Send, Receive and identity check: their cards became the Dark card colour, so their text follows the tokens too.
  "../components/screens/SendRevamp.module.css",
  "../components/screens/ReceiveScreen.module.css",
  "../components/screens/KycTierRevamp.module.css",
  "../components/VaultParts.module.css",
];
const NOT_THEME = [
  /#fff(?:fff)?\b/gi, /#000\b/g, /rgb\(14 18 27 \/ [\d.]+\)/g,
  /#ffffff66/g, // the spinner's track on the blue Retry button
  /#ee4d2d/g, // a payment brand's own colour on its white tile
  /#ffb347|#1fc16b|#f87525|#371c0d/g, // the Trending flame, the Almost there flag and the category chip and its ink, on photos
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
  // The update card is a card (owner, 17 Dec 2026, after Catatu): the surface with the text colour on it, in both themes.
  assert.match(read("../components/AppShell.module.css"), /\.strip \{[^}]*var\(--sl-surface\);\s*color: var\(--sl-ink\);/);
});

test("each empty-state drawing has its -dark file, and Dark swaps every one", () => {
  const dir = new URL("../public/illustrations/", import.meta.url);
  const drawings = readdirSync(dir).filter(name => /^empty-[a-z]+\.(?:png|webp)$/.test(name));
  assert.ok(drawings.length >= 10, drawings.join(", "));
  for (const name of drawings) {
    const darkName = name.replace(".", "-dark.");
    assert.ok(existsSync(new URL(darkName, dir)), darkName);
    assert.ok(css.includes(`[data-theme="dark"] img[src*="${name}"] { content: url("/illustrations/${darkName}"); }`), name);
  }
  const sw = read("../public/sw.js");
  assert.match(sw, /empty-offline-dark\.webp/, "the offline screen has its Dark drawing offline too");
});

test("each doodle line drawing has its light-ink -dark file, and Dark swaps every one (sign-in, wallet, vault, manage)", () => {
  for (const [dir, name] of [["prototype-causes", "doodle-people"], ["prototype-ui", "doodle-coins"], ["prototype-ui", "doodle-vault"]]) {
    assert.ok(existsSync(new URL(`../public/${dir}/${name}-dark.png`, import.meta.url)), `${name}-dark.png`);
    // Not on a card that is white in both themes (data-theme="light"): light ink vanished there (Send's share card at $0).
    assert.ok(css.includes(`[data-theme="dark"] img[src*="${name}.png"]:not([data-theme="light"] *) { content: url("/${dir}/${name}-dark.png"); }`), name);
  }
  for (const card of ["WebSendPreview", "WebMoneyPanel"]) assert.match(read(`../components/web/${card}.tsx`), /<article className=[^>]* data-theme="light">/, card);
  // The substring also matches next/image's encoded src, and never the -dark file itself.
  assert.ok("/_next/image?url=%2Fprototype-causes%2Fdoodle-people.png&w=640&q=75".includes("doodle-people.png"));
  assert.ok(!"/prototype-causes/doodle-people-dark.png".includes("doodle-people.png"));
});

// Screen modules swept for Dark: every theme colour is a token; each names the few fixed colours it keeps on purpose.
const SWEPT: Record<string, RegExp[]> = {
  "../components/cause/CauseSource.module.css": [
    /#335cff|#fa7319|#fb3748|#fb4ba3|#22d3bb|#7d52f4|#f6b51e|#47c2ff|#1fc16b/g, // the category colours on the cover
    /#371c0d|#321313|#361926|#012b25|#302103|#042838|#0e2b18/g, // their dark text, the same in both themes
    /#c0273c/g, // the Light last-day red (Dark takes --sl-danger, as the source's .last-day)
    /#f5a524/g, // the lit star
    /rgb\(8 10 14\)|rgb\(255 255 255 \/ 0\.35\)|rgb\(255 255 255 \/ \.6\)/g, // the photo gallery's black room, its dots, the web bars' track
  ],
  "../components/screens/CauseOrganizerParts.module.css": [/#335cff/g], // the solid blue badge under white text
  "../components/screens/VaultScreen.module.css": [/#e6890b/g, /#ff5b4f/g, // the LIVE orange and "Happening now"'s live dot, both pages
    // A 1% row on its cause's cover: white text on a dark wash in both themes, as the Activity tab's gift cards.
    /#fff\b|rgb\(255 255 255 \/ \.86\)|rgb\(0 0 0 \/ \.3\)|rgb\(10 12 16 \/ \.(?:84|66|38)\)/g],
};
test("swept screen modules type no theme colour", () => {
  for (const [file, kept] of Object.entries(SWEPT)) {
    let body = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const allowed of [...NOT_THEME, ...kept]) body = body.replace(allowed, "");
    const left = body.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? [];
    assert.deepEqual(left, [], file);
  }
});

// A rule that pairs a theme colour with a fixed one flips half of itself in Dark: token text on a fixed light fill
// turns white on white, a fixed dark text on a token fill turns dark on dark. Every CSS file under app/ and
// components/ is held to this, except selectors that a [data-theme="dark"] rule in the same file redraws.
function cssFiles(dir: URL): URL[] {
  return readdirSync(dir).flatMap(name => {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) return name === "node_modules" ? [] : cssFiles(new URL(`${name}/`, dir));
    return name.endsWith(".css") ? [url] : [];
  });
}
const FLIP_BG = /var\(--sl-(surface|surface-alt|canvas|base|well|fill|field|page-top|stage)\b|var\(--color-(surface|canvas)\b/;
const FLIP_FG = /var\(--sl-(ink|sub|soft|title-end)\b|var\(--color-(ink|slate)\b/;
// White with an alpha channel counts too: the donate back button kept #ffffffa6 in Dark (12 Dec 2026).
const LIGHT_FILL = /^(#fff[0-9a-f]?\b|#ffffff(?:[0-9a-f]{2})?\b|white\b|#f7f7f7|#fafafa|#f5f5f5|#f5f7fa|#f8fafc|#f9fafb|#fbfbfb|#f3f4f6|#ebf1ff|#eef1f6|#f2f4f8|#fcfcfc|#fefefe|rgb\(255 255 255\))/i;
const DARK_TEXT = /^(#171717|#0e1730|#0e121b|#111|#111111|#1f2937|#0f172a|#262626|#333|#333333|#404040|#525866|#475467|#5c5c5c|#101828|#344054|#1d2939|#000|#000000|#0a0d14|#222|#222222|#18181b|#27272a|#3f3f46|#667085)\b/i;
test("no rule pairs a theme colour with a fixed one that stays in Light", () => {
  const found: string[] = [];
  for (const url of [...cssFiles(new URL("../app/", import.meta.url)), ...cssFiles(new URL("../components/", import.meta.url))]) {
    const src = readFileSync(url, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const redrawn = new Set([...src.matchAll(/\[data-theme=["']?dark["']?\]\)?\s*([^{,]+)/g)].map(m => m[1].trim()));
    for (const [, rawSelector, body] of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rawSelector.trim();
      if (selector.startsWith("@") || selector.includes("data-theme") || selector.split(",").some(part => redrawn.has(part.trim()))) continue;
      const decl = new Map(body.split(";").map(d => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).replace(/!important/, "").trim()] as const));
      const bg = decl.get("background") ?? decl.get("background-color");
      const fg = decl.get("color");
      if (!bg || !fg) continue;
      if ((FLIP_FG.test(fg) && LIGHT_FILL.test(bg)) || (FLIP_BG.test(bg) && DARK_TEXT.test(fg))) {
        found.push(`${url.pathname.split("/web/")[1]}: ${selector.replace(/\s+/g, " ")} (background ${bg}, color ${fg})`);
      }
    }
  }
  assert.deepEqual(found, []);
});

// A var(--sl-*) that no file defines quietly takes its Light fallback in both themes: the legacy D3 header's
// var(--sl-bg, #f7f7f7) stayed light grey in Dark under its white title.
function sourceFiles(dir: URL): URL[] {
  return readdirSync(dir).flatMap(name => {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) return name === "node_modules" ? [] : sourceFiles(new URL(`${name}/`, dir));
    return /\.(css|tsx?)$/.test(name) ? [url] : [];
  });
}
const SIZE_TOKENS = new Set(["--sl-top-bar-h"]); // a measured size with its own fallback, not a theme colour
test("every --sl-* token a file reads is defined somewhere", () => {
  const files = ["../app/", "../components/", "../lib/"].flatMap(dir => sourceFiles(new URL(dir, import.meta.url)));
  const sources = files.map(url => [url, readFileSync(url, "utf8")] as const);
  const defined = new Set(sources.flatMap(([, src]) => [...src.matchAll(/["']?(--sl-[a-z0-9-]+)["']?\s*:/g)].map(m => m[1])));
  const missing = sources.flatMap(([url, src]) => [...src.matchAll(/var\((--sl-[a-z0-9-]+)/g)]
    .filter(m => !defined.has(m[1]) && !SIZE_TOKENS.has(m[1])).map(m => `${url.pathname.split("/web/")[1]}: ${m[1]}`));
  assert.deepEqual(missing, []);
});

// Inline styles escape the CSS sweep above: these screens drew white panels and navy text in Dark until they moved to tokens.
const INLINE_SWEPT: Record<string, RegExp[]> = {
  "../app/docs/page.tsx": [],
  "../components/LegacyD3Settlement.tsx": [/#b8c8ff/g], // the review box's blue edge, visible on both cards
  "../components/screens/RecurringCampaignScreen.tsx": [],
  "../components/screens/CauseV2DetailScreen.tsx": [],
};
test("swept screens type no theme colour in their inline styles", () => {
  for (const [file, kept] of Object.entries(INLINE_SWEPT)) {
    let body = read(file);
    for (const allowed of kept) body = body.replace(allowed, "");
    const left = body.match(/["'\s(]#[0-9a-f]{3,8}\b|["']white["']/gi) ?? [];
    assert.deepEqual(left, [], file);
  }
});

// Coloured chips (category, status, peek) keep their text at 4.5:1 in both themes: the source's fills, a dark ink of
// the fill's hue where white falls short, white on blue and violet (owner decision, 9 Dec 2026, option B).
const CHIPS: Record<string, string[]> = {
  "../components/screens/PrototypeCausesScreen.module.css": ["categoryPill", "status", "morePill"],
  "../components/cause/CauseSource.module.css": ["cat"],
  "../components/CausePeek.module.css": ["chip"],
  "../components/screens/CampaignCausesScreen.module.css": ["categoryChip"],
  "../components/screens/CauseCreateLiveScreen.module.css": ["categoryChip"],
  "../components/screens/CauseV1DetailSource.module.css": ["category"],
  "../components/screens/PrototypeCauseDetailScreen.module.css": ["category", "status"],
  "../components/screens/PrototypeCreateCauseScreen.module.css": ["category"],
  "../components/screens/PrototypeHomeScreen.module.css": ["category"],
};
const hex6 = (hex: string) => (hex.length <= 5 ? `#${[...hex.slice(1)].map(c => c + c).join("")}` : hex);
// A see-through fill is judged over the backdrop that is worst for its text: white behind light text, black behind dark.
const chipContrast = (fill: string, ink: string) => {
  const text = parse(hex6(ink))[0];
  return contrast(text, over(hex6(fill), luminance(text) > 0.5 ? WHITE : BLACK));
};
// The last background and color each chip selector gets, in source order, with the class's own rule as the base.
function chipColours(sheet: string, cls: string) {
  const base: { bg?: string; ink?: string } = {}, variants = new Map<string, { bg?: string; ink?: string }>();
  const own = new RegExp(`^\\.${cls}(\\[data-[a-z]+="[a-z-]+"\\]|_[a-z]+)?$`);
  for (const [, selectors, body] of sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const bg = body.match(/background(?:-color)?:\s*(#[0-9a-f]{3,8})\b/i)?.[1], ink = body.match(/(?:^|;|\s)color:\s*(#[0-9a-f]{3,8})\b/i)?.[1];
    for (const selector of selectors.split(",").map(s => s.trim())) {
      const variant = selector.match(own)?.[1];
      if (variant === undefined && selector !== `.${cls}`) continue;
      const slot = variant ? variants.get(variant) ?? {} : base;
      if (bg) slot.bg = bg;
      if (ink) slot.ink = ink;
      if (variant) variants.set(variant, slot);
    }
  }
  return [["", base] as const, ...variants].map(([name, v]) => ({ name, bg: v.bg ?? base.bg, ink: v.ink ?? base.ink }));
}
test("every coloured chip keeps its text at 4.5 to 1", () => {
  for (const [file, classes] of Object.entries(CHIPS)) {
    const sheet = read(file);
    for (const cls of classes) {
      const chips = chipColours(sheet, cls).filter(c => c.bg && c.ink);
      assert.ok(chips.length > 0, `${file} .${cls}: no coloured chip found`);
      for (const { name, bg, ink } of chips)
        assert.ok(chipContrast(bg!, ink!) >= 4.5, `${file} .${cls}${name}: ${ink} on ${bg} is ${chipContrast(bg!, ink!).toFixed(2)}:1`);
    }
  }
});
// Status chips draw their tone's text on its pale tint. Each tone's text token holds 4.5:1 on that tint over the card
// and the page in both themes (owner decision, 9 Dec 2026, option B for the tinted chips: the tint stays, the text moves).
const TINTED: Record<string, string[]> = {
  "../components/cause/CauseSource.module.css": ['.chip[data-tone="info"]', '.chip[data-tone="success"]', '.chip[data-tone="warning"]', '.chip[data-tone="faded"]'],
  "../components/screens/AccountKit.module.css": [".chip[data-tone='info']", ".chip[data-tone='success']", ".chip[data-tone='warning']", ".chip[data-tone='faded']"],
  "../components/wallet/WalletKit.module.css": [".chip[data-tone='info']", ".chip[data-tone='success']", ".chip[data-tone='faded']"],
  "../components/screens/CauseOrganizerParts.module.css": ['.badge[data-tone="info"]', '.badge[data-tone="success"]', '.badge[data-tone="warning"]', '.badge[data-tone="faded"]'],
  "../components/screens/CauseV1DetailSource.module.css": [".status", '.status[data-tone="success"]', '.status[data-tone="waiting"]', '.stageTop em[data-status="paid"]',
    '.stageTop em[data-status="in-review"]', '.payoutStep em[data-tone="success"]', '.payoutStep em[data-tone="active"]', '.payoutStep em[data-tone="waiting"]'],
  "../components/screens/PrototypeArisanListScreen.module.css": [".open"],
  "../components/screens/PrototypeArisanRoomScreen.module.css": ['.chips > span[data-status="Open"],.chips > span[data-status="Full"]'],
  "../components/screens/YouFeedbackScreen.module.css": [".success", ".error"],
};
const resolve = (value: string, theme: Map<string, string>) => {
  const name = value.trim().match(/^var\((--sl-[a-z0-9-]+)\)$/)?.[1];
  const hex = name ? theme.get(name) : value.trim();
  assert.ok(hex?.startsWith("#"), `${value} is not a colour in this theme`);
  return hex6(hex!);
};
test("status chips keep their text at 4.5 to 1 on their tint in both themes", () => {
  for (const [file, selectors] of Object.entries(TINTED)) {
    const sheet = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const selector of selectors) {
      const body = rule(sheet, selector);
      const bg = body.match(/background(?:-color)?:\s*([^;]+);/)?.[1], ink = body.match(/(?:^|[;\s])color:\s*([^;]+);/)?.[1];
      assert.ok(bg && ink, `${file} ${selector}: no background and color`);
      for (const [name, theme] of [["Light", light], ["Dark", dark]] as const) {
        for (const ground of ["--sl-surface", "--sl-canvas"]) {
          const ratio = contrast(parse(resolve(ink!, theme))[0], over(resolve(bg!, theme), parse(theme.get(ground)!)[0]));
          assert.ok(ratio >= 4.5, `${file} ${selector} in ${name} on ${ground}: ${ink} on ${bg} is ${ratio.toFixed(2)}:1`);
        }
      }
    }
  }
  // The source's own pairs fail, so a chip that goes back to them fails above.
  assert.ok(contrast(parse(light.get("--sl-success")!)[0], parse(light.get("--sl-success-tint")!)[0]) < 4.5, "Light green on its tint");
  assert.ok(contrast(parse(dark.get("--sl-primary-ink")!)[0], over(dark.get("--sl-tint")!, parse(dark.get("--sl-surface")!)[0])) < 4.5, "Dark blue on its tint");
});
test("the chip contrast check reads the cascade and the see-through grey", () => {
  assert.ok(chipContrast("#f6b51e", "#fff") < 2, "white on the care-meals yellow fails");
  assert.ok(chipContrast("#6b6b6bd9", "#fff") < 4.5, "white on the see-through grey fails over a light photo");
  const sheet = '.x { background: #335cff; color: #fff; }\n.x[data-cat="a"] { background: #f6b51e; }\n.x[data-cat="b"] { background: #f6b51e; color: #302103; }';
  assert.deepEqual(chipColours(sheet, "x").map(c => `${c.name} ${c.ink} on ${c.bg}`),
    [" #fff on #335cff", '[data-cat="a"] #fff on #f6b51e', '[data-cat="b"] #302103 on #f6b51e']);
});

// Owner, 22 Dec 2026: in Dark the picked tab was darker than its track and read as a hole. Every segmented control takes
// one token now, lighter than either track colour.
test("the picked tab of a segmented control stands up from its track in Dark", () => {
  const level = (name: string) => parse(dark.get(name)!)[0][0];
  assert.equal(dark.get("--sl-segment"), "#4d4d4d");
  for (const track of ["--sl-fill", "--sl-surface-alt"]) assert.ok(level("--sl-segment") > level(track), track);
  assert.ok(contrast(parse(dark.get("--sl-ink")!)[0], parse(dark.get("--sl-segment")!)[0]) >= 4.5, "its label");
  for (const file of ["cause/CauseSource", "screens/ActivityRevamp", "screens/OrganizerProfileScreen", "screens/VaultScreen", "screens/PrototypeCausesScreen",
    "screens/CauseV2ManageScreen", "screens/CauseV1DetailSource", "wallet/WalletKit", "web/WebVault", "web/WebActivity"])
    assert.match(readFileSync(new URL(`../components/${file}.module.css`, import.meta.url), "utf8"), /background: ?var\(--sl-segment\)/, file);
});

// Phone check, 25 Dec 2026: small text of the cause page that was too pale on its card: a gift's amount and "Confirmed
// Testnet" (2.85:1 in Light), the proof hash (2.52:1), and "Read on ..." of the news, on grey (4.28:1, 3.58:1 in Dark).
test("small text on the cause page keeps 4.5 to 1 in both themes", () => {
  const cause = "../components/cause/CauseSource.module.css", news = "../components/vault/DisasterShowcase.module.css";
  for (const [file, selector, ground] of [[cause, ".caAmount", "--sl-surface"], [cause, ".caOk", "--sl-surface"], [cause, ".hash", "--sl-surface"],
    ["../components/screens/CauseV2ManageScreen.module.css", ".feedAmount", "--sl-surface"], [news, ".newsItem em", "--sl-fill"]] as const) {
    const ink = rule(read(file).replace(/\/\*[\s\S]*?\*\//g, ""), selector).match(/(?:^|[;\s])color:\s*([^;]+);/)?.[1] ?? "";
    for (const [name, theme] of [["Light", light], ["Dark", dark]] as const) {
      const mix = ink.match(/^color-mix\(in srgb, var\((--[a-z-]+)\) (\d+)%, var\((--[a-z-]+)\)\)$/);
      const [one, two] = (mix ? [mix[1], mix[3]] : [ink, ink]).map(token => parse(token.startsWith("--") ? hex6(theme.get(token)!) : resolve(token, theme))[0]);
      const share = Number(mix?.[2] ?? 100) / 100, text = one.map((channel, index) => channel * share + two[index] * (1 - share));
      const ratio = contrast(text, parse(hex6(theme.get(ground)!))[0]);
      assert.ok(ratio >= 4.5, `${selector} in ${name}: ${ratio.toFixed(2)}:1`);
    }
  }
});
