// The 100 Testnet USDC grant (lib/server/usdcGrants.ts; DESIGN.md §1.6 and PR-14; CRITIQUE [C5] [C6] [C7] [C27] [C28]
// [C29] [C30]). The real state machine and the real shared treasury module run against a memory Supabase that enforces
// the usdc_grants constraints and a fake Testnet that applies what is submitted. No network, no database, no keys
// beyond random Testnet key pairs made here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { walletCopy, walletMessage, walletText } from "../lib/i18n/wallet-parity.ts";
import { Account, Asset, Keypair, Networks, Operation, StrKey, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import * as money from "../lib/money.ts";
import {
  createMemorySupabase, createTestnet, FRIENDBOT, loadModule, plain, UNITS, USDC_ISSUER, USDC_SAC,
} from "./usdc-treasury-fixture.mts";
import { instantTapStub } from "./instant-taps-stubs.mts";

type GrantResult = { status: string; hash?: string | null; skipReason?: string };
type GrantsModule = {
  USDC_GRANT_UNITS: bigint;
  usdcGrantMode(): "off" | "signup";
  provisionUsdcGrant(userId: string, origin: string): Promise<GrantResult>;
  rememberGrantIdentity(admin: unknown, userId: string): Promise<void>;
  usdcGrantStatusFor(userId: string): Promise<string>;
  claimUsdcGrantFor(userId: string): Promise<string>;
  sweepUsdcGrants(): Promise<{ ok: true; mode: string; processed: number; results: Record<string, number> } | null>;
  readUsdcGrantHealth(): Promise<unknown>;
  validGrantEnvelope(xdr: string, hash: string, treasury: string, user: string, withTrustline: boolean): Transaction | null;
  signSponsoredGrantAsUser(xdr: string, treasury: string, user: { publicKey: string; secret: string }, now?: bigint): Transaction | null;
  grantFeePerOperation(): Promise<bigint | null>;
};
type TreasuryModule = { acquireTreasuryLease(admin: unknown, token: string): Promise<boolean> };

const USDC = new Asset("USDC", USDC_ISSUER);
const SINCE = "2026-12-01T00:00:00.000Z";
const NEW_WALLET = "2026-12-05T08:00:00.000Z";
const OLD_WALLET = "2026-11-20T08:00:00.000Z";
const now = () => Math.floor(Date.now() / 1000);
const hex = (tx: Transaction) => Buffer.from(tx.hash()).toString("hex");

type UserAccount = "native" | "trustline" | "unauthorized" | "full" | "missing";

function harness(options: { env?: Record<string, string | undefined>; treasuryUsdc?: bigint; treasuryXlm?: bigint; treasurySponsoring?: number } = {}) {
  const net = createTestnet();
  const db = createMemorySupabase();
  const treasury = Keypair.random();
  net.account(treasury.publicKey(), { usdc: net.usdcLine({ balance: options.treasuryUsdc ?? 16_000n * UNITS }),
    native: options.treasuryXlm ?? 7_100n * UNITS, subentries: 1, numSponsoring: options.treasurySponsoring ?? 0 });
  const env: Record<string, string | undefined> = {
    USDC_GRANT_MODE: "signup", USDC_GRANT_SINCE: SINCE,
    REFERRAL_REWARD_TREASURY_SECRET: treasury.secret(), REFERRAL_REWARD_TREASURY_PUBLIC: treasury.publicKey(),
    ...options.env,
  };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
  const wallets = new Map<string, { keypair: Keypair; createdAt: string; undecryptable?: boolean }>();
  const calls = { signers: 0, friendbot: 0 };
  const globals = { fetch: net.fetch, process: { env } };
  const common = { "server-only": {}, "node:crypto": { randomUUID }, "@stellar/stellar-sdk": net.sdk, "@/lib/supabase/admin": { createSupabaseAdmin: () => db } };
  const usdcLib = loadModule("../lib/usdc.ts", { "./wallet-activity": { USDC_TESTNET_ISSUER: USDC_ISSUER, USDC_TESTNET_SAC: USDC_SAC } });
  const usdcWallet = loadModule("../lib/server/usdcWallet.ts", { "server-only": {}, "@stellar/stellar-sdk": net.sdk, "@/lib/money": money, "@/lib/usdc": usdcLib }, globals);
  const available = loadModule("../lib/available-balance.ts", { "./money": money });
  const treasuryModule = loadModule<TreasuryModule>("../lib/server/usdcTreasury.ts", common, globals);
  const api = loadModule<GrantsModule>("../lib/server/usdcGrants.ts", {
    ...common,
    "@/lib/available-balance": available,
    "@/lib/server/usdcWallet": usdcWallet,
    "@/lib/server/usdcTreasury": treasuryModule,
    "@/lib/server/walletCrypto": { keyedFingerprint: (purpose: string, value: string) => createHash("sha256").update(`${purpose}|${value}`).digest("hex") },
    "@/lib/server/userWallet": { async loadCustodialSigner(userId: string) {
      calls.signers++;
      const wallet = wallets.get(userId);
      if (!wallet) return { ok: false, reason: "no_wallet" };
      if (wallet.undecryptable) throw new Error("Fixture: the wallet secret could not be decrypted");
      return { ok: true, signer: { publicKey: wallet.keypair.publicKey(), secret: wallet.keypair.secret(), demo: false }, createdAt: wallet.createdAt };
    },
    // Sign-in's account rule (sponsor with `on`, else Friendbot); this fixture creates it through the faucet.
    async ensureWalletAccount(signer: { publicKey: string; secret: string }) {
      calls.friendbot++;
      assert.equal(Keypair.fromSecret(signer.secret).publicKey(), signer.publicKey, "the grant passes the wallet's own signer");
      await net.fetch(`${FRIENDBOT}/?addr=${signer.publicKey}`);
      return net.accounts.get(signer.publicKey)!.native;
    } },
  }, globals);

  function user(fields: { google?: string; createdAt?: string; account?: UserAccount; anonymous?: boolean; bannedUntil?: string; wallet?: boolean; undecryptable?: boolean } = {}) {
    const id = randomUUID();
    const keypair = Keypair.random();
    db.memory.addUser(id, { is_anonymous: fields.anonymous ?? false, banned_until: fields.bannedUntil ?? null,
      identities: fields.google ? [{ provider: "google", id: fields.google, identity_data: { sub: fields.google } }] : [] });
    if (fields.wallet !== false) {
      const createdAt = fields.createdAt ?? NEW_WALLET;
      wallets.set(id, { keypair, createdAt, undecryptable: fields.undecryptable });
      db.memory.rows("wallets").push({ user_id: id, public_key: keypair.publicKey(), secret_cipher: "fixture", created_at: createdAt });
    }
    const account = fields.account ?? "native";
    if (account !== "missing") net.account(keypair.publicKey(), {
      native: 10_000n * UNITS, subentries: account === "native" ? 0 : 1,
      usdc: account === "native" ? null : net.usdcLine(account === "unauthorized" ? { authorized: false }
        : account === "full" ? { limit: 150n * UNITS, balance: 60n * UNITS } : { balance: 5n * UNITS }),
    });
    return { id, keypair };
  }
  const grantRow = (id: string, epoch = 1) => db.memory.rows("usdc_grants").find(row => row.user_id === id && row.network_epoch === epoch) as Record<string, unknown> | undefined;
  const lock = () => db.memory.rows("referral_reward_treasury_lock")[0] as Record<string, unknown>;
  return { api, net, db, treasury, treasuryModule, env, calls, user, grantRow, lock };
}
type Harness = ReturnType<typeof harness>;

/** A grant envelope built and signed exactly as the module builds it, with chosen time bounds. */
function craft(h: Harness, userKey: Keypair, options: { withTrustline?: boolean; maxTime?: number; amount?: string; feePerOp?: string } = {}) {
  const withTrustline = options.withTrustline ?? true;
  const treasury = h.net.accounts.get(h.treasury.publicKey())!;
  const builder = new TransactionBuilder(new Account(h.treasury.publicKey(), treasury.sequence.toString()), {
    fee: options.feePerOp ?? "100", networkPassphrase: Networks.TESTNET,
    timebounds: { minTime: 0, maxTime: options.maxTime ?? now() + 120 },
  });
  if (withTrustline) builder.addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: userKey.publicKey() }))
    .addOperation(Operation.changeTrust({ asset: USDC, source: userKey.publicKey() }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: userKey.publicKey() }));
  builder.addOperation(Operation.payment({ destination: userKey.publicKey(), asset: USDC, amount: options.amount ?? "100" }));
  const tx = builder.build();
  tx.sign(h.treasury);
  if (withTrustline) tx.sign(userKey);
  return { tx, hash: hex(tx), xdr: tx.toXDR(), withTrustline };
}
function submittedRow(h: Harness, id: string, userKey: Keypair, envelope: ReturnType<typeof craft>, fields: Record<string, unknown> = {}) {
  h.db.memory.rows("usdc_grants").push({
    user_id: id, network_epoch: 1, wallet_public_key: userKey.publicKey(), network: "testnet", asset_issuer: USDC_ISSUER,
    amount_units: "1000000000", origin: "signup", status: "submitted", skip_reason: null, with_trustline: envelope.withTrustline,
    attempt: 0, treasury_public_key: h.treasury.publicKey(), transaction_hash: envelope.hash, transaction_xdr: envelope.xdr,
    previous_hashes: [], lease_token: null, lease_until: null, submitted_at: new Date().toISOString(),
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...fields,
  });
}

// ── Mode and the dark default ─────────────────────────────────────────────────────────────────────────────────────

test("USDC_GRANT_MODE is `signup` only when set exactly; unset, off and anything else are off", () => {
  for (const [value, mode] of [[undefined, "off"], ["off", "off"], ["", "off"], ["SIGNUP", "off"], ["backfill", "off"], ["signup", "signup"], [" signup ", "signup"]] as const)
    assert.equal(harness({ env: { USDC_GRANT_MODE: value } }).api.usdcGrantMode(), mode, String(value));
  // [C6] Only Production (or no Vercel at all, as in tests and scripts) may start grants.
  for (const [vercel, mode] of [["production", "signup"], ["preview", "off"], ["development", "off"], ["", "off"]] as const)
    assert.equal(harness({ env: { VERCEL_ENV: vercel } }).api.usdcGrantMode(), mode, vercel);
});

test("[C6] a Preview deployment builds nothing even with every grant variable set", async () => {
  const h = harness({ env: { VERCEL_ENV: "preview" } });
  const u = h.user();
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "off" });
  assert.equal(await h.api.sweepUsdcGrants(), null);
  assert.equal(h.net.submissions.length, 0);
  assert.deepEqual(h.db.memory.rows("usdc_grants"), []);
});

test("a row another run is preparing is left alone while its lease lasts, and taken over once it has passed", async () => {
  const h = harness();
  const u = h.user();
  const preparing = (leaseUntil: string | null) => {
    h.db.memory.rows("usdc_grants").splice(0);
    h.db.memory.rows("usdc_grants").push({ user_id: u.id, network_epoch: 1, wallet_public_key: u.keypair.publicKey(), network: "testnet",
      asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "signup", status: "preparing", skip_reason: null, with_trustline: null, attempt: 0,
      treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: leaseUntil ? randomUUID() : null,
      lease_until: leaseUntil, submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  };
  preparing(new Date(Date.now() + 60_000).toISOString());
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "pending" });
  assert.equal(h.net.submissions.length, 0);
  preparing(new Date(Date.now() - 1_000).toISOString());
  assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "paid");
});

test("dark by default: with the mode unset a new wallet gets no row, no read, no envelope, no Friendbot, and the screen reads nothing", async () => {
  const h = harness({ env: { USDC_GRANT_MODE: undefined } });
  const u = h.user({ account: "missing" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "off" });
  assert.deepEqual(h.db.memory.rows("usdc_grants"), []);
  assert.deepEqual(h.net.calls, [], "no Horizon, RPC or Friendbot call");
  assert.equal(h.calls.signers, 0, "no custodial key is decrypted");
  assert.equal(h.calls.friendbot, 0);
  const before = h.db.memory.queried().length;
  assert.equal(await h.api.usdcGrantStatusFor(u.id), "none");
  assert.equal(h.db.memory.queried().length, before, "the wallet screen's grant line reads nothing while grants are off");
  assert.equal(await h.api.sweepUsdcGrants(), null, "the cron answers 204");
  assert.deepEqual(h.db.memory.log(), [], "no database write at all");
});

test("[C5] off still reconciles a submitted row (in flight before a rollback) and only that: it never builds", async () => {
  const h = harness({ env: { USDC_GRANT_MODE: undefined } });
  const landed = h.user();
  const envelope = craft(h, landed.keypair);
  submittedRow(h, landed.id, landed.keypair, envelope);
  h.net.land(envelope.tx);
  const waiting = h.user();
  h.db.memory.rows("usdc_grants").push({ user_id: waiting.id, network_epoch: 1, wallet_public_key: waiting.keypair.publicKey(), network: "testnet",
    asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "signup", status: "pending", skip_reason: null, with_trustline: null, attempt: 0,
    treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: null, lease_until: null,
    submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date(Date.now() - 60_000).toISOString() });
  const sweep = await h.api.sweepUsdcGrants();
  assert.deepEqual(plain(sweep), { ok: true, mode: "off", processed: 1, results: { paid: 1 } });
  assert.equal(h.grantRow(landed.id)!.status, "paid");
  assert.equal(h.grantRow(waiting.id)!.status, "pending", "a pending row is not built in off");
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(waiting.id, "signup")), { status: "pending" });
  assert.equal(h.net.submissions.length, 0);
  assert.equal(await h.api.sweepUsdcGrants(), null, "204 again once nothing is submitted");

  // A dead envelope (expired, unknown to Horizon and RPC) is retired back to pending in off, never rebuilt.
  const dead = harness({ env: { USDC_GRANT_MODE: undefined } });
  const u = dead.user();
  const old = craft(dead, u.keypair, { maxTime: now() - 100 });
  submittedRow(dead, u.id, u.keypair, old);
  const result = await dead.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(result.status, "pending");
  assert.deepEqual(plain({ status: dead.grantRow(u.id)!.status, attempt: dead.grantRow(u.id)!.attempt, previous: dead.grantRow(u.id)!.previous_hashes }),
    { status: "pending", attempt: 1, previous: [old.hash] });
  assert.equal(dead.net.submissions.length, 0);
});

// ── The two envelope shapes ──────────────────────────────────────────────────────────────────────────────────────

test("a new wallet gets one atomic treasury-sourced 4-op envelope, saved as submitted before it is sent, and 100 USDC", async () => {
  const h = harness();
  const u = h.user();
  const userSequence = h.net.accounts.get(u.keypair.publicKey())!.sequence;
  let atSubmit: Record<string, unknown> | undefined;
  h.net.onSubmit(tx => {
    atSubmit = { ...h.grantRow(u.id) };
    assert.equal(atSubmit.transaction_hash, hex(tx));
    assert.equal(atSubmit.transaction_xdr, tx.toXDR());
    assert.ok(h.lock().lease_token, "the shared treasury lease is held while the grant is sent");
  });
  const result = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(result.status, "paid");
  assert.equal(atSubmit?.status, "submitted");
  assert.ok(atSubmit?.submitted_at);
  const row = h.grantRow(u.id)!;
  assert.deepEqual(plain({ status: row.status, origin: row.origin, epoch: row.network_epoch, withTrustline: row.with_trustline, attempt: row.attempt,
    previous: row.previous_hashes, treasury: row.treasury_public_key, wallet: row.wallet_public_key, lease: row.lease_token, hash: row.transaction_hash }),
  { status: "paid", origin: "signup", epoch: 1, withTrustline: true, attempt: 0, previous: [], treasury: h.treasury.publicKey(),
    wallet: u.keypair.publicKey(), lease: null, hash: result.hash });
  assert.equal(h.lock().lease_token, null, "the lease is released once the grant is confirmed");

  const tx = h.net.parse(String(row.transaction_xdr));
  assert.equal(tx.source, h.treasury.publicKey());
  assert.equal(tx.memo.type, "none");
  assert.equal(tx.fee, "400", "fee_stats p70 (100) × 4 operations");
  assert.ok(Number(tx.timeBounds!.maxTime) - now() <= 120);
  assert.equal(tx.signatures.length, 2);
  assert.deepEqual(plain(tx.operations), [
    { type: "beginSponsoringFutureReserves", sponsoredId: u.keypair.publicKey() },
    { source: u.keypair.publicKey(), type: "changeTrust", line: { code: "USDC", issuer: USDC_ISSUER }, limit: "922337203685.4775807" },
    { source: u.keypair.publicKey(), type: "endSponsoringFutureReserves" },
    { type: "payment", destination: u.keypair.publicKey(), asset: { code: "USDC", issuer: USDC_ISSUER }, amount: "100.0000000" },
  ]);
  const wallet = h.net.accounts.get(u.keypair.publicKey())!;
  assert.equal(wallet.usdc!.balance, 100n * UNITS);
  assert.equal(wallet.usdc!.sponsor, h.treasury.publicKey(), "the treasury sponsors the trustline reserve");
  assert.equal(wallet.numSponsored, 1);
  assert.equal(wallet.sequence, userSequence, "the user's sequence number never moves, so their open intents stay valid");
  assert.equal(h.net.accounts.get(h.treasury.publicKey())!.numSponsoring, 1);
  assert.equal(h.calls.friendbot, 0, "an existing account is never sent to Friendbot");
  // Paid is final: a second run reads the row and touches no network.
  const calls = h.net.calls.length;
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "paid", hash: result.hash });
  assert.equal(h.net.calls.length, calls);
});

test("one grant per Google account, also after Delete account; other people and a new epoch are not affected", async () => {
  const h = harness();
  const first = h.user({ google: "g-1" });
  assert.equal((await h.api.provisionUsdcGrant(first.id, "signup")).status, "paid");
  assert.equal(h.grantRow(first.id)!.identity_hmac, undefined, "a living account keeps no fingerprint");
  await h.api.rememberGrantIdentity(h.db, first.id);
  assert.match(String(h.grantRow(first.id)!.identity_hmac), /^[a-f0-9]{64}$/);

  const again = h.user({ google: "g-1" });
  assert.equal((await h.api.provisionUsdcGrant(again.id, "signup")).status, "skipped");
  assert.equal(h.grantRow(again.id)!.skip_reason, "ineligible_user", "a row, so the sweep moves on");
  assert.equal(h.net.accounts.get(again.keypair.publicKey())!.usdc, null);
  // An earlier grant still on its way decides nothing yet: no row now, and the answer comes once it has settled.
  h.net.state.submitMode = "drop";
  const early = h.user({ google: "g-3" }), late = h.user({ google: "g-3" });
  assert.equal(await h.api.claimUsdcGrantFor(early.id), "pending");
  await h.api.rememberGrantIdentity(h.db, early.id);
  assert.equal((await h.api.provisionUsdcGrant(late.id, "signup")).status, "unavailable");
  assert.equal(h.grantRow(late.id), undefined);
  h.net.state.submitMode = "apply";
  h.lock().lease_until = new Date(Date.now() - 1_000).toISOString();
  assert.equal(await h.api.claimUsdcGrantFor(early.id), "paid");
  assert.equal((await h.api.provisionUsdcGrant(late.id, "signup")).status, "skipped");
  for (const google of ["g-2", undefined]) assert.equal((await h.api.provisionUsdcGrant(h.user({ google }).id, "signup")).status, "paid");
  h.env.USDC_GRANT_EPOCH = "2";
  assert.equal((await h.api.provisionUsdcGrant(h.user({ google: "g-1" }).id, "signup")).status, "paid", "after a Testnet reset everyone starts again");
});

test("before its migration the grant works as it did; a read that fails otherwise pays nothing", async () => {
  for (const [code, status] of [["42703", "paid"], ["57014", "unavailable"]]) {
    const h = harness();
    const from = h.db.from;
    h.db.from = ((name: string) => {
      const query = from(name) as unknown as { eq(key: string, value: unknown): unknown };
      const eq = query.eq.bind(query);
      const failed: Record<string, unknown> = { then: (done: (value: unknown) => void) => done({ data: null, error: { message: "no", code } }) };
      for (const step of ["eq", "in", "neq", "limit", "abortSignal"]) failed[step] = () => failed;
      query.eq = (key, value) => key === "identity_hmac" ? failed : eq(key, value);
      return query;
    }) as unknown as typeof from;
    assert.equal((await h.api.provisionUsdcGrant(h.user({ google: "g-1" }).id, "signup")).status, status);
  }
  // Delete account writes the mark: a missing column is skipped, any other failure stops the deletion.
  const update = (code: string) => { const query = { update: () => query, eq: () => query, abortSignal: async () => ({ error: { message: "no", code } }) }; return query; };
  const h = harness(), id = h.user({ google: "g-1" }).id;
  const writes = (code: string) => ({ auth: h.db.auth, from: () => update(code) });
  await h.api.rememberGrantIdentity(writes("PGRST204"), id);
  await assert.rejects(h.api.rememberGrantIdentity(writes("57014"), id), /Grant rows unavailable/);
});

test("the shared treasury lease: held by the referral flow → busy and nothing built; the grant's own lease blocks a referral", async () => {
  const h = harness();
  const u = h.user();
  Object.assign(h.lock(), { lease_token: randomUUID(), lease_until: new Date(Date.now() + 60_000).toISOString() });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "busy" });
  assert.equal(h.grantRow(u.id)!.status, "pending");
  assert.equal(h.net.submissions.length, 0);
  // Once that lease has expired the grant takes it, and while it holds it the referral flow cannot.
  h.lock().lease_until = new Date(Date.now() - 1_000).toISOString();
  const referralAttempts: Promise<boolean>[] = [];
  h.net.onSubmit(() => { referralAttempts.push(h.treasuryModule.acquireTreasuryLease(h.db, randomUUID())); });
  assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "paid");
  assert.equal(await referralAttempts[0], false);
});

test("an authorized line with room gets the payment alone: one operation, the treasury's signature only", async () => {
  const h = harness();
  const u = h.user({ account: "trustline" });
  const result = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(result.status, "paid");
  const row = h.grantRow(u.id)!;
  assert.equal(row.with_trustline, false);
  const tx = h.net.parse(String(row.transaction_xdr));
  assert.deepEqual(tx.operations.map(op => op.type), ["payment"]);
  assert.equal(tx.signatures.length, 1, "the user's key signs nothing for the payment-only shape");
  assert.equal(tx.fee, "100");
  assert.equal(h.net.accounts.get(u.keypair.publicKey())!.usdc!.balance, 105n * UNITS);
});

test("[C27] the user's key signs only the exact sponsored 4-op shape, treasury-signed, with maxTime ≤ 120 s ahead", () => {
  const h = harness();
  const u = h.user();
  const signer = { publicKey: u.keypair.publicKey(), secret: u.keypair.secret() };
  const treasuryOnly = (envelope: ReturnType<typeof craft>) => {
    const tx = h.net.parse(envelope.xdr);
    tx.signatures.splice(1);
    return tx.toXDR();
  };
  const good = craft(h, u.keypair);
  const signed = h.api.signSponsoredGrantAsUser(treasuryOnly(good), h.treasury.publicKey(), signer);
  assert.ok(signed);
  assert.equal(signed.signatures.length, 2);
  assert.ok(h.api.validGrantEnvelope(signed.toXDR(), hex(signed), h.treasury.publicKey(), u.keypair.publicKey(), true));

  const refuse = (label: string, xdr: string, who = signer, at?: bigint) =>
    assert.equal(h.api.signSponsoredGrantAsUser(xdr, h.treasury.publicKey(), who, at), null, label);
  refuse("payment-only shape", craft(h, u.keypair, { withTrustline: false }).xdr);
  refuse("200 USDC", treasuryOnly(craft(h, u.keypair, { amount: "200" })));
  refuse("maxTime 5 minutes ahead", treasuryOnly(craft(h, u.keypair, { maxTime: now() + 300 })));
  refuse("fee above 10,000 stroops per operation", treasuryOnly(craft(h, u.keypair, { feePerOp: "10001" })));
  refuse("not signed by the treasury", (() => { const tx = h.net.parse(good.xdr); tx.signatures.splice(0); return tx.toXDR(); })());
  refuse("another wallet's secret", treasuryOnly(good), { publicKey: u.keypair.publicKey(), secret: Keypair.random().secret() });
  refuse("sponsoring a different account", treasuryOnly(craft(h, Keypair.random())), signer);
  // One field off: a memo, a non-default limit, an extra operation or another source.
  const variant = (edit: (builder: TransactionBuilder, user: string) => void) => {
    const treasury = h.net.accounts.get(h.treasury.publicKey())!;
    const builder = new TransactionBuilder(new Account(h.treasury.publicKey(), treasury.sequence.toString()), { fee: "100", networkPassphrase: Networks.TESTNET,
      timebounds: { minTime: 0, maxTime: now() + 100 } });
    edit(builder, u.keypair.publicKey());
    const tx = builder.build();
    tx.sign(h.treasury);
    return tx.toXDR();
  };
  const sponsored = (builder: TransactionBuilder, user: string, limit?: string) => builder
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: user }))
    .addOperation(Operation.changeTrust({ asset: USDC, source: user, ...(limit ? { limit } : {}) }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: user }))
    .addOperation(Operation.payment({ destination: user, asset: USDC, amount: "100" }));
  refuse("a memo", variant((builder, user) => { sponsored(builder, user).addMemo(h.net.sdk.Memo.text("hi")); }));
  refuse("a 1000 USDC limit", variant((builder, user) => { sponsored(builder, user, "1000"); }));
  refuse("an extra operation", variant((builder, user) => { sponsored(builder, user).addOperation(Operation.payment({ destination: user, asset: Asset.native(), amount: "1" })); }));
  refuse("the payment from another source", variant((builder, user) => {
    builder.addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: user }))
      .addOperation(Operation.changeTrust({ asset: USDC, source: user }))
      .addOperation(Operation.endSponsoringFutureReserves({ source: user }))
      .addOperation(Operation.payment({ destination: user, asset: USDC, amount: "100", source: user }));
  }));
  // A fully signed envelope is checked again before it is ever (re)submitted.
  assert.equal(h.api.validGrantEnvelope(good.xdr, good.hash, h.treasury.publicKey(), u.keypair.publicKey(), false), null, "shape must match the row");
  assert.equal(h.api.validGrantEnvelope(good.xdr, "0".repeat(64), h.treasury.publicKey(), u.keypair.publicKey(), true), null, "hash must match");
});

// ── Reconcile, retry and the rebuild guard ───────────────────────────────────────────────────────────────────────

test("a confirmed on-chain failure retires the envelope (attempt + 1, hash kept) and a new one is built and paid", async () => {
  const h = harness();
  const u = h.user();
  let first = true;
  h.net.onSubmit(() => { if (first) { first = false; h.net.accounts.get(h.treasury.publicKey())!.usdc!.balance = 0n; } });
  const failed = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(failed.status, "pending");
  const firstHash = h.net.submissions[0].hash;
  assert.deepEqual(plain({ status: h.grantRow(u.id)!.status, attempt: h.grantRow(u.id)!.attempt, previous: h.grantRow(u.id)!.previous_hashes, hash: h.grantRow(u.id)!.transaction_hash }),
    { status: "pending", attempt: 1, previous: [firstHash], hash: null });
  assert.equal(h.lock().lease_token, null);
  h.net.accounts.get(h.treasury.publicKey())!.usdc!.balance = 16_000n * UNITS;
  const paid = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(paid.status, "paid");
  assert.notEqual(paid.hash, firstHash);
  assert.deepEqual(plain({ attempt: h.grantRow(u.id)!.attempt, previous: h.grantRow(u.id)!.previous_hashes }), { attempt: 1, previous: [firstHash] });
  assert.equal(h.net.accounts.get(u.keypair.publicKey())!.usdc!.balance, 100n * UNITS, "exactly one 100 USDC landed");
});

test("a valid missing envelope is resubmitted unchanged (never rebuilt); a lost response is settled by hash", async () => {
  const h = harness();
  const u = h.user();
  const envelope = craft(h, u.keypair);
  submittedRow(h, u.id, u.keypair, envelope);
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "paid", hash: envelope.hash });
  assert.deepEqual(h.net.submissions.map(item => item.xdr), [envelope.xdr]);

  const lost = harness();
  const v = lost.user();
  lost.net.state.submitMode = "apply-lose-response";
  const result = await lost.api.provisionUsdcGrant(v.id, "signup");
  assert.equal(result.status, "paid");
  assert.equal(lost.net.submissions.length, 1);

  const dropped = harness();
  const w = dropped.user();
  dropped.net.state.submitMode = "drop";
  assert.equal((await dropped.api.provisionUsdcGrant(w.id, "signup")).status, "pending");
  assert.equal(dropped.grantRow(w.id)!.status, "submitted", "an unknown outcome stays submitted");
  assert.ok(dropped.lock().lease_token, "and keeps the treasury lease until it expires, so nothing else uses the sequence");
});

test("[C5] a missing envelope is rebuilt only when Horizon 404s, RPC says NOT_FOUND, and the sequence is used or maxTime + 60 s has passed", async () => {
  const scenario = async (label: string, setup: (h: Harness, envelope: ReturnType<typeof craft>) => void, expectRebuild: boolean) => {
    const h = harness();
    const u = h.user();
    const envelope = craft(h, u.keypair, { maxTime: now() - 100 });
    submittedRow(h, u.id, u.keypair, envelope);
    setup(h, envelope);
    const result = await h.api.provisionUsdcGrant(u.id, "signup");
    const row = h.grantRow(u.id)!;
    if (expectRebuild) {
      assert.equal(result.status, "paid", label);
      assert.notEqual(row.transaction_hash, envelope.hash, label);
      assert.deepEqual(plain({ attempt: row.attempt, previous: row.previous_hashes }), { attempt: 1, previous: [envelope.hash] }, label);
      assert.equal(h.net.submissions.length, 1, `${label}: only the new envelope is sent`);
    } else {
      assert.equal(result.status, "pending", label);
      assert.equal(row.status, "submitted", label);
      assert.equal(row.transaction_hash, envelope.hash, label);
      assert.equal(row.attempt, 0, label);
      assert.equal(h.net.submissions.length, 0, `${label}: nothing is sent or built`);
    }
  };
  // Expired by more than 60 s on the latest ledger, unknown to both: dead.
  await scenario("expired, both NOT_FOUND", () => {}, true);
  // Horizon lags but RPC already has it: never a second 100 USDC.
  await scenario("RPC still finds the hash", (h, envelope) => {
    h.net.useSequence(h.treasury.publicKey());
    h.net.transactions.set(envelope.hash, { hash: envelope.hash, successful: true, ledger: h.net.state.ledger, closeTime: h.net.state.closeTime, onHorizon: false, onRpc: true });
  }, false);
  // Within 60 s of maxTime on the ledger and the treasury sequence below the envelope's: it could still land.
  await scenario("ledger within 60 s, sequence unused", (h, envelope) => { h.net.state.closeTime = Number(envelope.tx.timeBounds!.maxTime) + 30; }, false);
  // Another transaction used the envelope's sequence: it can never land, even before maxTime + 60 s.
  await scenario("sequence used by another transaction", (h, envelope) => {
    h.net.state.closeTime = Number(envelope.tx.timeBounds!.maxTime) + 30;
    h.net.useSequence(h.treasury.publicKey());
  }, true);
  // Review round 1: the same used sequence, but the RPC node has not read the ledger that used it. Its NOT_FOUND says
  // nothing about that ledger, which may hold our own transaction.
  await scenario("sequence used, RPC behind the ledger that used it", (h, envelope) => {
    h.net.state.closeTime = Number(envelope.tx.timeBounds!.maxTime) + 30;
    h.net.useSequence(h.treasury.publicKey());
    h.net.state.rpcLagLedgers = 1;
  }, false);
  await scenario("sequence used, Horizon reports no sequence_ledger", (h, envelope) => {
    h.net.state.closeTime = Number(envelope.tx.timeBounds!.maxTime) + 30;
    h.net.useSequence(h.treasury.publicKey());
    h.net.accounts.get(h.treasury.publicKey())!.sequenceLedger = 0;
  }, false);
  await scenario("RPC unreachable", h => { h.net.state.rpcDown = true; }, false);
  await scenario("RPC on another network", h => { h.net.state.passphrase = Networks.PUBLIC; }, false);
  await scenario("RPC history starts after the envelope", (h, envelope) => { h.net.state.oldestCloseTime = Number(envelope.tx.timeBounds!.maxTime); }, false);
});

test("the fifth retired envelope makes the row failed, keeping its last hash and XDR", async () => {
  const h = harness();
  const u = h.user();
  const envelope = craft(h, u.keypair);
  submittedRow(h, u.id, u.keypair, envelope, { attempt: 4, previous_hashes: ["1".repeat(64), "2".repeat(64), "3".repeat(64), "4".repeat(64)] });
  h.net.accounts.get(h.treasury.publicKey())!.usdc!.balance = 0n;
  h.net.land(envelope.tx);
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "failed", hash: envelope.hash });
  const row = h.grantRow(u.id)!;
  assert.deepEqual(plain({ status: row.status, attempt: row.attempt, hash: row.transaction_hash, xdr: row.transaction_xdr === envelope.xdr }),
    { status: "failed", attempt: 5, hash: envelope.hash, xdr: true });
  assert.equal(h.net.submissions.length, 0);
});

test("a saved envelope that does not match its row is never submitted", async () => {
  const h = harness();
  const u = h.user();
  const other = craft(h, Keypair.random());
  submittedRow(h, u.id, u.keypair, other);
  assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "unavailable");
  assert.equal(h.net.submissions.length, 0);
});

// ── Treasury checks, cap and fee ─────────────────────────────────────────────────────────────────────────────────

test("[C5] the daily cap counts grants submitted or paid in the last 24 h by submitted_at, under the lease", async () => {
  const run = async (submittedAt: string) => {
    const h = harness({ env: { USDC_GRANT_DAILY_CAP: "2" } });
    for (const status of ["submitted", "paid"]) {
      const other = h.user();
      const envelope = craft(h, other.keypair);
      submittedRow(h, other.id, other.keypair, envelope, { status, submitted_at: submittedAt, created_at: "2026-11-01T00:00:00.000Z" });
    }
    const u = h.user();
    return { h, u, result: await h.api.provisionUsdcGrant(u.id, "signup") };
  };
  const capped = await run(new Date(Date.now() - 3_600_000).toISOString());
  assert.deepEqual(plain(capped.result), { status: "daily_cap" });
  assert.equal(capped.h.grantRow(capped.u.id)!.status, "pending");
  assert.equal(capped.h.grantRow(capped.u.id)!.lease_token, null);
  assert.equal(capped.h.lock().lease_token, null);
  assert.equal(capped.h.net.submissions.length, 0);
  const yesterday = await run(new Date(Date.now() - 25 * 3_600_000).toISOString());
  assert.equal(yesterday.result.status, "paid", "older submissions no longer count");
});

test("[C28] the treasury XLM floor reads availability, which counts num_sponsoring, plus a new sponsored reserve and the fee", async () => {
  // Reserve: (2 + 1 subentry + sponsoring) × 0.5 XLM. Needed: 50 XLM floor + 0.5 XLM new sponsorship + 400 stroops fee.
  const XLM = UNITS;
  const native = (sponsoring: bigint) => (3n + sponsoring) * XLM / 2n + 50n * XLM + XLM / 2n + 400n;
  const enough = harness({ treasurySponsoring: 4, treasuryXlm: native(4n) });
  assert.equal((await enough.api.provisionUsdcGrant(enough.user().id, "signup")).status, "paid");
  const short = harness({ treasurySponsoring: 5, treasuryXlm: native(4n) });
  const u = short.user();
  assert.deepEqual(plain(await short.api.provisionUsdcGrant(u.id, "signup")), { status: "treasury_unfunded" });
  assert.equal(short.grantRow(u.id)!.status, "pending");
  assert.equal(short.lock().lease_token, null);
  // The payment-only shape needs no new sponsored reserve.
  const line = harness({ treasurySponsoring: 5, treasuryXlm: native(4n) });
  assert.equal((await line.api.provisionUsdcGrant(line.user({ account: "trustline" }).id, "signup")).status, "paid");
  // The floor is the owner's setting.
  const lower = harness({ treasurySponsoring: 5, treasuryXlm: native(4n), env: { USDC_GRANT_TREASURY_MIN_XLM: "49" } });
  assert.equal((await lower.api.provisionUsdcGrant(lower.user().id, "signup")).status, "paid");
});

test("[C28] treasury USDC must be authorized and available (balance − selling liabilities) ≥ 100 + the referral reserve", async () => {
  const at = async (fields: { balance: bigint; selling?: bigint; authorized?: boolean }, env: Record<string, string> = {}) => {
    const h = harness({ env });
    Object.assign(h.net.accounts.get(h.treasury.publicKey())!.usdc!, { selling: 0n, authorized: true, ...fields });
    return (await h.api.provisionUsdcGrant(h.user().id, "signup")).status;
  };
  assert.equal(await at({ balance: 300n * UNITS }), "paid");
  assert.equal(await at({ balance: 300n * UNITS - 1n }), "treasury_unfunded");
  assert.equal(await at({ balance: 400n * UNITS, selling: 100n * UNITS + 1n }), "treasury_unfunded");
  assert.equal(await at({ balance: 16_000n * UNITS, authorized: false }), "treasury_unfunded");
  assert.equal(await at({ balance: 100n * UNITS }, { USDC_GRANT_REFERRAL_RESERVE: "0" }), "paid");
  const missing = harness({ env: { REFERRAL_REWARD_TREASURY_SECRET: undefined } });
  assert.deepEqual(plain(await missing.api.provisionUsdcGrant(missing.user().id, "signup")), { status: "treasury_unconfigured" });
});

test("[C29] the fee is fee_stats p70 per operation, at least the base fee and at most 10,000 stroops", async () => {
  for (const [p70, perOp] of [["250", "250"], ["99999", "10000"], ["50", "100"]] as const) {
    const h = harness();
    h.net.state.feeP70 = p70;
    const u = h.user();
    assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "paid", p70);
    assert.equal(h.net.parse(String(h.grantRow(u.id)!.transaction_xdr)).fee, String(BigInt(perOp) * 4n), p70);
  }
  const h = harness();
  h.net.state.feeP70 = 100;
  const u = h.user();
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "unavailable" });
  assert.equal(h.grantRow(u.id)!.status, "pending", "an unreadable fee builds nothing");
  assert.equal(h.lock().lease_token, null);
});

// ── Eligibility, skips, epochs ───────────────────────────────────────────────────────────────────────────────────

test("USDC_GRANT_SINCE: the app grants only wallets created at or after it; older wallets wait for the backfill; unset grants none", async () => {
  const h = harness();
  const old = h.user({ createdAt: OLD_WALLET });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(old.id, "signup")), { status: "not_eligible" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(old.id, "sweep")), { status: "not_eligible" });
  assert.equal(h.grantRow(old.id), undefined);
  const exact = h.user({ createdAt: SINCE });
  assert.equal((await h.api.provisionUsdcGrant(exact.id, "signup")).status, "paid");
  const unset = harness({ env: { USDC_GRANT_SINCE: undefined } });
  assert.deepEqual(plain(await unset.api.provisionUsdcGrant(unset.user().id, "signup")), { status: "not_eligible" });
  const malformed = harness({ env: { USDC_GRANT_SINCE: "yesterday" } });
  assert.deepEqual(plain(await malformed.api.provisionUsdcGrant(malformed.user().id, "signup")), { status: "not_eligible" });
  // A pending row the backfill created is the script's to drive; the app does not build it.
  const backfill = harness();
  const v = backfill.user({ createdAt: OLD_WALLET });
  backfill.db.memory.rows("usdc_grants").push({ user_id: v.id, network_epoch: 1, wallet_public_key: v.keypair.publicKey(), network: "testnet",
    asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "backfill", status: "pending", skip_reason: null, with_trustline: null, attempt: 0,
    treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: null, lease_until: null,
    submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  assert.deepEqual(plain(await backfill.api.provisionUsdcGrant(v.id, "signup")), { status: "pending" });
  assert.equal(backfill.net.submissions.length, 0);
});

test("skip reasons: an unauthorized line, a line without 100 USDC of room, an anonymous or banned user; no wallet or no user adds no row", async () => {
  const h = harness();
  for (const [fields, reason] of [
    [{ account: "unauthorized" as const }, "trustline_unauthorized"],
    [{ account: "full" as const }, "line_full"],
    [{ anonymous: true }, "ineligible_user"],
    [{ bannedUntil: new Date(Date.now() + 86_400_000).toISOString() }, "ineligible_user"],
  ] as const) {
    const u = h.user(fields);
    assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "skipped", skipReason: reason }, reason);
    assert.deepEqual(plain({ status: h.grantRow(u.id)!.status, reason: h.grantRow(u.id)!.skip_reason }), { status: "skipped", reason }, reason);
    assert.deepEqual(plain(await h.api.provisionUsdcGrant(u.id, "signup")), { status: "skipped", skipReason: reason }, `${reason}: final`);
    assert.equal(await h.api.usdcGrantStatusFor(u.id), reason === "ineligible_user" ? "skipped" : "failed", `${reason}: Top up names the rule only when it is the reason`);
  }
  const pastBan = h.user({ bannedUntil: new Date(Date.now() - 1_000).toISOString() });
  assert.equal((await h.api.provisionUsdcGrant(pastBan.id, "signup")).status, "paid", "a ban that has ended does not block");
  const noWallet = h.user({ wallet: false });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(noWallet.id, "signup")), { status: "no_wallet" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(randomUUID(), "signup")), { status: "not_eligible" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant("not-a-uuid", "signup")), { status: "not_eligible" });
  assert.equal(h.grantRow(noWallet.id), undefined);
  assert.equal(h.net.submissions.length, 1);
});

test("the wallet's account is created (sign-in's rule) only when Horizon answers 404, then the grant goes on", async () => {
  const h = harness();
  const u = h.user({ account: "missing" });
  assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "paid");
  assert.equal(h.calls.friendbot, 1);
  const down = harness();
  const v = down.user();
  down.net.state.horizonDown = true;
  assert.deepEqual(plain(await down.api.provisionUsdcGrant(v.id, "signup")), { status: "unavailable" });
  assert.equal(down.calls.friendbot, 0, "an outage is not a missing account");
});

test("[C7] a new network epoch gives the same user a new row and grant; the earlier epoch's paid row stays", async () => {
  const h = harness({ env: { USDC_GRANT_EPOCH: "2" } });
  const u = h.user();
  const earlier = craft(h, u.keypair);
  submittedRow(h, u.id, u.keypair, earlier, { status: "paid" });
  h.net.land(earlier.tx);
  assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "paid");
  assert.equal(h.grantRow(u.id, 2)!.with_trustline, false, "the line from epoch 1 is still there: the payment alone");
  assert.equal(h.net.accounts.get(u.keypair.publicKey())!.usdc!.balance, 200n * UNITS);
  assert.equal(h.grantRow(u.id, 1)!.transaction_hash, earlier.hash);
  assert.equal(h.grantRow(u.id, 2)!.status, "paid");
  assert.notEqual(h.grantRow(u.id, 2)!.transaction_hash, earlier.hash);
  for (const bad of ["0", "101", "1.5", "x"]) {
    const broken = harness({ env: { USDC_GRANT_EPOCH: bad } });
    assert.deepEqual(plain(await broken.api.provisionUsdcGrant(broken.user().id, "signup")), { status: "unavailable" }, bad);
    assert.equal(broken.net.submissions.length, 0);
  }
});

// ── Screen, claim, sweep and snapshot ────────────────────────────────────────────────────────────────────────────

test("the screen's grant status and the Top up retry: pending → paid, and never a hash or envelope", async () => {
  const h = harness();
  const u = h.user();
  assert.equal(await h.api.usdcGrantStatusFor(u.id), "none");
  h.net.state.submitMode = "drop";
  assert.equal(await h.api.claimUsdcGrantFor(u.id), "pending");
  assert.equal(await h.api.usdcGrantStatusFor(u.id), "pending");
  h.net.state.submitMode = "apply";
  // An unknown outcome keeps the treasury lease until it expires; meanwhile a retry only reports pending.
  assert.equal(await h.api.claimUsdcGrantFor(u.id), "pending");
  assert.equal(h.net.submissions.length, 1);
  h.lock().lease_until = new Date(Date.now() - 1_000).toISOString();
  assert.equal(await h.api.claimUsdcGrantFor(u.id), "paid", "then the retry resubmits the same saved envelope");
  assert.equal(new Set(h.net.submissions.map(item => item.hash)).size, 1);
  assert.equal(await h.api.usdcGrantStatusFor(u.id), "paid");
});

test("the sweep (signup): submitted rows first, then open app rows, then wallets since USDC_GRANT_SINCE without a row; 204 when done", async () => {
  const h = harness();
  const fresh = h.user();
  const old = h.user({ createdAt: OLD_WALLET });
  const scripted = h.user({ createdAt: OLD_WALLET });
  h.db.memory.rows("usdc_grants").push({ user_id: scripted.id, network_epoch: 1, wallet_public_key: scripted.keypair.publicKey(), network: "testnet",
    asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "backfill", status: "pending", skip_reason: null, with_trustline: null, attempt: 0,
    treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: null, lease_until: null,
    submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  assert.deepEqual(plain(await h.api.sweepUsdcGrants()), { ok: true, mode: "signup", processed: 1, results: { paid: 1 } });
  assert.equal(h.grantRow(fresh.id)!.origin, "sweep");
  assert.equal(h.grantRow(old.id), undefined, "an older wallet is the backfill's");
  assert.equal(h.grantRow(scripted.id)!.status, "pending", "a backfill row is the script's");
  assert.equal(await h.api.sweepUsdcGrants(), null);

  // A treasury stop ends the run instead of trying every wallet.
  const poor = harness({ treasuryUsdc: 10n * UNITS });
  poor.user(); poor.user(); poor.user();
  assert.deepEqual(plain(await poor.api.sweepUsdcGrants()), { ok: true, mode: "signup", processed: 1, results: { treasury_unfunded: 1 } });
});

test("[C30] the admin snapshot's grant health: treasury availability with num_sponsoring and grant counts, never a key", async () => {
  const h = harness({ treasurySponsoring: 2 });
  const u = h.user();
  await h.api.provisionUsdcGrant(u.id, "signup");
  const health = plain(await h.api.readUsdcGrantHealth()) as { treasury: Record<string, unknown>; grants: Record<string, unknown>; mode: string };
  assert.equal(health.mode, "signup");
  assert.deepEqual(health.grants, { ok: true, epoch: 1, open: 0, failed: 0, paid24h: 1 });
  assert.equal(health.treasury.configured, true);
  assert.equal(health.treasury.ok, true);
  assert.equal(health.treasury.numSponsoring, 3);
  assert.equal(health.treasury.usdcAvailableUnits, (15_900n * UNITS).toString());
  assert.equal(health.treasury.usdcAuthorized, true);
  assert.match(String(health.treasury.xlmAvailableStroops), /^\d+$/);
  const text = JSON.stringify(health);
  assert.ok(!text.includes(h.treasury.publicKey()) && !text.includes(h.treasury.secret()));
  const unconfigured = harness({ env: { REFERRAL_REWARD_TREASURY_PUBLIC: undefined } });
  assert.deepEqual((plain(await unconfigured.api.readUsdcGrantHealth()) as { treasury: unknown }).treasury, { configured: false });
});

// ── The scheduler and the cron route ─────────────────────────────────────────────────────────────────────────────

test("the scheduler: nothing (not even an auth read) unless USDC_GRANT_MODE=signup; then one after() per signed-in user", async () => {
  const load = (mode: string | undefined) => {
    const calls = { after: [] as (() => Promise<void>)[], provisions: [] as string[], userReads: 0 };
    const api = loadModule<{ scheduleUsdcGrant(id: unknown): boolean; scheduleUsdcGrantForCurrentUser(): Promise<boolean> }>("../lib/server/usdcGrantSchedule.ts", {
      "server-only": {},
      "next/server": { after(task: () => Promise<void>) { calls.after.push(task); } },
      "@/lib/server/usdcGrants": {
        usdcGrantMode: () => mode === "signup" ? "signup" : "off",
        async provisionUsdcGrant(id: string, origin: string) { calls.provisions.push(`${origin}:${id}`); return { status: "paid" }; },
      },
      "@/lib/server/userWallet": { async currentUserId() { calls.userReads++; return "00000000-0000-4000-8000-0000000000c1"; } },
    });
    return { api, calls };
  };
  const off = load(undefined);
  assert.equal(off.api.scheduleUsdcGrant("00000000-0000-4000-8000-0000000000c1"), false);
  assert.equal(await off.api.scheduleUsdcGrantForCurrentUser(), false);
  assert.deepEqual(off.calls, { after: [], provisions: [], userReads: 0 });
  const on = load("signup");
  for (const bad of [undefined, null, "", "not-a-uuid", 42]) assert.equal(on.api.scheduleUsdcGrant(bad), false, String(bad));
  assert.equal(on.calls.after.length, 0);
  assert.equal(on.api.scheduleUsdcGrant("00000000-0000-4000-8000-0000000000c1"), true);
  assert.equal(await on.api.scheduleUsdcGrantForCurrentUser(), true);
  assert.equal(on.calls.after.length, 2);
  assert.deepEqual(on.calls.provisions, [], "the work waits for after()");
  for (const task of on.calls.after) await task();
  assert.deepEqual(on.calls.provisions, ["signup:00000000-0000-4000-8000-0000000000c1", "signup:00000000-0000-4000-8000-0000000000c1"]);
});

test("the cron route: 503 without CRON_SECRET, 401 on a wrong bearer or a query, 204 when there is nothing to do, 503 on failure", async () => {
  const secret = "c".repeat(40);
  const load = (env: Record<string, string>, sweep: () => Promise<unknown>) => {
    const api = loadModule<{ GET(request: Request): Promise<Response>; maxDuration: number }>("../app/api/cron/usdc-grants/route.ts", {
      "node:crypto": { timingSafeEqual: (a: Buffer, b: Buffer) => a.equals(b) },
      "@/lib/server/usdcGrants": { sweepUsdcGrants: sweep },
    }, { process: { env }, console: { error() {} } });
    return api;
  };
  let runs = 0;
  const idle = load({ CRON_SECRET: secret }, async () => { runs++; return null; });
  const call = (route: typeof idle, auth?: string, query = "") => route.GET(new Request(`https://salapi.app/api/cron/usdc-grants${query}`, { headers: auth ? { authorization: auth } : {} }));
  assert.equal(idle.maxDuration, 60);
  assert.equal((await call(load({}, async () => null), `Bearer ${secret}`)).status, 503);
  assert.equal((await call(idle)).status, 401);
  assert.equal((await call(idle, `Bearer ${"x".repeat(40)}`)).status, 401);
  assert.equal((await call(idle, `Bearer ${secret}`, "?mode=signup")).status, 401);
  assert.equal(runs, 0);
  const empty = await call(idle, `Bearer ${secret}`);
  assert.equal(empty.status, 204);
  assert.equal(empty.headers.get("cache-control"), "no-store");
  assert.equal(await empty.text(), "");
  const busy = load({ CRON_SECRET: secret }, async () => ({ ok: true, mode: "off", processed: 1, results: { paid: 1 } }));
  const ran = await call(busy, `Bearer ${secret}`);
  assert.equal(ran.status, 200);
  assert.deepEqual(await ran.json(), { ok: true, mode: "off", processed: 1, results: { paid: 1 } });
  const broken = load({ CRON_SECRET: secret }, async () => { throw new Error("db down"); });
  assert.equal((await call(broken, `Bearer ${secret}`)).status, 503);
});

test("the workflow is safe without its secret, accepts only 200 or 204, and the module is in the money-path inventory [C31]", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/usdc-grants.yml", import.meta.url), "utf8");
  // Vercel Cron runs the sweep (GitHub's schedule ran it about twice a day); the workflow is the manual fallback.
  const { crons } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
  assert.equal(crons.find(cron => cron.path === "/api/cron/usdc-grants")?.schedule, "*/10 * * * *");
  assert.doesNotMatch(workflow, /schedule:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /permissions: \{\}/);
  assert.match(workflow, /if \[ -z "\$CRON_SECRET" \]; then/);
  assert.match(workflow, /::notice::/);
  assert.match(workflow, /https:\/\/salapi\.app\/api\/cron\/usdc-grants/);
  assert.match(workflow, /204\)/);
  // Review round 1: the repository is public, so neither cron log prints a response body (counts, balances, statuses).
  const snapshot = readFileSync(new URL("../../.github/workflows/admin-snapshot.yml", import.meta.url), "utf8");
  for (const [name, text] of [["usdc-grants.yml", workflow], ["admin-snapshot.yml", snapshot]] as const) {
    assert.doesNotMatch(text, /cat "\$body"|printf '%s\\n' "\$response"|echo "\$response"|jq -r '\.'|tee /, name);
    assert.doesNotMatch(text, /usdcAvailableUnits|xlmAvailableStroops|numSponsoring|paid24h|\.processed|\.results/, name);
  }
  assert.match(snapshot, /jq -e '\.ok == true'/);
  const inventory = readFileSync(new URL("./check-money-path.mjs", import.meta.url), "utf8");
  assert.match(inventory, /"lib\/server\/usdcGrants\.ts"/);
});

// ── Top up · USDC ────────────────────────────────────────────────────────────────────────────────────────────────

const GRANT_COPY = [
  "100 Testnet USDC from Salapi",
  "Salapi is adding 100 Testnet USDC to your wallet. It shows here once Stellar Testnet confirms it.",
  "Salapi added 100 Testnet USDC to your wallet. Testnet USDC has no real-world value.",
  "Salapi could not add the 100 Testnet USDC to this wallet. You can still use the Circle faucet.",
  "This account does not get the 100 Testnet USDC from Salapi. It is given once per Google account. You can still use the Circle faucet.",
  "Check again",
] as const;

function faucetScreen(state: Record<string, unknown>, locale: Locale) {
  const states: unknown[] = [];
  let cursor = 0;
  const effects: (() => void)[] = [];
  const calls = { claims: 0, reads: 0 };
  const exports = {} as { default: (props: { localPreview?: boolean }) => React.ReactElement };
  const code = ts.transpileModule(readFileSync(new URL("../components/screens/UsdcFaucetScreen.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const passthrough = (tag: string) => function Passthrough(props: Record<string, unknown>) { return React.createElement(tag, null, props.children as React.ReactNode); };
  runInNewContext(code, { exports, navigator: {}, require(name: string) {
    if (name === "react") return { ...React,
      useState(initial: unknown) { const index = cursor++; if (!(index in states)) states[index] = initial;
        return [states[index], (value: unknown) => { states[index] = typeof value === "function" ? (value as (old: unknown) => unknown)(states[index]) : value; }]; },
      useCallback: (fn: unknown) => fn,
      useEffect(fn: () => void) { effects.push(fn); } };
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "next/link") return { __esModule: true, default: passthrough("a") };
    if (name === "@remixicon/react") return new Proxy({}, { get: () => () => null });
    if (name === "@/app/usdc-wallet-actions") return {
      async walletUsdcState() { calls.reads++; return state; },
      async claimUsdcGrant() { calls.claims++; return { ok: true, grant: { status: "paid" } }; },
      async enableWalletUsdc() { throw new Error("not in this test"); },
    };
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
    if (name === "@/lib/i18n/wallet-parity") return { walletCopy, walletMessage };
    if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
    if (name === "@/components/wallet/WalletKit") return {
      Card: passthrough("section"), FieldHint: passthrough("p"), SwapIcon: () => null, WalletHeader: () => null,
      MethodCard: (props: { name: string }) => React.createElement("a", null, props.name),
      WalletButton: (props: { children: React.ReactNode; onClick?: () => void; disabled?: boolean }) => React.createElement("button", { onClick: props.onClick, disabled: props.disabled }, props.children),
      walletStyles: new Proxy({}, { get: (_, key) => String(key) }),
    };
    if (name === "@/components/web/WebMoneyPanel") return { WebUsdcCover: () => null, useWebSides: () => ({ web: false, root: { className: "screen" } }) };
    if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    if (instantTapStub(name)) return instantTapStub(name);
    throw new Error(`Unexpected faucet dependency ${name}`);
  } });
  // UsdcFaucetScreen returns <LiveUsdcFaucetScreen />; run that component here, so its hooks are these fakes.
  const render = () => {
    cursor = 0;
    const outer = exports.default({}) as React.ReactElement<Record<string, unknown>>;
    return (outer.type as (props: Record<string, unknown>) => React.ReactElement)(outer.props);
  };
  return {
    calls,
    async open() { render(); effects.splice(0).forEach(effect => effect()); await new Promise(resolve => setImmediate(resolve)); return renderToStaticMarkup(render()); },
    tree: render,
  };
}
const walletReady = (grant?: { status: string }) => ({ ok: true, address: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", trustlineEnabled: true,
  trustlineAuthorizationBlocked: false, balance: "100", balanceUnits: "1000000000", networkFeeReady: true, trustlineSetupReady: true,
  withdrawalAvailable: true, withdrawalUnavailable: "", withdrawalFeeUnits: "2500000", ...(grant ? { grant } : {}) });

test("Top up shows no grant line unless the server reports one: unchanged while grants are off", async () => {
  const before = await faucetScreen(walletReady(), "en").open();
  assert.equal(await faucetScreen(walletReady({ status: "none" }), "en").open(), before);
  assert.ok(!before.includes("100 Testnet USDC from Salapi"));
  assert.ok(before.includes("Open Circle Testnet faucet"), "the faucet stays");
});

for (const locale of LOCALES) test(`${locale}: Top up's grant line says pending (with Check again), paid, failed or not given, in the reader's language`, async () => {
  const w = walletCopy(locale);
  const pending = faucetScreen(walletReady({ status: "pending" }), locale);
  const html = await pending.open();
  assert.ok(html.includes(w("100 Testnet USDC from Salapi")));
  assert.ok(html.includes(w("Salapi is adding 100 Testnet USDC to your wallet. It shows here once Stellar Testnet confirms it.")));
  assert.ok(html.includes(w("Check again")));
  assert.ok(html.includes(w("Open Circle Testnet faucet")), "the faucet stays beside the grant");
  const paid = await faucetScreen(walletReady({ status: "paid" }), locale).open();
  assert.ok(paid.includes(w("Salapi added 100 Testnet USDC to your wallet. Testnet USDC has no real-world value.")));
  assert.ok(!paid.includes(w("Check again")));
  const failed = await faucetScreen(walletReady({ status: "failed" }), locale).open();
  assert.ok(failed.includes(w("Salapi could not add the 100 Testnet USDC to this wallet. You can still use the Circle faucet.")));
  const skipped = await faucetScreen(walletReady({ status: "skipped" }), locale).open();
  assert.ok(skipped.includes(w("This account does not get the 100 Testnet USDC from Salapi. It is given once per Google account. You can still use the Circle faucet.")));
  if (locale !== "en") for (const key of GRANT_COPY) assert.notEqual(walletText(locale, key), key, `${locale}: ${key}`);
});

test("Check again runs the grant retry once, then reads the wallet again", async () => {
  const screen = faucetScreen(walletReady({ status: "pending" }), "en");
  await screen.open();
  const find = (node: unknown): React.ReactElement<{ onClick?: () => Promise<void>; children?: React.ReactNode }> | null => {
    if (!React.isValidElement(node)) return Array.isArray(node) ? node.map(find).find(Boolean) ?? null : null;
    const element = node as React.ReactElement<{ onClick?: () => Promise<void>; children?: React.ReactNode }>;
    if (element.type === "button" && element.props.children === "Check again") return element;
    if (typeof element.type === "function") return find((element.type as (props: unknown) => unknown)(element.props));
    return find(element.props.children);
  };
  const button = find(screen.tree());
  assert.ok(button);
  const reads = screen.calls.reads;
  await button.props.onClick!();
  assert.equal(screen.calls.claims, 1);
  assert.equal(screen.calls.reads, reads + 1);
});

// ── Review round 1 ───────────────────────────────────────────────────────────────────────────────────────────────

const pendingRow = (h: Harness, id: string, wallet: string, fields: Record<string, unknown> = {}) => {
  h.db.memory.rows("usdc_grants").push({ user_id: id, network_epoch: 1, wallet_public_key: wallet, network: "testnet",
    asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "signup", status: "pending", skip_reason: null, with_trustline: null, attempt: 0,
    treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: null, lease_until: null,
    submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...fields });
};

test("[major] right after submitting, a lagging Horizon and RPC never retire the envelope: one 100 USDC, paid once the lag clears", async () => {
  const h = harness();
  const u = h.user();
  // The grant lands, but its response is lost; Horizon's transaction reads and RPC are one ledger behind, while an account
  // read reaches a node that is current and shows the treasury sequence already used (by this very grant).
  h.net.state.submitMode = "apply-lose-response";
  h.net.state.horizonTxLagLedgers = 1;
  h.net.state.rpcLagLedgers = 1;
  const first = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(first.status, "pending");
  const row = h.grantRow(u.id)!;
  assert.deepEqual(plain({ status: row.status, attempt: row.attempt, previous: row.previous_hashes }), { status: "submitted", attempt: 0, previous: [] });
  assert.ok(!h.net.calls.some(call => call === "rpc getTransaction"), "no 'cannot land' judgement in the call that submitted");
  // A later run while the lag lasts still finds nothing to judge: the lease is held, and nothing is rebuilt.
  assert.equal((await h.api.provisionUsdcGrant(u.id, "signup")).status, "pending");
  // Past maxTime, with the nodes still one ledger behind in this fake, the RPC has read the grant's ledger and finds it.
  h.net.advance(400);
  h.lock().lease_until = new Date(Date.now() - 1_000).toISOString();
  h.net.state.horizonTxLagLedgers = 0;
  const settledRun = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(settledRun.status, "paid");
  assert.equal(h.net.submissions.length, 1, "exactly one envelope was ever sent");
  assert.equal(h.net.accounts.get(u.keypair.publicKey())!.usdc!.balance, 100n * UNITS, "exactly one 100 USDC");
  assert.equal(h.grantRow(u.id)!.attempt, 0);
});

test("[major] Horizon's own successful answer to the submission is final, even while its transaction reads lag", async () => {
  const h = harness();
  const u = h.user();
  h.net.state.horizonTxLagLedgers = 1;
  h.net.state.rpcLagLedgers = 1;
  const result = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(result.status, "paid");
  assert.equal(h.grantRow(u.id)!.status, "paid");
  assert.equal(h.lock().lease_token, null);
});

test("[major] before a new envelope, every retired hash is checked again: one that landed after all settles the row as paid", async () => {
  // A retired hash that did land (the double-pay case): paid with it, no new envelope, the hash leaves previous_hashes.
  const landed = harness();
  const u = landed.user();
  const envelope = craft(landed, u.keypair);
  landed.net.land(envelope.tx);
  pendingRow(landed, u.id, u.keypair.publicKey(), { attempt: 1, previous_hashes: [envelope.hash], submitted_at: new Date().toISOString() });
  assert.deepEqual(plain(await landed.api.provisionUsdcGrant(u.id, "signup")), { status: "paid", hash: envelope.hash });
  const row = landed.grantRow(u.id)!;
  assert.deepEqual(plain({ status: row.status, hash: row.transaction_hash, previous: row.previous_hashes, attempt: row.attempt, withTrustline: row.with_trustline,
    treasury: row.treasury_public_key, xdr: row.transaction_xdr === envelope.xdr }),
  { status: "paid", hash: envelope.hash, previous: [], attempt: 1, withTrustline: true, treasury: landed.treasury.publicKey(), xdr: true });
  assert.equal(landed.net.submissions.length, 0);
  assert.equal(landed.net.accounts.get(u.keypair.publicKey())!.usdc!.balance, 100n * UNITS);

  // Seen only by RPC (Horizon's transaction reads behind): still settles as paid.
  const rpcOnly = harness();
  const v = rpcOnly.user();
  const seen = craft(rpcOnly, v.keypair);
  rpcOnly.net.land(seen.tx);
  rpcOnly.net.state.horizonTxLagLedgers = 5;
  pendingRow(rpcOnly, v.id, v.keypair.publicKey(), { attempt: 1, previous_hashes: [seen.hash], submitted_at: new Date().toISOString() });
  assert.deepEqual(plain(await rpcOnly.api.provisionUsdcGrant(v.id, "signup")), { status: "paid", hash: seen.hash });
  assert.equal(rpcOnly.net.submissions.length, 0);

  // Unreadable (Horizon has no record, RPC is down): nothing is built.
  const unknown = harness();
  const w = unknown.user();
  pendingRow(unknown, w.id, w.keypair.publicKey(), { attempt: 1, previous_hashes: ["a".repeat(64)], submitted_at: new Date().toISOString() });
  unknown.net.state.rpcDown = true;
  assert.deepEqual(plain(await unknown.api.provisionUsdcGrant(w.id, "signup")), { status: "unavailable" });
  assert.equal(unknown.net.submissions.length, 0);
  assert.equal(unknown.grantRow(w.id)!.status, "pending");

  // A retired hash that failed on chain, or that neither witness knows: the new envelope is built and paid.
  const failed = harness();
  const x = failed.user();
  const dud = craft(failed, x.keypair);
  failed.net.accounts.get(failed.treasury.publicKey())!.usdc!.balance = 0n;
  failed.net.land(dud.tx);
  failed.net.accounts.get(failed.treasury.publicKey())!.usdc!.balance = 16_000n * UNITS;
  pendingRow(failed, x.id, x.keypair.publicKey(), { attempt: 2, previous_hashes: [dud.hash, "b".repeat(64)], submitted_at: new Date().toISOString() });
  assert.equal((await failed.api.provisionUsdcGrant(x.id, "signup")).status, "paid");
  assert.deepEqual(plain(failed.grantRow(x.id)!.previous_hashes), [dud.hash, "b".repeat(64)]);
  assert.equal(failed.net.accounts.get(x.keypair.publicKey())!.usdc!.balance, 100n * UNITS);
});

test("[major] markPaid checks its compare-and-set: a row moved meanwhile is read again, and a retired hash that landed is paid", async () => {
  const h = harness();
  const u = h.user();
  // While the envelope is being submitted, another run (wrongly) retires it back to pending.
  h.net.onSubmit(tx => {
    const row = h.grantRow(u.id)!;
    Object.assign(row, { status: "pending", attempt: 1, previous_hashes: [hex(tx)], transaction_hash: null, transaction_xdr: null,
      treasury_public_key: null, with_trustline: null });
  });
  const result = await h.api.provisionUsdcGrant(u.id, "signup");
  assert.equal(result.status, "paid");
  const row = h.grantRow(u.id)!;
  assert.deepEqual(plain({ status: row.status, hash: row.transaction_hash, previous: row.previous_hashes }),
    { status: "paid", hash: h.net.submissions[0].hash, previous: [] });
  assert.equal(h.net.submissions.length, 1);
});

test("[minor] rows that cannot progress never hold the front: terminal ones are skipped, transient ones rotate", async () => {
  const h = harness();
  // The auth user is gone, and another row's wallet is gone: both end as skipped.
  const ghost = randomUUID();
  pendingRow(h, ghost, Keypair.random().publicKey(), { updated_at: "2026-12-01T00:00:00.000Z" });
  const noWallet = h.user({ wallet: false });
  pendingRow(h, noWallet.id, noWallet.keypair.publicKey(), { updated_at: "2026-12-01T00:00:01.000Z" });
  // A wallet whose stored key does not match the row is skipped too.
  const swapped = h.user();
  pendingRow(h, swapped.id, Keypair.random().publicKey(), { updated_at: "2026-12-01T00:00:02.000Z" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(ghost, "sweep")), { status: "skipped", skipReason: "ineligible_user" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(noWallet.id, "sweep")), { status: "skipped", skipReason: "wallet_invalid" });
  assert.deepEqual(plain(await h.api.provisionUsdcGrant(swapped.id, "sweep")), { status: "skipped", skipReason: "wallet_invalid" });

  // Five rows whose keys cannot be decrypted right now are older than a good one; the first run touches all five.
  const stuck = Array.from({ length: 5 }, (_, index) => {
    const v = h.user({ undecryptable: true });
    pendingRow(h, v.id, v.keypair.publicKey(), { updated_at: `2026-12-02T00:00:0${index}.000Z` });
    return v;
  });
  const good = h.user();
  pendingRow(h, good.id, good.keypair.publicKey(), { updated_at: "2026-12-03T00:00:00.000Z" });
  assert.deepEqual(plain(await h.api.sweepUsdcGrants()), { ok: true, mode: "signup", processed: 5, results: { unavailable: 5 } });
  assert.equal(h.grantRow(good.id)!.status, "pending");
  for (const v of stuck) assert.equal(h.grantRow(v.id)!.status, "pending", "a transient failure is not a skip");
  // Now they are at the back, and the good row is reached.
  const second = await h.api.sweepUsdcGrants();
  assert.equal(second!.results.paid, 1);
  assert.equal(h.grantRow(good.id)!.status, "paid");

  // A new wallet whose key cannot be decrypted still gets its pending row first, so it rotates like the others.
  const fresh = harness();
  const w = fresh.user({ undecryptable: true });
  assert.equal((await fresh.api.provisionUsdcGrant(w.id, "sweep")).status, "unavailable");
  assert.equal(fresh.grantRow(w.id)!.status, "pending");
  assert.equal(fresh.calls.signers, 1);
});

test("[minor] the sweep finds a new wallet past the first thousand since USDC_GRANT_SINCE (keyset scan, no page cap)", async () => {
  const h = harness();
  const base = Date.parse("2026-12-02T00:00:00.000Z");
  for (let index = 0; index < 1_250; index++) {
    const id = randomUUID();
    const wallet = Keypair.random().publicKey();
    const createdAt = new Date(base + index * 1_000).toISOString();
    h.db.memory.rows("wallets").push({ user_id: id, public_key: wallet, secret_cipher: "fixture", created_at: createdAt });
    h.db.memory.rows("usdc_grants").push({ user_id: id, network_epoch: 1, wallet_public_key: wallet, network: "testnet", asset_issuer: USDC_ISSUER,
      amount_units: "1000000000", origin: "sweep", status: "skipped", skip_reason: "ineligible_user", with_trustline: null, attempt: 0,
      treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: null, lease_until: null,
      submitted_at: null, created_at: createdAt, updated_at: createdAt });
  }
  // Two wallets share the boundary timestamp of a page; the newest has no row.
  const newest = h.user({ createdAt: new Date(base + 2_000_000).toISOString() });
  const sweep = await h.api.sweepUsdcGrants();
  assert.deepEqual(plain(sweep), { ok: true, mode: "signup", processed: 1, results: { paid: 1 } });
  assert.equal(h.grantRow(newest.id)!.origin, "sweep");
  assert.equal(await h.api.sweepUsdcGrants(), null);
});

test("[minor][C7] after an epoch bump, a submitted row of the earlier epoch is still reconciled, and blocks a new build until settled", async () => {
  // Off, epoch 2: the sweep still settles the epoch-1 grant that landed.
  const off = harness({ env: { USDC_GRANT_MODE: undefined, USDC_GRANT_EPOCH: "2" } });
  const u = off.user();
  const landed = craft(off, u.keypair);
  submittedRow(off, u.id, u.keypair, landed);
  off.net.land(landed.tx);
  assert.deepEqual(plain(await off.api.sweepUsdcGrants()), { ok: true, mode: "off", processed: 1, results: { off: 1 } });
  assert.equal(off.grantRow(u.id, 1)!.status, "paid");
  assert.equal(off.grantRow(u.id, 2), undefined);

  // Signup, epoch 2: an epoch-1 envelope still in flight blocks a second grant to that user.
  const on = harness({ env: { USDC_GRANT_EPOCH: "2" } });
  const v = on.user();
  const flying = craft(on, v.keypair, { maxTime: now() + 100 });
  submittedRow(on, v.id, v.keypair, flying);
  Object.assign(on.lock(), { lease_token: randomUUID(), lease_until: new Date(Date.now() + 60_000).toISOString() });
  assert.deepEqual(plain(await on.api.provisionUsdcGrant(v.id, "signup")), { status: "pending" });
  assert.equal(on.grantRow(v.id, 2), undefined, "no epoch-2 row while epoch 1 is in flight");
  assert.equal(on.net.submissions.length, 0);
  // Once it settles (it landed), the epoch-2 grant goes ahead.
  on.net.land(flying.tx);
  on.lock().lease_until = new Date(Date.now() - 1_000).toISOString();
  assert.equal((await on.api.provisionUsdcGrant(v.id, "signup")).status, "paid");
  assert.equal(on.grantRow(v.id, 1)!.status, "paid");
  assert.equal(on.grantRow(v.id, 2)!.status, "paid");
});

// ── loadCustodialSigner (userWallet.ts) ──────────────────────────────────────────────────────────────────────────

test("[minor] loadCustodialSigner: the stored wallet only, never the demo signer, throws on a key mismatch, refuses local preview", async () => {
  const owner = randomUUID();
  const stored = Keypair.random();
  const demo = Keypair.random();
  const load = (options: { preview?: boolean; adminConfigured?: boolean; row?: Record<string, unknown> | null; dbError?: boolean; decrypted?: string; decryptThrows?: boolean }) => {
    const calls = { reads: 0, decrypts: 0 };
    const api = loadModule<{ loadCustodialSigner(id: string): Promise<{ ok: boolean; reason?: string; signer?: { publicKey: string; secret: string; demo: boolean }; createdAt?: string | null }> }>(
      "../lib/server/userWallet.ts", {
        "@stellar/stellar-sdk": { Keypair, StrKey },
        "@supabase/supabase-js": { isAuthSessionMissingError: () => false },
        "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
        "@/lib/server/stellar": { demoPublic: () => demo.publicKey() },
        "@/lib/server/walletReadiness": { ensureTestnetAccount() { throw new Error("must not fund"); }, getTestnetNativeBalance() { throw new Error("must not read"); } },
        "@/lib/supabase/env": { supabaseConfigured: () => true, supabaseAdminConfigured: () => options.adminConfigured ?? true },
        "@/lib/supabase/server": { createSupabaseServer() { throw new Error("no session is used"); } },
        "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) {
          assert.equal(table, "wallets");
          const builder = { select: () => builder, eq: () => builder, abortSignal: () => builder, upsert() { throw new Error("must not write"); },
            async maybeSingle() { calls.reads++; return options.dbError ? { data: null, error: { message: "db" } } : { data: options.row === undefined ? null : options.row, error: null }; } };
          return builder;
        } }) },
        "@/lib/server/walletCrypto": { encryptSecret() { throw new Error("must not encrypt"); }, decryptSecret() {
          calls.decrypts++; if (options.decryptThrows) throw new Error("WALLET_ENC_KEY missing"); return options.decrypted ?? stored.secret(); } },
      }, { process: { env: { SALAPI_DEMO_SECRET: demo.secret() } } });
    return { api, calls };
  };
  const row = { public_key: stored.publicKey(), secret_cipher: "iv:tag:cipher", created_at: NEW_WALLET };
  const ok = load({ row });
  const result = await ok.api.loadCustodialSigner(owner);
  assert.deepEqual(plain(result), { ok: true, signer: { publicKey: stored.publicKey(), secret: stored.secret(), demo: false }, createdAt: NEW_WALLET });
  // No wallet: a reason, never the demo signer.
  const none = await load({ row: null }).api.loadCustodialSigner(owner);
  assert.deepEqual(plain(none), { ok: false, reason: "no_wallet" });
  assert.ok(!JSON.stringify(none).includes(demo.secret()) && !JSON.stringify(none).includes(demo.publicKey()));
  assert.deepEqual(plain(await load({ row: { ...row, public_key: "not-a-key" } }).api.loadCustodialSigner(owner)), { ok: false, reason: "invalid" });
  assert.deepEqual(plain(await load({ row: { ...row, secret_cipher: null } }).api.loadCustodialSigner(owner)), { ok: false, reason: "invalid" });
  // A key that decrypts but derives another account, a decryption failure or a database error: thrown, never a fallback.
  await assert.rejects(load({ row, decrypted: Keypair.random().secret() }).api.loadCustodialSigner(owner), /identity mismatch/);
  await assert.rejects(load({ row, decryptThrows: true }).api.loadCustodialSigner(owner));
  await assert.rejects(load({ row, dbError: true }).api.loadCustodialSigner(owner), /unavailable/);
  // Local preview and an unconfigured admin client refuse before any read.
  const preview = load({ row, preview: true });
  await assert.rejects(preview.api.loadCustodialSigner(owner), /Local preview/);
  assert.deepEqual(preview.calls, { reads: 0, decrypts: 0 });
  const unconfigured = load({ row, adminConfigured: false });
  await assert.rejects(unconfigured.api.loadCustodialSigner(owner), /unavailable/);
  assert.equal(unconfigured.calls.reads, 0);
});
