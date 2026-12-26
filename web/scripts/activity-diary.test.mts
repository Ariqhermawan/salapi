import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { foldGiftTipRows, giftTip, USDC_ACTIVITY_ASSET, walletActivityDetailHref, XLM_ACTIVITY_ASSET, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { activityTotals, monthRange, monthTotalsFromJson, monthTotalsJson } from "../lib/web-activity.ts";

// The phone's Activity diary (components/screens/ActivityDiary.tsx): what stands under which day, which tip is written
// inside its gift, and the month's sum. A sum that would leave a gift out is not shown at all.
// This year's dates: a heading adds the year to any other.
const at = (day: number, hour: number, month = 11) => new Date(new Date().getFullYear(), month, day, hour, 30).toISOString();
const row = (id: string, createdAt: string, extra: Partial<WalletActivityItem> = {}): WalletActivityItem => ({
  id, createdAt, hash: "a".repeat(64), direction: "sent", amountStroops: "10000000", counterparty: "GPERSON", kind: "soroban-transfer",
  asset: USDC_ACTIVITY_ASSET, fee: { status: "unavailable" }, ...extra });
const gift = (id: string, createdAt: string, cause: string, units: string, asset = USDC_ACTIVITY_ASSET) =>
  row(id, createdAt, { amountStroops: units, asset, context: { type: "campaign-donation", contractId: "CC", referenceId: cause, title: "Clean water" } });

type Diary = typeof import("../components/screens/ActivityDiary.tsx");
type MonthRead = ReturnType<typeof import("../lib/ui/useActivityMonth.ts").useActivityMonth>;
const asked: string[] = [];
let answer: MonthRead = null;
const diary = (locale = "en") => appRequire({ stubs: {
  "@/components/I18nProvider": { useT: () => ({ locale }) },
  "@/lib/ui/useActivityMonth": { useActivityMonth: (key: string) => { if (key) asked.push(key); return key ? answer : null; } },
} })<Diary>("@/components/screens/ActivityDiary");
const words = (element: React.ReactElement) => renderToStaticMarkup(element).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

test("rows stand under their month and day, newest first, in one list", () => {
  const items = [gift("a", at(20, 21), "1", "50000000"), row("c", at(20, 9)), gift("d", at(20, 8), "3", "10000000"), row("e", at(2, 23)), row("f", at(30, 1, 10))];
  const months = diary().activityDiary(items);
  assert.deepEqual(months.map(month => month.days.map(day => day.items.map(item => item.id).join(""))), [["acd", "e"], ["f"]]);
  assert.deepEqual(diary().activityDiary([]), []);
  // A new movement at the top renames nothing under it: a renamed row is drawn anew, and an open receipt in it closes.
  const keys = (rows: WalletActivityItem[]) => diary().activityDiary(rows).flatMap(month => [month.key, ...month.days.map(day => day.key)]);
  const before = keys(items);
  for (const newer of [row("n", at(20, 22)), row("n", at(21, 8))]) assert.deepEqual(before.filter(key => !keys([newer, ...items]).includes(key)), []);
});

// A tip given at Donate to a Cause v3 or v4 is its own transaction; the list writes it inside its gift, only when it
// cannot be another gift's.
const ORGANIZER = "GORGANIZER", OTHER = "GOTHER";
const id = (n: number) => `${25791987282128897n + BigInt(n)}:sac-0`;
const sec = (seconds: number) => new Date(Date.parse(at(20, 12)) + seconds * 1000).toISOString();
const v3 = (n: number, seconds: number, organizer: string | undefined = ORGANIZER, extra: Partial<WalletActivityItem> = {}, causeVersion: 1 | 2 | 3 | 4 | 5 = 3) =>
  row(id(n), sec(seconds), { amountStroops: "30000000", context: { type: "campaign-donation", contractId: "CC", referenceId: String(n), title: "Clean water", causeVersion, organizer }, ...extra });
const tip = (n: number, seconds: number, to: string = ORGANIZER, extra: Partial<WalletActivityItem> = {}) =>
  row(id(n), sec(seconds), { amountStroops: "20000000", counterparty: to, tip: { anonymous: false, vaultUnits: "0", salapiUnits: "400000" }, ...extra });
const sum = (items: readonly WalletActivityItem[]) => items.reduce((all, item) => all + BigInt(item.amountStroops), 0n);

test("a tip sent right after its gift is written inside it, and its own receipt stays known", () => {
  const items = [row(id(9), sec(900)), tip(2, 10), v3(1, 0), row(id(0), sec(-900))], frozen = JSON.stringify(items);
  const rows = foldGiftTipRows(items, true);
  assert.deepEqual(rows.map(item => item.id), [id(9), id(1), id(0)]);
  assert.equal(rows[1].amountStroops, "50000000");
  assert.equal(rows[1].context?.tipUnits, "20000000");
  assert.equal(`/activity/${rows[1].tipReceiptId}`, walletActivityDetailHref(items[1]));
  assert.equal(sum(rows), sum(items));
  assert.equal(JSON.stringify(items), frozen, "the rows given, which the tab keeps, are not changed");
  // The owner's own two gifts of 26 Dec 2026: 35 seconds apart, each with its tip. The organizer tells them apart.
  const pairs = foldGiftTipRows([tip(4, 45), v3(3, 35), tip(2, 10, OTHER), v3(1, 0, OTHER, {}, 4)], false);
  assert.deepEqual(pairs.map(item => [item.id, item.amountStroops]), [[id(3), "50000000"], [id(1), "50000000"]]);
});

test("a tip that could be read another way stays its own row", () => {
  const { salapiUnits: _unread, ...unread } = tip(2, 10).tip!; void _unread;
  const apart: Record<string, WalletActivityItem[]> = {
    "another organizer": [tip(2, 10, OTHER), v3(1, 0)],
    "61 seconds later": [tip(2, 61), v3(1, 0)],
    "before the gift": [v3(1, 10), tip(2, 0)],
    "two gifts to that organizer": [tip(3, 30), v3(2, 20), v3(1, 0)],
    "a second gift whose organizer was not read": [tip(3, 30), v3(2, 20, undefined, { context: { type: "campaign-donation", contractId: "CC", referenceId: "8", title: null, causeVersion: 3 } }), v3(1, 0)],
    "the gift's organizer was not read": [tip(2, 10), v3(1, 0, ORGANIZER, { context: { type: "campaign-donation", contractId: "CC", referenceId: "8", title: null, causeVersion: 3 } })],
    "two tips": [tip(3, 40), tip(2, 10), v3(1, 0)],
    "a second tip whose fee was not read": [tip(3, 40, ORGANIZER, { tip: unread }), tip(2, 10), v3(1, 0)],
    "the tip's fee was not read": [tip(2, 10, ORGANIZER, { tip: unread }), v3(1, 0)],
    "XLM": [tip(2, 10, ORGANIZER, { asset: XLM_ACTIVITY_ASSET }), v3(1, 0)],
    "a Cause v2 gift": [tip(2, 10), v3(1, 0, ORGANIZER, { asset: XLM_ACTIVITY_ASSET }, 2)],
    "a Cause v5 gift, whose tip is inside already": [tip(2, 10), v3(1, 0, ORGANIZER, {}, 5)],
    "a tip received": [tip(2, 10, ORGANIZER, { direction: "received" }), v3(1, 0)],
    "a refund": [tip(2, 10), v3(1, 0, ORGANIZER, { direction: "received", context: { type: "campaign-refund", contractId: "CC", referenceId: "1", title: null, causeVersion: 3, organizer: ORGANIZER } })],
    "a tip with no receipt of its own": [{ ...tip(2, 10), id: "x" }, v3(1, 0)],
  };
  for (const [why, items] of Object.entries(apart)) assert.deepEqual(foldGiftTipRows(items, false), items, why);
  // An earlier page could still hold a second gift: the pair waits for it.
  const edge = [tip(2, 10), v3(1, 0)];
  assert.deepEqual(foldGiftTipRows(edge, true), edge);
  assert.equal(foldGiftTipRows(edge, false).length, 1);
});

test("a gift's receipt says its tip's amount only when the tip named in its address is that gift's", () => {
  const gift = v3(1, 0), given = tip(2, 10), href = walletActivityDetailHref(given)!, named = href.slice("/activity/".length);
  assert.deepEqual(giftTip(named, gift, given), { href, units: "20000000" });
  // Not read: the link stands and says no amount, never "no tip".
  const { salapiUnits: _unread, ...unread } = given.tip!; void _unread;
  const nameless = v3(1, 0, ORGANIZER, { context: { type: "campaign-donation", contractId: "CC", referenceId: "8", title: null, causeVersion: 3 } });
  const { tip: _label, ...unlabelled } = given; void _label;
  for (const [why, of, item] of [["the tip", gift, undefined], ["its fee", gift, { ...given, tip: unread }], ["its label", gift, unlabelled], ["the organizer", nameless, given]] as const)
    assert.deepEqual(giftTip(named, of, item), { href, units: null }, why);
  // Read, and not this gift's tip; or an address that names no receipt.
  for (const [why, item] of [["another person", tip(2, 10, OTHER)], ["a plain send to another person", { ...unlabelled, counterparty: OTHER }], ["an hour later", tip(2, 3600)], ["a plain send to the organizer an hour later", { ...unlabelled, createdAt: sec(3600) }], ["before the gift", tip(2, -5)],
    ["received", tip(2, 10, ORGANIZER, { direction: "received" })], ["another gift", { ...v3(2, 10) }], ["another movement", tip(3, 10)]] as const) assert.equal(giftTip(named, gift, item), null, why);
  assert.equal(giftTip(named, v3(1, 0, ORGANIZER, {}, 5), given), null, "a Cause v5 gift holds its tip itself");
  assert.equal(giftTip(named, null, given), null);
  for (const id of [undefined, null, [named], "", "../you", "https://evil.example"]) assert.equal(giftTip(id, gift, given), null, String(id));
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
  answer = { totals, complete: true, giftTips: 0n }; assert.equal(head(), "|December|$3.00| given to 2 causes|");
  // An answer from a server without the two new counts (a deploy in progress) is read, and writes no line.
  const older = monthTotalsFromJson({ ...monthTotalsJson(totals), causes: undefined, xlmGifts: undefined })!;
  assert.deepEqual([older.causes, older.xlmGifts, older.out.donated], [null, null, 30000000n]);
  answer = { totals: older, complete: true, giftTips: 0n }; assert.equal(head(), "|December|");
});

// The figure beside a month is what its rows add up to: a tip written inside its gift is in it, one on its own row is not.
test("a month's figure is what its rows add up to, from the rows and from the server", () => {
  const items = [tip(5, 500, OTHER), tip(2, 10), v3(1, 0)];
  const { from, to } = monthRange(items[0].createdAt);
  const head = (whole: boolean) => words(React.createElement(diary().ActivityMonthHead, { at: items[0].createdAt, items: foldGiftTipRows(items, false), whole, given: true, owner: "owner", refreshKey: "a" }));
  assert.equal(head(true), "|December|$5.00| given to 1 cause|");
  const totals = activityTotals(items, from, to);
  assert.equal(totals.out.donated, 30000000n);
  answer = { totals, complete: true, giftTips: 20000000n }; assert.equal(head(false), "|December|$5.00| given to 1 cause|");
  for (const giftTips of [null, undefined]) { answer = { totals, complete: true, giftTips }; assert.equal(head(false), "|December|", "a tip that may be inside a gift: no figure"); }
  // The tip landed after midnight on the 1st: the gift's month has no tip of its own, and the row still holds it.
  const late = activityTotals([v3(1, 0)], from, to); assert.equal(late.out.tip, 0n);
  answer = { totals: late, complete: true, giftTips: 20000000n }; assert.equal(head(false), "|December|$5.00| given to 1 cause|");
  answer = { totals: late, complete: true, giftTips: null }; assert.equal(head(false), "|December|", "the tips were not read: no tip counted is not no tip");
  asked.length = 0; answer = null;
});

test("a day is named by its label, and a date takes its weekday", () => {
  const head = (label: string) => words(React.createElement(diary().ActivityDayHead, { at: at(20, 9), label }));
  assert.equal(head("Today"), "|Today|");
  assert.equal(head("Dec 20"), `|${new Date(at(20, 9)).toLocaleDateString("en", { weekday: "long" })}, Dec 20|`);
});
