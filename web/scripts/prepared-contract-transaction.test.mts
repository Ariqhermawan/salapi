import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
import * as sdk from "@stellar/stellar-sdk";
import { Account, Address, Keypair, Networks, nativeToScVal, rpc, TransactionBuilder, type Transaction, type xdr } from "@stellar/stellar-sdk";

const contractId = "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU";
const tokenId = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

function setup(globals: Record<string, unknown> = {}) {
  const source = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 51));
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 52));
  const calls = { accountReads: 0, prepares: 0, sends: 0 };
  let passphrase: Networks = Networks.TESTNET;
  let networkDown = false;
  class Server {
    async getNetwork() { if (networkDown) throw new Error("Isolated RPC down"); return { passphrase }; }
    async getAccount(address: string) { calls.accountReads++; return new Account(address, "0"); }
    async prepareTransaction(transaction: unknown) { calls.prepares++; return transaction; }
    async sendTransaction() { calls.sends++; return { status: "PENDING" }; }
    async getTransaction() { return { status: "SUCCESS", returnValue: null }; }
  }
  type Api = {
    prepareContractCallAs(source: string, contractId: string, method: string, args: xdr.ScVal[]): Promise<{ transactionXdr: string; feeStroops: string; maxTime: string }>;
    submitPreparedContractCallAs(secret: string, transactionXdr: string, expected: { source: string; contractId: string; method: string; args: xdr.ScVal[]; feeStroops: string }): Promise<{ ok: boolean }>;
    prepareContractCallsAs(source: string, contractId: string, calls: Array<{ method: string; args: xdr.ScVal[] }>): Promise<{ transactionXdr: string; feeStroops: string; maxTime: string }>;
    preparedContractCallsHashAs(secret: string, transactionXdr: string, expected: { source: string; contractId: string; calls: Array<{ method: string; args: xdr.ScVal[] }>; feeStroops: string }): string;
    submitPreparedContractCallsAs(secret: string, transactionXdr: string, expected: { source: string; contractId: string; calls: Array<{ method: string; args: xdr.ScVal[] }>; feeStroops: string }): Promise<{ ok: boolean }>;
    prewarmSubmission(): void;
  };
  const api = appRequire({ stubs: {
    "@stellar/stellar-sdk": { ...sdk, rpc: { ...rpc, Server } },
    // A contract call never turns an amount into USDC text.
    "@/lib/usdc": { usdcUnitsToAmount() { throw Error("Unexpected USDC amount conversion"); } },
    "@/lib/server/walletReadiness": { getTestnetNativeBalance: async () => 0n },
  }, globals: { process: { env: { STELLAR_RPC_URL: "https://isolated.invalid" } }, setTimeout: (fn: () => void) => { fn(); return 1; }, ...globals } })<Api>("@/lib/server/stellar");
  return { api, calls, source, recipient, setPassphrase: (value: Networks) => { passphrase = value; },
    setNetworkDown: (value: boolean) => { networkDown = value; } };
}

test("prepared contract calls are decoded, pinned to Testnet and checked against the confirmed action", async () => {
  const { api, calls, source, recipient } = setup();
  const args = [new Address(source.publicKey()).toScVal(),
    new Address(recipient.publicKey()).toScVal(), nativeToScVal(500n, { type: "i128" })];
  const prepared = await api.prepareContractCallAs(source.publicKey(), tokenId, "transfer", args);
  assert.equal(prepared.feeStroops, "100"); assert.equal(calls.accountReads, 1); assert.equal(calls.prepares, 1);
  const parsed = TransactionBuilder.fromXDR(prepared.transactionXdr, Networks.TESTNET);
  assert.equal((parsed as Transaction).source, source.publicKey());

  const confirmed = await api.submitPreparedContractCallAs(source.secret(), prepared.transactionXdr, {
    source: source.publicKey(), contractId: tokenId, method: "transfer", args, feeStroops: prepared.feeStroops,
  });
  assert.equal(confirmed.ok, true); assert.equal(calls.sends, 1);

  const altered = [...args.slice(0, 2), nativeToScVal(501n, { type: "i128" })];
  assert.equal((await api.submitPreparedContractCallAs(source.secret(), prepared.transactionXdr, {
    source: source.publicKey(), contractId: tokenId, method: "transfer", args: altered, feeStroops: prepared.feeStroops,
  })).ok, false);
  assert.equal((await api.submitPreparedContractCallAs(source.secret(), prepared.transactionXdr, {
    source: source.publicKey(), contractId: tokenId, method: "transfer", args, feeStroops: "101",
  })).ok, false);
  assert.equal(calls.sends, 1);

  const atomicCalls = [{ method: "transfer", args }, { method: "transfer", args: altered }];
  const atomic = await api.prepareContractCallsAs(source.publicKey(), tokenId, atomicCalls);
  const atomicEnvelope = TransactionBuilder.fromXDR(atomic.transactionXdr, Networks.TESTNET) as Transaction;
  assert.equal(atomicEnvelope.operations.length, 2);
  const expectedAtomic = { source: source.publicKey(), contractId: tokenId, calls: atomicCalls, feeStroops: atomic.feeStroops };
  assert.match(api.preparedContractCallsHashAs(source.secret(), atomic.transactionXdr, expectedAtomic), /^[a-f0-9]{64}$/);
  assert.equal((await api.submitPreparedContractCallsAs(source.secret(), atomic.transactionXdr, expectedAtomic)).ok, true);
  assert.equal((await api.submitPreparedContractCallsAs(source.secret(), atomic.transactionXdr, {
    ...expectedAtomic, calls: [...atomicCalls].reverse(),
  })).ok, false, "changing the order or arguments of an atomic transaction is rejected");
  assert.equal(calls.sends, 2);

  // The same envelope cannot be signed if the configured RPC no longer reports Testnet.
  const mainnet = setup();
  const mainnetPrepared = await mainnet.api.prepareContractCallAs(mainnet.source.publicKey(), tokenId, "transfer", args);
  mainnet.setPassphrase(Networks.PUBLIC);
  assert.equal((await mainnet.api.submitPreparedContractCallAs(mainnet.source.secret(), mainnetPrepared.transactionXdr, {
    source: mainnet.source.publicKey(), contractId: tokenId, method: "transfer", args,
    feeStroops: mainnetPrepared.feeStroops,
  })).ok, false);
  assert.equal(mainnet.calls.sends, 0);
});

test("a prewarmed network read stands in once and only while at most 5 s old; a failed or non-Testnet one never lets a submit through", async () => {
  let clock = Date.now();
  const run = setup({ Date: class extends Date { static now() { return clock; } } });
  const args = [new Address(run.source.publicKey()).toScVal(), new Address(run.recipient.publicKey()).toScVal(), nativeToScVal(1n, { type: "i128" })];
  const attempt = async (between: () => void) => {
    run.setPassphrase(Networks.TESTNET); run.setNetworkDown(false);
    const prepared = await run.api.prepareContractCallAs(run.source.publicKey(), tokenId, "transfer", args);
    between();
    return (await run.api.submitPreparedContractCallAs(run.source.secret(), prepared.transactionXdr, {
      source: run.source.publicKey(), contractId: tokenId, method: "transfer", args, feeStroops: prepared.feeStroops })).ok;
  };
  // A warm read that reported another network refuses, even though the live RPC is back on Testnet.
  assert.equal(await attempt(() => { run.setPassphrase(Networks.PUBLIC); run.api.prewarmSubmission(); run.setPassphrase(Networks.TESTNET); }), false);
  // Older than 5 s: the live read decides (here: not Testnet, refused).
  assert.equal(await attempt(() => { run.api.prewarmSubmission(); run.setPassphrase(Networks.PUBLIC); clock += 5_001; }), false);
  // A warm read that failed is made again live, and the live answer decides.
  assert.equal(await attempt(() => { run.setNetworkDown(true); run.api.prewarmSubmission(); run.setNetworkDown(false); run.setPassphrase(Networks.PUBLIC); }), false);
  // Fresh, answered Testnet: used in place of the live read (the trade this saves ~0.3 s for); once only.
  assert.equal(await attempt(() => { run.api.prewarmSubmission(); run.setPassphrase(Networks.PUBLIC); }), true);
  assert.equal(run.calls.sends, 1, "only the fresh Testnet warm read let a submit through");
});
