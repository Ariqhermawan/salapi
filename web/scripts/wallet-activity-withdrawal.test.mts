import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
import { StrKey } from "@stellar/stellar-sdk";
import type { WalletActivityItem } from "../lib/wallet-activity.ts";

const address = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
const recipient = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 8));
const ownerId = "123e4567-e89b-42d3-a456-426614174000";
const hash = "a".repeat(64);
const usdcHash = "b".repeat(64);
const base = (overrides: Partial<WalletActivityItem> = {}): WalletActivityItem => ({
  id: "100:payment", hash, createdAt: "2026-10-06T13:29:22Z", direction: "sent", amountStroops: "10000000",
  counterparty: recipient, kind: "payment", asset: { code: "XLM", issuer: null, contractId: null, decimals: 7, network: "testnet" },
  fee: { status: "unavailable" }, ...overrides,
});
const usdcExports = appRequire()<typeof import("../lib/usdc.ts")>("@/lib/usdc");
const feeWallet = usdcExports.USDC_WITHDRAWAL_FEE_WALLET;
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function loadTags(options: { rows?: unknown[]; writeError?: unknown; readError?: unknown } = {}) {
  const calls: { table?: string; upsert?: unknown; onConflict?: string; filters: Array<[string, string, unknown]> } = { filters: [] };
  const query = {
    upsert(value: unknown, config: { onConflict?: string }) {
      calls.upsert = value; calls.onConflict = config.onConflict;
      return Promise.resolve({ error: options.writeError ?? null });
    },
    select(columns: string) { assert.equal(columns, "transaction_hash"); return this; },
    eq(column: string, value: string) { calls.filters.push(["eq", column, value]); return this; },
    in(column: string, values: string[]) {
      calls.filters.push(["in", column, values]);
      return Promise.resolve({ data: options.rows ?? [], error: options.readError ?? null });
    },
  };
  const load = appRequire({ stubs: { "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) { calls.table = table; return query; } }) } } });
  return { api: load<{
    recordWalletWithdrawalLabel(input: { ownerId: string; walletAddress: string; hash: string }): Promise<boolean>;
    attachConfirmedWalletWithdrawals(ownerId: string, walletAddress: string, items: WalletActivityItem[]): Promise<WalletActivityItem[]>;
  }>("@/lib/server/walletActivityWithdrawal"), calls };
}

test("only a valid owner, wallet and returned withdrawal hash can be stored as a wallet withdrawal", async () => {
  const fixture = loadTags();
  assert.equal(await fixture.api.recordWalletWithdrawalLabel({ ownerId, walletAddress: address, hash: hash.toUpperCase() }), true);
  assert.equal(fixture.calls.table, "wallet_activity_withdrawals");
  assert.deepEqual(plain(fixture.calls.upsert), { owner_id: ownerId, wallet_address: address, transaction_hash: hash });
  assert.equal(fixture.calls.onConflict, "owner_id,wallet_address,transaction_hash");
  const savedPayload = fixture.calls.upsert;
  assert.equal(await fixture.api.recordWalletWithdrawalLabel({ ownerId: "not-an-owner", walletAddress: address, hash }), false);
  assert.equal(await fixture.api.recordWalletWithdrawalLabel({ ownerId, walletAddress: recipient, hash: "bad-hash" }), false);
  assert.equal(fixture.calls.upsert, savedPayload);

  const unavailable = loadTags({ writeError: Error("migration not installed") });
  assert.equal(await unavailable.api.recordWalletWithdrawalLabel({ ownerId, walletAddress: address, hash }), false);
});

test("only the recipient leg of a tagged USDC withdrawal is classified as a wallet withdrawal", async () => {
  const fixture = loadTags({ rows: [{ transaction_hash: hash.toUpperCase() }, { transaction_hash: usdcHash.toUpperCase() }, { transaction_hash: "not-a-hash" }] });
  const sent = base();
  const received = base({ id: "100:received", direction: "received" });
  const token = base({ id: "100:usdc", hash: usdcHash, asset: { code: "USDC", issuer: "issuer", contractId: "sac", decimals: 7, network: "testnet" } });
  const fee = base({ id: "101:usdc-fee", hash: usdcHash, counterparty: feeWallet, amountStroops: "2500000", asset: token.asset });
  const olderFee = { ...fee, id: "102:usdc-fee", counterparty: usdcExports.SALAPI_FORMER_FEE_WALLET! };
  const toFormer = { ...olderFee, id: "103:usdc", amountStroops: "10000000" };
  const alreadyContextual = base({ id: "101:donation", context: { type: "campaign-donation", contractId: "contract", referenceId: "7", title: null } });
  const tagged = await fixture.api.attachConfirmedWalletWithdrawals(ownerId, address, [sent, received, token, fee, alreadyContextual, olderFee, toFormer]);
  assert.deepEqual(plain(tagged[0].context), { type: "wallet-withdrawal", referenceId: null, title: null });
  assert.equal(tagged[1].context, undefined);
  assert.deepEqual(plain(tagged[2].context), { type: "wallet-withdrawal", referenceId: null, title: null });
  assert.equal(tagged[3].context, undefined);
  assert.deepEqual(tagged[4].context, alreadyContextual.context);
  assert.equal(tagged[5].context, undefined, "a fee paid before 25 Dec 2026 went to the former fee wallet");
  assert.equal(tagged[6].context?.type, "wallet-withdrawal", "a withdrawal to that wallet itself is one");
  assert.deepEqual(plain(fixture.calls.filters), [
    ["eq", "owner_id", ownerId], ["eq", "wallet_address", address], ["in", "transaction_hash", [hash, usdcHash]],
  ]);

  const unavailable = loadTags({ readError: Error("offline") });
  assert.deepEqual(await unavailable.api.attachConfirmedWalletWithdrawals(ownerId, address, [sent]), [sent]);
});

test("USDC withdrawal action saves a label for confirmed or pending hashes, but not a failed submission", async () => {
  const usdc = usdcExports;
  const intent = { id: "intent", action: "wallet_usdc_withdrawal", ownerId, walletAddress: address, transactionXdr: "xdr", feeStroops: "100", expiresAt: "2026-11-28T00:00:00.000Z",
    payload: { network: "Testnet", assetCode: usdc.STELLAR_TESTNET_USDC.code, assetIssuer: usdc.STELLAR_TESTNET_USDC.issuer, sender: address, recipient,
      feeDestination: feeWallet, amountUnits: "10000000", feeUnits: "2500000", memoType: "text", memo: "104729" } };
  async function invoke(submission: unknown) {
    const calls: unknown[] = [];

    const load = appRequire({ stubs: {
      "@/lib/server/stellar": { async submitPreparedUsdcPaymentAs(...args: unknown[]) { calls.push(["submit", ...args]); return submission; }, txLink: (value: string) => `https://stellar.expert/explorer/testnet/tx/${value}` },
      "@/lib/server/userWallet": { async getConfirmSigning(review: { ownerId: string }) { calls.push(["signer", review.ownerId]); return { publicKey: address, signing: "test-secret" }; } },
      "@/lib/server/confirmationIntent": { async consumeConfirmationIntent(id: string, action: string) { calls.push(["consume", id, action]); return intent; },
        async unsettledConfirmationIntents() { return []; }, async settleConfirmationIntent(id: string, landed: boolean) { calls.push(["settle", id, landed]); },
        createConfirmationIntent() { throw Error("unexpected create"); }, cancelConfirmationIntent() { throw Error("unexpected cancel"); }, getConfirmationWallet() { throw Error("unexpected wallet"); } },
      "@/lib/server/walletActivityWithdrawal": { async recordWalletWithdrawalLabel(input: unknown) { calls.push(["label", input]); return true; } },
    } });
    return { api: load<{ confirmWalletUsdcWithdrawal(id: string): Promise<Record<string, unknown>> }>("@/app/usdc-wallet-actions"), calls };
  }

  const confirmed = await invoke({ ok: true, hash });
  const done = plain(await confirmed.api.confirmWalletUsdcWithdrawal("intent"));
  assert.equal(done.ok, true); assert.equal(done.hash, hash); assert.equal(done.activityLabelSaved, true);
  assert.deepEqual(plain(confirmed.calls.filter(call => Array.isArray(call) && call[0] === "consume")), [["consume", "intent", "wallet_usdc_withdrawal"]]);
  assert.deepEqual(plain(confirmed.calls.filter(call => Array.isArray(call) && call[0] === "label")), [["label", { ownerId, walletAddress: address, hash }]]);
  assert.deepEqual(confirmed.calls.filter(call => Array.isArray(call) && call[0] === "settle"), [["settle", "intent", true]]);

  const uncertain = await invoke({ ok: false, pending: true, hash });
  const pending = plain(await uncertain.api.confirmWalletUsdcWithdrawal("intent"));
  assert.equal(pending.ok, false); assert.equal(pending.pending, true); assert.equal(pending.activityLabelSaved, true);
  assert.deepEqual(plain(uncertain.calls.filter(call => Array.isArray(call) && call[0] === "label")), [["label", { ownerId, walletAddress: address, hash }]]);
  assert.deepEqual(uncertain.calls.filter(call => Array.isArray(call) && call[0] === "settle"), [], "still to be found again");

  for (const submission of [{ ok: false, hash }]) {
    const notConfirmed = await invoke(submission);
    const result = await notConfirmed.api.confirmWalletUsdcWithdrawal("intent");
    assert.equal(result.ok, false);
    assert.equal(notConfirmed.calls.some(call => Array.isArray(call) && call[0] === "label"), false);
    assert.deepEqual(notConfirmed.calls.filter(call => Array.isArray(call) && call[0] === "settle"), [["settle", "intent", false]]);
  }
});
