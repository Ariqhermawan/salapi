import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import ts from "typescript";

const ownerId = "00000000-0000-4000-8000-000000000001";
const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const walletAddress = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";

function loadActions(overrides: Record<string, unknown> = {}) {
  const path = new URL("../app/cause-v1-actions.ts", import.meta.url);
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  const defaults: Record<string, unknown> = {
    "@stellar/stellar-sdk": { StrKey: {}, xdr: {} },
    "@/lib/cause-campaign-v1": { causeV1Struct() {}, parseCauseV1Campaign: (value: unknown) => value },
    "@/lib/server/marketPrices": { getMarketPrices: async () => ({ status: "fresh" }) },
    "@/lib/money": { marketUsdToStroops: () => 1n },
    "@/lib/cause-v1-money": { causeV1DonationSplit: () => ({}) },
    "@/lib/username-onboarding": { USERNAME_PATTERN: /^[a-z0-9_]+$/ },
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: false, code: "guest" }) },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId, address: walletAddress }),
      consumeConfirmationIntent: async () => ({}), createConfirmationIntent: async () => ({}),
      cancelConfirmationIntent: async () => true,
    },
    "@/lib/server/userWallet": { getAuthenticatedSigner: async () => ({ demo: false, publicKey: walletAddress, secret: "secret" }) },
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, bool: (value: boolean) => value,
        addr: (value: string) => value, str: (value: string) => value, i128: (value: bigint) => value },
      readContract: async (_contract: string, method: string) => method === "version" ? 1 : method === "token" ? "token" : null,
      prepareContractCallAs: async () => ({ transactionXdr: "xdr", feeStroops: "100" }),
      preparedContractCallHashAs: () => "a".repeat(64),
      submitPreparedContractCallAs: async () => ({ ok: true, hash: "a".repeat(64) }),
      submittedTransactionStatus: async (hash: string) => ({ ok: true, hash }),
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    },
    "@/lib/server/causeV1Drafts": {
      readCauseV1PublishDraft() {}, readLatestOwnedCauseV1Draft() {}, readOwnedCauseV1Draft() {},
      readSubmittedCauseV1Draft() {}, saveCauseV1Draft() {}, savePreparedCauseV1Metadata() {},
      createCauseV1UploadTickets() {}, finalizeCauseV1Media() {}, publishCauseV1BeneficiaryProofs() {},
      markCauseV1Failed() {}, markCauseV1Published() {}, markCauseV1Submitted() {},
    },
    "@/lib/server/causeV1Operations": {
      readCauseV1Operation: async () => ({}), readPendingCauseV1Donation: async () => null,
      readPendingCauseV1Operation: async () => null, saveCauseV1Operation: async () => ({}),
      setCauseV1OperationStatus: async () => ({}),
    },
    "@/lib/server/causeCampaignV1": { publicCauseV1PublishedDetail: async () => ({ ok: false }) },
  };
  runInNewContext(code, {
    exports, Buffer, URL, TextEncoder, AbortSignal, Date, process: { env: {} },
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHash };
      if (Object.hasOwn(overrides, name)) return overrides[name];
      if (Object.hasOwn(defaults, name)) return defaults[name];
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return exports as Record<string, (...args: unknown[]) => Promise<TestActionResult>>;
}

type TestActionResult = { ok: boolean; error?: string; ownerId?: string; causes?: Array<{ id: string }>;
  intentId?: string; action?: string; transactionHash?: string };

function campaign(creator = walletAddress, id = "7") {
  return { id, config: { creator, token: "token", organizerFeeBps: 0, fundingDeadline: "1900000000", recurring: false },
    title: "Cause title", state: "Funding", goal: "1000", total: "0", netTotal: "0", escrow: "0",
    paused: false, unlisted: false, stages: [] };
}

test("owner cause list returns only campaigns created by the current wallet", async () => {
  const mine = campaign();
  const other = campaign("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "6");
  let requested: unknown[] = [];
  const api = loadActions({
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value },
      readContract: async (_contract: string, method: string, args: unknown[]) => {
        if (method === "campaigns") { requested = args; return [mine, other]; }
        return method === "version" ? 1 : method === "token" ? "token" : null;
      },
    },
  });
  const result = await api.causeV1ReadOwnedCauses("0");
  assert.deepEqual(result.causes?.map(item => item.id), ["7"]);
  assert.equal(result.ownerId, ownerId);
  assert.equal(requested[0], 0n);
  assert.equal(requested[1], 20);
});

test("settings preparation refuses a non-owner before preparing a transaction", async () => {
  let prepares = 0;
  const api = loadActions({
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, bool: (value: boolean) => value },
      readContract: async (_contract: string, method: string) => method === "version" ? 1 : method === "token" ? "token" : campaign("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"),
      prepareContractCallAs: async () => { prepares++; return { transactionXdr: "xdr", feeStroops: "100" }; },
    },
  });
  const result = await api.causeV1PrepareManageAction("7", "pause", true);
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /verified cause organizer/);
  assert.equal(prepares, 0);
});

test("pause setting is confirmed once and stored for pending recovery", async () => {
  const fixture = campaign();
  const calls: string[] = [];
  const payload = { kind: "cause_v1_manage", contractId, campaignId: "7", creator: walletAddress,
    action: "pause", value: true, before: false,
    snapshot: { id: "7", creator: walletAddress, state: "Funding", paused: false, unlisted: false, goal: "1000", total: "0" } };
  const api = loadActions({
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId, address: walletAddress }),
      consumeConfirmationIntent: async (_id: unknown, action: string) => {
        assert.equal(action, "cause_v1_set_paused");
        return { ownerId, walletAddress, payload, transactionXdr: "xdr", feeStroops: "100" };
      },
      createConfirmationIntent: async ({ action }: { action: string }) => ({ id: "intent-1", action, expiresAt: "later" }),
      cancelConfirmationIntent: async () => true,
    },
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, bool: (value: boolean) => value },
      readContract: async (_contract: string, method: string) => method === "version" ? 1 : method === "token" ? "token" : fixture,
      prepareContractCallAs: async (_address: string, _contract: string, method: string, args: unknown[]) => {
        calls.push(`prepare:${method}:${args.join(",")}`); return { transactionXdr: "xdr", feeStroops: "100" };
      },
      preparedContractCallHashAs: () => "a".repeat(64),
      submitPreparedContractCallAs: async (_secret: string, _xdr: string, input: { method: string }) => {
        calls.push(`submit:${input.method}`); return { ok: true, hash: "a".repeat(64) };
      },
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    },
    "@/lib/server/causeV1Operations": {
      readCauseV1Operation: async () => ({}), readPendingCauseV1Donation: async () => null,
      readPendingCauseV1Operation: async () => null,
      saveCauseV1Operation: async () => { calls.push("save"); return {}; },
      setCauseV1OperationStatus: async (_owner: string, _hash: string, status: string) => { calls.push(`status:${status}`); return {}; },
    },
  });
  const prepared = await api.causeV1PrepareManageAction("7", "pause", true);
  assert.equal(prepared.ok, true);
  assert.equal(prepared.intentId, "intent-1");
  const confirmed = await api.causeV1ConfirmManageAction("intent-1", "pause");
  assert.equal(confirmed.ok, true);
  assert.deepEqual(calls, ["prepare:set_paused:7,true", "save", "submit:set_paused", "status:confirmed"]);
});
