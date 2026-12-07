import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sumStroops, vaultExactAmount, vaultRowAmount, vaultShareLabel } from "../lib/vault-activity-amounts.ts";

test("Vault Activity rows read like money: two decimals, grouped thousands, exact figure kept for the tooltip", () => {
  assert.equal(vaultRowAmount("20000001", "out"), "−2.00 XLM");
  assert.equal(vaultRowAmount("2052307692", "in"), "+205.23 XLM");
  assert.equal(vaultRowAmount("89230769231", "in"), "+8,923.08 XLM");
  assert.equal(vaultRowAmount("30000", "in"), "+0.00 XLM", "half-up in BigInt, no float rounding");
  assert.equal(vaultRowAmount("50000", "in"), "+0.01 XLM");
  assert.equal(vaultRowAmount("170141183460469231731687303715884105727", "in"), "+17,014,118,346,046,923,173,168,730,371,588.41 XLM", "i128 max stays BigInt");
  for (const bad of [null, undefined, "", "-1", "1.5", "01", "1e7"]) assert.equal(vaultRowAmount(bad as string | null, "in"), null);
  assert.equal(vaultExactAmount("20000001"), "2.0000001 XLM");
  assert.equal(vaultExactAmount("x"), null);
  assert.equal(sumStroops(["10000000", "10000001", null, "bad"]), "20000001");
});

test("each partner's share is one figure unless the halves read differently at two decimals", () => {
  assert.equal(vaultShareLabel(15650156846n, 15650156847n, "and"), "1,565.02 XLM");
  assert.equal(vaultShareLabel(10000000n, 10050001n, "dan"), "1.00 XLM dan 1.01 XLM");
});

test("Activity rows and the payout card use the rounded figures; guardian reviews stay exact", () => {
  const controls = readFileSync(new URL("../components/DisasterControls.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  // Every row is formatted from the vault's own asset (XLM on CB76, exact dollars on the USDC vault, PR-10).
  assert.match(controls, /vaultRowAmount\(event\.amount, "out", asset\)/);
  assert.match(controls, /vaultRowAmount\(event\.amount, "in", asset\)/);
  assert.match(controls, /title=\{dollarsOnly \? undefined : vaultExactAmount\(event\.amount, asset\) \?\? undefined\}/);
  assert.doesNotMatch(controls, /`[−+]\$\{formatStroops\(event\.amount\)\} XLM`/, "no seven-decimal row amounts");
  assert.match(controls, /To \{wallet\}", \{ wallet: shortAddress\(partner\.wallet\) \?\? "" \}\)\} · \{usdc \? formatUsdcList\(partner\.amount\) : dollarsOnly \? dollarsOrUnavailable\(valued\.figure\(`\$\{event\.id\}:\$\{index\}`\), locale\) : `\$\{formatXlmDisplay\(partner\.amount\)\} XLM`\}/);
  // A market estimate appears only where a fresh quote formats one, marked with ≈.
  assert.match(controls, /\{estimate \? <small className=\{vault\.rowEstimate\}>≈ \{estimate\}<\/small> : null\}/);
  // Guardian proposals and the custody figures are reviews of specific amounts: still exact.
  // A viewer whose money is USDC reads them as today's "≈" estimate instead (owner decision, 7 Dec 2026).
  assert.match(controls, /const exact = \(units: string\) => usdc \? formatUsdcExact\(units\) : dollarsOnly \? now\(units\) : `\$\{formatStroops\(units\)\} XLM`;/);
  assert.match(controls, /\{exact\(proposal\.firstAmount\)\} →/);
  assert.match(controls, /<dd>\{exact\(state\.balance\)\}<\/dd>/);
  assert.match(screen, /vaultShareLabel\(equalShares\[0\], equalShares\[1\], copy\("and"\)\)/);
  // Source .vault-payout: label and line on the left, the amount over its date on the right, at the source's type sizes.
  assert.match(controls, /<span className=\{vault\.payoutAmount\}><b title=\{dollarsOnly \? undefined : vaultExactAmount\(event\.amount, asset\) \?\? undefined\}>\{amount\}<\/b><small>\{dayOf\(event\)\}<\/small><\/span>/);
  const css = readFileSync(new URL("../components/screens/VaultScreen.module.css", import.meta.url), "utf8");
  const revamp = readFileSync(new URL("../components/screens/VaultsRevamp.module.css", import.meta.url), "utf8");
  assert.match(css, /\.payoutHead strong \{[^}]*font-size: 16px; font-weight: 500; line-height: 24px/);
  assert.match(css, /\.payoutHead b \{[^}]*font-size: 16px; font-weight: 500; line-height: 24px/);
  assert.match(revamp, /\.vaultPayoutsTitle strong \{[^}]*font-size: 16px; font-weight: 500/);
  assert.match(revamp, /\.vaultPayouts > header > b \{[^}]*font-size: 18px; font-weight: 500/);
});
