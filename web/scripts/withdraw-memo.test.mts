// Withdrawal memos through the real Prepare and Confirm parsers in lib/server/stellar.ts. SDK 17 reads a MEMO_TEXT
// back from XDR as a plain Uint8Array, not a Buffer; every text-memo withdrawal used to fail "memo changed".
// Isolated fixtures only: a fake RPC, keys made here, nothing leaves the process.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";
import { Keypair, Memo, Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import * as stellarResultCodes from "../lib/stellar-result-codes.ts";
import * as walletActivity from "../lib/wallet-activity.ts";
import * as money from "../lib/money.ts";

const user = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 91));
const exchange = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 92));
const feeWallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 93));

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function load<T>(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const sandbox = { exports: {} as T };
  runInNewContext(compile(path), { module: sandbox, exports: sandbox.exports, Buffer, console, ...globals,
    fetch: () => { throw new Error("No network in withdraw memo tests"); },
    require: (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    } });
  return sandbox.exports;
}

type MemoType = "none" | "text" | "id";
type Result = { ok: boolean; hash?: string; error?: string };
type Api = {
  prepareNativePaymentAs(source: string, destination: string, amountStroops: string, memoType: MemoType, memo: string): Promise<{ transactionXdr: string; feeStroops: string }>;
  prepareUsdcPaymentAs(source: string, destination: string, amountUnits: string, feeDestination: string, feeUnits: string, memoType: MemoType, memo: string): Promise<{ transactionXdr: string; feeStroops: string }>;
  submitPreparedNativePaymentAs(secret: string, xdr: string, expected: Record<string, string>): Promise<Result>;
  submitPreparedUsdcPaymentAs(secret: string, xdr: string, expected: Record<string, string>): Promise<Result>;
};

const usdc = load<typeof import("../lib/usdc.ts")>("../lib/usdc.ts", { "./wallet-activity": walletActivity });
const sent: Transaction[] = [];
class Server {
  async getNetwork() { return { passphrase: Networks.TESTNET }; }
  async getAccount(address: string) { return new sdk.Account(address, "100"); }
  async sendTransaction(transaction: Transaction) { sent.push(transaction); return { status: "PENDING" }; }
  async getTransaction() { return { status: "SUCCESS", returnValue: null }; }
}
const api = load<Api>("../lib/server/stellar.ts", {
  "@stellar/stellar-sdk": { ...sdk, rpc: { ...sdk.rpc, Server } },
  "@/lib/stellar-result-codes": stellarResultCodes,
  "@/lib/arisan-funding-fees": { bufferedFundingResourceFee: () => null, FUNDING_FEE_LIMIT_ERROR: "fee cap", transactionFeeWithinCap: () => true, validTransactionFee: () => true },
  "@/lib/money": money,
  "@/lib/usdc": usdc,
  "@/lib/disaster-v4-contract": { disasterV4ContractId: () => null },
  "@/lib/local-preview": { isLocalPreview: false },
  "@/lib/server/walletReadiness": { getTestnetNativeBalance: async () => 0n },
}, { process: { env: { STELLAR_RPC_URL: "https://isolated.invalid" } }, setTimeout: (fn: () => void) => { fn(); return 1; } });

const MEMOS: Array<[MemoType, string]> = [["text", "104729"], ["text", "Café ☕ tag-7"], ["id", "18446744073709551615"], ["none", ""]];

for (const [memoType, memo] of MEMOS) {
  test(`XLM withdrawal with a ${memoType} memo ${JSON.stringify(memo)} prepares, confirms and sends that memo`, async () => {
    const intent = await api.prepareNativePaymentAs(user.publicKey(), exchange.publicKey(), "25000000", memoType, memo);
    const expected = { source: user.publicKey(), destination: exchange.publicKey(), amountStroops: "25000000", memoType, memo, feeStroops: intent.feeStroops };
    const result = await api.submitPreparedNativePaymentAs(user.secret(), intent.transactionXdr, expected);
    assert.equal(result.ok, true, result.error);
    const tx = TransactionBuilder.fromXDR(sent.at(-1)!.toXDR(), Networks.TESTNET) as Transaction;
    assert.equal(tx.memo.type, memoType);
    if (memoType === "text") assert.equal(Buffer.from(tx.memo.value as Uint8Array).toString("utf8"), memo);
    if (memoType === "id") assert.equal(tx.memo.value, memo);
  });

  test(`USDC withdrawal with a ${memoType} memo ${JSON.stringify(memo)} prepares, confirms and sends that memo`, async () => {
    const intent = await api.prepareUsdcPaymentAs(user.publicKey(), exchange.publicKey(), "50000000", feeWallet.publicKey(), "500000", memoType, memo);
    const expected = { source: user.publicKey(), destination: exchange.publicKey(), amountUnits: "50000000",
      feeDestination: feeWallet.publicKey(), feeUnits: "500000", memoType, memo, feeStroops: intent.feeStroops };
    const result = await api.submitPreparedUsdcPaymentAs(user.secret(), intent.transactionXdr, expected);
    assert.equal(result.ok, true, result.error);
    assert.equal((TransactionBuilder.fromXDR(sent.at(-1)!.toXDR(), Networks.TESTNET) as Transaction).memo.type, memoType);
  });
}

test("a prepared withdrawal whose text memo changed is still refused before signing", async () => {
  const intent = await api.prepareNativePaymentAs(user.publicKey(), exchange.publicKey(), "25000000", "text", "104729");
  const tampered = TransactionBuilder.cloneFrom(TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET) as Transaction,
    { fee: intent.feeStroops, memo: Memo.text("999999"), networkPassphrase: Networks.TESTNET }).build();
  const before = sent.length;
  const result = await api.submitPreparedNativePaymentAs(user.secret(), tampered.toXDR(),
    { source: user.publicKey(), destination: exchange.publicKey(), amountStroops: "25000000", memoType: "text", memo: "104729", feeStroops: intent.feeStroops });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /memo changed/);
  assert.equal(sent.length, before, "nothing is sent");
});
