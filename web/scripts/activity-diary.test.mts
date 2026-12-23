import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { USDC_ACTIVITY_ASSET, XLM_ACTIVITY_ASSET, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { activityTotals, monthRange, monthTotalsFromJson, monthTotalsJson } from "../lib/web-activity.ts";

// The phone's Activity diary (components/screens/ActivityDiary.tsx): what stands under which day, and the two sums it
// writes. A sum that would leave a gift out is not shown at all.
// This year's dates: a heading adds the year to any other.
const at = (day: number, hour: number, month = 11) => new Date(new Date().getFullYear(), month, day, hour, 30).toISOString();
const row = (id: string, createdAt: string, extra: Partial<WalletActivityItem> = {}): WalletActivityItem => ({
  id, createdAt, hash: "a".repeat(64), direction: "sent", amountStroops: "10000000", counterparty: "GPERSON", kind: "soroban-transfer",
  asset: USDC_ACTIVITY_ASSET, fee: { status: "unavailable" }, ...extra });
const gift = (id: string, createdAt: string, cause: string, units: string, asset = USDC_ACTIVITY_ASSET) =>
  row(id, createdAt, { amountStroops: units, asset, context: { type: "campaign-donation", contractId: "CC", referenceId: cause, title: "Clean water" } });
const isGift = (item: WalletActivityItem) => item.context?.type === "campaign-donation";

type Diary = typeof import("../components/screens/ActivityDiary.tsx");
type MonthRead = ReturnType<typeof import("../lib/ui/useActivityMonth.ts").useActivityMonth>;
const asked: string[] = [];
let answer: MonthRead = null;
const diary = (locale = "en") => appRequire({ stubs: {
  "@/components/I18nProvider": { useT: () => ({ locale }) },
  "@/lib/ui/useActivityMonth": { useActivityMonth: (key: string) => { if (key) asked.push(key); return key ? answer : null; } },
} })<Diary>("@/components/screens/ActivityDiary");
const words = (element: React.ReactElement) => renderToStaticMarkup(element).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

test("rows stand under their month and day in order, and gifts next to each other are one run", () => {
  const items = [gift("a", at(20, 21), "1", "50000000"), gift("b", at(20, 20), "2", "40000000"), row("c", at(20, 9)), gift("d", at(20, 8), "3", "10000000"),
    row("e", at(2, 23)), row("f", at(30, 1, 10))];
  const months = diary().activityDiary(items, isGift);
  assert.deepEqual(months.map(month => month.days.map(day => day.runs.map(run => [run.gifts, run.items.map(item => item.id).join("")]))),
    [[[[true, "ab"], [false, "c"], [true, "d"]], [[false, "e"]]], [[[false, "f"]]]]);
  assert.deepEqual(months.flatMap(month => month.days.flatMap(day => day.items)), items, "nothing dropped, nothing moved");
  assert.deepEqual(diary().activityDiary([], isGift), []);
  // A new movement at the top renames nothing under it: a renamed row is drawn anew, and an open receipt in it closes.
  const keys = (rows: WalletActivityItem[]) => diary().activityDiary(rows, isGift).flatMap(month => [month.key, ...month.days.flatMap(day => [day.key, ...day.runs.map(run => run.key)])]);
  const before = keys(items);
  for (const newer of [gift("n", at(20, 22), "9", "10000000"), row("n", at(20, 22)), row("n", at(21, 8))])
    assert.deepEqual(before.filter(key => !keys([newer, ...items]).includes(key)), []);
});

test("a month says what was given to how many causes, counting a cause once", () => {
  const items = [gift("a", at(20, 21), "1", "429300000"), gift("b", at(20, 20), "1", "10000000"), gift("c", at(3, 9), "2", "10000000"), row("d", at(3, 8))];
  const head = (rows: WalletActivityItem[], props = {}, locale = "en") => words(React.createElement(diary(locale).ActivityMonthHead,
    { at: rows[0].createdAt, items: rows, whole: true, given: true, owner: "owner", refreshKey: "a", ...props }));
  assert.equal(head(items), "|December|$44.93| given to 2 causes|");
  assert.match(head(items.slice(0, 2)), /\$43\.93\| given to 1 cause\|$/);
  assert.match(head(items, {}, "id"), /^\|Desember\|.*\$44\.93/);
  assert.equal(head(items, { given: false }), "|December|", "a filter without gifts names the month alone");
  assert.equal(head([row("d", at(3, 8))]), "|December|", "a month without gifts too");
  // One gift in XLM: dollars alone would leave it out, so no figure is written.
  assert.equal(head([...items, gift("x", at(2, 9), "3", "10000000", XLM_ACTIVITY_ASSET)]), "|December|");
  assert.deepEqual(asked, [], "the rows hold the whole month: the server is not asked");
});

test("a month that goes on past the loaded rows waits for the server's total, and shows none it cannot trust", () => {
  const items = [gift("a", at(20, 21), "1", "10000000")];
  const { from, to } = monthRange(items[0].createdAt);
  const totals = activityTotals([...items, gift("b", at(1, 9), "2", "20000000")], from, to);
  const head = () => words(React.createElement(diary().ActivityMonthHead, { at: items[0].createdAt, items, whole: false, given: true, owner: "owner", refreshKey: "a" }));
  assert.equal(head(), "|December|");
  assert.deepEqual(asked.splice(0), [`owner:${from}:${to}`]);
  answer = "failed"; assert.equal(head(), "|December|");
  answer = { totals, complete: false }; assert.equal(head(), "|December|");
  answer = { totals, complete: true }; assert.equal(head(), "|December|$3.00| given to 2 causes|");
  // An answer from a server without the two new counts (a deploy in progress) is read, and writes no line.
  const older = monthTotalsFromJson({ ...monthTotalsJson(totals), causes: undefined, xlmGifts: undefined })!;
  assert.deepEqual([older.causes, older.xlmGifts, older.out.donated], [null, null, 30000000n]);
  answer = { totals: older, complete: true }; assert.equal(head(), "|December|");
});

test("a day's sum stands only over several gifts, all in dollars", () => {
  const head = (gifts: WalletActivityItem[], label = "Today", whole = true) => words(React.createElement(diary().ActivityDayHead, { at: at(20, 9), label, gifts, whole }));
  const two = [gift("a", at(20, 21), "1", "50000000"), gift("b", at(20, 20), "2", "40000000")];
  assert.equal(head(two), "|Today|$9.00| given|");
  assert.equal(head(two.slice(1)), "|Today|");
  assert.equal(head(two, "Today", false), "|Today|", "more of that day waits on an earlier page: no part of it reads as the day's sum");
  assert.equal(head([...two, gift("x", at(20, 9), "3", "10000000", XLM_ACTIVITY_ASSET)]), "|Today|");
  assert.equal(head([], "Dec 20"), `|${new Date(at(20, 9)).toLocaleDateString("en", { weekday: "long" })}, Dec 20|`);
});
