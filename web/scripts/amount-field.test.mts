import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Owner, 5 Dec 2026: on Donate's amount step the field only took a tap just left of the "0", and on Send a blue box
// appeared around the digits when the field had focus. One tap target and no box, on Send, Donate and Vault contribute.
test("the big amount row is one tap target on Send, Donate and Vault contribute", () => {
  const tap = read("../components/ui/AmountTapArea.tsx");
  assert.match(tap, /querySelector\("input"\)/);
  assert.match(tap, /input\.focus\(\);\s*caretToEnd\(input\)/);
  assert.match(read("../components/wallet/AmountCard.tsx"), /<AmountTapArea className=\{styles\.figure\}/);
  assert.match(read("../components/screens/CauseV2DonationScreen.tsx"), /<AmountTapArea className=\{styles\.amountInput\}><span>\$<\/span><input id="cause-donation-amount"[^>]*inputMode="decimal"[^>]*placeholder="0"/);
  assert.match(read("../components/screens/TransparencyScreen.tsx"), /<AmountTapArea className=\{parts\.amountInput\}>\s*<span aria-hidden="true">\$<\/span>\s*<input id="disaster-contribution" inputMode="decimal"/);
});

test("the focused amount draws no box, only the caret, over the global focus ring", () => {
  const card = read("../components/wallet/AmountCard.module.css");
  assert.doesNotMatch(card, /\.input:focus-visible\s*\{\s*outline:\s*2px/);
  assert.match(card, /\.figure \.input, \.figure \.input:focus, \.figure \.input:focus-visible \{ outline: none; box-shadow: none; caret-color: var\(--sl-primary\); \}/);
  for (const [path, rule] of [["../components/VaultParts.module.css", /\.amountInput input \{[^}]*outline: 0; box-shadow: none; caret-color: var\(--sl-primary\);/],
    ["../components/screens/PrototypeDonationScreen.module.css", /\.amountInput input \{[^}]*outline: 0; box-shadow: none; caret-color: var\(--sl-primary\);/],
    ["../components/screens/SendRevamp.module.css", /\.screen \.prototypeAmount \.amountInput \{[^}]*outline:none; box-shadow:none; caret-color:var\(--sl-primary\);/]] as const)
    assert.match(read(path), rule, path);
  // The global ring is zero-specificity :where(), so each rule above (a class and an element at least) wins over it.
  assert.match(read("../app/globals.css"), /:where\(a,button,input,select,textarea,\[tabindex\]\):focus-visible \{ outline:3px solid var\(--sl-focus\)/);
});

test("a keyboard focus underlines the number in the primary colour; a tap shows no box and no underline", () => {
  const tap = read("../components/ui/AmountTapArea.tsx");
  assert.match(tap, /addEventListener\("keydown"[\s\S]*keyboardModality = true/);
  assert.match(tap, /addEventListener\("pointerdown", \(\) => \{ keyboardModality = false; \}/);
  assert.match(tap, /dataset\.focus = keyboardModality \? "keyboard" : "pointer"/);
  const globals = read("../app/globals.css");
  assert.match(globals, /\[data-amount-tap\] input:focus, \[data-amount-tap\] input:focus-visible \{ outline: none; box-shadow: none; \}/);
  assert.match(globals, /\[data-amount-tap\]\[data-focus="keyboard"\] input:focus-visible \{ box-shadow: inset 0 -2px 0 var\(--sl-primary\); \}/);
  // The underline only follows a keyboard focus, and it is drawn with the theme token (light and dark).
  assert.doesNotMatch(globals, /\[data-amount-tap\][^{]*input:focus-visible \{[^}]*outline: *[1-9]/);
  assert.equal((globals.match(/--sl-primary:/g) ?? []).length >= 2, true, "--sl-primary has a dark-mode value");
});

// CI, 5 Dec 2026: a fill over "5" read "520": the deferred caret move collapsed the select-all made after focus.
test("the deferred caret move never collapses a selection, so typing over a selected amount replaces it", () => {
  const tap = read("../components/ui/AmountTapArea.tsx");
  assert.match(tap, /requestAnimationFrame\(\(\) => \{ if \(document\.activeElement === input\) collapsedCaretToEnd\(input\); \}\)/);
  assert.match(tap, /if \(input\.selectionStart !== input\.selectionEnd\) return;/);
});

// Owner, 10 Dec 2026: money figures that change while the user watches roll with the source Money roll (no new library).
test("Home's USDC balance and a cause's raised figure roll with the source Money; the outgoing digit is silent", () => {
  assert.match(read("../components/screens/PrototypeHomeScreen.tsx"), /display !== null \? <Money key=\{currency\} value=\{display\} \/>/);
  assert.match(read("../components/screens/CauseV2DetailScreen.tsx"), /raisedFigure \? <>\{usdcCause \? "" : "≈ "\}<Money value=\{raisedFigure\} \/> USDC<\/>/);
  // The figure keeps the raised line's own size and colour: only the trailing "raised" word is the small grey label.
  const causeCss = read("../components/cause/CauseSource.module.css");
  assert.ok(causeCss.includes(".raised > span:last-child { color: var(--sl-sub);"));
  assert.ok(!causeCss.includes(".raised > span {"));
  // A still figure is one text node (a screen reader reads "118.45"); it splits into digits only while it rolls.
  const card = read("../components/wallet/AmountCard.tsx");
  assert.ok(card.includes("if (prev === null) return <span className={styles.money}>{cur}</span>;"));
  assert.ok(card.includes("setTimeout(() => setState(now => now.cur === cur ? { cur, prev: null } : now), settleMs(moves))"));
  // The outgoing digit is drawn by ::before; its alt text is empty so a screen reader hears only the new figure.
  assert.match(read("../components/wallet/AmountCard.module.css"), /content: attr\(data-prev\); content: attr\(data-prev\) \/ "";/);
  assert.match(read("../components/wallet/AmountCard.module.css"), /@media \(prefers-reduced-motion: reduce\)[^}]*animation: none/);
});
