import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as stroopsDisplay from "../lib/format-stroops-display.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import {
  USDC_ACTIVITY_ASSET, XLM_ACTIVITY_ASSET, activityAmountParts, activityAmountText, activityStroopsToXlm, activityUsdcEquivalent,
  causeDonationSplit, signedAmountFigure, spokenAmountFigure, type WalletActivityItem,
} from "../lib/wallet-activity.ts";
import { sumStroops, vaultExactAmount, vaultRowAmount, vaultShareLabel } from "../lib/vault-activity-amounts.ts";
import { transferShareAmount } from "../lib/transfer-share.ts";

// PR-07 (DESIGN §1.4, §2 PR-07, [C16], [C30]): every amount is written from its row's asset. With SALAPI_USDC_ROLLOUT
// unset, XLM rows read exactly as they did before this change; USDC is exact "$N.NN", with no "≈", no market quote and
// never an XLM figure in its place.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
// cause-amounts.ts imports through the "@/" alias, so it is loaded the way the catalog suites load it.
const amounts = {} as typeof import("../lib/ui/cause-amounts.ts");
runInNewContext(ts.transpileModule(read("../lib/ui/cause-amounts.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: amounts, require: (name: string) => name === "@/lib/format-stroops-display" ? stroopsDisplay : name === "@/lib/market-prices" ? marketPrices
    : name === "@/lib/usdc-money" ? usdcMoney : (() => { throw new Error(name); })() });
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const at = Math.floor(Date.now() / 1000);
const fresh = { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: {
  xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5000 }, updatedAt: at }, usdc: { prices: { usd: 1, php: 56, idr: 16000, vnd: 25000 }, updatedAt: at } } } as const;
const stale = { ...fresh, fetchedAt: at - 3_600, assets: { xlm: { ...fresh.assets.xlm, updatedAt: at - 3_600 }, usdc: { ...fresh.assets.usdc, updatedAt: at - 3_600 } } };
// A quote that must never be read: any property access throws. A USDC figure has no business with CoinGecko.
const untouchable = new Proxy({}, { get(_, key) { throw new Error(`USDC read the market quote (${String(key)})`); } }) as never;

const AMOUNTS = ["1", "9", "10", "99999", "100000", "149999", "150000", "105000000", "123456789", "4461538462", "10000000000", "922337203685477580",
  "170141183460469231731687303715884105727"];

test("an XLM movement reads exactly as before: the exact figure and its unit, on lists and receipts alike", () => {
  for (const amount of AMOUNTS) {
    const before = `${activityStroopsToXlm(amount)} XLM`;
    assert.equal(activityAmountText({ amountStroops: amount, asset: XLM_ACTIVITY_ASSET }, "list"), before, amount);
    assert.equal(activityAmountText({ amountStroops: amount, asset: XLM_ACTIVITY_ASSET }, "exact"), before, amount);
    assert.deepEqual(activityAmountParts({ amountStroops: amount, asset: XLM_ACTIVITY_ASSET }), { figure: activityStroopsToXlm(amount), unit: "XLM" });
  }
  // The transfer poster keeps "≈ $X" with a fresh quote and the exact XLM without one.
  assert.equal(transferShareAmount({ amountStroops: "105000000", asset: XLM_ACTIVITY_ASSET }, "$2.10"), "≈ $2.10");
  assert.equal(transferShareAmount({ amountStroops: "105000000", asset: XLM_ACTIVITY_ASSET }, null), "10.5 XLM");
});

test("a USDC movement is exact dollars: to the cent on lists, every unit on receipts, never a unit, an estimate or XLM", () => {
  const usdc = (amountStroops: string, mode: "list" | "exact") => activityAmountText({ amountStroops, asset: USDC_ACTIVITY_ASSET }, mode);
  // Lists: two decimals, toward zero (never more than moved), grouped; "< $0.01" for a real movement below a cent.
  assert.equal(usdc("1000000000", "list"), "$100.00");
  assert.equal(usdc("102500000", "list"), "$10.25");
  assert.equal(usdc("4461538462", "list"), "$446.15");
  assert.equal(usdc("4461550000", "list"), "$446.15", "half a cent is not rounded up");
  assert.equal(usdc("4461599900", "list"), "$446.15");
  assert.equal(usdc("4461599999", "list"), "$446.16", "a contract's rounding dust reads as its cent");
  // Receiving 0.015 USDC shows $0.01, never $0.02.
  assert.equal(usdc("150000", "list"), "$0.01");
  assert.equal(usdc("12345678900000", "list"), "$1,234,567.89");
  assert.equal(usdc("1", "list"), "< $0.01");
  assert.equal(usdc("99900", "list"), "< $0.01");
  assert.equal(usdc("100000", "list"), "$0.01");
  // Receipts: every significant unit, at least two decimals.
  assert.equal(usdc("1", "exact"), "$0.0000001");
  assert.equal(usdc("123456789", "exact"), "$12.3456789");
  assert.equal(usdc("1000000000", "exact"), "$100.00");
  for (const amount of AMOUNTS) for (const mode of ["list", "exact"] as const) {
    const parts = activityAmountParts({ amountStroops: amount, asset: USDC_ACTIVITY_ASSET }, mode);
    assert.equal(parts.unit, null, amount);
    assert.match(parts.figure, /^(?:< )?\$\d{1,3}(?:,\d{3})*\.\d{2,7}$/, `${amount} ${mode}`);
    assert.doesNotMatch(parts.figure, /XLM|USDC|≈/);
  }
  // An unreadable amount reads as nothing moved, as XLM does ("0"); it never falls back to an XLM figure.
  for (const bad of ["", "-1", "1.5", "abc", "1".repeat(41)]) assert.equal(usdc(bad, "list"), "$0.00", bad);
  // The poster is the list figure, never "10 USDC", and never reads a quote.
  assert.equal(transferShareAmount({ amountStroops: "100000000", asset: USDC_ACTIVITY_ASSET }, "$9.99"), "$10.00");
  assert.equal(transferShareAmount({ amountStroops: "123456789", asset: USDC_ACTIVITY_ASSET }, null), "$12.34", "never more than moved");
  assert.equal(transferShareAmount({ amountStroops: "150000", asset: USDC_ACTIVITY_ASSET }, null), "$0.01");
  // No current equivalent is ever made for a USDC movement.
  assert.equal(activityUsdcEquivalent("100000000", USDC_ACTIVITY_ASSET, fresh as never), null);
});

test("a USDC Cause donation splits with the contract's own math; other movements have no split", () => {
  const donation = (asset: WalletActivityItem["asset"], amountStroops = "123456789"): WalletActivityItem => ({ id: "1:sac-0", hash: "a".repeat(64),
    createdAt: "2026-12-04T00:00:00Z", direction: "sent", amountStroops, asset, fee: { status: "unavailable" }, counterparty: null, kind: "soroban-transfer",
    context: { type: "campaign-donation", contractId: `C${"A".repeat(55)}`, referenceId: "4", title: null, causeVersion: 2, organizerFeeBps: 250 } });
  const split = causeDonationSplit(donation(USDC_ACTIVITY_ASSET));
  assert.ok(split);
  // rounded_fee: (gross × bps + 5,000) / 10,000 per share; the cause gets the rest.
  assert.deepEqual(plain({ ...split, gross: String(split.gross), cause: String(split.cause), organizer: String(split.organizer),
    vault: String(split.vault), platform: String(split.platform) }), { gross: "123456789", vault: "1234568", platform: "1234568", organizer: "3086420",
    cause: "117901233", organizerFeeBps: 250 });
  assert.equal(split.cause + split.vault + split.platform + split.organizer, split.gross);
  assert.deepEqual(causeDonationSplit(donation(XLM_ACTIVITY_ASSET)), split, "the XLM split is unchanged and identical in units");
  assert.equal(causeDonationSplit({ ...donation(USDC_ACTIVITY_ASSET), direction: "received" }), null);
});

test("a cause with no asset (every cause today) or with XLM reads exactly as before", () => {
  const causes = [
    { netTotal: "500000000", goal: "1000000000", goalUsdCents: 2_200_000 },
    { netTotal: "500000000", goal: "1234567890000", goalUsdCents: null },
    { netTotal: "431035000000", goal: "1000000000", goalUsdCents: 154_000 },
    { netTotal: "0", goal: "1000000000", goalUsdCents: 90_000 },
    { netTotal: "500000000", goal: "0", goalUsdCents: null },
  ];
  for (const cause of causes) for (const prices of [fresh, stale, null] as const) {
    const same = (fn: "causeAmountDisplay" | "causeCardAmounts") =>
      assert.deepEqual(plain(amounts[fn]({ ...cause, asset: "XLM" }, prices as never)), plain(amounts[fn](cause, prices as never)), `${fn} ${JSON.stringify(cause)}`);
    same("causeAmountDisplay"); same("causeCardAmounts");
  }
  // The pinned XLM figures (saved-causes.test.mts), unchanged.
  assert.equal(amounts.causeAmountDisplay(causes[0], fresh as never).raisedDisplay, "≈ $10.00 USDC");
  assert.equal(amounts.causeCardAmounts(causes[2], fresh as never).raisedDisplay, "8,620.70 USDC");
  assert.equal(amounts.causeCardAmounts(causes[2], fresh as never).raisedEstimate, true);
  assert.equal(amounts.causeCardAmounts(causes[0], null).raisedDisplay, "50.00 XLM");
  for (const [stroops, prices] of [["250000000", fresh], ["262500000", fresh], ["250000000", null], ["1", fresh]] as const)
    assert.deepEqual(plain(amounts.causeTickerAmount(stroops, prices as never, "XLM")), plain(amounts.causeTickerAmount(stroops, prices as never)));
  assert.deepEqual(plain(amounts.causeTickerAmount("250000000", fresh as never)), { text: "$5", estimate: true });
  assert.deepEqual(plain(amounts.causeTickerAmount("250000000", null)), { text: "25.00 XLM", estimate: false });
});

test("held and raised USDC totals round toward zero: $99.995 raised is $99.99 and never a full $100.00 bar", () => {
  const cause = { netTotal: "999950000", goal: "1000000000", goalUsdCents: 10_000, asset: "USDC" as const };
  const detail = plain(amounts.causeAmountDisplay(cause, null));
  assert.deepEqual(detail, { raisedCents: 9_999, targetCents: 10_000, raisedDisplay: "$99.99", targetDisplay: "$100.00" });
  assert.ok(detail.raisedCents < detail.targetCents, "the bar is not full");
  const card = plain(amounts.causeCardAmounts(cause, null));
  assert.equal(card.raisedDisplay, "99.99 USDC"); assert.equal(card.raisedCents, 9_999); assert.equal(card.targetDisplay, "100.00");
  // Exactly the goal is the goal.
  assert.equal(amounts.causeAmountDisplay({ ...cause, netTotal: "1000000000" }, null).raisedCents, 10_000);
});

test("a sub-cent list figure takes no sign, and is spoken as \"less than $0.01\"", () => {
  assert.equal(signedAmountFigure("+", "< $0.01"), "< $0.01");
  assert.equal(signedAmountFigure("−", "< $0.01"), "< $0.01");
  assert.equal(signedAmountFigure("+", "$0.01"), "+$0.01");
  assert.equal(signedAmountFigure("−", "12.5"), "−12.5", "XLM figures keep their sign");
  const lessThan = (amount: string) => `less than ${amount}`;
  assert.equal(spokenAmountFigure("< $0.01", lessThan), "less than $0.01");
  assert.equal(spokenAmountFigure("+$12.50", lessThan), "+$12.50");
  // Every XLM figure on a row keeps its sign exactly as before.
  for (const amount of AMOUNTS) {
    const figure = activityAmountParts({ amountStroops: amount, asset: XLM_ACTIVITY_ASSET }).figure;
    assert.equal(signedAmountFigure("+", figure), `+${figure}`, amount);
  }
});

test("a USDC cause is exact dollars: no ≈, raisedEstimate false, never an XLM fallback, and the quote is never read", () => {
  const cause = { netTotal: "8620700000", goal: "15400000000", goalUsdCents: 154_000, asset: "USDC" as const };
  for (const prices of [fresh, stale, null, untouchable]) {
    const detail = plain(amounts.causeAmountDisplay(cause, prices as never));
    assert.deepEqual(detail, { raisedCents: 86_207, targetCents: 154_000, raisedDisplay: "$862.07", targetDisplay: "$1,540.00" });
    const card = plain(amounts.causeCardAmounts(cause, prices as never));
    // The prototype's own cards are USDC causes: "862.07 USDC" raised of "1,540.00", now exact.
    assert.deepEqual(card, { raisedCents: 86_207, targetCents: 154_000, raisedDisplay: "862.07 USDC", targetDisplay: "1,540.00", raisedEstimate: false });
    assert.deepEqual(plain(amounts.causeTickerAmount("52500000", prices as never, "USDC")), { text: "$5.25", estimate: false });
    assert.deepEqual(plain(amounts.causeTickerAmount("52599900", prices as never, "USDC")), { text: "$5.25", estimate: false }, "toward zero");
    assert.deepEqual(plain(amounts.causeTickerAmount("50000000", prices as never, "USDC")), { text: "$5.00", estimate: false }, "two decimals on a list");
    for (const figure of [detail.raisedDisplay, detail.targetDisplay, card.raisedDisplay, card.targetDisplay]) assert.doesNotMatch(String(figure), /≈|XLM/);
  }
  // Nothing raised, less than a cent, and the goal from the on-chain units (not a stored estimate).
  assert.equal(amounts.causeCardAmounts({ ...cause, netTotal: "0" }, null).raisedDisplay, "0 USDC");
  assert.equal(amounts.causeCardAmounts({ ...cause, netTotal: "1" }, null).raisedDisplay, "< 0.01 USDC");
  assert.equal(amounts.causeAmountDisplay({ ...cause, goalUsdCents: 1 }, null).targetDisplay, "$1,540.00");
  // No goal is no goal, never an XLM figure.
  const noGoal = amounts.causeCardAmounts({ ...cause, goal: "0", goalUsdCents: null }, null);
  assert.equal(noGoal.targetDisplay, undefined); assert.equal(noGoal.targetCents, 0); assert.equal(noGoal.raisedDisplay, "862.07 USDC");
  assert.equal(amounts.causeTickerAmount("1", null, "USDC").text, "< $0.01");
});

test("Disaster Vault rows: XLM by default exactly as before, USDC in exact dollars", () => {
  for (const [amount, direction] of [["20000001", "out"], ["2052307692", "in"], ["89230769231", "in"], ["30000", "in"]] as const) {
    assert.equal(vaultRowAmount(amount, direction, "XLM"), vaultRowAmount(amount, direction));
    assert.equal(vaultExactAmount(amount, "XLM"), vaultExactAmount(amount));
  }
  assert.equal(vaultRowAmount("2052307692", "in"), "+205.23 XLM");
  assert.equal(vaultShareLabel(15650156846n, 15650156847n, "and"), "1,565.02 XLM");
  assert.equal(vaultShareLabel(15650156846n, 15650156847n, "and", "XLM"), "1,565.02 XLM");
  // USDC: the row to the cent, the tooltip exact, the share in dollars; no unit, no estimate.
  assert.equal(vaultRowAmount("2052307692", "in", "USDC"), "+$205.23");
  assert.equal(vaultRowAmount("20000001", "out", "USDC"), "−$2.00");
  // Below a cent: no sign in front of "< $0.01".
  assert.equal(vaultRowAmount("1", "in", "USDC"), "< $0.01");
  assert.equal(vaultRowAmount("99900", "out", "USDC"), "< $0.01");
  // Toward zero, never more than moved or held: a row and a partner share.
  assert.equal(vaultRowAmount("150000", "in", "USDC"), "+$0.01");
  assert.equal(vaultShareLabel(999950000n, 999950000n, "and", "USDC"), "$99.99");
  assert.equal(vaultExactAmount("20000001", "USDC"), "$2.0000001");
  // Shares round toward zero: 1,565.0156846 USDC each is $1,565.01, never more than the partner receives.
  assert.equal(vaultShareLabel(15650156846n, 15650156847n, "and", "USDC"), "$1,565.01");
  assert.equal(vaultShareLabel(10000000n, 10050001n, "dan", "USDC"), "$1.00", "1.0050001 is $1.00, the same figure");
  assert.equal(vaultShareLabel(10000000n, 10100000n, "dan", "USDC"), "$1.00 dan $1.01");
  for (const bad of [null, undefined, "", "-1", "1.5", "01"]) assert.equal(vaultRowAmount(bad as string | null, "in", "USDC"), null);
  assert.equal(sumStroops(["10000000", "10000001", null, "bad"]), "20000001");
});

test("the USDC display path reads no market quote and adds no CoinGecko dependency (DESIGN addendum)", () => {
  // The shared activity formatter and the vault rows import only the exact USDC money module for USDC.
  for (const path of ["../lib/vault-activity-amounts.ts", "../lib/transfer-share.ts"])
    assert.doesNotMatch(read(path), /market-prices|MarketPrice|estimateUsdc|CoinGecko/i, path);
  const activity = read("../lib/wallet-activity.ts");
  const parts = activity.slice(activity.indexOf("export function activityAmountParts"), activity.indexOf("/** `activityAmountParts` as one string"));
  assert.doesNotMatch(parts, /prices|quote|estimate|CoinGecko/i);
  const causes = read("../lib/ui/cause-amounts.ts");
  const usdcBranch = causes.slice(causes.indexOf("function usdcCauseDisplay"), causes.indexOf("export function causeAmountDisplay"));
  assert.doesNotMatch(usdcBranch, /prices|estimateUsdc/);
});

test("Activity, its receipts and the Inbox write amounts from the row's asset, with no hard-coded unit after a USDC amount", () => {
  for (const path of ["../components/screens/ActivityScreen.tsx", "../components/screens/ActivityReceiptSheet.tsx",
    "../components/screens/TransferActivityDetail.tsx", "../components/screens/NotificationsScreen.tsx"]) {
    const code = read(path);
    assert.match(code, /activityAmount(?:Parts|Text)\(/, path);
    // No movement amount followed by a literal " XLM" or the asset code: the unit comes from the shared path.
    assert.doesNotMatch(code, /activityStroopsToXlm\([^)]*amountStroops[^)]*\)\}? ?(?:XLM|\{(?:receipt|item)\.asset\.code\})/, path);
    assert.doesNotMatch(code, /`\$\{activityStroopsToXlm\([^`]*\} XLM`/, path);
  }
  // The transfer poster callers use the one asset-aware amount ([C16]).
  for (const path of ["../components/screens/TransferActivityDetail.tsx", "../components/screens/WalletSuccessScreen.tsx"])
    assert.match(read(path), /amount=\{transferShareAmount\((?:receipt|valued), marketAmount, noValue\)\}/, path);
});

test("once the phase is `default`, an earlier XLM cause's card and Home peek show no XLM; `off` reads exactly as before", () => {
  const causes = [
    { netTotal: "500000000", goal: "1000000000", goalUsdCents: 2_200_000 },
    { netTotal: "500000000", goal: "1234567890000", goalUsdCents: null },
    { netTotal: "431035000000", goal: "1000000000", goalUsdCents: 154_000 },
    { netTotal: "0", goal: "1000000000", goalUsdCents: 90_000 },
    { netTotal: "500000000", goal: "0", goalUsdCents: null },
  ];
  for (const cause of causes) for (const prices of [fresh, stale, null] as const) {
    // `off` and a preview: the flag is false, so the card is the same object as before.
    assert.deepEqual(plain(amounts.causeCardAmounts(cause, prices as never, false)), plain(amounts.causeCardAmounts(cause, prices as never)));
    const card = plain(amounts.causeCardAmounts(cause, prices as never, true));
    for (const figure of [card.raisedDisplay, card.targetDisplay]) assert.doesNotMatch(String(figure ?? ""), /XLM/, JSON.stringify(cause));
  }
  // With a quote: the USDC estimate (raised), the recorded USD goal or the goal's estimate.
  assert.deepEqual(plain(amounts.causeCardAmounts(causes[2], fresh as never, true)),
    { raisedCents: 862_070, targetCents: 154_000, raisedDisplay: "8,620.70 USDC", targetDisplay: "1,540.00", raisedEstimate: true, raisedUnavailable: false });
  assert.equal(amounts.causeCardAmounts(causes[1], fresh as never, true).targetDisplay, "24,691.36");
  // Without one: the raised figure is unknown ("Value unavailable" on the card), the recorded USD goal stays.
  assert.deepEqual(plain(amounts.causeCardAmounts(causes[0], null, true)),
    { raisedCents: 0, targetCents: 2_200_000, raisedDisplay: "", targetDisplay: "22,000.00", raisedEstimate: false, raisedUnavailable: true });
  assert.equal(amounts.causeCardAmounts(causes[1], null, true).targetDisplay, undefined);
  assert.equal(amounts.causeCardAmounts(causes[3], null, true).raisedDisplay, "0 USDC", "nothing raised is still known");
  // A USDC cause is unchanged by the flag.
  const usdc = { netTotal: "8620700000", goal: "15400000000", goalUsdCents: 154_000, asset: "USDC" as const };
  assert.deepEqual(plain(amounts.causeCardAmounts(usdc, null, true)), plain(amounts.causeCardAmounts(usdc, null)));

  // The Home peek: v3 is exact dollars in every phase; XLM as before in `off`, dollars (or null) in `default`.
  assert.deepEqual(plain(amounts.causePeekAmounts({ id: "v3-4", netTotal: "20000000", goal: "1000000000" }, null)),
    { unit: "USD", raised: "$2.00", goal: "$100.00" });
  assert.deepEqual(plain(amounts.causePeekAmounts({ id: "v2-29", netTotal: "500000000", goal: "1000000000" }, fresh as never)),
    { unit: "XLM", raised: "50.00", goal: "100.00" });
  assert.deepEqual(plain(amounts.causePeekAmounts({ id: "v2-29", netTotal: "500000000", goal: "1000000000" }, fresh as never, true)),
    { unit: "USD", raised: "≈ $10.00", goal: "≈ $20.00" });
  assert.deepEqual(plain(amounts.causePeekAmounts({ id: "v2-29", netTotal: "0", goal: "1000000000" }, null, true)),
    { unit: "USD", raised: "$0.00", goal: null });
});

test("[C8] public lists take the dollars-only choice from the phase alone, and a v3 to v5 card or gift is USDC", () => {
  const catalog = read("../components/screens/CauseV1CausesScreen.tsx");
  assert.match(catalog, /const dollarsOnly = useCatalogDollarsOnly\(\);/);
  assert.match(catalog, /causeCardAmounts\(isUsdcCauseRouteKey\(source\) \? \{ \.\.\.cause, asset: "USDC" \} : cause, prices, dollarsOnly\)/);
  const cards = read("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(cards, /if \(cause\.raisedUnavailable\) return <>\{VALUE_UNAVAILABLE\[locale\]\}<\/>;/);
  assert.match(cards, /if \(cause\.raisedUnavailable\) return target \? causesCopy\(locale, "Goal \{goal\}"\)/);
  const peek = read("../components/CausePeek.tsx");
  assert.match(peek, /causePeekAmounts\(cause, checked\.status === "unavailable" \? null : checked, useCatalogDollarsOnly\(\)\)/);
  const ticker = read("../components/HomeDonationTicker.tsx");
  // The strip's rows come from lib/home-campaigns.ts, which Home's page-load hold (lib/home-public-copy.ts) shares.
  assert.match(ticker, /homeTickerDonations\(causes, donations, dollarsOnly\)/);
  assert.match(read("../lib/home-campaigns.ts"), /filter\(cause => !dollarsOnly \|\| \/\^v\[345\]-\/\.test\(cause\.id\)\)/);
  for (const path of ["../components/screens/CauseV1CausesScreen.tsx", "../components/screens/PrototypeCausesScreen.tsx", "../components/CausePeek.tsx",
    "../components/HomeDonationTicker.tsx", "../components/CampaignDiscoveryNav.tsx"])
    assert.doesNotMatch(read(path), /useXlmDollarsOnly|usdcForUser/, `${path} never depends on the viewer`);
});

// Board C-Causes (web version, 16 Dec 2026): a card's USDC figure reads in dollars; anything else, XLM above all, is untouched.
test("the web version's dollar figure relabels only a USDC card figure, never XLM", () => {
  const cases: [string, string | null][] = [["312.62 USDC", "$312.62"], ["1,284.20 USDC", "$1,284.20"], ["0 USDC", "$0.00"],
    ["< 0.01 USDC", "< $0.01"], ["≈ 318.50 USDC", "≈ $318.50"], ["2,143.79 XLM", null], ["0 XLM", null], ["", null], ["USDC", null]];
  for (const [text, dollars] of cases) assert.equal(amounts.usdcAsDollars(text), dollars, text);
});
