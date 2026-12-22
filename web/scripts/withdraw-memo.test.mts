// USDC withdrawal memos through the real Prepare and Confirm parser in lib/server/stellar.ts. SDK 17 reads a
// MEMO_TEXT back from XDR as a plain Uint8Array, not a Buffer; every text-memo withdrawal used to fail "memo changed".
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
import { WALLET_PARITY_COPY } from "../lib/i18n/wallet-parity.ts";

const user = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 91));
const exchange = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 92));
const feeWallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 93));

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function load<T>(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const sandbox = { exports: {} as T };
  runInNewContext(compile(path), { module: sandbox, exports: sandbox.exports, Buffer, console,
    fetch: () => { throw new Error("No network in withdraw memo tests"); }, ...globals,
    require: (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    } });
  return sandbox.exports;
}

type MemoType = "none" | "text" | "id";
type Result = { ok: boolean; hash?: string; error?: string };
type Api = {
  prepareUsdcPaymentAs(source: string, destination: string, amountUnits: string, feeDestination: string, feeUnits: string, memoType: MemoType, memo: string): Promise<{ transactionXdr: string; feeStroops: string }>;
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

// A SEP-29 account asks for a memo with the data entry config.memo_required = "1" (Horizon returns it as base64 "MQ==").
test("a withdrawal without a memo to an account that requires one is refused; with a memo, or without the entry, it goes on", async () => {
  const line = (balance: string) => ({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER,
    balance, selling_liabilities: "0.0000000", buying_liabilities: "0.0000000", limit: "922337203685.4775807", is_authorized: true });
  const limit = "You've already reviewed many transactions this hour. Nothing was sent. Try again later.";
  const prepareWith = async (data: unknown, memoType: MemoType, memo: string, refusal?: string) => {
    let prepared = 0;
    const reads = load<Record<string, unknown>>("../lib/server/usdcWallet.ts", { "server-only": {}, "@stellar/stellar-sdk": sdk, "@/lib/money": money, "@/lib/usdc": usdc }, {
      AbortController, setTimeout, clearTimeout,
      fetch: async (url: string) => {
        const address = decodeURIComponent(url.split("/accounts/")[1] ?? "");
        return Response.json(address ? { account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0,
          balances: [{ asset_type: "native", balance: "100.0000000" }, line("50.0000000")], ...(address === exchange.publicKey() ? { data } : {}) }
          : url.includes("/ledgers") ? { _embedded: { records: [{ base_reserve_in_stroops: 5_000_000, base_fee_in_stroops: 100 }] } }
          : { network_passphrase: Networks.TESTNET });
      },
    });
    const actions = load<{ prepareWalletUsdcWithdrawal(input: unknown): Promise<Result> }>("../app/usdc-wallet-actions.ts", {
      "@stellar/stellar-sdk": sdk, "@/lib/local-preview": { isLocalPreview: false }, "@/lib/usdc": usdc,
      "@/lib/server/usdcWallet": reads,
      "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId: "owner", address: user.publicKey() }),
        TOO_MANY_REVIEWS: limit,
        createConfirmationIntent: async () => { if (refusal) throw new Error(refusal); return { id: "intent", expiresAt: "2099-01-01T00:00:00.000Z" }; } },
      "@/lib/server/stellar": { networkFeeSponsored: () => true, prepareUsdcPaymentAs: async () => { prepared++; return { transactionXdr: "AAAA", feeStroops: "200" }; } },
      "@/lib/server/accountDetails": {}, "@/lib/server/accountWallet": {}, "@/lib/server/userWallet": {}, "@/lib/server/usdcGrants": {},
      "@/lib/server/shortReadCache": {}, "@/lib/server/walletActivityWithdrawal": {},
    }, { Error, process: { env: {} } });
    const result = await actions.prepareWalletUsdcWithdrawal({ recipient: exchange.publicKey(), amountUsdc: "5", memoType, memo });
    return { result, prepared };
  };
  const refused = await prepareWith({ "config.memo_required": "MQ==" }, "none", "");
  assert.deepEqual({ ok: refused.result.ok, error: refused.result.error, prepared: refused.prepared },
    { ok: false, error: "This wallet needs a memo. Copy the memo from the receiving app and add it.", prepared: 0 });
  assert.ok(Object.hasOwn(WALLET_PARITY_COPY, refused.result.error!), "the message is shown in the user's language");
  for (const [data, memoType, memo] of [[{ "config.memo_required": "MQ==" }, "text", "104729"], [{ "config.memo_required": "MA==" }, "none", ""],
    [{}, "none", ""], [undefined, "none", ""]] as const) {
    const allowed = await prepareWith(data, memoType, memo);
    assert.equal(allowed.result.ok, true, allowed.result.error); assert.equal(allowed.prepared, 1);
  }
  // The hourly review limit is told as it is; any other failure to save the review keeps the general sentence.
  assert.equal((await prepareWith({}, "none", "", limit)).result.error, limit);
  assert.ok(Object.hasOwn(WALLET_PARITY_COPY, limit));
  assert.match((await prepareWith({}, "none", "", "connection reset")).result.error!, /^Testnet could not prepare this USDC withdrawal\./);
});

const MEMOS: Array<[MemoType, string]> = [["text", "104729"], ["text", "Café ☕ tag-7"], ["id", "18446744073709551615"], ["none", ""]];
const expectedFor = (memoType: MemoType, memo: string, feeStroops: string) => ({ source: user.publicKey(), destination: exchange.publicKey(),
  amountUnits: "50000000", feeDestination: feeWallet.publicKey(), feeUnits: "500000", memoType, memo, feeStroops });

for (const [memoType, memo] of MEMOS) {
  test(`USDC withdrawal with a ${memoType} memo ${JSON.stringify(memo)} prepares, confirms and sends that memo`, async () => {
    const intent = await api.prepareUsdcPaymentAs(user.publicKey(), exchange.publicKey(), "50000000", feeWallet.publicKey(), "500000", memoType, memo);
    const result = await api.submitPreparedUsdcPaymentAs(user.secret(), intent.transactionXdr, expectedFor(memoType, memo, intent.feeStroops));
    assert.equal(result.ok, true, result.error);
    const tx = TransactionBuilder.fromXDR(sent.at(-1)!.toXDR(), Networks.TESTNET) as Transaction;
    assert.equal(tx.memo.type, memoType);
    if (memoType === "text") assert.equal(Buffer.from(tx.memo.value as Uint8Array).toString("utf8"), memo);
    if (memoType === "id") assert.equal(tx.memo.value, memo);
  });
}

test("a prepared withdrawal whose text memo changed is still refused before signing", async () => {
  const intent = await api.prepareUsdcPaymentAs(user.publicKey(), exchange.publicKey(), "50000000", feeWallet.publicKey(), "500000", "text", "104729");
  const prepared = TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET) as Transaction;
  // cloneFrom takes the fee per operation; the total stays the reviewed one so only the memo differs.
  const tampered = TransactionBuilder.cloneFrom(prepared, { fee: (BigInt(intent.feeStroops) / BigInt(prepared.operations.length)).toString(),
    memo: Memo.text("999999"), networkPassphrase: Networks.TESTNET }).build();
  assert.equal(tampered.fee, intent.feeStroops);
  const before = sent.length;
  const result = await api.submitPreparedUsdcPaymentAs(user.secret(), tampered.toXDR(), expectedFor("text", "104729", intent.feeStroops));
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /memo changed/);
  assert.equal(sent.length, before, "nothing is sent");
});
