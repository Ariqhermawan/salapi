import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatStroops } from "../lib/format-stroops.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";

// money-path-integrity runs this suite on a bare checkout with no node_modules,
// so nothing here may import a package. The VM run that proves the module loads
// with a throwing require lives in scripts/navigation-performance.test.mts,
// beside the same guarantee for the exact formatter.
const source = readFileSync(new URL("../lib/format-stroops-display.ts", import.meta.url), "utf8");

test("the rounded formatter stays a pure display module with no runtime dependency", () => {
  assert.doesNotMatch(source, /^\s*import\b/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.equal(formatXlmDisplay("113052379262"), "11,305.24");
});

test("rounding is half-up on exact stroops, at the half and on either side of it", () => {
  // 0.005 XLM is exactly half of the last displayed digit at two decimals.
  assert.equal(formatXlmDisplay(49_999n, 2), "0.00");
  assert.equal(formatXlmDisplay(50_000n, 2), "0.01");
  assert.equal(formatXlmDisplay(50_001n, 2), "0.01");
  // 0.5 XLM is exactly half of the last displayed digit at zero decimals.
  assert.equal(formatXlmDisplay(4_999_999n, 0), "0");
  assert.equal(formatXlmDisplay(5_000_000n, 0), "1");
  assert.equal(formatXlmDisplay(5_000_001n, 0), "1");
  // A carry out of the fraction must reach the whole part.
  assert.equal(formatXlmDisplay(99_999_999n, 2), "10.00");
  assert.equal(formatXlmDisplay(99_999_999n, 0), "10");
  // Rounding never reports a non-zero balance as having arrived in full.
  assert.equal(formatXlmDisplay(1n, 2), "0.00");
  assert.equal(formatXlmDisplay(1n, 7), "0.0000001");
});

test("zero keeps its fixed decimals, as the v4.2 source prints a XLM figure", () => {
  assert.equal(formatXlmDisplay(0n, 2), "0.00");
  assert.equal(formatXlmDisplay("0", 2), "0.00");
  assert.equal(formatXlmDisplay(0n, 0), "0");
  assert.equal(formatXlmDisplay(0n, 7), "0.0000000");
});

test("thousands are grouped, in every supported display locale", () => {
  assert.equal(formatXlmDisplay("113052379262", 2), "11,305.24");
  assert.equal(formatXlmDisplay("113052379262", 0), "11,305");
  assert.equal(formatXlmDisplay("1776818947117000", 2), "177,681,894.71");
  for (const [locale, grouped] of [["en-US", "11,305.24"], ["fil-PH", "11,305.24"],
    ["id-ID", "11.305,24"], ["vi-VN", "11.305,24"]] as const)
    assert.equal(formatXlmDisplay("113052379262", 2, locale), grouped, locale);
});

test("very large amounts stay exact in the whole part and never overflow", () => {
  // The Cause contract's nonnegative i128 ceiling, in stroops.
  const i128Max = 170_141_183_460_469_231_731_687_303_715_884_105_727n;
  assert.equal(formatXlmDisplay(i128Max, 2), "17,014,118,346,046,923,173,168,730,371,588.41");
  assert.equal(formatXlmDisplay(i128Max, 0), "17,014,118,346,046,923,173,168,730,371,588");
  // Seven digits is the full stroop precision, so it must agree with the exact
  // formatter once the padded trailing zeros are taken off.
  const exact = formatXlmDisplay(i128Max, 7).replaceAll(",", "");
  assert.equal(exact, formatStroops(i128Max));
  assert.equal(formatXlmDisplay(10_000_001n, 7), "1.0000001");
  assert.equal(formatXlmDisplay(10_000_000n, 7).replace(/\.?0+$/, ""), formatStroops(10_000_000n));
});

test("the figures seen on the live browse screens round to the source's two decimals", () => {
  assert.equal(formatXlmDisplay("113052379262", 2), "11,305.24");  // circles donate summary
  assert.equal(formatXlmDisplay("892307692", 2), "89.23");         // arisan share per round
  assert.equal(formatXlmDisplay("1881072825", 2), "188.11");       // organizer total raised
  assert.equal(formatXlmDisplay("16006000", 2), "1.60");           // vault pool balance
  assert.equal(formatXlmDisplay("8003000", 2), "0.80");            // vault equal share
});

test("a negative amount keeps its sign without inventing one for a rounded zero", () => {
  assert.equal(formatXlmDisplay(-892_307_692n, 2), "-89.23");
  assert.equal(formatXlmDisplay(-1n, 2), "0.00");
});

test("an unsupported digit count is a programming error, not a silent reformat", () => {
  for (const digits of [-1, 8, 1.5, NaN])
    assert.throws(() => formatXlmDisplay(10_000_000n, digits), /digits must be an integer from 0 to 7/);
  assert.throws(() => formatXlmDisplay("not-an-amount", 2), SyntaxError);
});

// The split between an exact figure and a rounded one is a product decision, not
// a style choice, so it is pinned here. Receipts, ledger rows and transaction
// reviews keep every stroop; catalog, profile and summary surfaces round.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("browse surfaces read a cause in USDC through the catalog's one shared path", () => {
  for (const path of ["../components/screens/CauseV1CausesScreen.tsx", "../components/screens/OrganizerProfileScreen.tsx"]) {
    const code = read(path);
    assert.match(code, /causeAmountDisplay|causeCardAmounts/, path);
    assert.doesNotMatch(code, /activityStroopsToXlm/,
      `${path}: a cause's raised and goal are USDC here, never an exact XLM figure`);
  }
  // The shared path is the only place either screen writes those two figures.
  assert.match(read("../lib/ui/cause-amounts.ts"), /formatXlmDisplay\(cause\.goal\)/);
});

test("rounded browse figures and exact confirmation figures stay in their own screens", () => {
  for (const [path, rounded] of [
    ["../components/CircleTestnetSummary.tsx", /formatXlmDisplay\(stroops, 2, NUMBER_LOCALES\[locale\]\)/],
    ["../components/screens/ArisanCreateScreen.tsx", /formatXlmDisplay\(shareStroops, 2\)/],
    ["../components/screens/TransparencyScreen.tsx", /formatXlmDisplay\(pool\.status\.cap\)/],
    ["../components/DisasterControls.tsx", /formatXlmDisplay\(state\.balance\)/],
  ] as const) assert.match(read(path), rounded, path);
  // Deliberately exact: the available-balance limit a deposit is checked against,
  // the guardian proposal review, and every receipt and ledger. Disaster Vault Activity rows are list rows: two
  // decimals there, with the exact figure on Stellar Expert (lib/vault-activity-amounts.ts).
  assert.match(read("../components/screens/ArisanCreateScreen.tsx"), /\(\$\{formatStroops\(BigInt\(availableStroops\)\)\} XLM\)/);
  // The payout card is a summary: two decimals, and "a and b" only when the halves read differently.
  // The odd stroop to the second wallet stays exact in the guardian review (DisasterPartnersV4).
  assert.match(read("../components/screens/TransparencyScreen.tsx"), /vaultShareLabel\(equalShares\[0\], equalShares\[1\], copy\("and"\)\)/);
  assert.match(read("../components/DisasterPartnersV4.tsx"), /formatStroops\(review\.firstAmount\)/);
  // Activity, its receipts and the Inbox write a movement's amount from its own asset through the one shared path
  // (activityAmountParts / activityAmountText), which keeps XLM's exact figure (activityStroopsToXlm) and never writes
  // a hard-coded " XLM" after a USDC amount.
  for (const path of ["../components/screens/ActivityReceiptSheet.tsx", "../components/screens/TransferActivityDetail.tsx",
    "../components/screens/ActivityScreen.tsx", "../components/screens/NotificationsScreen.tsx"]) {
    assert.match(read(path), /activityAmount(?:Parts|Text)\(receipt|activityAmount(?:Parts|Text)\(item/, path);
    assert.doesNotMatch(read(path), /activityStroopsToXlm\(receipt\.amountStroops\)\}?\s*\$?\{?\s*(?:XLM|receipt\.asset\.code)/, path);
  }
  const shared = read("../lib/wallet-activity.ts");
  assert.match(shared, /return \{ figure: activityStroopsToXlm\(item\.amountStroops\), unit: item\.asset\.code \};/);
});
