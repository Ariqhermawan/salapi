import test from "node:test";
import assert from "node:assert/strict";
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
