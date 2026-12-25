// USDC withdrawal memos through the real Prepare and Confirm parser in lib/server/stellar.ts. SDK 17 reads a
// MEMO_TEXT back from XDR as a plain Uint8Array, not a Buffer; every text-memo withdrawal used to fail "memo changed".
// Isolated fixtures only: a fake RPC, keys made here, nothing leaves the process.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appRequire } from "./app-require.ts";
import * as sdk from "@stellar/stellar-sdk";
import { Keypair, Memo, Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { USDC_TESTNET_ISSUER } from "../lib/wallet-activity.ts";
import { WALLET_PARITY_COPY } from "../lib/i18n/wallet-parity.ts";
import { createMemorySupabase } from "./seed/memory-supabase.ts";

const user = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 91));
const exchange = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 92));
const feeWallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 93));

type MemoType = "none" | "text" | "id";
type Result = { ok: boolean; pending?: boolean; hash?: string | null; link?: string | null; error?: string };
type Api = {
  prepareUsdcPaymentAs(source: string, destination: string, amountUnits: string, feeDestination: string, feeUnits: string, memoType: MemoType, memo: string): Promise<{ transactionXdr: string; feeStroops: string }>;
  submitPreparedUsdcPaymentAs(secret: string, xdr: string, expected: Record<string, string>): Promise<Result>;
};

const sent: Transaction[] = [];
class Server {
  async getNetwork() { return { passphrase: Networks.TESTNET }; }
  async getAccount(address: string) { return new sdk.Account(address, "100"); }
  async sendTransaction(transaction: Transaction) { sent.push(transaction); return { status: "PENDING" }; }
  async getTransaction() { return { status: "SUCCESS", returnValue: null }; }
}
const api = appRequire({ stubs: {
  "@stellar/stellar-sdk": { ...sdk, rpc: { ...sdk.rpc, Server } },
  "@/lib/server/walletReadiness": { getTestnetNativeBalance: async () => 0n },
}, globals: { process: { env: { STELLAR_RPC_URL: "https://isolated.invalid" } }, setTimeout: (fn: () => void) => { fn(); return 1; } } })<Api>("@/lib/server/stellar");

// A SEP-29 account asks for a memo with the data entry config.memo_required = "1" (Horizon returns it as base64 "MQ==").
test("a withdrawal without a memo to an account that requires one is refused; with a memo, or without the entry, it goes on", async () => {
  const line = (balance: string) => ({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER,
    balance, selling_liabilities: "0.0000000", buying_liabilities: "0.0000000", limit: "922337203685.4775807", is_authorized: true });
  const limit = "You've already reviewed many transactions this hour. Nothing was sent. Try again later.";
  const prepareWith = async (data: unknown, memoType: MemoType, memo: string, refusal?: string) => {
    let prepared = 0;
    const actions = appRequire({ globals: { process: { env: {} },
      fetch: async (url: string) => {
        const address = decodeURIComponent(url.split("/accounts/")[1] ?? "");
        return Response.json(address ? { account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0,
          balances: [{ asset_type: "native", balance: "100.0000000" }, line("50.0000000")], ...(address === exchange.publicKey() ? { data } : {}) }
          : url.includes("/ledgers") ? { _embedded: { records: [{ base_reserve_in_stroops: 5_000_000, base_fee_in_stroops: 100 }] } }
          : { network_passphrase: Networks.TESTNET });
      },
    }, stubs: {
      "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId: "owner", address: user.publicKey() }),
        unsettledConfirmationIntents: async () => [],
        createConfirmationIntent: async () => { if (refusal) throw new Error(refusal); return { id: "intent", expiresAt: "2099-01-01T00:00:00.000Z" }; } },
      "@/lib/server/stellar": { networkFeeSponsored: () => true, prepareUsdcPaymentAs: async () => { prepared++; return { transactionXdr: "AAAA", feeStroops: "200" }; } },
    } })<{ prepareWalletUsdcWithdrawal(input: unknown): Promise<Result> }>("@/app/usdc-wallet-actions");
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

const owner = "00000000-0000-4000-8000-000000000001", passkey = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 94));
const line = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, balance: "50.0000000",
  selling_liabilities: "0.0000000", buying_liabilities: "0.0000000", limit: "922337203685.4775807", is_authorized: true };
/** What Testnet says of every transaction, the second its newest ledger closed, whether Horizon knows none, and whether the
 *  earlier reviews cannot be read. */
type Net = { status: "SUCCESS" | "FAILED" | "NOT_FOUND"; closed?: number; unknownToHorizon?: boolean; down?: boolean };
type Answer = Result & { intentId?: string; at?: number; recipient?: string; memo?: string; amountUsdc?: string; receiveUsdc?: string };
const world = (custody: "server" | "turnkey", net: Net = { status: "SUCCESS" }) => {
  const db = createMemorySupabase(), session = { on: true };
  db.memory.rows("wallets").push({ user_id: owner, public_key: user.publicKey(), custody, secret_cipher: user.secret(),
    ...(custody === "turnkey" ? { signer_public_key: passkey.publicKey(), turnkey_sub_org_id: "org" } : {}) });
  const load = appRequire({ stubs: {
    "@stellar/stellar-sdk": { ...sdk, rpc: { ...sdk.rpc, Server: class extends Server {
      async getTransaction() { return { status: net.status, returnValue: null, latestLedgerCloseTime: net.closed ?? 0 } as unknown as { status: string; returnValue: null }; }
    } } },
    "@/lib/server/walletReadiness": { getTestnetNativeBalance: async () => 0n },
    "@/lib/server/walletCrypto": { decryptSecret: (cipher: string) => { assert.equal(custody, "server", "a passkey wallet's old key is never opened"); return cipher; } },
    "@/lib/server/walletActivityWithdrawal": { recordWalletWithdrawalLabel: async () => true },
    "@/lib/supabase/env": { supabaseConfigured: () => true, supabaseAdminConfigured: () => true },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ ...db, from(table: string) {
      const query = db.from(table);
      return net.down ? Object.assign(query, { limit: async () => ({ data: null, error: { message: "down" } }) }) : query;
    } }) },
    "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: session.on ? { id: owner, is_anonymous: false } : null }, error: null }) } }) },
  }, globals: { process: { env: { STELLAR_RPC_URL: "https://isolated.invalid" } }, setTimeout: (fn: () => void) => { fn(); return 1; }, clearTimeout() {},
    fetch: async (url: string) => {
      const address = decodeURIComponent(url.split("/accounts/")[1] ?? "");
      return Response.json(address ? { account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0,
        balances: [{ asset_type: "native", balance: "100.0000000" }, line] }
        : url.includes("/ledgers") ? { _embedded: { records: [{ base_reserve_in_stroops: 5_000_000, base_fee_in_stroops: 100 }] } }
        : url.includes("/transactions/") ? net.unknownToHorizon ? { type: "https://stellar.org/horizon-errors/not_found" } : {}
        : { network_passphrase: Networks.TESTNET, history_latest_ledger_closed_at: new Date((net.closed ?? 0) * 1000).toISOString() },
        { status: url.includes("/transactions/") && net.unknownToHorizon ? 404 : 200 });
    } } });
  const actions = load<{ prepareWalletUsdcWithdrawal(input: unknown): Promise<Answer>; confirmWalletUsdcWithdrawal(id: string): Promise<Answer>; cancelWalletUsdcWithdrawal(id: string): Promise<{ ok: boolean }>;
    checkWalletUsdcWithdrawal(id?: string): Promise<Answer | null> }>("@/app/usdc-wallet-actions");
  const { attachPasskeySignature } = load<typeof import("../lib/server/confirmationIntent.ts")>("@/lib/server/confirmationIntent");
  const { verifiesPreparedTransaction } = load<typeof import("../lib/server/stellar.ts")>("@/lib/server/stellar");
  const reviews = () => db.memory.rows("wallet_confirmation_intents");
  const { USDC_WITHDRAWAL_FEE_WALLET: feeTo } = load<typeof import("../lib/usdc.ts")>("@/lib/usdc");
  const { confirmationIntentDigest } = load<typeof import("../lib/confirmation-intent.ts")>("@/lib/confirmation-intent");
  /** The review as it stood `hours` ago, confirmed then and never noted what became of it. */
  const age = (id: string, hours: number) => {
    const row = reviews().find(item => item.id === id)! as Record<string, string>, expires_at = new Date(Date.now() - hours * 3_600_000).toISOString();
    Object.assign(row, { consumed_at: expires_at, expires_at, intent_hash: confirmationIntentDigest({ action: "wallet_usdc_withdrawal", ownerId: row.owner_id,
      walletAddress: row.wallet_address, payload: row.payload, transactionXdr: row.transaction_xdr, feeStroops: row.fee_stroops, expiresAt: expires_at }) });
  };
  return { actions, reviews, feeTo, session, age, async review(amountUsdc = "5") {
    const prepared = await actions.prepareWalletUsdcWithdrawal({ recipient: exchange.publicKey(), amountUsdc, memoType: "text", memo: "104729" });
    assert.equal(prepared.ok, true, prepared.error);
    return prepared.intentId!;
  }, approve: (id: string, key: Keypair) => attachPasskeySignature(id, Buffer.from(key.sign((TransactionBuilder.fromXDR(
    reviews().find(row => row.id === id)!.transaction_xdr as string, Networks.TESTNET) as Transaction).hash())).toString("base64"), verifiesPreparedTransaction) };
};

// The whole way of a passkey wallet (docs/noncustodial-wallet/DESIGN.md): Prepare, its owner's approval, Confirm, over
// the real review rows and the real signing. A Keypair stands in for the passkey's key.
test("a passkey wallet withdraws only with its owner's signature over that review; a server wallet as before", async () => {
  const { actions, reviews, feeTo, review, approve } = world("turnkey");
  const id = await review(), before = sent.length;
  const early = await actions.confirmWalletUsdcWithdrawal(id);
  assert.deepEqual([early.ok, early.error], [false, "Approve this with your passkey first. No transaction was submitted."]);
  assert.ok(Object.hasOwn(WALLET_PARITY_COPY, early.error!), "said in the user's language");
  assert.equal(reviews()[0].consumed_at, null, "the review stays open for the passkey");
  assert.equal(await approve(id, exchange), false, "another key's signature is not saved");
  assert.equal(await approve(id, passkey), true);
  assert.equal(sent.length, before, "nothing has left before Confirm");
  const done = await actions.confirmWalletUsdcWithdrawal(id);
  assert.equal(done.ok, true, done.error); assert.equal(sent.length, before + 1);
  const transaction = sent.at(-1)!;
  assert.equal(transaction.source, user.publicKey()); assert.equal(transaction.signatures.length, 1);
  assert.ok(passkey.verify(transaction.hash(), transaction.signatures[0].signature as unknown as Buffer));
  assert.deepEqual(transaction.operations.map(operation => operation.type === "payment" && [operation.destination, operation.amount]),
    [[exchange.publicKey(), "4.7500000"], [feeTo, "0.2500000"]]);
  // The same Confirm once more (its first answer was lost on the way): that one payment, still to be checked, and nothing
  // is sent. An answer without `pending` made the screen offer "Try again", so the money could leave twice.
  const again = await actions.confirmWalletUsdcWithdrawal(id);
  assert.deepEqual([again.ok, again.pending, again.hash], [false, true, done.hash]); assert.ok(again.link!.endsWith(done.hash!));
  assert.ok(Object.hasOwn(WALLET_PARITY_COPY, again.error!), "said in the user's language");
  assert.equal(sent.length, before + 1, "a review is used once");
  assert.equal((await actions.confirmWalletUsdcWithdrawal(randomUUID())).pending, undefined, "a review that was never used names no payment");

  // A saved signature that is not over this transaction moves nothing, whatever the row says.
  const second = await review();
  Object.assign(reviews().find(row => row.id === second)!, { user_signature: Buffer.from(passkey.sign(Buffer.alloc(32, 7))).toString("base64"), user_signer: passkey.publicKey() });
  assert.equal((await actions.confirmWalletUsdcWithdrawal(second)).ok, false); assert.equal(sent.length, before + 1);

  const server = world("server"), plain = await server.review();
  // Signed out before Confirm: no payment to check is named, and the review stays open.
  server.session.on = false;
  const guest = await server.actions.confirmWalletUsdcWithdrawal(plain);
  assert.deepEqual([guest.ok, guest.pending, server.reviews()[0].consumed_at, sent.length], [false, undefined, null, before + 1]);
  server.session.on = true;
  assert.equal(await server.approve(plain, passkey), false, "no passkey signs for a server wallet");
  assert.equal((await server.actions.confirmWalletUsdcWithdrawal(plain)).ok, true); assert.equal(sent.length, before + 2);
  assert.ok(user.verify(sent.at(-1)!.hash(), sent.at(-1)!.signatures[0].signature as unknown as Buffer));
});

// A Confirm whose answer is lost (review of 25 Dec 2026: reopening showed a blank form, and a second Confirm went out).
const UNKNOWN: Net = { status: "NOT_FOUND" };
const shown = (answer: Answer | null) => { assert.ok(answer && (answer.ok || Object.hasOwn(WALLET_PARITY_COPY, answer.error!)), `said in the user's language: ${answer?.error}`); return [answer.ok, answer.pending]; };
const again = (actions: ReturnType<typeof world>["actions"]) => actions.prepareWalletUsdcWithdrawal({ recipient: exchange.publicKey(), amountUsdc: "6", memoType: "none", memo: "" });

test("a withdrawal without an answer is found again; no other is prepared or sent until Stellar confirms it, then its receipt", async () => {
  const net = { ...UNKNOWN }, { actions, review } = world("server", net), first = await review(), second = await review("7"), before = sent.length;
  const lost = await actions.confirmWalletUsdcWithdrawal(first);
  assert.deepEqual([lost.ok, lost.pending, lost.intentId, sent.length], [false, true, first, before + 1]);
  // Reopened here (it kept the review's number), and from another device, which knows nothing.
  for (const answer of [await actions.checkWalletUsdcWithdrawal(first), await actions.checkWalletUsdcWithdrawal()])
    assert.deepEqual([...shown(answer), answer!.intentId, answer!.hash, answer!.amountUsdc, answer!.recipient], [false, true, first, lost.hash, "5", exchange.publicKey()]);
  // A new review, and the one a second tab already had open.
  for (const answer of [await again(actions), await actions.confirmWalletUsdcWithdrawal(second)])
    assert.deepEqual([...shown(answer), answer.intentId, answer.hash], [false, true, first, lost.hash]);
  assert.equal(sent.length, before + 1, "one withdrawal left");
  net.status = "SUCCESS";
  const receipt = await actions.checkWalletUsdcWithdrawal(first);
  assert.deepEqual([receipt!.ok, receipt!.hash, receipt!.amountUsdc, receipt!.receiveUsdc, receipt!.recipient, receipt!.memo],
    [true, lost.hash, "5", "4.75", exchange.publicKey(), "104729"]);
  assert.ok(Math.abs(receipt!.at! - Date.now()) < 60_000, "dated by its own review");
  assert.equal(await actions.checkWalletUsdcWithdrawal(), null, "nothing is unresolved any more");
  // The second tab's review ended with that refusal: it can never go out later.
  assert.equal((await actions.confirmWalletUsdcWithdrawal(second)).ok, false); assert.equal(sent.length, before + 1);
  assert.equal((await actions.confirmWalletUsdcWithdrawal(await review())).ok, true); assert.equal(sent.length, before + 2);
});

// Before this rule a used review only had the moment of its Confirm, so every old withdrawal looked like one still to be checked.
test("a withdrawal of days ago keeps nobody waiting, whatever a read about it says; one of today does", async () => {
  const net: Net = { status: "SUCCESS" }, { actions, review, age } = world("server", net), old = await review();
  assert.equal((await actions.confirmWalletUsdcWithdrawal(old)).ok, true);
  net.status = "NOT_FOUND";
  age(old, 23);
  assert.deepEqual([(await again(actions)).intentId, (await again(actions)).pending], [old, true]);
  age(old, 15 * 24);
  assert.equal(await actions.checkWalletUsdcWithdrawal(), null);
  const id = await review();
  net.status = "SUCCESS";
  assert.equal((await actions.confirmWalletUsdcWithdrawal(id)).ok, true);
});

test("a withdrawal that landed unheard is told once on another device, unless it is an old one", async () => {
  const net = { ...UNKNOWN }, { actions, review, age } = world("server", net), first = await review();
  assert.equal((await actions.confirmWalletUsdcWithdrawal(first)).pending, true);
  net.status = "SUCCESS";
  const news = await actions.checkWalletUsdcWithdrawal();
  assert.deepEqual([news?.ok, news?.intentId, news?.amountUsdc, news?.recipient], [true, first, "5", exchange.publicKey()]);
  assert.equal(await actions.checkWalletUsdcWithdrawal(), null, "once");
  assert.equal((await actions.checkWalletUsdcWithdrawal(first))?.ok, true, "and by its number whenever it is asked for");
  age(first, 2);
  assert.equal(await actions.checkWalletUsdcWithdrawal(), null, "no old one comes as a new receipt");
});

test("a withdrawal that did not land may be sent again only once Stellar refused it, or long after its last valid second", async () => {
  const refused = { ...UNKNOWN }, first = world("server", refused), id = await first.review();
  assert.equal((await first.actions.confirmWalletUsdcWithdrawal(id)).pending, true);
  refused.status = "FAILED";
  assert.deepEqual(shown(await first.actions.checkWalletUsdcWithdrawal(id)), [false, undefined]);
  assert.equal((await again(first.actions)).ok, true);

  const net: Net = { ...UNKNOWN, unknownToHorizon: true }, { actions, reviews, review } = world("server", net), late = await review();
  assert.equal((await actions.confirmWalletUsdcWithdrawal(late)).pending, true);
  const end = Number((TransactionBuilder.fromXDR(reviews()[0].transaction_xdr as string, Networks.TESTNET) as Transaction).timeBounds!.maxTime);
  for (const closed of [end, end + 60, end + 299]) {
    net.closed = closed;
    assert.deepEqual(shown(await actions.checkWalletUsdcWithdrawal(late)), [false, true], `still unknown ${closed - end} s after`);
    assert.equal((await again(actions)).pending, true);
  }
  // Horizon that does not say "not found" itself says nothing about it.
  net.closed = end + 301; net.unknownToHorizon = false;
  assert.equal((await again(actions)).pending, true);
  net.unknownToHorizon = true;
  assert.equal((await again(actions)).ok, true, "the server settles it itself, whoever asks");
  assert.deepEqual(shown(await actions.checkWalletUsdcWithdrawal(late)), [false, undefined]);
});

test("a Confirm that never arrived is ended by the check, so it can send nothing afterwards", async () => {
  const { actions, review } = world("server"), id = await review(), before = sent.length;
  assert.deepEqual(shown(await actions.checkWalletUsdcWithdrawal(id)), [false, undefined]);
  assert.deepEqual(shown(await actions.confirmWalletUsdcWithdrawal(id)), [false, undefined]);
  // Closing the review is no payment to wait for either.
  const closed = await review();
  assert.equal((await actions.cancelWalletUsdcWithdrawal(closed)).ok, true);
  assert.equal((await again(actions)).ok, true);
  assert.equal(await actions.checkWalletUsdcWithdrawal(randomUUID()), null, "another account's review says nothing here");
  assert.equal(sent.length, before);
});

test("two confirmed at the same moment send at most one, and nothing is sent when the earlier ones cannot be read", async () => {
  const race = world("server", { ...UNKNOWN }), pair = [await race.review(), await race.review("7")];
  let before = sent.length;
  const answers = await Promise.all(pair.map(id => race.actions.confirmWalletUsdcWithdrawal(id)));
  assert.ok(answers.every(answer => !answer.ok && answer.pending)); assert.ok(sent.length - before <= 1, `${sent.length - before} sent`);

  const net: Net = { status: "SUCCESS" }, { actions, review } = world("server", net), id = await review();
  before = sent.length; net.down = true;
  assert.equal((await again(actions)).ok, false);
  const refused = await actions.confirmWalletUsdcWithdrawal(id);
  assert.deepEqual([refused.ok, refused.pending, sent.length], [false, undefined, before]);
  net.down = false;
  assert.equal((await again(actions)).ok, true, "what was not sent keeps nobody waiting");
});
