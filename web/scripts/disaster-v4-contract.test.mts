import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISASTER_V4_TESTNET_CONTRACT, disasterV4ContractId } from "../lib/disaster-v4-contract.ts";

test("v4 uses the verified immutable Testnet deployment when no override is set", () => {
  assert.equal(DISASTER_V4_TESTNET_CONTRACT, "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK");
  assert.equal(disasterV4ContractId(), DISASTER_V4_TESTNET_CONTRACT);
  assert.equal(disasterV4ContractId(""), DISASTER_V4_TESTNET_CONTRACT);
  assert.equal(disasterV4ContractId("  \t"), DISASTER_V4_TESTNET_CONTRACT);
});

test("explicit malformed v4 contract overrides fail closed", () => {
  assert.equal(disasterV4ContractId("not-a-contract"), null);
  assert.equal(disasterV4ContractId(`${DISASTER_V4_TESTNET_CONTRACT}x`), null);
  assert.equal(disasterV4ContractId("DABC"), null);
});

test("both vault pins (PR-10): CB76 honours DISASTER_V4_CONTRACT as before; the USDC vault is a pinned constant only", () => {
  const stellar = readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8");
  const registry = readFileSync(new URL("../lib/server/vaultDeployments.ts", import.meta.url), "utf8");
  assert.match(stellar, /disasterV4Usdc: "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75"/);
  assert.match(registry, /\{ key: "legacy-v4", contractId: disasterV4Id\(\), asset: "XLM", tokenSac: CONTRACTS\.tokenXlmSac, causeKey: "v2" \}/);
  assert.match(registry, /\{ key: "usdc-v4", contractId: CONTRACTS\.disasterV4Usdc, asset: "USDC", tokenSac: CONTRACTS\.tokenUsdcSac, causeKey: "v3", splitCauseKey: "v4", tipRouter: CONTRACTS\.tipRouterUsdcV1 \}/);
  // The first tip router (13 to 25 Dec 2026) paid this vault 1% of every USDC tip; tips now pay Salapi alone.
  assert.match(stellar, /tipRouterUsdcV1: "CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW"/);
  assert.match(stellar, /tipRouterUsdc: "CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2"/);
  assert.doesNotMatch(registry, /process\.env/, "no environment value ever names the USDC vault");
});
