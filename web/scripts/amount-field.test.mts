import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatToData } from "number-flow/lite";
import { moneyFlowParts } from "../lib/ui/money-flow.ts";
import { formatUsdcList } from "../lib/usdc-money.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";
import { appRequire } from "./app-require.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Owner, 5 Dec 2026: on Donate's amount step the field only took a tap just left of the "0", and on Send a blue box
// appeared around the digits when the field had focus. One tap target and no box, on Send, Donate and Vault contribute.
test("the big amount row is one tap target on Send, Donate and Vault contribute", () => {
  const tap = read("../components/ui/AmountTapArea.tsx");
  assert.match(tap, /querySelector\("input"\)/);
  assert.match(tap, /input\.focus\(\);\s*caretToEnd\(input\)/);
  assert.match(read("../components/wallet/AmountCard.tsx"), /<AmountTapArea className=\{styles\.figure\}/);
  assert.match(read("../components/screens/CauseV2DonationScreen.tsx"), /<AmountTapArea className=\{styles\.amountInput\} \{\.\.\.figure\.row\}><span>\{field\.symbol\}<\/span><div className=\{styles\.field\} data-rolling=\{typing \? undefined : ""\}>\s*<input id="cause-donation-amount"[^>]*inputMode="decimal"[^>]*placeholder="0"/);
  assert.match(read("../components/screens/TransparencyScreen.tsx"), /<AmountTapArea className=\{parts\.amountInput\} \{\.\.\.figure\.row\}>\s*<span aria-hidden="true">\{typed\.symbol\}<\/span>\s*<input id="disaster-contribution" inputMode="decimal"/);
});

test("the focused amount draws no box, only the caret, over the global focus ring", () => {
  const card = read("../components/wallet/AmountCard.module.css");
  assert.doesNotMatch(card, /\.input:focus-visible\s*\{\s*outline:\s*2px/);
  assert.match(card, /\.figure \.input, \.figure \.input:focus, \.figure \.input:focus-visible \{ outline: none; box-shadow: none; caret-color: var\(--sl-primary\); \}/);
  for (const [path, rule] of [["../components/VaultParts.module.css", /\.amountInput input \{[^}]*outline: 0; box-shadow: none; caret-color: var\(--sl-primary\);/],
    ["../components/screens/PrototypeDonationScreen.module.css", /\.amountInput :is\(input, \.roll\) \{[^}]*outline: 0; box-shadow: none; caret-color: var\(--sl-primary\);/],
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
  assert.match(tap, /if \(document\.activeElement !== input\) return;\s*if \(suggested && input\.value === shown\) input\.select\(\); else collapsedCaretToEnd\(input\);/);
  assert.match(tap, /if \(input\.selectionStart !== input\.selectionEnd\) return;/);
});

// Owner, 10 Dec 2026 (decision 11 and §3 "only real changes"): money figures that change while the user watches roll
// with @number-flow/react, through one wrapper, MoneyFlow, in place of the source Money roll (PR #322).
test("Home's USDC balance, a cause's raised figure and the amount card roll through MoneyFlow", () => {
  assert.match(read("../components/screens/PrototypeHomeScreen.tsx"), /display !== null \? <CardMoney key=\{currency\} value=\{display\} \/>/);
  assert.match(read("../components/screens/CauseV2DetailScreen.tsx"), /raisedFigure \? <>\{usdcCause \? "" : "≈ "\}<MoneyFlow value=\{raisedFigure\} \/> USDC<\/>/);
  // The figure keeps the raised line's own size and colour: only the trailing "raised" word is the small grey label.
  const causeCss = read("../components/cause/CauseSource.module.css");
  assert.ok(causeCss.includes(".raised > span:last-child { color: var(--sl-sub);"));
  assert.ok(!causeCss.includes(".raised > span {"));
  // The big amount rolls when a quick amount sets it; the ≈ figure under it answers at once while the field has focus.
  const card = read("../components/wallet/AmountCard.tsx");
  assert.match(card, /\{!typing \? <span className=\{styles\.roll\}[^>]*aria-hidden><MoneyFlow value=\{figure\.shown \|\| "0"\} point=\{figure\.point\} \/><\/span> : null\}/);
  assert.match(card, /return <MoneyFlow value=\{value\} animated=\{!\(typing \?\? inCard\)\} \/>;/);
  assert.doesNotMatch(card, /function Money\b|settleMs|data-prev/);
  assert.doesNotMatch(read("../components/wallet/AmountCard.module.css"), /digitIn|digitOut|data-prev/);
  // NumberFlow animates only a changed value, never its first one, and follows reduced motion (its default).
  const flow = read("../components/ui/MoneyFlow.tsx");
  assert.match(flow, /^"use client";/);
  assert.match(flow, /import NumberFlow from "@number-flow\/react";/);
  assert.doesNotMatch(flow, /respectMotionPreference=|willChange=|trend=/);
  assert.match(flow, /if \(!parts\) return <span className=\{styles\.money\} \{\.\.\.mark\}>\{value\}<\/span>;/);
  // The whole figure stays readable (its shadow DOM holds 0-9 per digit), and the roll's padding takes no line height.
  assert.match(flow, /role="img" aria-label=\{value\}/);
  assert.match(read("../components/ui/MoneyFlow.module.css"), /\.flow \{ margin-block: calc\(-2 \* round\(nearest, calc\(var\(--number-flow-mask-height, 0\.25em\) \/ 2\), 1px\)\); \}/);
  assert.equal(JSON.parse(read("../package.json")).dependencies["@number-flow/react"], "0.6.2");
});

// 30 Dec 2026: on the screens the tab bar opens a figure is text until it changes. MoneyFlow's 0 to 9 for every digit were three
// quarters of what a phone drew before Donate could come in, and none of them moves on first sight.
test("a card's figure and Home's balance stand as text, and roll from what they said once it changes", () => {
  const React = { state: [] as unknown[], at: 0, effects: [] as (() => void)[] };
  const { default: CardMoney, CardMoneyLine } = appRequire({ stubs: {
    react: { useState: (first: unknown) => { const n = React.at++; if (!(n in React.state)) React.state[n] = first; return [React.state[n], (next: unknown) => { React.state[n] = next; }]; },
      useEffect: (effect: () => void) => { React.effects.push(effect); } },
    "@/components/ui/MoneyFlow": { default: "MoneyFlow", MONEY_SLOT: "#" } } })<{ default: (props: { value: string }) => Drawn; CardMoneyLine: (props: { line: string; value: string }) => Drawn }>("@/components/ui/CardMoney");
  type Drawn = { type: unknown; props: Record<string, unknown> };
  const draw = (value: string) => { React.at = 0; React.effects = []; const drawn = CardMoney({ value }), effects = React.effects; effects.forEach(effect => effect()); return drawn; };
  for (const time of ["first", "again"]) {
    const still = draw("$467.46");
    assert.deepEqual([still.type, still.props.role, still.props["aria-label"], still.props.children], ["span", "img", "$467.46", "$467.46"], time);
  }
  assert.deepEqual([draw("$500.00")].map(drawn => [drawn.type, drawn.props.value]), [["MoneyFlow", "$467.46"]], "it starts from the figure that was there");
  assert.deepEqual([draw("$500.00")].map(drawn => [drawn.type, drawn.props.value]), [["MoneyFlow", "$500.00"]], "and rolls to the new one");
  assert.deepEqual([draw("$467.46")].map(drawn => [drawn.type, drawn.props.value]), [["MoneyFlow", "$467.46"]], "back to the first one it rolls as well");
  const line = CardMoneyLine({ line: "lagi # menuju target", value: "$1.00" }).props.children as [string, Drawn, string];
  assert.deepEqual([line[0], line[1].type, line[1].props.value, line[2]], ["lagi ", CardMoney, "$1.00", " menuju target"]);
  assert.equal(CardMoneyLine({ line: "Goal met", value: "$1.00" }).props.children, "Goal met", "a line with no slot stays as it is");
});

// The rest of the figures that change while they are watched (owner, 10 Dec 2026: only real changes move): the Vault
// pool (source Vault44 `<Money id="vault">`) and a featured Causes card's raised figure and share of its goal roll,
// and the cause bars slide as the source ProgressFill does (translate, 500 ms), never from 0: a first value is drawn
// where it is.
test("the Vault pool, a featured Causes card's raised figure and share, and the cause bars move only when a re-read changes them", () => {
  const vault = read("../components/DisasterControls.tsx");
  // Row H: the USDC pool carries the USDC mark beside its figure.
  assert.match(vault, /\{usdc \? <><img className=\{vault\.usdcMark\} src="\/home-money\/usdc\.svg" alt="" width=\{26\} height=\{26\} \/><MoneyFlow value=\{formatUsdcList\(state\.balance\)\} \/><\/>\s+: marketEstimate \? <>≈ <MoneyFlow key=\{currency\} value=\{marketEstimate\} \/><\/> : copy\("Market estimate unavailable"\)\}/);
  const causes = read("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(causes, /return <>\{flow \? <CardMoney value=\{figure\} \/> : figure\}/);
  assert.match(causes, /<b><Raised cause=\{cause\} flow \/><\/b>/);
  // The bar's label already says the share to assistive tech, so the rolling copy is hidden from it (as on Home).
  assert.match(causes, /\{target && <strong aria-hidden="true"><MoneyFlow value=\{`\$\{percent\(cause\)\}%`\} \/><\/strong>\}/);
  assert.match(causes, /<span style=\{\{ translate: `\$\{\(Math\.min\(100, percent\(cause\)\) - 100\)\.toFixed\(2\)\}% 0` \}\} \/>/);
  assert.match(read("../components/screens/CauseV2DetailScreen.tsx"), /<span style=\{\{ translate: `\$\{\(progress - 100\)\.toFixed\(2\)\}% 0` \}\} \/><\/div>\}/);
  for (const css of ["../components/screens/PrototypeCausesScreen.module.css", "../components/cause/CauseSource.module.css"])
    assert.match(read(css), /^\.progress > span \{ display: block; height: 100%;[^}]*transition: translate 500ms cubic-bezier\(0\.32, 0\.72, 0, 1\); \}/m, css);
  // No bar of these grows by width any more (a width transition would run layout, and the rounded end would squash).
  assert.doesNotMatch(causes, /style=\{\{ width:/);
});

// Golden texts compare characters, so NumberFlow must print every figure exactly as the app's formatter did.
test("MoneyFlow's parts print the formatter's text again, character for character, from an exact decimal string", () => {
  const usdc = (units: bigint) => formatUsdcList(units).replace("$", "");
  const local = (intl: string, currency: string, text: string, digits: number) =>
    `≈ ${new Intl.NumberFormat(intl, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(text as `${number}`)}`;
  const figures = [
    // Home: USDC beside its chip, and the estimate in PHP, IDR and VND (formatUsdcLocal, zeroDisplay).
    usdc(0n), usdc(1n), usdc(1_234_567_890n), usdc(999_999_999_999_999n), "0.00",
    local("en-PH", "PHP", "5598.88", 2), local("en-PH", "PHP", "0", 2), local("en-PH", "PHP", "1234567.05", 2),
    local("id-ID", "IDR", "1234567", 0), local("id-ID", "IDR", "1600", 0), local("id-ID", "IDR", "0", 0),
    local("vi-VN", "VND", "2550000", 0), local("vi-VN", "VND", "999", 0), local("vi-VN", "VND", "0", 0),
    // A cause's raised figure and the ≈ XLM under the big amount.
    "1,234.56", formatXlmDisplay(123_456_789n, 2), formatXlmDisplay(1n, 2), formatXlmDisplay(10_000_000_000_000_000n, 2),
    // The big amount as typed (Send's six digits and two decimals, Withdraw's nine and seven).
    "0", "5", "5.", ".5", "12.5", "0.05", "1000", "999999.99", "123456789.1234567",
    // The USDC vault's pool ($, "< $0.01") and a cause card's share of its goal (causeUnitsPercent: two decimals at most).
    formatUsdcList(0n), formatUsdcList(1n), formatUsdcList(123_456_789_012n), "0%", "0.01%", "57.1%", "78.89%", "100%",
    // A featured card's raised figure (lib/ui/cause-amounts.ts causeCardAmounts and causeAmountDisplay).
    "0 USDC", "< 0.01 USDC", "8,620.70 USDC", "50.00 XLM", "≈ $10.00 USDC",
  ];
  for (const text of figures) {
    const parts = moneyFlowParts(text);
    assert.ok(parts, text);
    assert.match(parts.value, /^\d+(?:\.\d+)?$/, text);
    const printed = formatToData(parts.value, new Intl.NumberFormat(parts.locale, parts.format), parts.prefix, parts.suffix);
    assert.equal(printed.valueAsString, text);
  }
  // The point in rupiah and dong is grouping; elsewhere a single point is the decimal point.
  assert.equal(moneyFlowParts(local("id-ID", "IDR", "1234", 0))?.value, "1234");
  assert.equal(moneyFlowParts(local("vi-VN", "VND", "1234", 0))?.value, "1234");
  assert.equal(moneyFlowParts("1.234")?.value, "1.234");
  // What NumberFlow would print differently stays plain text: a leading zero, two numbers, no number.
  for (const text of ["007", "$5.00 + 20 XLM", "Loading price…", ""]) assert.equal(moneyFlowParts(text), null, text);
});

// Owner, 13 Dec 2026: Create's goal box showed a "0" that read as a typed value to delete, and its fee preview joined
// Salapi and the Disaster Vault in one row. The box starts empty. Ariq, 24 and 25 Dec 2026: Salapi's fee is 2% on every
// kind of cause, so the preview has one row for it, "Salapi · 2%", rounded once.
test("Create's goal box has no 0 placeholder and its preview has one Salapi row of 2%, rounded once", async () => {
  const create = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  assert.doesNotMatch(create, /<input id="cause-goal"[^>]*placeholder=/);
  assert.doesNotMatch(create, /<input id=\{`stage-amount-\$\{index\}`\}[^>]*placeholder=/);
  assert.match(create, /<dt>\{c\("Salapi · 2%"\)\}<\/dt><dd>\{money\(projection\.salapi\)\}/);
  assert.doesNotMatch(create, /projection\.vault|Disaster relief ·/);
  const ts = (await import("typescript")).default;
  const code = `${create.match(/const SALAPI_BPS = \d+;/)![0]}${create.match(/const ORGANIZER_FEE_MAX_BPS = \d+;/)![0]}${create.match(/function splitDonation\([^]*?\n\}/)![0]}`;
  const split = Function(`${ts.transpile(code)}; return splitDonation;`)() as (cents: number, bps: number) => Record<string, number>;
  assert.deepEqual(split(150, 500), { donation: 150, salapi: 3, organizerFee: 8, campaignReceives: 139 }, "3 cents, as Donate shows it");
  assert.deepEqual(split(100_000, 300), { donation: 100_000, salapi: 2_000, organizerFee: 3_000, campaignReceives: 95_000 });
});

test("every fee line in Create's preview has Donate's i, opening its own explanation", () => {
  const create = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  for (const [key, label] of [["organizer", "What is the organizer fee?"], ["platform", "What is the platform fee?"], ["cause", "What does the cause receive?"]])
    assert.ok(create.includes(`{feeRowInfo("${key}", c("${label}"))}</dd>`), key);
  assert.match(create, /c\("Donors give"\)\}<\/dt><dd>\{money\(projection\.donation\)\}<span className=\{styles\.feeSlot\}/);
  assert.match(create, /start=\{organizerStoryStart\[feeStory\]\}/);
  const story = read("../components/screens/PrototypeFeeStory.tsx");
  const slides = [...story.matchAll(/\{ art: "([a-z\d-]+)", title:/g)].map(match => match[1]);
  const start = Function(`return ${story.match(/organizerStoryStart = (\{[^}]+\})/)![1]}`)();
  assert.deepEqual({ story: slides[start.story], cause: slides[start.cause], organizer: slides[start.organizer], platform: slides[start.platform] },
    { story: "work", cause: "split-v5", organizer: "share", platform: "salapi" });
  const organizerCopy = read("../lib/i18n/cause-organizer.ts");
  for (const label of ["What is the platform fee?", "What does the cause receive?"]) assert.ok(organizerCopy.includes(`"${label}": [`), label);
});

// Owner, 16 Dec 2026: Home's balance rolled when a payment came in, but Quick donate's "Pay from" changed as plain text.
// Every balance a money screen shows while it is open rolls the same way (MoneyFlow), the words around it stay text.
test("every balance on a money screen rolls like Home's card: Donate, Quick donate, Review, Tip, Send, Contribute, Withdraw", async () => {
  const ts = (await import("typescript")).default;
  const { runInNewContext } = await import("node:vm");
  const exports: Record<string, unknown> = {};
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  runInNewContext(ts.transpileModule(read("../components/ui/MoneyFlow.tsx"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    exports, require: (name: string) => name === "react/jsx-runtime" ? { jsx, jsxs: jsx, Fragment: "Fragment" }
      : name === "@/lib/ui/money-flow" ? { moneyFlowParts } : name === "@number-flow/react" ? { default: "NumberFlow" } : { default: {} },
  });
  const { MoneyLine, MONEY_SLOT, default: MoneyFlow } = exports as { MoneyLine: (props: { line: string; value: string }) => { props: { children: unknown } }; MONEY_SLOT: string; default: unknown };
  const line = MoneyLine({ line: `Saldo Salapi · ${MONEY_SLOT}`, value: "$40.00" });
  const [before, figure, after] = line.props.children as [string, { type: unknown; props: { value: string } }, string];
  assert.equal(before, "Saldo Salapi · "); assert.equal(figure.type, MoneyFlow); assert.equal(figure.props.value, "$40.00"); assert.equal(after, "");
  assert.equal(MoneyLine({ line: "Salapi balance", value: "$1.00" }).props.children, "Salapi balance", "a line with no slot stays as it is");
  const uses = (path: string, pattern: RegExp) => assert.match(read(path), pattern, path);
  const donate = "../components/screens/CauseV2DonationScreen.tsx";
  for (const value of ["localBalance \\?\\? formatUsdcAvailable\\(usdcLine\\.availableUnits\\)", "usd\\(balanceCents\\)", "`\\$\\{formatXlmDisplay\\(availableStroops\\)\\} XLM`"])
    uses(donate, new RegExp(`<MoneyLine line=\\{MONEY_SLOT\\} value=\\{${value}\\} checking=\\{checking\\} />`));
  // K2 (19 Dec 2026): Donate's one balance line sits under the quick amounts, "Salapi balance" beside the rolling figure.
  uses(donate, /<span>\{t\("Salapi balance"\)\}<\/span>\{balanceValue && <strong>\{balanceValue\}<\/strong>\}/);
  // 25 Dec 2026: typed in local money, it reads in it first and the dollars roll after it, as on Send.
  uses(donate, /\{localBalance && usdcLine && <span>· <MoneyFlow value=\{formatUsdcAvailable\(usdcLine\.availableUnits\)\} checking=\{checking\} \/><\/span>\}/);
  uses("../components/screens/TipScreen.tsx", /<MoneyLine line=\{c\("Available \{amount\}", \{ amount: MONEY_SLOT \}\)\} value=\{typed\.local \? availableLocal \?\? formatUsdcAvailable\(usableUsdc\) : formatUsdcAvailable\(usableUsdc\)\} checking=\{balanceChecking\} \/>/);
  uses("../components/screens/TipScreen.tsx", /<MoneyLine line=\{cc\("\{balance\} available", \{ balance: MONEY_SLOT \}\)\} value=\{formatUsdcAvailable\(usableUsdc\)\} checking=\{balanceChecking\} \/>/);
  // K10 (20 Dec 2026): with a Currency setting both figures roll, the typed currency first.
  uses("../components/screens/SendScreen.tsx", /const availableUsd = usableUsdcUnits !== null \? formatUsdcAvailable\(usableUsdcUnits\) : null;/);
  uses("../components/screens/SendScreen.tsx", /<MoneyLine line=\{w\("Available \{amount\}", \{ amount: MONEY_SLOT \}\)\} value=\{typed\.local \? availableLocal \?\? availableUsd! : availableUsd!\} checking=\{balanceChecking\} \/>/);
  uses("../components/screens/SendScreen.tsx", /\{availableLocal \? <> · <MoneyFlow value=\{typed\.local \? availableUsd! : availableLocal\} checking=\{balanceChecking\} \/><\/> : null\}/);
  uses("../components/screens/SendScreen.tsx", /<MoneyLine line=\{w\("\{amount\} available", \{ amount: MONEY_SLOT \}\)\} value=\{reviewAvailable\} checking=\{balanceChecking\} \/>/);
  uses("../components/screens/TransparencyScreen.tsx", /usdc \? \(usdcLine \? <MoneyFlow value=\{formatUsdcAvailable\(usdcLine\.availableUnits\)\} checking=\{checking\} \/>/);
  uses("../components/screens/TransparencyScreen.tsx", /<MoneyLine line=\{copy\("\{balance\} available"\)\.replace\("\{balance\}", MONEY_SLOT\)\} value=\{balanceText\} checking=\{checking\} \/>/);
  uses("../components/screens/UsdcWithdrawScreen.tsx", /label=\{!loading && usdcReady \? <MoneyLine line=\{w\("Amount · USD · \{amount\} available", \{ amount: MONEY_SLOT \}\)\} value=\{dollars\(balanceUnits\)\} checking=\{checking\} \/> : amountLabel\}/);
  uses("../components/AvailableWalletBalance.tsx", /<strong><MoneyFlow value=\{formatUsdcAvailable\(usdc\.availableUnits\)\} checking=\{checking\} \/><\/strong>/);
  // The card is still named by words alone when its label carries a rolling figure.
  uses("../components/wallet/AmountCard.tsx", /aria-label=\{regionLabel \?\? \(typeof label === "string" \? label : undefined\)\}/);
});
