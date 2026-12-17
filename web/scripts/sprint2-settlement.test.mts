import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { Address, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";
import ts from "typescript";
import * as campaign from "../lib/campaign.ts";
import * as settlement from "../lib/sprint2-settlement.ts";
import * as walletActivity from "../lib/wallet-activity.ts";
const { USDC_TESTNET_SAC } = walletActivity;

const wallet = (byte: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte));
const contractId = StrKey.encodeContract(Buffer.alloc(32, 20));
const [organizer, beneficiary, treasury, approver1, approver2, approver3, donor] =
  [1, 2, 3, 4, 5, 6, 7].map(wallet);
const deployment = { contractId, token: USDC_TESTNET_SAC, treasury, platformBps: 200, capBps: 1200 };

function evaluate(path: string, imports: Record<string, unknown>, env: Record<string, string> = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, Buffer, Uint8Array, TextEncoder, process: { env },
    require(name: string) { assert.ok(name in imports, `Unexpected dependency ${name}`); return imports[name]; } });
  return exports;
}

function settlementServer(options: { clock?: bigint; approvals?: string[]; platformBps?: number; env?: string } = {}) {
  const { clock = 1200n, approvals = [approver1, approver2], platformBps = 200, env = "preview" } = options;
  const sc = {
    addr: (value: string) => new Address(value).toScVal(),
    i128: (value: bigint) => nativeToScVal(value, { type: "i128" }),
    u64: (value: bigint) => nativeToScVal(value, { type: "u64" }),
    bytes: (value: Uint8Array) => xdr.ScVal.scvBytes(value),
  };
  const contract = { id: 1n, title: "Fixture", state: ["PendingProof"], total: 100000064n, escrow: 100000064n,
    config: { creator: organizer, beneficiary, token: USDC_TESTNET_SAC, creator_cut_bps: 300,
      funding_deadline: 1100n, review_deadline: 1200n, approvers: [approver1, approver2, approver3] },
    approvals, proof_hash: Buffer.alloc(32, 10) };
  return evaluate("../lib/server/sprint2Campaign.ts", {
    "server-only": {}, "@stellar/stellar-sdk": { StrKey }, "@/lib/campaign": campaign,
    "@/lib/local-preview": { isLocalPreview: false }, "@/lib/sprint2-settlement": settlement,
    "@/lib/usdc": evaluate("../lib/usdc.ts", { "./wallet-activity": walletActivity }),
    "@/lib/server/stellar": { sc, async readContract(id: string, method: string) {
      assert.equal(id, contractId);
      const values = { version: 1, clock, campaign: contract, contribution: { amount: 100000064n, refunded: false },
        settings: { token: USDC_TESTNET_SAC, treasury, platform_fee_bps: platformBps, combined_cap_bps: 1200 } };
      return values[method as keyof typeof values];
    } },
  }, { VERCEL_ENV: env, SPRINT2_SETTLEMENT_CONTRACT: contractId, SPRINT2_SETTLEMENT_TREASURY: treasury,
    SPRINT2_SETTLEMENT_PLATFORM_BPS: "200", SPRINT2_SETTLEMENT_CAP_BPS: "1200" }) as typeof import("../lib/server/sprint2Campaign.ts");
}

test("both USDC fee floors leave the exact remainder, with dust and zero organizer share", () => {
  assert.deepEqual(settlement.settlementSplit(100n, 300, 200, 1200), { organizer: 3n, platform: 2n, beneficiary: 95n });
  assert.deepEqual(settlement.settlementSplit(1n, 0, 200, 1200), { organizer: 0n, platform: 0n, beneficiary: 1n });
  assert.throws(() => settlement.settlementSplit(100n, 1000, 201, 1200));
  const rust = readFileSync(new URL("../../contracts/sprint2-campaign/src/lib.rs", import.meta.url), "utf8");
  assert.ok(rust.includes(USDC_TESTNET_SAC), "the web pin and compiled token agree");
});

test("the preview validates its configured treasury and fee settings before any campaign actions", async () => {
  assert.equal(settlementServer({ env: "production" }).settlementConfig(), null);
  await assert.rejects(settlementServer({ env: "production" }).settlementDeployment(), /unavailable/);
  await assert.rejects(settlementServer({ platformBps: 300 }).settlementDeployment(), /does not match/);
  assert.equal((await settlementServer().settlementDeployment()).token, USDC_TESTNET_SAC);
});

test("a timely quorum can release after the deadline and discloses all recipients in USDC", async () => {
  const api = settlementServer({ clock: 1201n });
  const release = await api.settlementOperation({ kind: "release", campaignId: "1" }, organizer, deployment);
  assert.equal(release.method, "release");
  assert.ok(release.lines.includes(`Beneficiary 9.5000062 USDC · ${beneficiary}`));
  assert.ok(release.lines.includes(`Organizer 0.3000001 USDC · ${organizer}`));
  assert.ok(release.lines.includes(`Salapi treasury 0.2000001 USDC · ${treasury}`));
  // D4: the receipt must show exactly these three credits, summing to the released escrow, and nothing from the caller.
  assert.deepEqual(JSON.parse(JSON.stringify(release.expect)), { debits: [], credits: [
    { token: USDC_TESTNET_SAC, to: beneficiary, amountUnits: "95000062" },
    { token: USDC_TESTNET_SAC, to: organizer, amountUnits: "3000001" },
    { token: USDC_TESTNET_SAC, to: treasury, amountUnits: "2000001" },
  ] });
  assert.equal(release.expect.credits.reduce((sum: bigint, c: { amountUnits: string }) => sum + BigInt(c.amountUnits), 0n), 100000064n);
  await assert.rejects(api.settlementOperation({ kind: "refund", campaignId: "1" }, donor, deployment), /eligible/);
});

test("one approval blocks release and full refund opens at the ledger deadline", async () => {
  const request = { kind: "refund", campaignId: "1" };
  const early = settlementServer({ clock: 1199n, approvals: [approver1] });
  await assert.rejects(early.settlementOperation(request, donor, deployment), /eligible/);
  const deadline = settlementServer({ clock: 1200n, approvals: [approver1] });
  await assert.rejects(deadline.settlementOperation({ kind: "release", campaignId: "1" }, organizer, deployment), /two approvals/);
  const refund = await deadline.settlementOperation(request, donor, deployment);
  assert.equal(refund.method, "refund");
  assert.ok(refund.lines.includes(`Refund the full 10.0000064 USDC to ${donor}.`));
  // D4: a refund credits the donor the whole recorded contribution and takes nothing from the caller.
  assert.deepEqual(JSON.parse(JSON.stringify(refund.expect)), { credits: [{ token: USDC_TESTNET_SAC, to: donor, amountUnits: "100000064" }], debits: [] });
});
