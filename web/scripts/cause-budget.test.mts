import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CAUSE_BUDGET_LINES_MAX, causeBudgetTotal, parseCauseBudget } from "../lib/cause-budget.ts";

// K13 (Ariq, 20 Dec 2026): the board's own example, $640.00 in whole cents.
const board = [
  { item: "Picture books", qty: 150, unitCents: 240 },
  { item: "Wooden shelves", qty: 2, unitCents: 7000 },
  { item: "Mats and cushions", qty: 1, unitCents: 9000 },
  { item: "Laminator", qty: 1, unitCents: 5000 },
];

test("a budget adds up in whole cents: the board's four lines are exactly the $640.00 goal", () => {
  assert.deepEqual(parseCauseBudget(board), board);
  assert.equal(causeBudgetTotal(board), 64_000);
  assert.equal(causeBudgetTotal([]), 0);
});

test("no budget is an empty list, and anything that is not a budget is refused whole", () => {
  assert.deepEqual(parseCauseBudget(undefined), []);
  assert.deepEqual(parseCauseBudget(null), []);
  assert.deepEqual(parseCauseBudget([{ item: "  Books  ", qty: 1, unitCents: 1 }]), [{ item: "Books", qty: 1, unitCents: 1 }]);
  for (const bad of [
    "lines", {}, [null], [[]],
    [{ item: "", qty: 1, unitCents: 100 }], [{ item: "x".repeat(61), qty: 1, unitCents: 100 }], [{ item: "a\nb", qty: 1, unitCents: 100 }],
    [{ item: "Books", qty: 0, unitCents: 100 }], [{ item: "Books", qty: 1.5, unitCents: 100 }], [{ item: "Books", qty: "2", unitCents: 100 }],
    [{ item: "Books", qty: 10_001, unitCents: 100 }], [{ item: "Books", qty: 1, unitCents: 0 }], [{ item: "Books", qty: 1, unitCents: 2.4 }],
    [{ item: "Books", qty: 1, unitCents: 100_000_000_01 }],
    Array.from({ length: CAUSE_BUDGET_LINES_MAX + 1 }, () => ({ item: "Books", qty: 1, unitCents: 100 })),
  ]) assert.equal(parseCauseBudget(bad), null, JSON.stringify(bad).slice(0, 60));
});

test("the largest budget still sums exactly (no float drift past Number.MAX_SAFE_INTEGER)", () => {
  const most = Array.from({ length: CAUSE_BUDGET_LINES_MAX }, () => ({ item: "Max", qty: 10_000, unitCents: 100_000_000_00 }));
  assert.ok(parseCauseBudget(most));
  assert.ok(Number.isSafeInteger(causeBudgetTotal(most)));
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Create step 4: optional, and once a line is filled Continue and launch wait for it to equal the goal", () => {
  const screen = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  assert.match(screen, /const validBudget = !budgetHalf && \(!budgetLines\.length \|\| budgetTotal === targetCents\);/);
  // One list of what is still needed holds the budget back at Continue, at Save and at the launch.
  assert.match(screen, /\[!validGoal && "cause-goal", !validBudget && "cause-budget-lines",/);
  assert.match(screen, /if \(needs\[step - 1\]\.length\) \{ showNeeds\(step\); return; \}/);
  assert.match(screen, /const unfinishedStep = needs\.findIndex\(fields => fields\.length\) \+ 1;\n    if \(unfinishedStep\) \{ showNeeds\(unfinishedStep\); return; \}/);
  // Saved with the draft as finished lines only; a reload shows them again as typed text, cents never through a float.
  assert.match(screen, /organizerFeeBps: Math\.round\(fee \* 100\), recurring, budget: budgetLines,/);
  assert.match(screen, /budget: \(parseCauseBudget\(form\.budget\) \?\? \[\]\)\.map/);
  assert.match(screen, /const unitCents = parseCents\(row\.unit\) \?\? 0;/);
});

test("the server keeps a budget with the draft, refuses one that does not add up at launch, and publishes it only when set", () => {
  const drafts = read("../lib/server/causeV1Drafts.ts");
  assert.match(drafts, /if \(budget\.length && causeBudgetTotal\(budget\) !== goalCents\) throw new Error\("The budget must add up exactly to the goal\."\);/);
  assert.match(drafts, /budget: draftBudget\(raw\.budget\),/);
  assert.match(read("../app/cause-v1-actions.ts"), /\.\.\.\(draft\.formData\.budget\.length \? \{ budget: draft\.formData\.budget \} : \{\}\),/);
  assert.match(read("../lib/server/causeCampaignV2.ts"), /budget: parseCauseBudget\(publication\.metadata\.budget\) \?\? \[\],/);
});

test("the cause page shows the budget above the story, phone and web, and says it adds up only while it does", () => {
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(screen, /\{display\?\.budget && <CauseBudget lines=\{display\.budget\} goalCents=\{display\.goalUsdCents\} web=\{web\} \/>\}\n\s*<section className=\{`\$\{styles\.card\} \$\{styles\.story\}`\}>/);
  const card = read("../components/cause/CauseBudget.tsx");
  assert.match(card, /if \(!lines\.length\) return null;/);
  assert.match(card, /\{goal === total && <span className=\{styles\.badge\}>/);
});

test("every budget word is in all four languages", async () => {
  const { CAUSE_V42_COPY } = await import("../lib/i18n/cause-v42.ts");
  const { causeOrganizerCopy } = await import("../lib/i18n/cause-organizer.ts");
  const page = CAUSE_V42_COPY as Record<string, readonly string[]>;
  for (const key of [...read("../components/cause/CauseBudget.tsx").matchAll(/\bt\("([^"]+)"/g)].map(match => match[1]))
    assert.ok(page[key]?.length === 3 && page[key].every(text => text.trim()), key);
  const screen = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  const start = screen.indexOf("{/* K13 (Ariq, 20 Dec 2026, board k13-phone-create)");
  const keys = [...screen.slice(start, screen.indexOf('id="cause-kind"', start)).matchAll(/\bc\("([^"]+)"/g)].map(match => match[1]);
  assert.ok(keys.length >= 14, String(keys.length));
  for (const locale of ["tl", "id", "vi"] as const) {
    const c = causeOrganizerCopy(locale) as (key: string) => string;
    for (const key of keys) assert.notEqual(c(key), undefined, `${locale}: ${key}`);
  }
});
