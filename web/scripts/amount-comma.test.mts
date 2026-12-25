import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import { editedAmount, groupLocalText, LOCAL_DRAFT, readTypedTag, typedTag, type LocalCurrency } from "../lib/local-amount.ts";

// 25 Dec 2026: "1,50" typed on Donate, Send and Withdraw became $150, because the comma was refused and the digits after it
// were not. Every field where money is typed reads its edits through lib/local-amount.ts editedAmount.
const DOLLARS = /^\d{0,6}(\.\d{0,2})?$/;
const accepts = (text: string, local: LocalCurrency | null) => (local ? LOCAL_DRAFT[local] : DOLLARS).test(text);
const shows = (text: string, local: LocalCurrency | null) => local ? groupLocalText(text, local) : text;
type Field = { text: string; shown: string };
/** One edit of the field: `put` in place of what stands between the two carets. */
function edit(field: Field, put: string, local: LocalCurrency | null, type = "insertText", from = field.shown.length, to = from): Field {
  const raw = field.shown.slice(0, from) + put + field.shown.slice(to);
  const next = editedAmount(field.shown, raw, local, { caret: from + put.length, type, data: type === "insertText" ? put : null });
  const text = next !== null && accepts(next, local) ? next : field.text;
  return { text, shown: shows(text, local) };
}
const empty = { text: "", shown: "" };
const typed = (keys: string, local: LocalCurrency | null = null) => [...keys].reduce((field, key) => edit(field, key, local), empty);
const pasted = (text: string, local: LocalCurrency | null = null, over: Field = empty) => edit(over, text, local, "insertFromPaste", 0, over.shown.length);
const removed = (field: Field, local: LocalCurrency | null) => edit(field, "", local, "deleteContentBackward", field.shown.length - 1, field.shown.length);

test("a typed comma is the decimal mark, key by key and pasted, in dollars, pesos, euros and Singapore dollars", () => {
  for (const local of [null, "tl", "eur", "sgd"] as const) {
    for (const [keys, dollars] of [["1,5", "1.5"], ["1,50", "1.50"], ["12,50", "12.50"], ["12.50", "12.50"], [",5", ".5"], ["1,", "1."]] as const) {
      assert.equal(typed(keys, local).text, dollars, `${keys} typed in ${local ?? "usd"}`);
      assert.equal(pasted(keys, local).text, dollars, `${keys} pasted in ${local ?? "usd"}`);
    }
    // One or a thousand: never the reading that pays more, and the field shows it at once.
    assert.equal(typed("1,000", local).shown, "1.00");
    assert.equal(pasted("1,000", local).shown, "1.00");
    assert.equal(pasted("1.250,50", local).text, "1250.50");
    assert.equal(pasted("1,250.50", local).text, "1250.50");
    if (local !== "eur" && local !== "sgd") assert.equal(pasted("250,000", local).text, "250.00");
    assert.equal(pasted("1,25,0", local).text, "", "no figure anybody writes");
    assert.equal(edit(typed("1.50", local), ",", local).text, "1.50", "a second decimal mark");
  }
  assert.equal(pasted("1,250,000", "tl").text, "1250000");
});

test("rupiah and dong keep no decimals: what follows the comma is dropped, and grouping points keep working", () => {
  for (const local of ["id", "vi"] as const) {
    for (const [keys, amount] of [["1500000", "1500000"], ["1.500.000", "1500000"], ["50.000", "50000"]] as const) {
      assert.deepEqual([typed(keys, local).text, pasted(keys, local).text], [amount, amount], keys);
    }
    // The comma stays on screen, so the digits after it cannot be read as rupiah.
    assert.deepEqual(typed("1.500,75", local), { text: "1500.", shown: "1.500," });
    assert.deepEqual(typed("12,50", local), { text: "12.", shown: "12," });
    assert.equal(pasted("1.250,50", local).text, "1250");
    assert.equal(removed(typed("1500,75", local), local).text, "1500");
    assert.equal(typedTag("1500.", local), `${local}-1500`, "a link carries whole rupiah");
    assert.deepEqual(readTypedTag(`${local}-1500`), { local, text: "1500" });
  }
});

// 25 Dec 2026: "12.50" typed in a savings amount made 1250, because a lone point was refused in every field without decimals.
test("a field for whole amounts keeps the whole amount, typed with either mark, and never joins the decimals to it", () => {
  const whole = (keys: string, local: LocalCurrency | null, type = "insertText") => (type === "insertText" ? [...keys] : [keys]).reduce((text, put) => {
    const shown = shows(text, local), raw = shown + put;
    return editedAmount(shown, raw, local, { caret: raw.length, type, data: type === "insertText" ? put : null }, 0) ?? text;
  }, "").replace(".", "");
  for (const local of [null, "tl"] as const) for (const [keys, amount] of [["12.50", "12"], ["12,50", "12"], ["1.250", "1"], ["1500", "1500"], ["99.99", "99"], [",50", ""]] as const) {
    assert.equal(whole(keys, local), amount, `${keys} typed in ${local ?? "usd"}`);
    assert.equal(whole(keys, local, "insertFromPaste"), amount, `${keys} pasted in ${local ?? "usd"}`);
  }
  assert.equal(whole("1.500.000", "id"), "1500000"); assert.equal(whole("1.500.000", "id", "insertFromPaste"), "1500000"); assert.equal(whole("1.500,75", "id"), "1500");
});

test("the field's own grouping is never taken for a typed mark", () => {
  // "12,500" with its last digit removed is 1,250, not 12.50; the same text pasted over it is 12.50.
  assert.equal(removed(pasted("12500", "tl"), "tl").shown, "1,250");
  assert.equal(pasted("12,50", "tl", pasted("12500", "tl")).text, "12.50");
  assert.equal(edit(pasted("1250", "tl"), "7", "tl", "insertText", 3).shown, "12,750");
  assert.equal(edit(pasted("1250", "tl"), "3", "tl", "insertText", 2, 4).shown, "130", "a digit typed over two selected ones");
  assert.equal(edit(pasted("1250", "id"), "7", "id", "insertText", 3).shown, "12.750");
  // A comma put between digits that are there already.
  assert.equal(edit(pasted("1250"), ",", null, "insertText", 2).text, "12.50");
});

// 25 Dec 2026: with the caret among the digits, ".50" typed after the 1 of 1234 made 150.23.
test("a decimal mark typed among the digits leaves the caret behind it, and what is typed next is its decimals", () => {
  const { amountChange } = appRequire()<typeof import("../lib/ui/amount-input.ts")>("@/lib/ui/amount-input");
  const frames: (() => void)[] = [];
  Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => frames.push(run) });
  /** These keys, one by one, with the caret after the first digit of what is there: the field, `|` where the caret stands. */
  const typedAt = (text: string, keys: string, local: LocalCurrency | null) => {
    let caret = 1;
    for (const key of keys) {
      const shown = shows(text, local);
      const input = { value: shown.slice(0, caret) + key + shown.slice(caret), selectionStart: caret + 1, setSelectionRange(at: number) { caret = at; } };
      amountChange(text, next => { if (accepts(next, local)) text = next; }, local)({ target: input, nativeEvent: { inputType: "insertText", data: key } } as never);
      // React writes the value back, which puts the caret at the end; the frame after it moves the caret.
      input.value = shows(text, local); caret = input.value.length; frames.splice(0).forEach(run => run());
    }
    return `${shows(text, local).slice(0, caret)}|${shows(text, local).slice(caret)}`;
  };
  assert.equal(typedAt("1234", ".50", null), "1.50|");
  assert.equal(typedAt("1234", ",50", "tl"), "1.50|");
  assert.equal(typedAt("1234", ",50", "id"), "1,|");
  assert.equal(typedAt("1234", "1,50", "id"), "11,|");
  assert.equal(typedAt("1234", "5", "id"), "15.|234", "a digit among the digits keeps its place");
  assert.equal(typedAt("123", ".", null), "1.|23", "digits that fit as the decimals stay");
});

test("no text, typed or pasted, makes more than its largest reading, and an edit never adds digits", () => {
  let seed = 7;
  const random = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
  const amount = (text: string) => { const [whole, cents = ""] = text.split("."); return BigInt(whole || "0") * 100n + BigInt(cents.padEnd(2, "0")); };
  for (let run = 0; run < 4000; run++) {
    const local = [null, "tl", "id", "vi", "eur", "sgd"][random(6)] as LocalCurrency | null;
    const whole = String(1 + random(9999)), cents = String(random(100)).padStart(2, "0"), mark = ",.".charAt(random(2));
    const grouping = local === "id" || local === "vi";
    // A point is grouping in rupiah and dong, as the field itself writes it.
    if (grouping && mark === ".") continue;
    const text = `${whole}${mark}${cents}`, most = amount(`${whole}.${grouping ? "" : cents}`);
    for (const field of [typed(text, local), pasted(text, local)]) assert.equal(amount(field.text), most, `${text} in ${local ?? "usd"}`);
  }
});

// A screen that filters what may be typed swallows a comma unless it reads its edits through the shared reader.
test("every field for money reads its edits with amountInput or amountChange", () => {
  // Closed screens and the local preview, which no signed-in person can open (docs/feature-map.md); a comma in the
  // campaign screens stays in the field and is refused. SendScreen: the preview's own field, live Send uses AmountCard.
  const CLOSED = ["CircleTestnetDonate", "LegacyD3Settlement", "screens/ArisanCreateScreen", "screens/ArisanFundingScreen", "screens/CampaignScreen",
    "screens/CirclesCreateScreen", "screens/CirclesDonateScreen", "screens/PrototypeDisasterVaultScreen", "screens/PrototypeDonationScreen",
    "screens/PrototypeTopUpFlowScreen", "screens/PrototypeWithdrawScreen", "screens/RecurringCampaignScreen", "screens/SendScreen"];
  const root = new URL("../components/", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).map(name => name.replaceAll("\\", "/")).filter(name => name.endsWith(".tsx"));
  const money = files.filter(name => /<input[^]{0,400}?inputMode="decimal"/.test(readFileSync(new URL(name, root), "utf8")));
  assert.ok(money.length > 15, money.join());
  const missing = money.filter(name => !CLOSED.includes(name.replace(/\.tsx$/, "")) && !/\bamount(?:Input|Change)\(/.test(readFileSync(new URL(name, root), "utf8")));
  assert.deepEqual(missing, []);
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(name, root), "utf8"), /setAmount\w*\([^)]*\.replace\(",", "\."\)/, name);
});

test("Enter in an amount opens the review while its button is on, once, and confirms nothing", () => {
  const { amountGo } = appRequire()<typeof import("../lib/ui/amount-input.ts")>("@/lib/ui/amount-input");
  let reviews = 0, prevented = 0;
  const press = (review: (() => void) | null, key = "Enter", repeat = false) =>
    amountGo(review).onKeyDown({ key, repeat, preventDefault() { prevented++; } } as Parameters<ReturnType<typeof amountGo>["onKeyDown"]>[0]);
  const review = () => { reviews++; };
  press(review); press(review, "Enter", true); press(review, "5"); press(null);
  assert.deepEqual([reviews, prevented, amountGo(null).enterKeyHint], [1, 3, "go"]);
  // Each field hands over its review button's own rule and action, never the button that sends. Donate has no review: none.
  const source = (name: string) => readFileSync(new URL(`../components/${name}.tsx`, import.meta.url), "utf8");
  for (const [name, field] of [["screens/SendScreen", "onGo={canReview ? reviewTransfer : null}"], ["screens/TipScreen", "onGo={canReview ? () => reviewTip() : null}"],
    ["screens/UsdcWithdrawScreen", "onGo={canContinue && !busy ? prepare : null}"], ["ramp/RampStart", "onGo={ready && !lost ? () => void ask() : null}"],
    ["cause-v5/WithdrawSheet", "{...amountGo(ready && !busy ? toReview : null)}"]]) assert.ok(source(name).includes(field), name);
});
