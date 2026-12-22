import "server-only";

import { randomUUID } from "node:crypto";
import { Account, Asset, Horizon, Keypair, Networks, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { availableBalanceFromHorizon } from "@/lib/available-balance";
import { ensureWalletAccount, loadCustodialSigner } from "@/lib/server/userWallet";
import { readTestnetAccount, testnetUsdcBalance, usdcLineHeadroomUnits } from "@/lib/server/usdcWallet";
import {
  acquireTreasuryLease, getJson, latestLedgerRecord, object, releaseTreasuryLease, rpcTransactionStatus, transactionRecord,
  transactionStatus, treasuryConfig, treasurySequence, validTreasuryEnvelope, verifyTestnet, withDeadline, TREASURY_HORIZON_URL,
  TREASURY_USDC_CODE,
  TREASURY_USDC_ISSUER, type ExpectedTreasuryEnvelope, type TreasuryAdmin,
} from "@/lib/server/usdcTreasury";
import { keyedFingerprint } from "@/lib/server/walletCrypto";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The 100 Testnet USDC grant (DESIGN.md §1.6): one treasury-sourced transaction per wallet that adds the Circle USDC
 * trustline (its 0.5 XLM reserve sponsored by the treasury) and pays 100 USDC, atomically. A wallet that already
 * has an authorized line with room gets the payment alone. The user's sequence number is never used: the user is
 * only the source of the trustline operations, so an in-flight Prepare → Confirm intent of theirs stays valid.
 *
 * State lives in public.usdc_grants (migration 20261204120100), one row per user and network epoch [C7]:
 *   pending → preparing (treasury lease held) → submitted (hash + XDR saved BEFORE submission) → paid
 *   submitted → pending again when the envelope failed or provably can never land [C5] (attempt + 1, hash kept in
 *   previous_hashes), → failed after 5 envelopes (manual, last hash kept); skipped with a reason.
 * The state machine is the referral payout's (lib/server/referralPayouts.ts) and shares its treasury lease and
 * plumbing (lib/server/usdcTreasury.ts): one treasury, one sequence, one lock row.
 *
 * Dark by default. USDC_GRANT_MODE unset (or anything but `signup`) is `off`: nothing new is built or submitted.
 * Reconciling a row already `submitted` still runs in `off` [C5] (the cron sweep and claimUsdcGrant), so a rollback
 * never freezes a grant in flight; it only ever resubmits that row's identical saved envelope.
 *
 * Money stays in 7-decimal integer units (bigint). This file is in the money-path inventory
 * (scripts/check-money-path.mjs): no floating-point construct appears in it.
 */

const TABLE = "usdc_grants";
const COLUMNS = "user_id,network_epoch,wallet_public_key,origin,status,skip_reason,with_trustline,attempt,treasury_public_key,"
  + "transaction_hash,transaction_xdr,previous_hashes,lease_token,lease_until,submitted_at,created_at";
/** 100 USDC in seven-decimal units, the amount the usdc_grants row pins. */
export const USDC_GRANT_UNITS = 1_000_000_000n;
const GRANT_AMOUNT = "100";
const ROW_LEASE_MS = 120_000;
const ENVELOPE_TIMEOUT_SECONDS = 120;
/** [C29] fee_stats p70 per operation, never above this and never below the base fee. */
const MAX_FEE_PER_OPERATION = 10_000n;
const MIN_FEE_PER_OPERATION = 100n;
const MAX_ENVELOPES = 5;
const REBUILD_GRACE_SECONDS = 60n;
const DAY_MS = 86_400_000;
const STROOPS_PER_XLM = 10_000_000n;
const UNITS_PER_USDC = 10_000_000n;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The cron sweep: at most this many wallets per run, and no new one started after this much of the run. */
const SWEEP_LIMIT = 5;
const SWEEP_BUDGET_MS = 40_000;

export type UsdcGrantMode = "off" | "signup";
export type UsdcGrantOrigin = "signup" | "sweep" | "backfill" | "manual";
type GrantRowStatus = "pending" | "preparing" | "submitted" | "paid" | "failed" | "skipped";
export type UsdcGrantSkipReason = "trustline_unauthorized" | "line_full" | "ineligible_user" | "wallet_invalid";
export type UsdcGrantStatus = "off" | "not_eligible" | "no_wallet" | "skipped" | "pending" | "paid" | "failed" | "busy"
  | "treasury_unconfigured" | "treasury_unfunded" | "daily_cap" | "unavailable" | "paid_earlier_epoch";
export type UsdcGrantResult = { status: UsdcGrantStatus; hash?: string | null; skipReason?: UsdcGrantSkipReason };
/** What a wallet screen may show: never a hash, an envelope or a treasury detail. */
export type UsdcGrantPublicStatus = "none" | "pending" | "paid" | "failed" | "skipped";

type GrantRow = {
  user_id: string; network_epoch: number; wallet_public_key: string; origin: UsdcGrantOrigin; status: GrantRowStatus;
  skip_reason: UsdcGrantSkipReason | null; with_trustline: boolean | null; attempt: number;
  treasury_public_key: string | null; transaction_hash: string | null; transaction_xdr: string | null;
  previous_hashes: string[]; lease_token: string | null; lease_until: string | null; submitted_at: string | null; created_at: string;
};

export type GrantSettings = {
  mode: UsdcGrantMode;
  /** USDC_GRANT_SINCE as a time; null grants no wallet from the app (fail closed). */
  sinceMs: number | null;
  sinceIso: string | null;
  epoch: number;
  dailyCap: bigint;
  minXlmStroops: bigint;
  referralReserveUnits: bigint;
};

/**
 * `signup` only when set exactly; unset, `off` and any other value are `off`. A Vercel Preview or Development
 * deployment is always `off` [C6]: its database has its own lock row, which cannot serialize Production's treasury
 * sequence, so grants never start there even if the variables were copied over by mistake.
 */
export function usdcGrantMode(): UsdcGrantMode {
  const vercel = process.env.VERCEL_ENV;
  if (vercel !== undefined && vercel !== "production") return "off";
  return process.env.USDC_GRANT_MODE?.trim() === "signup" ? "signup" : "off";
}

function whole(raw: string | undefined, fallback: bigint, max: bigint): bigint | null {
  const value = raw?.trim();
  if (!value) return fallback;
  if (!/^(?:0|[1-9]\d{0,11})$/.test(value)) return null;
  const parsed = BigInt(value);
  return parsed <= max ? parsed : null;
}

function validTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return parsed > 0 ? parsed : null;
}

/**
 * Server-only settings, or null when one that is set is malformed (nothing is built or reconciled on a guess). Exported
 * for the backfill script (scripts/backfill-usdc-grants.mts), which reads the same epoch, floors and cap.
 */
export function grantSettings(): GrantSettings | null {
  const env = process.env;
  const epochRaw = env.USDC_GRANT_EPOCH?.trim() || "1";
  if (!/^(?:[1-9]\d?|100)$/.test(epochRaw)) return null;
  const dailyCap = whole(env.USDC_GRANT_DAILY_CAP, 200n, 100_000n);
  const minXlm = whole(env.USDC_GRANT_TREASURY_MIN_XLM, 50n, 100_000_000n);
  const reserve = whole(env.USDC_GRANT_REFERRAL_RESERVE, 200n, 100_000_000n);
  if (dailyCap === null || minXlm === null || reserve === null) return null;
  const sinceMs = validTime(env.USDC_GRANT_SINCE?.trim());
  return {
    mode: usdcGrantMode(),
    sinceMs,
    sinceIso: sinceMs === null ? null : new Date(sinceMs).toISOString(),
    // The column is a smallint and the regex above admits only 1–100, so this is an exact integer.
    epoch: JSON.parse(epochRaw) as number,
    dailyCap,
    minXlmStroops: minXlm * STROOPS_PER_XLM,
    referralReserveUnits: reserve * UNITS_PER_USDC,
  };
}

const nowSeconds = () => BigInt(Date.now()) / 1000n;
const hexHash = (transaction: Transaction) => Buffer.from(transaction.hash()).toString("hex");

function parseRow(value: unknown): GrantRow | null {
  if (!object(value) || typeof value.user_id !== "string" || typeof value.wallet_public_key !== "string"
    || typeof value.network_epoch !== "number" || typeof value.attempt !== "number" || !Array.isArray(value.previous_hashes)
    || !["pending", "preparing", "submitted", "paid", "failed", "skipped"].includes(value.status as string)
    || !["signup", "sweep", "backfill", "manual"].includes(value.origin as string)) return null;
  return value as unknown as GrantRow;
}

async function readGrantRow(admin: TreasuryAdmin, userId: string, epoch: number): Promise<GrantRow | null> {
  const { data, error } = await admin.from(TABLE).select(COLUMNS).eq("user_id", userId).eq("network_epoch", epoch)
    .abortSignal(AbortSignal.timeout(4000)).maybeSingle();
  if (error) throw new Error("Grant status unavailable");
  if (!data) return null;
  const row = parseRow(data);
  if (!row) throw new Error("Invalid grant row");
  return row;
}

/** Compare-and-set on the row's current status (and lease token or hash): a concurrent writer makes this a no-op. */
async function updateGrant(admin: TreasuryAdmin, row: GrantRow, patch: Record<string, unknown>,
  expected: { status: GrantRowStatus; token?: string; hash?: string; leaseUntil?: string | null }): Promise<GrantRow | null> {
  let query = admin.from(TABLE).update({ ...patch, updated_at: new Date().toISOString() })
    .eq("user_id", row.user_id).eq("network_epoch", row.network_epoch).eq("status", expected.status);
  if (expected.token !== undefined) query = query.eq("lease_token", expected.token);
  if (expected.hash !== undefined) query = query.eq("transaction_hash", expected.hash);
  if (expected.leaseUntil !== undefined) query = expected.leaseUntil === null ? query.is("lease_until", null) : query.eq("lease_until", expected.leaseUntil);
  const { data, error } = await query.select(COLUMNS).maybeSingle();
  return error || !data ? null : parseRow(data);
}

function settled(row: GrantRow): UsdcGrantResult | null {
  if (row.status === "paid") return { status: "paid", hash: row.transaction_hash };
  if (row.status === "failed") return { status: "failed", hash: row.transaction_hash };
  if (row.status === "skipped") return { status: "skipped", ...(row.skip_reason ? { skipReason: row.skip_reason } : {}) };
  return null;
}

// ── Envelopes ────────────────────────────────────────────────────────────────────────────────────────────────────

/** The two grant shapes (DESIGN §1.6): sponsored trustline + payment, or the payment alone. */
function expectedEnvelope(treasury: string, user: string, withTrustline: boolean, signers: "treasury" | "both"): ExpectedTreasuryEnvelope {
  const payment = { type: "payment", destination: user, amountUnits: USDC_GRANT_UNITS, source: treasury } as const;
  if (!withTrustline) return { operations: [payment], signers: [treasury] };
  return {
    operations: [
      { type: "beginSponsoringFutureReserves", sponsoredId: user, source: treasury },
      { type: "changeTrust", source: user },
      { type: "endSponsoringFutureReserves", source: user },
      payment,
    ],
    signers: signers === "both" ? [treasury, user] : [treasury],
  };
}

function feeWithinCap(transaction: Transaction): boolean {
  return /^[1-9]\d{0,9}$/.test(transaction.fee)
    && BigInt(transaction.fee) <= MAX_FEE_PER_OPERATION * BigInt(transaction.operations.length);
}

/** A fully signed grant envelope of the given shape, or null. Nothing else is ever submitted or resubmitted. */
export function validGrantEnvelope(envelope: string, hash: string, treasury: string, user: string, withTrustline: boolean): Transaction | null {
  if (treasury === user) return null;
  const transaction = validTreasuryEnvelope(envelope, hash, treasury, expectedEnvelope(treasury, user, withTrustline, "both"));
  return transaction && feeWithinCap(transaction) ? transaction : null;
}

/**
 * [C27] The only signature the user's custodial key ever gives: to the exact sponsored four-operation grant
 * (beginSponsoringFutureReserves by the treasury for this user, the user's own USDC changeTrust at the default limit,
 * the user's endSponsoringFutureReserves, and 100 USDC from the treasury to the user), already signed by the
 * treasury, with no memo, a capped fee, and a maxTime no more than 120 s ahead. The payment-only shape, or anything
 * that differs in one field, gets no user signature (null).
 */
export function signSponsoredGrantAsUser(envelope: string, treasury: string, user: { publicKey: string; secret: string },
  now: bigint = nowSeconds()): Transaction | null {
  try {
    if (treasury === user.publicKey) return null;
    const hash = hexHash(TransactionBuilder.fromXDR(envelope, Networks.TESTNET) as Transaction);
    const transaction = validTreasuryEnvelope(envelope, hash, treasury, expectedEnvelope(treasury, user.publicKey, true, "treasury"));
    if (!transaction || !feeWithinCap(transaction) || !transaction.timeBounds
      || BigInt(transaction.timeBounds.maxTime) > now + BigInt(ENVELOPE_TIMEOUT_SECONDS)) return null;
    const keypair = Keypair.fromSecret(user.secret);
    if (keypair.publicKey() !== user.publicKey) return null;
    transaction.sign(keypair);
    return transaction;
  } catch { return null; }
}

function buildEnvelope(treasury: { publicKey: string; keypair: Keypair }, sequence: string, user: string, withTrustline: boolean,
  feePerOperation: bigint): Transaction {
  const usdc = new Asset(TREASURY_USDC_CODE, TREASURY_USDC_ISSUER);
  const builder = new TransactionBuilder(new Account(treasury.publicKey, sequence), {
    fee: feePerOperation.toString(), networkPassphrase: Networks.TESTNET,
  });
  if (withTrustline) builder
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: user }))
    .addOperation(Operation.changeTrust({ asset: usdc, source: user }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: user }));
  builder.addOperation(Operation.payment({ destination: user, asset: usdc, amount: GRANT_AMOUNT }));
  const transaction = builder.setTimeout(ENVELOPE_TIMEOUT_SECONDS).build();
  transaction.sign(treasury.keypair);
  return transaction;
}

/** [C29] Horizon fee_stats `fee_charged.p70` per operation, capped at 10,000 stroops; null when unreadable. */
export async function grantFeePerOperation(): Promise<bigint | null> {
  const { status, body } = await getJson("/fee_stats").catch(() => ({ status: 0, body: null }));
  if (status !== 200 || !object(body) || !object(body.fee_charged) || typeof body.fee_charged.p70 !== "string"
    || !/^[1-9]\d{0,11}$/.test(body.fee_charged.p70)) return null;
  const p70 = BigInt(body.fee_charged.p70);
  return p70 < MIN_FEE_PER_OPERATION ? MIN_FEE_PER_OPERATION : p70 > MAX_FEE_PER_OPERATION ? MAX_FEE_PER_OPERATION : p70;
}

/**
 * [C5] Whether a saved envelope that Horizon does not know can never land, so a new one may replace it. Never asked in
 * the call that just submitted it (a node one ledger behind would answer 404 for a transaction that did land). All of
 * these must hold:
 * - Horizon answers 404 for the hash;
 * - Stellar RPC answers NOT_FOUND, over a history that starts before the envelope was built;
 * - and either the treasury's sequence has reached the envelope's AND that RPC node has read at least up to the ledger
 *   where the sequence last moved (Horizon `sequence_ledger`), so the ledger that used our sequence is one it has read
 *   and our hash is not in it; or the RPC node's latest ledger closed more than 60 s after the envelope's maxTime.
 * A used sequence alone proves nothing: it may be our own transaction, seen by a Horizon node ahead of the others.
 * Anything unknown answers false, and the row stays submitted: lag never pays twice.
 */
async function envelopeCannotLand(transaction: Transaction, hash: string, treasury: string): Promise<boolean> {
  const maxTime = BigInt(transaction.timeBounds?.maxTime ?? "0");
  if (maxTime <= 0n) return false;
  const sequence = await treasurySequence(treasury);
  if (!sequence) return false;
  if (await transactionStatus(hash) !== "missing") return false;
  const rpc = await rpcTransactionStatus(hash);
  if (!rpc || rpc.status !== "NOT_FOUND") return false;
  if (rpc.oldestLedgerCloseTime > maxTime - BigInt(ENVELOPE_TIMEOUT_SECONDS)) return false;
  const sequenceUsed = sequence.sequence >= BigInt(transaction.sequence);
  if (sequenceUsed && sequence.sequenceLedger !== null && rpc.latestLedger >= sequence.sequenceLedger) return true;
  return rpc.latestLedgerCloseTime > maxTime + REBUILD_GRACE_SECONDS;
}

/** Which grant shape a saved or recovered envelope is, when it is one of the two for this user and treasury. */
function grantShapeOf(envelope: string, hash: string, treasury: string, user: string): boolean | null {
  if (validGrantEnvelope(envelope, hash, treasury, user, true)) return true;
  if (validGrantEnvelope(envelope, hash, treasury, user, false)) return false;
  return null;
}

/**
 * A hash known to have landed settles a row that is not `submitted` with it (a retired hash that did land after all):
 * the row becomes paid with that hash and envelope, and the hash leaves previous_hashes. Only an envelope that is
 * exactly a grant to this row's wallet, signed by its own treasury source, is accepted.
 */
async function paidFromLanded(admin: TreasuryAdmin, row: GrantRow, hash: string, envelope: string): Promise<UsdcGrantResult> {
  let treasury: string;
  try { treasury = (TransactionBuilder.fromXDR(envelope, Networks.TESTNET) as Transaction).source; } catch { return { status: "unavailable", hash }; }
  const withTrustline = grantShapeOf(envelope, hash, treasury, row.wallet_public_key);
  if (withTrustline === null || (row.status !== "pending" && row.status !== "preparing")) return { status: "unavailable", hash };
  const updated = await updateGrant(admin, row, {
    status: "paid", transaction_hash: hash, transaction_xdr: envelope, treasury_public_key: treasury, with_trustline: withTrustline,
    previous_hashes: row.previous_hashes.filter(previous => previous !== hash), submitted_at: row.submitted_at ?? new Date().toISOString(),
    lease_token: null, lease_until: null,
  }, row.status === "preparing" ? { status: "preparing", leaseUntil: row.lease_until } : { status: "pending" });
  return updated ? { status: "paid", hash } : { status: "busy" };
}

type RetiredCheck = { state: "clear" } | { state: "landed"; hash: string; envelope: string } | { state: "unknown" };

/**
 * Before a new envelope is built for a row that retired earlier ones: did any of them land after all? Each retired hash
 * must be a confirmed failure, or unknown to both Horizon and RPC. A success on either settles the row as paid; any
 * unreadable answer stops the build (nothing new is built on a guess).
 */
async function retiredEnvelopeLanded(row: GrantRow): Promise<RetiredCheck> {
  for (const hash of row.previous_hashes) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return { state: "unknown" };
    const horizon = await transactionRecord(hash);
    if (horizon.status === "failed") continue;
    if (horizon.status === "success") return horizon.envelopeXdr ? { state: "landed", hash, envelope: horizon.envelopeXdr } : { state: "unknown" };
    if (horizon.status === "unknown") return { state: "unknown" };
    const rpc = await rpcTransactionStatus(hash);
    if (!rpc) return { state: "unknown" };
    if (rpc.status === "FAILED") continue;
    if (rpc.status === "SUCCESS") return rpc.envelopeXdr ? { state: "landed", hash, envelope: rpc.envelopeXdr } : { state: "unknown" };
  }
  return { state: "clear" };
}

type Reconciled = { result: UsdcGrantResult; retry: boolean };

/**
 * The hash landed: record paid. When the compare-and-set misses, someone moved the row since it was read, so it is read
 * again: already paid with this hash is fine, and a row that retired this very hash is settled paid with it. Anything
 * else is reported as it now is, and never answers "retry" (nothing is built on this answer).
 */
async function markPaid(admin: TreasuryAdmin, row: GrantRow, hash: string): Promise<Reconciled> {
  const updated = await updateGrant(admin, row, { status: "paid", lease_token: null, lease_until: null }, { status: "submitted", hash });
  if (updated) return { result: { status: "paid", hash }, retry: false };
  const current = await readGrantRow(admin, row.user_id, row.network_epoch).catch(() => null);
  if (!current) return { result: { status: "unavailable", hash }, retry: false };
  if (current.status === "paid" && current.transaction_hash === hash) return { result: { status: "paid", hash }, retry: false };
  if ((current.status === "pending" || current.status === "preparing") && current.previous_hashes.includes(hash) && row.transaction_xdr)
    return { result: await paidFromLanded(admin, current, hash, row.transaction_xdr), retry: false };
  return { result: settled(current) ?? { status: "unavailable", hash }, retry: false };
}

/**
 * Retire an envelope that failed on chain or can never land: its hash moves to previous_hashes and costs one attempt
 * (the schema keeps cardinality(previous_hashes) <= attempt), and the row returns to pending for a new envelope. The
 * fifth retired envelope makes the row failed (manual), keeping that last hash and XDR.
 */
async function retireEnvelope(admin: TreasuryAdmin, row: GrantRow, hash: string): Promise<Reconciled> {
  const attempt = row.attempt + 1;
  if (attempt >= MAX_ENVELOPES) {
    await updateGrant(admin, row, { status: "failed", attempt, lease_token: null, lease_until: null }, { status: "submitted", hash });
    return { result: { status: "failed", hash }, retry: false };
  }
  const updated = await updateGrant(admin, row, {
    status: "pending", attempt, previous_hashes: [...row.previous_hashes, hash], transaction_hash: null, transaction_xdr: null,
    treasury_public_key: null, with_trustline: null, lease_token: null, lease_until: null,
  }, { status: "submitted", hash });
  return updated ? { result: { status: "pending" }, retry: true } : { result: { status: "pending", hash }, retry: false };
}

/**
 * Settle a submitted row by its saved hash, resubmitting only that identical envelope while it is valid. A lease the
 * caller holds is released once the outcome is final; after an unknown outcome it is left to expire, so nothing new
 * is built on the treasury sequence while this envelope may still land (as the referral flow does).
 */
async function reconcileGrant(admin: TreasuryAdmin, row: GrantRow, heldLease?: string): Promise<Reconciled> {
  const hash = row.transaction_hash;
  const pending: Reconciled = { result: { status: "pending", hash }, retry: false };
  if (!hash || !row.transaction_xdr || !row.treasury_public_key || row.with_trustline === null)
    return { result: { status: "unavailable", hash }, retry: false };
  const transaction = validGrantEnvelope(row.transaction_xdr, hash, row.treasury_public_key, row.wallet_public_key, row.with_trustline);
  if (!transaction) return { result: { status: "unavailable", hash }, retry: false };
  let lease = heldLease;
  const finish = async (outcome: Reconciled) => { if (lease) await releaseTreasuryLease(admin, lease); return outcome; };

  let status = await transactionStatus(hash);
  if (status === "success") return finish(await markPaid(admin, row, hash));
  if (status === "failed") return finish(await retireEnvelope(admin, row, hash));
  if (status === "unknown") return pending;

  if (BigInt(transaction.timeBounds!.maxTime) > nowSeconds()) {
    if (!lease) {
      const token = randomUUID();
      if (!(await acquireTreasuryLease(admin, token))) return pending;
      lease = token;
    }
    // Only the identical saved envelope: its hash and sequence make a retry idempotent.
    let response: unknown = null;
    try {
      const horizon = new Horizon.Server(TREASURY_HORIZON_URL, { allowHttp: false });
      response = await withDeadline(horizon.submitTransaction(transaction), "Testnet grant submission timed out");
    } catch { /* A lost response is reconciled by the same hash. */ }
    // Horizon answers a submission only once the transaction is in a ledger: its own successful answer is final.
    if (object(response) && response.successful === true && response.hash === hash) return finish(await markPaid(admin, row, hash));
    status = await transactionStatus(hash);
    if (status === "success") return finish(await markPaid(admin, row, hash));
    if (status === "failed") return finish(await retireEnvelope(admin, row, hash));
    // Sent in this call: a 404 now may be a node a ledger behind. Whether it can never land is a later run's question.
    return pending;
  }
  if (await envelopeCannotLand(transaction, hash, row.treasury_public_key)) return finish(await retireEnvelope(admin, row, hash));
  return pending;
}

// ── Treasury checks ──────────────────────────────────────────────────────────────────────────────────────────────

type TreasuryCheck = { ok: true; sequence: string } | { ok: false; status: "treasury_unfunded" | "daily_cap" | "unavailable" };

/**
 * [C28][C5] Read under the treasury lease: an authorized treasury USDC line with 100 + the referral reserve available
 * (balance − selling liabilities), XLM available (its reserve counts num_sponsoring) covering the floor, a new
 * sponsored reserve and the fee, and fewer than the daily cap of grants submitted or paid in the last 24 h (by
 * submitted_at). The sequence the envelope is built on is read here too, under the same lease.
 */
async function treasuryReady(admin: TreasuryAdmin, treasury: string, withTrustline: boolean, fee: bigint, settings: GrantSettings): Promise<TreasuryCheck> {
  const [account, ledger] = await Promise.all([readTestnetAccount(treasury), latestLedgerRecord()]);
  if (!ledger) return { ok: false, status: "unavailable" };
  if (!account) return { ok: false, status: "treasury_unfunded" };
  const usdc = testnetUsdcBalance(account);
  if (!usdc.trustline || !usdc.authorized || BigInt(usdc.balanceUnits) < USDC_GRANT_UNITS + settings.referralReserveUnits)
    return { ok: false, status: "treasury_unfunded" };
  const xlm = availableBalanceFromHorizon(account, ledger, treasury);
  if (!xlm || typeof ledger.base_reserve_in_stroops !== "number") return { ok: false, status: "unavailable" };
  const sponsoredReserve = withTrustline ? BigInt(ledger.base_reserve_in_stroops) : 0n;
  if (BigInt(xlm.availableStroops) < settings.minXlmStroops + sponsoredReserve + fee) return { ok: false, status: "treasury_unfunded" };
  const counted = await grantsInCapWindow(admin);
  if (counted === null) return { ok: false, status: "unavailable" };
  if (counted >= settings.dailyCap) return { ok: false, status: "daily_cap" };
  return { ok: true, sequence: account.sequence };
}

/** What the daily cap counts [C5]: grants submitted or paid in the last 24 h, by submitted_at. Null when unreadable. */
async function grantsInCapWindow(admin: TreasuryAdmin): Promise<bigint | null> {
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const counted = await admin.from(TABLE).select("user_id", { count: "exact", head: true })
    .in("status", ["submitted", "paid"]).gte("submitted_at", since).abortSignal(AbortSignal.timeout(4000));
  return counted.error || typeof counted.count !== "number" ? null : BigInt(counted.count);
}

export type UsdcGrantHeadroom =
  | { ok: false; status: "treasury_unconfigured" | "treasury_unfunded" | "unavailable" }
  | {
    ok: true; treasuryPublicKey: string; usdcAuthorized: boolean; usdcAvailableUnits: bigint; xlmAvailableStroops: bigint;
    numSponsoring: number; baseReserveStroops: bigint; feePerOperation: bigint; grantedInCapWindow: bigint; dailyCap: bigint;
    /** How many more grants each treasury check of treasuryReady would pass, one after another; `grants` is the least. */
    byUsdc: bigint; byXlm: bigint; byCap: bigint; grants: bigint;
  };

/**
 * Read-only, for the backfill script's preflight and its check before each batch: how many more grants the treasury
 * checks of treasuryReady (the same floors, reserve, fee and daily-cap count) would pass one after another, if each
 * needed a sponsored trustline (the worst case: a new 0.5 XLM reserve and four operations' fee). Every grant still
 * runs those checks itself, under the lease; this only lets a batch stop before it starts. It takes no lease and
 * writes nothing.
 */
export async function usdcGrantTreasuryHeadroom(admin: TreasuryAdmin = createSupabaseAdmin()): Promise<UsdcGrantHeadroom> {
  const settings = grantSettings();
  if (!settings) return { ok: false, status: "unavailable" };
  const treasury = treasuryConfig();
  if (!treasury) return { ok: false, status: "treasury_unconfigured" };
  const [account, ledger, fee] = await Promise.all([
    readTestnetAccount(treasury.publicKey).catch(() => undefined), latestLedgerRecord(), grantFeePerOperation(),
  ]);
  if (account === undefined || !ledger || fee === null) return { ok: false, status: "unavailable" };
  if (!account) return { ok: false, status: "treasury_unfunded" };
  let usdc: ReturnType<typeof testnetUsdcBalance>;
  try { usdc = testnetUsdcBalance(account); } catch { return { ok: false, status: "unavailable" }; }
  const xlm = availableBalanceFromHorizon(account, ledger, treasury.publicKey);
  if (!xlm || typeof ledger.base_reserve_in_stroops !== "number") return { ok: false, status: "unavailable" };
  const counted = await grantsInCapWindow(admin).catch(() => null);
  if (counted === null) return { ok: false, status: "unavailable" };
  const usdcAvailable = usdc.trustline && usdc.authorized ? BigInt(usdc.balanceUnits) : 0n;
  const baseReserve = BigInt(ledger.base_reserve_in_stroops);
  const xlmAvailable = BigInt(xlm.availableStroops);
  // Grant k (from 0) passes the USDC check while available − 100·k ≥ 100 + reserve, and the XLM check while
  // available − k·(reserve + 4·fee) ≥ floor + reserve + 4·fee: so these many pass in a row.
  const spareUsdc = usdcAvailable - settings.referralReserveUnits;
  const byUsdc = spareUsdc > 0n ? spareUsdc / USDC_GRANT_UNITS : 0n;
  const spareXlm = xlmAvailable - settings.minXlmStroops;
  const byXlm = spareXlm > 0n ? spareXlm / (baseReserve + fee * 4n) : 0n;
  const byCap = settings.dailyCap > counted ? settings.dailyCap - counted : 0n;
  const least = [byUsdc, byXlm, byCap].reduce((low, value) => value < low ? value : low);
  return {
    ok: true, treasuryPublicKey: treasury.publicKey, usdcAuthorized: usdc.authorized, usdcAvailableUnits: usdcAvailable,
    xlmAvailableStroops: xlmAvailable, numSponsoring: account.num_sponsoring, baseReserveStroops: baseReserve,
    feePerOperation: fee, grantedInCapWindow: counted, dailyCap: settings.dailyCap, byUsdc, byXlm, byCap, grants: least,
  };
}

// ── The state machine ────────────────────────────────────────────────────────────────────────────────────────────

async function skip(admin: TreasuryAdmin, row: GrantRow, reason: UsdcGrantSkipReason): Promise<UsdcGrantResult> {
  const updated = await updateGrant(admin, row, { status: "skipped", skip_reason: reason, lease_token: null, lease_until: null },
    row.status === "preparing" ? { status: "preparing", leaseUntil: row.lease_until } : { status: "pending" });
  return updated ? { status: "skipped", skipReason: reason } : { status: "busy" };
}

/** Auth's record: the user exists, is not anonymous (the accountWallet rule) and is not banned now. The backfill's dry
 *  run reads it too, to predict what a grant would do without writing anything. */
export async function authEligibility(admin: TreasuryAdmin, userId: string): Promise<"eligible" | "ineligible" | "missing"> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const user = data?.user;
  if (error || !user) {
    if (error && (error as { status?: unknown }).status === 404) return "missing";
    if (!error && !user) return "missing";
    throw new Error("Auth is unavailable");
  }
  const bannedUntil = validTime((user as { banned_until?: unknown }).banned_until);
  return user.is_anonymous !== false || (bannedUntil !== null && bannedUntil > Date.now()) ? "ineligible" : "eligible";
}

/** The Google account behind a user, as the fingerprint usdc_grants keeps; null when the user has none. */
async function grantIdentity(admin: TreasuryAdmin, userId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data?.user) throw new Error("Auth is unavailable");
  const google = data.user.identities?.find(identity => identity.provider === "google");
  const id = google?.identity_data?.sub ?? google?.id;
  return typeof id === "string" && id ? keyedFingerprint("usdc-grant-identity", `google:${id}`) : null;
}

/** Postgres and PostgREST before migration 20261222200000: the grants then work as they did without it. */
const noIdentityColumn = (error: { code?: string } | null) => error?.code === "42703" || error?.code === "PGRST204";

/** Whether a deleted account of the same Google account already had its grant in this network epoch. Throws while that
 *  grant is still on its way: no row is written, so the sweep asks again once it has settled. */
async function grantedToDeletedAccount(admin: TreasuryAdmin, userId: string, epoch: number): Promise<boolean> {
  const identity = await grantIdentity(admin, userId);
  if (!identity) return false;
  const { data, error } = await admin.from(TABLE).select("status").eq("identity_hmac", identity).eq("network_epoch", epoch).in("status", ["submitted", "paid"])
    .neq("user_id", userId).abortSignal(AbortSignal.timeout(4000));
  if (noIdentityColumn(error)) return false;
  if (error || !Array.isArray(data)) throw new Error("Grant rows unavailable");
  if (data.some(row => row.status === "paid")) return true;
  if (data.length) throw new Error("The earlier grant has not settled");
  return false;
}

/** Delete account, right before the Auth user goes: this user's grant rows keep the fingerprint. Throws when they cannot. */
export async function rememberGrantIdentity(admin: TreasuryAdmin, userId: string): Promise<void> {
  const identity = await grantIdentity(admin, userId);
  if (!identity) return;
  const { error } = await admin.from(TABLE).update({ identity_hmac: identity }).eq("user_id", userId).abortSignal(AbortSignal.timeout(4000));
  if (error && !noIdentityColumn(error)) throw new Error("Grant rows unavailable");
}

/** The app's own origins. A backfill or manual row is driven only by the script that carries the owner's go. */
const appOrigin = (origin: UsdcGrantOrigin) => origin === "signup" || origin === "sweep";

export type EarlierEpochGrant = { state: "none" } | { state: "on_network" | "unknown"; epoch: number; hash: string | null };

/**
 * [C7] A grant this user was paid in another network epoch, and whether this Testnet still has its transaction. After
 * a genuine Testnet reset Horizon no longer knows the hash (404), and a grant in the new epoch is right. While Horizon
 * still finds it, the network was not reset: an epoch bumped by mistake, or a wrong USDC_GRANT_EPOCH in the backfill's
 * env file, must not pay the wallet a second 100 USDC. `unknown` when Horizon cannot answer or a hash is unreadable;
 * `none` when there is no such row, or every one of them is gone from the network.
 */
export async function grantPaidInAnotherEpoch(admin: TreasuryAdmin, userId: string, epoch: number): Promise<EarlierEpochGrant> {
  const { data, error } = await admin.from(TABLE).select("network_epoch,transaction_hash").eq("user_id", userId).eq("status", "paid")
    .neq("network_epoch", epoch).abortSignal(AbortSignal.timeout(4000));
  if (error || !Array.isArray(data)) throw new Error("Grant rows unavailable");
  let unknown: EarlierEpochGrant | null = null;
  for (const value of data as { network_epoch?: unknown; transaction_hash?: unknown }[]) {
    const rowEpoch = typeof value.network_epoch === "number" ? value.network_epoch : 0;
    const hash = typeof value.transaction_hash === "string" && /^[a-f0-9]{64}$/.test(value.transaction_hash) ? value.transaction_hash : null;
    const status = hash ? await transactionStatus(hash) : "unknown";
    if (status === "success" || status === "failed") return { state: "on_network", epoch: rowEpoch, hash };
    if (status === "unknown") unknown ??= { state: "unknown", epoch: rowEpoch, hash };
  }
  return unknown ?? { state: "none" };
}

/** The stored wallet's public key and creation time, without its secret: enough to record a row before decrypting. */
async function walletRecord(admin: TreasuryAdmin, userId: string): Promise<{ publicKey: unknown; createdAt: unknown } | null> {
  const { data, error } = await admin.from("wallets").select("public_key,created_at").eq("user_id", userId)
    .abortSignal(AbortSignal.timeout(4000)).maybeSingle();
  if (error) throw new Error("Wallet unavailable");
  return data ? { publicKey: (data as { public_key?: unknown }).public_key, createdAt: (data as { created_at?: unknown }).created_at } : null;
}

/**
 * [C7] A row of another network epoch still `submitted` is settled first, in every mode. It blocks a new build for this
 * user until it is settled, so bumping USDC_GRANT_EPOCH never orphans an envelope in flight. An earlier epoch's row
 * that retires goes back to pending there and stays: the app builds only in the current epoch.
 */
async function settleOtherEpochs(admin: TreasuryAdmin, userId: string, epoch: number): Promise<boolean> {
  const { data, error } = await admin.from(TABLE).select(COLUMNS).eq("user_id", userId).eq("status", "submitted")
    .neq("network_epoch", epoch).abortSignal(AbortSignal.timeout(4000));
  if (error || !Array.isArray(data)) throw new Error("Grant rows unavailable");
  let blocked = false;
  for (const value of data) {
    const row = parseRow(value);
    if (!row) { blocked = true; continue; }
    const { result, retry } = await reconcileGrant(admin, row);
    if (!retry && result.status !== "paid" && result.status !== "failed") blocked = true;
  }
  return blocked;
}

async function provision(userId: string, origin: UsdcGrantOrigin): Promise<UsdcGrantResult> {
  const settings = grantSettings();
  if (!settings) return { status: "unavailable" };
  if (!UUID.test(userId)) return { status: "not_eligible" };
  const admin = createSupabaseAdmin();
  const otherEpochInFlight = await settleOtherEpochs(admin, userId, settings.epoch);
  let row = await readGrantRow(admin, userId, settings.epoch);

  // 1. Settle what exists. A submitted row is reconciled in every mode [C5].
  if (row) {
    const done = settled(row);
    if (done) return done;
    if (row.status === "submitted") {
      const reconciled = await reconcileGrant(admin, row);
      if (!reconciled.retry) return reconciled.result;
      row = await readGrantRow(admin, userId, settings.epoch);
      if (!row) return { status: "unavailable" };
      const after = settled(row);
      if (after) return after;
      if (row.status === "submitted") return { status: "pending", hash: row.transaction_hash };
    }
  }

  // 2. Dark by default: nothing new is built unless USDC_GRANT_MODE=signup.
  if (settings.mode !== "signup") return row ? { status: "pending" } : { status: "off" };
  if (row && appOrigin(origin) && !appOrigin(row.origin)) return { status: "pending" };
  // Another run holds this row. Once its lease has passed (or it has none) the row is taken over; nothing was sent
  // from it, because an envelope is saved as submitted before it is ever submitted.
  const leaseUntil = row ? validTime(row.lease_until) : null;
  if (row?.status === "preparing" && leaseUntil !== null && leaseUntil > Date.now()) return { status: "pending" };
  if (otherEpochInFlight) return { status: "pending" };
  // [C7] A backfill or manual grant never pays a user whose grant from another epoch this network still has (review
  // round 1 of #221). The app's own grants keep PR-14's epoch rule: a new epoch is a new grant.
  if (!appOrigin(origin)) {
    const earlier = await grantPaidInAnotherEpoch(admin, userId, settings.epoch);
    if (earlier.state === "on_network") return { status: "paid_earlier_epoch", hash: earlier.hash };
    if (earlier.state === "unknown") return { status: "unavailable" };
  }

  // 3. Eligibility, then the row (recorded before any key is decrypted, so a wallet that cannot be read still has a
  //    row the sweep can rotate past). A condition that will not change ends the row as skipped.
  const eligibility = await authEligibility(admin, userId);
  if (eligibility === "missing") return row ? skip(admin, row, "ineligible_user") : { status: "not_eligible" };
  if (!row) {
    const record = await walletRecord(admin, userId);
    if (!record) return { status: "no_wallet" };
    if (typeof record.publicKey !== "string" || !/^G[A-Z2-7]{55}$/.test(record.publicKey)) return { status: "unavailable" };
    // USDC_GRANT_SINCE: the app grants only wallets created at or after it; older ones wait for the backfill.
    const createdAt = validTime(record.createdAt);
    if (appOrigin(origin) && (settings.sinceMs === null || createdAt === null || createdAt < settings.sinceMs)) return { status: "not_eligible" };
    const again = appOrigin(origin) && await grantedToDeletedAccount(admin, userId, settings.epoch);
    const inserted = await admin.from(TABLE).insert({
      user_id: userId, network_epoch: settings.epoch, wallet_public_key: record.publicKey, origin,
      ...(eligibility === "ineligible" || again ? { status: "skipped", skip_reason: "ineligible_user" } : { status: "pending" }),
    }).select(COLUMNS).maybeSingle();
    if (inserted.error && inserted.error.code !== "23505") return { status: "unavailable" };
    row = (inserted.data ? parseRow(inserted.data) : null) ?? await readGrantRow(admin, userId, settings.epoch);
    if (!row) return { status: "unavailable" };
    const done = settled(row);
    if (done) return done;
    if (row.status === "submitted") return (await reconcileGrant(admin, row)).result;
  }
  if (eligibility === "ineligible") return skip(admin, row, "ineligible_user");
  let wallet: Awaited<ReturnType<typeof loadCustodialSigner>>;
  try { wallet = await loadCustodialSigner(userId); } catch { return { status: "unavailable" }; }
  if (!wallet.ok || wallet.signer.publicKey !== row.wallet_public_key) return skip(admin, row, "wallet_invalid");
  const signer = wallet.signer;

  // 4. The user's account, created only for a Horizon 404 and by sign-in's rule: with NETWORK_FEE_SPONSOR_MODE=on the
  //    fee sponsor creates it with 0 XLM (an unusable sponsor answers unavailable, never Friendbot); Friendbot when off.
  if (!(await verifyTestnet())) return { status: "unavailable" };
  let account = await readTestnetAccount(signer.publicKey);
  if (!account) {
    await ensureWalletAccount(signer);
    account = await readTestnetAccount(signer.publicKey);
    if (!account) return { status: "unavailable" };
  }
  const line = testnetUsdcBalance(account);
  let withTrustline = true;
  if (line.trustline) {
    if (!line.authorized) return skip(admin, row, "trustline_unauthorized");
    const headroom = usdcLineHeadroomUnits(line);
    if (headroom === null) return { status: "unavailable" };
    if (headroom < USDC_GRANT_UNITS) return skip(admin, row, "line_full");
    withTrustline = false;
  }

  const treasury = treasuryConfig();
  if (!treasury) return { status: "treasury_unconfigured" };
  if (treasury.publicKey === signer.publicKey) return { status: "unavailable" };

  // 5. No retired envelope may have landed after all: a landed one settles the row, an unreadable one stops here.
  if (row.previous_hashes.length) {
    const retired = await retiredEnvelopeLanded(row);
    if (retired.state === "landed") return paidFromLanded(admin, row, retired.hash, retired.envelope);
    if (retired.state === "unknown") return { status: "unavailable" };
  }

  // 6. One lease for the treasury sequence, shared with the referral payouts; then the row.
  const now = Date.now();
  const token = randomUUID();
  if (!(await acquireTreasuryLease(admin, token))) return { status: "busy" };
  const claimed = await updateGrant(admin, row,
    { status: "preparing", lease_token: token, lease_until: new Date(now + ROW_LEASE_MS).toISOString() },
    row.status === "pending" ? { status: "pending" } : { status: "preparing", leaseUntil: row.lease_until });
  if (!claimed) {
    await releaseTreasuryLease(admin, token);
    return { status: "busy" };
  }
  const revert = async (status: UsdcGrantStatus): Promise<UsdcGrantResult> => {
    await updateGrant(admin, claimed, { status: "pending", lease_token: null, lease_until: null }, { status: "preparing", token });
    await releaseTreasuryLease(admin, token);
    return { status };
  };

  // 7. Treasury checks, fee, build and sign. Nothing is saved or sent unless every check passes.
  let envelope: Transaction;
  try {
    const fee = await grantFeePerOperation();
    if (fee === null) return revert("unavailable");
    const operations = withTrustline ? 4n : 1n;
    const check = await treasuryReady(admin, treasury.publicKey, withTrustline, fee * operations, settings);
    if (!check.ok) return revert(check.status);
    const built = buildEnvelope(treasury, check.sequence, signer.publicKey, withTrustline, fee);
    const signed = withTrustline ? signSponsoredGrantAsUser(built.toXDR(), treasury.publicKey, signer) : built;
    if (!signed || !validGrantEnvelope(signed.toXDR(), hexHash(signed), treasury.publicKey, signer.publicKey, withTrustline))
      return revert("unavailable");
    envelope = signed;
  } catch { return revert("unavailable"); }

  // 8. Save the hash and XDR as submitted BEFORE submitting; from here only this envelope is ever sent.
  const hash = hexHash(envelope);
  const saved = await updateGrant(admin, claimed, {
    status: "submitted", treasury_public_key: treasury.publicKey, transaction_hash: hash, transaction_xdr: envelope.toXDR(),
    with_trustline: withTrustline, submitted_at: new Date().toISOString(), lease_token: null, lease_until: null,
  }, { status: "preparing", token });
  let submitted = saved;
  if (!submitted) {
    const current = await readGrantRow(admin, userId, settings.epoch).catch(() => null);
    if (!current || current.status !== "submitted" || current.transaction_hash !== hash) {
      await releaseTreasuryLease(admin, token);
      return { status: "busy" };
    }
    submitted = current;
  }
  return (await reconcileGrant(admin, submitted, token)).result;
}

/**
 * Run the grant for one user once: reconcile a submitted row (every mode), and only while USDC_GRANT_MODE=signup,
 * build and submit a new one for an eligible wallet. Never throws; every failure is a status.
 */
export async function provisionUsdcGrant(userId: string, origin: UsdcGrantOrigin): Promise<UsdcGrantResult> {
  try { return await provision(userId, origin); } catch { return { status: "unavailable" }; }
}

function publicStatus(row: GrantRow | null): UsdcGrantPublicStatus {
  if (!row) return "none";
  // Top up says why only for the rule itself; a wallet that cannot take the USDC reads like any other failure.
  if (row.status === "skipped") return row.skip_reason === "ineligible_user" ? "skipped" : "failed";
  if (row.status === "paid" || row.status === "failed") return row.status;
  return "pending";
}

/** The grant as a wallet screen shows it. In `off` nothing is read and nothing is shown. */
export async function usdcGrantStatusFor(userId: string): Promise<UsdcGrantPublicStatus> {
  if (usdcGrantMode() !== "signup") return "none";
  const settings = grantSettings();
  if (!settings || !UUID.test(userId)) return "none";
  try { return publicStatus(await readGrantRow(createSupabaseAdmin(), userId, settings.epoch)); } catch { return "none"; }
}

/** The Top up retry: run the grant once for this signed-in user, then report the row. */
export async function claimUsdcGrantFor(userId: string): Promise<UsdcGrantPublicStatus> {
  await provisionUsdcGrant(userId, "signup");
  const settings = grantSettings();
  if (!settings || !UUID.test(userId)) return "none";
  try { return publicStatus(await readGrantRow(createSupabaseAdmin(), userId, settings.epoch)); } catch { return "none"; }
}

// ── The cron sweep ───────────────────────────────────────────────────────────────────────────────────────────────

export type UsdcGrantSweep = { ok: true; mode: UsdcGrantMode; processed: number; results: Partial<Record<UsdcGrantStatus, number>> };
const STOPS: readonly UsdcGrantStatus[] = ["busy", "treasury_unconfigured", "treasury_unfunded", "daily_cap"];

const SCAN_PAGE = 1000;
const SCAN_MAX_PAGES = 100;

/**
 * Wallets created since USDC_GRANT_SINCE that have no row in this epoch (wallets made lazily outside sign-in), oldest
 * first. Every row of the epoch is read (paged) into a set, then the wallets are read by a keyset cursor on created_at
 * from USDC_GRANT_SINCE, with no fixed page cap, so a wallet newer than the first few hundred is still found. A wallet
 * whose stored public key is malformed is left out: no row could record it.
 */
async function walletsWithoutGrant(admin: TreasuryAdmin, settings: GrantSettings, wanted: number): Promise<string[]> {
  const found: string[] = [];
  if (!settings.sinceIso || wanted <= 0) return found;
  const granted = new Set<string>();
  for (let page = 0; ; page++) {
    if (page >= SCAN_MAX_PAGES) throw new Error("Too many grant rows to scan");
    const { data, error } = await admin.from(TABLE).select("user_id").eq("network_epoch", settings.epoch).order("user_id")
      .range(page * SCAN_PAGE, page * SCAN_PAGE + SCAN_PAGE - 1).abortSignal(AbortSignal.timeout(4000));
    if (error || !Array.isArray(data)) throw new Error("Grant rows unavailable");
    for (const item of data) { const id = (item as { user_id?: unknown }).user_id; if (typeof id === "string") granted.add(id); }
    if (data.length < SCAN_PAGE) break;
  }
  // Keyset on created_at: each page starts at the last timestamp seen, skipping the wallets already read at it.
  let cursor = settings.sinceIso;
  let seenAtCursor = new Set<string>();
  for (let page = 0; page < SCAN_MAX_PAGES && found.length < wanted; page++) {
    const { data, error } = await admin.from("wallets").select("user_id,public_key,created_at").gte("created_at", cursor)
      .order("created_at").order("user_id").limit(SCAN_PAGE).abortSignal(AbortSignal.timeout(4000));
    if (error || !Array.isArray(data)) throw new Error("Wallets unavailable");
    const rows = (data as { user_id?: unknown; public_key?: unknown; created_at?: unknown }[]).filter(item =>
      typeof item.user_id === "string" && typeof item.created_at === "string" && !(item.created_at === cursor && seenAtCursor.has(item.user_id)));
    if (!rows.length) break;
    for (const item of rows) if (found.length < wanted && !granted.has(item.user_id as string)
      && typeof item.public_key === "string" && /^G[A-Z2-7]{55}$/.test(item.public_key)) found.push(item.user_id as string);
    const last = rows[rows.length - 1].created_at as string;
    if (last !== cursor) { cursor = last; seenAtCursor = new Set(); }
    for (const item of rows) if (item.created_at === cursor) seenAtCursor.add(item.user_id as string);
    // A full page all at one timestamp would repeat; 1,000 wallets created in the same microsecond do not happen.
    if (data.length < SCAN_PAGE) break;
  }
  return found;
}

/**
 * One cron run, at most 5 wallets. In every mode it reconciles submitted rows first, of every network epoch [C5][C7].
 * Only in `signup` does it go on to open app rows of this epoch and to new wallets created since USDC_GRANT_SINCE. Each
 * row still open after its turn moves to the back of the queue (updated_at), so a row that cannot progress now never
 * holds the front. Null when there is nothing to do (the route answers 204): in `off`, whenever no row is submitted.
 */
export async function sweepUsdcGrants(): Promise<UsdcGrantSweep | null> {
  const settings = grantSettings();
  if (!settings) throw new Error("USDC grant settings are invalid.");
  const admin = createSupabaseAdmin();
  const queue: { userId: string; epoch: number }[] = [];
  const take = (rows: unknown) => {
    if (!Array.isArray(rows)) throw new Error("Grant rows unavailable");
    for (const item of rows) {
      const value = item as { user_id?: unknown; network_epoch?: unknown };
      if (typeof value.user_id === "string" && typeof value.network_epoch === "number"
        && queue.length < SWEEP_LIMIT && !queue.some(entry => entry.userId === value.user_id))
        queue.push({ userId: value.user_id, epoch: value.network_epoch });
    }
  };
  const submitted = await admin.from(TABLE).select("user_id,origin,network_epoch").eq("status", "submitted")
    .order("updated_at").limit(SWEEP_LIMIT).abortSignal(AbortSignal.timeout(4000));
  if (submitted.error) throw new Error("Grant rows unavailable");
  take(submitted.data);
  if (settings.mode === "signup" && queue.length < SWEEP_LIMIT) {
    const open = await admin.from(TABLE).select("user_id,origin,network_epoch").eq("network_epoch", settings.epoch)
      .in("status", ["pending", "preparing"]).in("origin", ["signup", "sweep"]).order("updated_at").limit(SWEEP_LIMIT)
      .abortSignal(AbortSignal.timeout(4000));
    if (open.error) throw new Error("Grant rows unavailable");
    take(open.data);
    for (const userId of await walletsWithoutGrant(admin, settings, SWEEP_LIMIT - queue.length))
      take([{ user_id: userId, network_epoch: settings.epoch }]);
  }
  if (!queue.length) return null;
  const started = Date.now();
  const results: Partial<Record<UsdcGrantStatus, number>> = {};
  let processed = 0;
  for (const item of queue) {
    if (Date.now() - started > SWEEP_BUDGET_MS) break;
    // Always as the sweep, whatever the row's own origin (review round 1 of #221): for a backfill or manual row the sweep
    // only reconciles its submitted envelope, and never builds a new one, which needs the script and the owner's go.
    const result = await provisionUsdcGrant(item.userId, "sweep");
    processed++;
    results[result.status] = (results[result.status] ?? 0) + 1;
    // To the back of the queue if still open. Only updated_at changes: no compare-and-set reads it.
    await admin.from(TABLE).update({ updated_at: new Date().toISOString() }).eq("user_id", item.userId)
      .eq("network_epoch", item.epoch).in("status", ["pending", "preparing", "submitted"]).abortSignal(AbortSignal.timeout(4000));
    // The treasury is busy, unconfigured, short or at its cap: the rest of the run would only find the same.
    if (STOPS.includes(result.status)) break;
  }
  return { ok: true, mode: settings.mode, processed, results };
}

// ── Admin snapshot [C30] ─────────────────────────────────────────────────────────────────────────────────────────

export type UsdcGrantHealth = {
  mode: UsdcGrantMode;
  treasury: { configured: false } | { configured: true; ok: false }
    | { configured: true; ok: true; usdcAvailableUnits: string; usdcAuthorized: boolean; xlmAvailableStroops: string; numSponsoring: number };
  grants: { ok: false } | { ok: true; epoch: number; open: number; failed: number; paid24h: number };
};

/** Treasury availability and grant counts for the daily admin snapshot (R8). Read-only; never the treasury key. */
export async function readUsdcGrantHealth(): Promise<UsdcGrantHealth> {
  const mode = usdcGrantMode();
  const settings = grantSettings();
  const config = treasuryConfig();
  const treasuryPart = async (): Promise<UsdcGrantHealth["treasury"]> => {
    if (!config) return { configured: false };
    try {
      const [account, ledger] = await Promise.all([readTestnetAccount(config.publicKey), latestLedgerRecord()]);
      const xlm = account && ledger ? availableBalanceFromHorizon(account, ledger, config.publicKey) : null;
      if (!account || !xlm) return { configured: true, ok: false };
      const usdc = testnetUsdcBalance(account);
      return { configured: true, ok: true, usdcAvailableUnits: usdc.balanceUnits, usdcAuthorized: usdc.authorized,
        xlmAvailableStroops: xlm.availableStroops, numSponsoring: account.num_sponsoring };
    } catch { return { configured: true, ok: false }; }
  };
  const grantsPart = async (): Promise<UsdcGrantHealth["grants"]> => {
    if (!settings) return { ok: false };
    try {
      const admin = createSupabaseAdmin();
      const counted = (result: { count: number | null; error: unknown }) => {
        if (result.error || typeof result.count !== "number") throw new Error("Grant count unavailable");
        return result.count;
      };
      const head = () => admin.from(TABLE).select("user_id", { count: "exact", head: true });
      const [open, failed, paid24h] = (await Promise.all([
        head().eq("network_epoch", settings.epoch).in("status", ["pending", "preparing", "submitted"]).abortSignal(AbortSignal.timeout(4000)),
        head().eq("network_epoch", settings.epoch).eq("status", "failed").abortSignal(AbortSignal.timeout(4000)),
        head().eq("status", "paid").gte("submitted_at", new Date(Date.now() - DAY_MS).toISOString()).abortSignal(AbortSignal.timeout(4000)),
      ])).map(counted);
      return { ok: true, epoch: settings.epoch, open, failed, paid24h };
    } catch { return { ok: false }; }
  };
  const [treasury, grants] = await Promise.all([treasuryPart(), grantsPart()]);
  return { mode, treasury, grants };
}
