// The 20 USDC referral payout (lib/server/referralPayouts.ts) characterized end to end on a memory Supabase and a fake
// Testnet. PR-14 moves its treasury plumbing (config, lease, status reads, envelope check) into the shared
// lib/server/usdcTreasury.ts, which the 100 USDC grant also uses. These cases pin the referral behaviour so that move
// changes nothing: the same statuses, rows, lease and envelopes, before and after.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { createMemorySupabase, createTestnet, loadModule, plain, UNITS, USDC_ISSUER, type FakeTestnet, type MemorySupabase } from "./usdc-treasury-fixture.mts";

type Result = { status: string; hash?: string | null };
type ReferralModule = { claimReferralReward(): Promise<Result>; setupReferralUsdcTrustline(): Promise<Result> };

const OWNER = "00000000-0000-4000-8000-0000000000a1";
const USDC = new Asset("USDC", USDC_ISSUER);
const ready = { status: "ready", progressStatus: "ready", qualifiedCount: 10, rewardStatus: null, usdcTrustline: true };

function harness(options: { referral?: Record<string, unknown>; env?: Record<string, string>; owner?: string | null; treasuryUsdc?: bigint; recipient?: "trustline" | "unauthorized" | "none" | "missing"; hidden?: boolean } = {}) {
  const net = createTestnet();
  const db = createMemorySupabase();
  const treasury = Keypair.random();
  const user = Keypair.random();
  net.account(treasury.publicKey(), { usdc: net.usdcLine({ balance: options.treasuryUsdc ?? 1_000n * UNITS }), subentries: 1 });
  const recipient = options.recipient ?? "trustline";
  if (recipient !== "missing") net.account(user.publicKey(), recipient === "none" ? {} : { usdc: net.usdcLine({ authorized: recipient !== "unauthorized" }), subentries: 1 });
  db.memory.rows("wallets").push({ user_id: OWNER, public_key: user.publicKey(), secret_cipher: "fixture" });
  const env = options.env ?? { REFERRAL_REWARD_TREASURY_SECRET: treasury.secret(), REFERRAL_REWARD_TREASURY_PUBLIC: treasury.publicKey() };
  const globals = { fetch: net.fetch, process: { env } };
  const common = { "server-only": {}, "node:crypto": { randomUUID }, "@stellar/stellar-sdk": net.sdk, "@/lib/supabase/admin": { createSupabaseAdmin: () => db } };
  const dependencies: Record<string, unknown> = {
    ...common,
    "@/lib/referral": { REFERRAL_HIDDEN: options.hidden ?? false },
    "@/lib/server/referrals": { async readOwnReferral() { return { ...ready, ...options.referral }; } },
    "@/lib/server/userWallet": {
      async currentUserId() { return options.owner === undefined ? OWNER : options.owner; },
      async getAuthenticatedSigner(expected?: string) { assert.equal(expected, OWNER); return { publicKey: user.publicKey(), secret: user.secret(), demo: false }; },
    },
  };
  // After PR-14 the referral flow imports the shared treasury module; before it, the file does not exist.
  if (existsSync(new URL("../lib/server/usdcTreasury.ts", import.meta.url)))
    dependencies["@/lib/server/usdcTreasury"] = loadModule("../lib/server/usdcTreasury.ts", common, globals);
  const api = loadModule<ReferralModule>("../lib/server/referralPayouts.ts", dependencies, globals);
  return { api, net, db, treasury, user };
}

const payoutRow = (db: MemorySupabase) => db.memory.rows("referral_reward_payouts")[0] as Record<string, unknown> | undefined;
const lock = (db: MemorySupabase) => db.memory.rows("referral_reward_treasury_lock")[0] as Record<string, unknown>;

/** A saved payout envelope, built the way the flow builds it. */
function savedEnvelope(net: FakeTestnet, treasury: Keypair, destination: string, overrides: { maxTime?: number; amount?: string } = {}) {
  const source = net.accounts.get(treasury.publicKey())!;
  const builder = new TransactionBuilder(new Account(treasury.publicKey(), source.sequence.toString()), { fee: "100", networkPassphrase: Networks.TESTNET,
    ...(overrides.maxTime !== undefined ? { timebounds: { minTime: 0, maxTime: overrides.maxTime } } : {}) })
    .addOperation(Operation.payment({ destination, asset: USDC, amount: overrides.amount ?? "20.0000000" }));
  const tx = (overrides.maxTime !== undefined ? builder : builder.setTimeout(120)).build();
  tx.sign(treasury);
  return { tx, hash: Buffer.from(tx.hash()).toString("hex"), xdr: tx.toXDR() };
}
function submittedRow(db: MemorySupabase, h: ReturnType<typeof harness>, envelope: ReturnType<typeof savedEnvelope>) {
  db.memory.rows("referral_reward_payouts").push({ owner_id: OWNER, network: "testnet", amount_stroops: "200000000", qualified_invites: 10,
    status: "submitted", treasury_public_key: h.treasury.publicKey(), recipient_wallet: h.user.publicKey(), transaction_hash: envelope.hash,
    transaction_xdr: envelope.xdr, lease_token: null, lease_until: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
}

test("gates: unauthenticated, unready progress, under ten invites, no trustline, and no or mismatched treasury keys", async () => {
  assert.deepEqual(plain(await harness({ owner: null }).api.claimReferralReward()), { status: "unauthenticated" });
  assert.deepEqual(plain(await harness({ referral: { status: "unavailable" } }).api.claimReferralReward()), { status: "unavailable" });
  assert.deepEqual(plain(await harness({ referral: { progressStatus: "unavailable" } }).api.claimReferralReward()), { status: "unavailable" });
  assert.deepEqual(plain(await harness({ referral: { qualifiedCount: 9 } }).api.claimReferralReward()), { status: "not_eligible" });
  assert.deepEqual(plain(await harness({ referral: { usdcTrustline: false } }).api.claimReferralReward()), { status: "trustline_required" });
  assert.deepEqual(plain(await harness({ env: {} }).api.claimReferralReward()), { status: "treasury_unconfigured" });
  const other = Keypair.random();
  assert.deepEqual(plain(await harness({ env: { REFERRAL_REWARD_TREASURY_SECRET: other.secret(), REFERRAL_REWARD_TREASURY_PUBLIC: Keypair.random().publicKey() } })
    .api.claimReferralReward()), { status: "treasury_unconfigured" });
  const missing = harness({ recipient: "none" });
  assert.deepEqual(plain(await missing.api.claimReferralReward()), { status: "trustline_required" });
  assert.equal(payoutRow(missing.db), undefined, "nothing is recorded before the recipient can receive");
});

test("a claim saves the signed 20 USDC envelope as submitted before submitting it, then records paid and frees the lease", async () => {
  const h = harness();
  let seenAtSubmit: Record<string, unknown> | undefined;
  h.net.onSubmit(tx => {
    seenAtSubmit = { ...payoutRow(h.db) };
    assert.equal(seenAtSubmit.transaction_hash, Buffer.from(tx.hash()).toString("hex"));
    assert.ok(lock(h.db).lease_token, "the treasury lease is held while submitting");
  });
  const result = await h.api.claimReferralReward();
  assert.equal(result.status, "paid");
  assert.equal(seenAtSubmit?.status, "submitted");
  const row = payoutRow(h.db)!;
  assert.equal(row.status, "paid");
  assert.equal(row.transaction_hash, result.hash);
  assert.equal(row.recipient_wallet, h.user.publicKey());
  assert.equal(row.treasury_public_key, h.treasury.publicKey());
  assert.equal(row.lease_token, null);
  assert.equal(lock(h.db).lease_token, null);
  assert.equal(lock(h.db).lease_until, null);
  const tx = h.net.parse(String(row.transaction_xdr));
  assert.equal(tx.source, h.treasury.publicKey());
  assert.equal(tx.fee, "100");
  assert.equal(tx.memo.type, "none");
  assert.equal(tx.signatures.length, 1);
  assert.equal(tx.operations.length, 1);
  assert.deepEqual(plain(tx.operations[0]), { type: "payment", destination: h.user.publicKey(), asset: { code: "USDC", issuer: USDC_ISSUER }, amount: "20.0000000" });
  assert.equal(Number(tx.timeBounds!.maxTime) - Math.floor(Date.now() / 1000) <= 120, true);
  assert.equal(h.net.accounts.get(h.user.publicKey())!.usdc!.balance, 20n * UNITS);
  assert.deepEqual(h.net.submissions.map(item => item.hash), [result.hash]);
  // A second claim reads the paid row and touches nothing.
  const calls = h.net.calls.length;
  assert.deepEqual(plain(await h.api.claimReferralReward()), { status: "paid", hash: result.hash });
  assert.equal(h.net.calls.length, calls);
});

test("a held treasury lease answers busy and builds nothing; an unfunded treasury puts the row back to pending and frees the lease", async () => {
  const busy = harness();
  Object.assign(lock(busy.db), { lease_token: randomUUID(), lease_until: new Date(Date.now() + 60_000).toISOString() });
  assert.deepEqual(plain(await busy.api.claimReferralReward()), { status: "busy" });
  assert.equal(payoutRow(busy.db)!.status, "pending");
  assert.equal(busy.net.submissions.length, 0);

  const poor = harness({ treasuryUsdc: 19n * UNITS });
  assert.deepEqual(plain(await poor.api.claimReferralReward()), { status: "treasury_unfunded" });
  assert.equal(payoutRow(poor.db)!.status, "pending");
  assert.equal(payoutRow(poor.db)!.lease_token, null);
  assert.equal(lock(poor.db).lease_token, null);
  assert.equal(poor.net.submissions.length, 0);
});

test("the recipient check reads a USDC line whether or not Circle authorized it (unchanged referral rule)", async () => {
  const h = harness({ recipient: "unauthorized" });
  const result = await h.api.claimReferralReward();
  // The line exists, so the payout is built and submitted; the network refuses it and the row is failed.
  assert.equal(h.net.submissions.length, 1);
  assert.equal(result.status, "failed");
  assert.equal(payoutRow(h.db)!.status, "failed");
});

test("a submitted row is reconciled by hash: success → paid, failed → failed, lost response → paid, no second payment", async () => {
  for (const [label, prepare, expected] of [
    ["landed", (h: ReturnType<typeof harness>, e: ReturnType<typeof savedEnvelope>) => { h.net.land(e.tx); }, "paid"],
    ["failed on chain", (h: ReturnType<typeof harness>, e: ReturnType<typeof savedEnvelope>) => {
      h.net.accounts.get(h.treasury.publicKey())!.usdc!.balance = 0n; h.net.land(e.tx); }, "failed"],
  ] as const) {
    const h = harness();
    const envelope = savedEnvelope(h.net, h.treasury, h.user.publicKey());
    submittedRow(h.db, h, envelope);
    prepare(h, envelope);
    assert.deepEqual(plain(await h.api.claimReferralReward()), { status: expected, hash: envelope.hash }, label);
    assert.equal(payoutRow(h.db)!.status, expected, label);
    assert.equal(h.net.submissions.length, 0, `${label}: nothing is resubmitted`);
  }
  const lost = harness();
  lost.net.state.submitMode = "apply-lose-response";
  const result = await lost.api.claimReferralReward();
  assert.deepEqual(plain(result), { status: "paid", hash: lost.net.submissions[0].hash });
  assert.equal(lost.net.submissions.length, 1);
});

test("a missing envelope is resubmitted unchanged while valid, and left pending (never rebuilt) once expired", async () => {
  const h = harness();
  const envelope = savedEnvelope(h.net, h.treasury, h.user.publicKey());
  submittedRow(h.db, h, envelope);
  assert.deepEqual(plain(await h.api.claimReferralReward()), { status: "paid", hash: envelope.hash });
  assert.deepEqual(h.net.submissions.map(item => item.xdr), [envelope.xdr], "the identical saved envelope");
  assert.equal(lock(h.db).lease_token, null);

  const expired = harness();
  const old = savedEnvelope(expired.net, expired.treasury, expired.user.publicKey(), { maxTime: Math.floor(Date.now() / 1000) - 10 });
  submittedRow(expired.db, expired, old);
  assert.deepEqual(plain(await expired.api.claimReferralReward()), { status: "pending", hash: old.hash });
  assert.equal(payoutRow(expired.db)!.status, "submitted");
  assert.equal(expired.net.submissions.length, 0);

  const dropped = harness();
  dropped.net.state.submitMode = "drop";
  const first = await dropped.api.claimReferralReward();
  assert.equal(first.status, "pending");
  assert.equal(payoutRow(dropped.db)!.status, "submitted");
  // The lease is left to expire after an unknown outcome, as before.
  assert.ok(lock(dropped.db).lease_token);
});

test("a saved envelope that does not match its row is never submitted", async () => {
  for (const tamper of ["amount", "destination", "hash"] as const) {
    const h = harness();
    const envelope = tamper === "amount" ? savedEnvelope(h.net, h.treasury, h.user.publicKey(), { amount: "21" })
      : tamper === "destination" ? savedEnvelope(h.net, h.treasury, Keypair.random().publicKey())
        : savedEnvelope(h.net, h.treasury, h.user.publicKey());
    submittedRow(h.db, h, envelope);
    if (tamper === "hash") payoutRow(h.db)!.transaction_hash = "f".repeat(64);
    const result = await h.api.claimReferralReward();
    assert.equal(result.status, "unavailable", tamper);
    assert.equal(h.net.submissions.length, 0, tamper);
    assert.equal(payoutRow(h.db)!.status, "submitted", tamper);
  }
});

// Owner, 22 Dec 2026: inviting friends is hidden for now, so the server refuses too, whatever an old page still sends.
test("while referral is hidden no claim or trustline starts, and a payout already signed is still settled", async () => {
  const claim = harness({ hidden: true });
  assert.deepEqual(plain(await claim.api.claimReferralReward()), { status: "unavailable" });
  assert.equal(payoutRow(claim.db), undefined, "no payout row is created");
  assert.equal(claim.net.submissions.length, 0);
  const line = harness({ hidden: true, recipient: "none", referral: { usdcTrustline: false } });
  assert.deepEqual(plain(await line.api.setupReferralUsdcTrustline()), { status: "unavailable" });
  assert.equal(line.net.submissions.length, 0);

  const signed = harness({ hidden: true });
  const envelope = savedEnvelope(signed.net, signed.treasury, signed.user.publicKey());
  submittedRow(signed.db, signed, envelope);
  signed.net.land(envelope.tx);
  assert.deepEqual(plain(await signed.api.claimReferralReward()), { status: "paid", hash: envelope.hash });
  assert.equal(signed.net.submissions.length, 0);
});

test("the explicit referral trustline step signs one changeTrust with the user's own wallet", async () => {
  const h = harness({ recipient: "none", referral: { usdcTrustline: false } });
  assert.deepEqual(plain(await h.api.setupReferralUsdcTrustline()), { status: "trustline_ready" });
  assert.equal(h.net.submissions.length, 1);
  const tx = h.net.parse(h.net.submissions[0].xdr);
  assert.equal(tx.source, h.user.publicKey());
  assert.deepEqual(tx.operations.map(op => op.type), ["changeTrust"]);
  assert.ok(h.net.accounts.get(h.user.publicKey())!.usdc);
  // Already there: no transaction.
  assert.deepEqual(plain(await h.api.setupReferralUsdcTrustline()), { status: "trustline_ready" });
  assert.equal(h.net.submissions.length, 1);
  assert.deepEqual(plain(await harness({ recipient: "missing" }).api.setupReferralUsdcTrustline()), { status: "wallet_not_ready" });
  assert.deepEqual(plain(await harness({ referral: { qualifiedCount: 3 } }).api.setupReferralUsdcTrustline()), { status: "not_eligible" });
  assert.deepEqual(plain(await harness({ owner: null }).api.setupReferralUsdcTrustline()), { status: "unauthenticated" });
});
