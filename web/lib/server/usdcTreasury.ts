import "server-only";

import { Asset, Keypair, Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import type { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The shared Stellar Testnet treasury (DESIGN.md §1.6, R6). Two flows pay from it: the 20 USDC referral reward
 * (lib/server/referralPayouts.ts) and the 100 USDC grant (lib/server/usdcGrants.ts). They share one treasury account
 * and therefore one sequence number, so both take the same lease on the single `referral_reward_treasury_lock` row
 * before they build, and both reconcile a saved envelope by its hash before anything new is built.
 *
 * The treasury key exists only in the Vercel Production environment (REFERRAL_REWARD_TREASURY_SECRET / _PUBLIC). A
 * Preview deployment or a staging database has its own lock row, which cannot serialize the same sequence [C6], so
 * neither variable is ever set there (docs/operations/referral-testnet-rewards.md).
 *
 * Everything here was moved from referralPayouts.ts unchanged; the envelope check is generalized from the one
 * payment operation of the referral reward to an expected list of operations and signers.
 */

export const TREASURY_HORIZON_URL = "https://horizon-testnet.stellar.org";
export const TREASURY_RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const TREASURY_USDC_CODE = "USDC";
export const TREASURY_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const MAX_REQUEST_MS = 10_000;
const LOCK_TABLE = "referral_reward_treasury_lock";
const TREASURY_LEASE_MS = 180_000;
/** Horizon's default trustline limit (i64::MAX units), the only limit a grant's changeTrust may carry. */
const DEFAULT_TRUSTLINE_LIMIT = "922337203685.4775807";

type Balance = { asset_type?: unknown; asset_code?: unknown; asset_issuer?: unknown; balance?: unknown };
export type TreasuryAccountData = { account_id: string; sequence: string; balances: Balance[] };
export type TreasuryAdmin = ReturnType<typeof createSupabaseAdmin>;

export function withDeadline<T>(task: PromiseLike<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(task),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(label)), MAX_REQUEST_MS); }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

export async function getJson(path: string): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(`${TREASURY_HORIZON_URL}${path}`, { cache: "no-store", redirect: "error", signal: controller.signal });
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > 262_144) throw new Error("Horizon response too large");
    if (response.status === 404) return { status: 404, body: null };
    if (!response.ok) return { status: response.status, body: null };
    return { status: response.status, body: await response.json() as unknown };
  } finally { clearTimeout(timer); }
}

export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validBalance(value: unknown): value is Balance {
  return object(value);
}

export function decimalUnits(value: string): bigint | null {
  if (!/^(?:0|[1-9]\d{0,15})(?:\.\d{1,7})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 10_000_000n + BigInt((fraction + "0000000").slice(0, 7));
}

export async function accountData(publicKey: string): Promise<TreasuryAccountData | null> {
  const { status, body } = await getJson(`/accounts/${encodeURIComponent(publicKey)}`);
  if (status === 404) return null;
  if (status !== 200 || !object(body) || body.account_id !== publicKey || typeof body.sequence !== "string"
    || !/^(?:0|[1-9]\d{0,19})$/.test(body.sequence) || !Array.isArray(body.balances) || body.balances.length > 1000
    || !body.balances.every(validBalance)) throw new Error("Testnet account lookup failed");
  return { account_id: publicKey, sequence: body.sequence, balances: body.balances };
}

export async function verifyTestnet(): Promise<boolean> {
  const { status, body } = await getJson("/");
  return status === 200 && object(body) && body.network_passphrase === Networks.TESTNET;
}

/** The treasury key pair from the server environment, only when the secret derives the configured public key. */
export function treasuryConfig(): { publicKey: string; keypair: Keypair } | null {
  const secret = process.env.REFERRAL_REWARD_TREASURY_SECRET?.trim();
  const publicKey = process.env.REFERRAL_REWARD_TREASURY_PUBLIC?.trim();
  if (!secret || !publicKey) return null;
  try {
    const keypair = Keypair.fromSecret(secret);
    return keypair.publicKey() === publicKey ? { publicKey, keypair } : null;
  } catch { return null; }
}

/** Take the one treasury lease (lock_id = 1) by compare-and-set, or answer false when another flow holds it. */
export async function acquireTreasuryLease(admin: TreasuryAdmin, token: string): Promise<boolean> {
  const current = await admin.from(LOCK_TABLE).select("lease_token,lease_until").eq("lock_id", 1)
    .abortSignal(AbortSignal.timeout(4000)).maybeSingle();
  if (current.error || !current.data) return false;
  const leaseUntil = current.data.lease_until;
  if (leaseUntil !== null && (typeof leaseUntil !== "string" || !Number.isFinite(Date.parse(leaseUntil)))) return false;
  if (leaseUntil && Date.parse(leaseUntil) > Date.now()) return false;
  let update = admin.from(LOCK_TABLE).update({ lease_token: token,
    lease_until: new Date(Date.now() + TREASURY_LEASE_MS).toISOString(), updated_at: new Date().toISOString() }).eq("lock_id", 1);
  if (current.data.lease_token === null) update = update.is("lease_token", null).is("lease_until", null);
  else if (typeof current.data.lease_token === "string" && leaseUntil) update = update.eq("lease_token", current.data.lease_token).eq("lease_until", leaseUntil);
  else return false;
  const result = await update.select("lease_token").maybeSingle();
  return !result.error && result.data?.lease_token === token;
}

export async function releaseTreasuryLease(admin: TreasuryAdmin, token: string) {
  await admin.from(LOCK_TABLE).update({ lease_token: null, lease_until: null, updated_at: new Date().toISOString() })
    .eq("lock_id", 1).eq("lease_token", token).abortSignal(AbortSignal.timeout(4000));
}

/** Horizon's answer for one hash. "missing" is a 404 only; any other failure is "unknown", never a guess. */
export async function transactionStatus(hash: string): Promise<"success" | "failed" | "missing" | "unknown"> {
  try {
    const { status, body } = await getJson(`/transactions/${hash}`);
    if (status === 404) return "missing";
    if (status !== 200 || !object(body) || body.hash !== hash || typeof body.successful !== "boolean") return "unknown";
    return body.successful ? "success" : "failed";
  } catch { return "unknown"; }
}

/**
 * Horizon's answer for one hash with the envelope it recorded, for flows that must recover a transaction they no longer
 * hold (the grant's re-check of retired hashes). Same statuses as transactionStatus; the XDR only for success or failed.
 */
export async function transactionRecord(hash: string): Promise<{ status: "success" | "failed" | "missing" | "unknown"; envelopeXdr?: string }> {
  try {
    const { status, body } = await getJson(`/transactions/${hash}`);
    if (status === 404) return { status: "missing" };
    if (status !== 200 || !object(body) || body.hash !== hash || typeof body.successful !== "boolean") return { status: "unknown" };
    return { status: body.successful ? "success" : "failed",
      ...(typeof body.envelope_xdr === "string" && body.envelope_xdr.length <= 8192 ? { envelopeXdr: body.envelope_xdr } : {}) };
  } catch { return { status: "unknown" }; }
}

/**
 * The treasury's current sequence number and the ledger in which it last moved (Horizon `sequence_ledger`), or null
 * when the account cannot be read. The ledger bounds how far another witness must have read before its "not found"
 * can say anything about a transaction on an earlier sequence.
 */
export async function treasurySequence(publicKey: string): Promise<{ sequence: bigint; sequenceLedger: number | null } | null> {
  try {
    const { status, body } = await getJson(`/accounts/${encodeURIComponent(publicKey)}`);
    if (status !== 200 || !object(body) || body.account_id !== publicKey || typeof body.sequence !== "string"
      || !/^(?:0|[1-9]\d{0,19})$/.test(body.sequence)) return null;
    const ledger = body.sequence_ledger;
    return { sequence: BigInt(body.sequence),
      sequenceLedger: typeof ledger === "number" && Number.isSafeInteger(ledger) && ledger > 0 ? ledger : null };
  } catch { return null; }
}

/** The latest closed ledger as Horizon reports it (base reserve, close time), or null when it cannot be read. */
export async function latestLedgerRecord(): Promise<Record<string, unknown> | null> {
  try {
    const { status, body } = await getJson("/ledgers?order=desc&limit=1");
    if (status !== 200 || !object(body) || !object(body._embedded) || !Array.isArray(body._embedded.records)
      || body._embedded.records.length !== 1 || !object(body._embedded.records[0])) return null;
    return body._embedded.records[0];
  } catch { return null; }
}

export type RpcTransactionStatus = {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  /** The newest ledger this RPC node has read: its NOT_FOUND says nothing about any later ledger. */
  latestLedger: number;
  /** Unix seconds of the newest and the oldest ledger the RPC node holds: the window its NOT_FOUND speaks for. */
  latestLedgerCloseTime: bigint;
  oldestLedgerCloseTime: bigint;
  /** The recorded envelope, for SUCCESS or FAILED. */
  envelopeXdr?: string;
};

async function rpcCall(method: string, params?: Record<string, unknown>): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(TREASURY_RPC_URL, {
      method: "POST", cache: "no-store", redirect: "error", signal: controller.signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
    });
    if (!response.ok) return null;
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > 262_144) return null;
    const body: unknown = await response.json();
    return object(body) && object(body.result) ? body.result : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

/**
 * Stellar RPC's own answer for one hash, read independently of Horizon (a second witness before a missing envelope
 * may be replaced, [C5]). Null when the RPC is unreachable, is not on Testnet, or answers anything malformed.
 */
export async function rpcTransactionStatus(hash: string): Promise<RpcTransactionStatus | null> {
  if (!/^[a-f0-9]{64}$/.test(hash)) return null;
  const network = await rpcCall("getNetwork");
  if (!object(network) || network.passphrase !== Networks.TESTNET) return null;
  const result = await rpcCall("getTransaction", { hash });
  if (!object(result) || (result.status !== "SUCCESS" && result.status !== "FAILED" && result.status !== "NOT_FOUND")
    || typeof result.latestLedger !== "number" || !Number.isSafeInteger(result.latestLedger) || result.latestLedger < 1
    || typeof result.latestLedgerCloseTime !== "string" || !/^[1-9]\d{0,15}$/.test(result.latestLedgerCloseTime)
    || typeof result.oldestLedgerCloseTime !== "string" || !/^[1-9]\d{0,15}$/.test(result.oldestLedgerCloseTime)) return null;
  return { status: result.status, latestLedger: result.latestLedger, latestLedgerCloseTime: BigInt(result.latestLedgerCloseTime),
    oldestLedgerCloseTime: BigInt(result.oldestLedgerCloseTime),
    ...(typeof result.envelopeXdr === "string" && result.envelopeXdr.length <= 8192 ? { envelopeXdr: result.envelopeXdr } : {}) };
}

/**
 * One operation an envelope must carry, in order. `source`, when given, is the account the operation acts for (its
 * own source, or the transaction source when it has none); when left out the operation source is not checked, as the
 * referral payout never did.
 */
export type ExpectedTreasuryOperation =
  | { type: "payment"; destination: string; amountUnits: bigint; source?: string }
  | { type: "beginSponsoringFutureReserves"; sponsoredId: string; source?: string }
  | { type: "changeTrust"; source: string }
  | { type: "endSponsoringFutureReserves"; source: string };
export type ExpectedTreasuryEnvelope = {
  operations: readonly ExpectedTreasuryOperation[];
  /** Every signature, in order: the treasury first, then any operation source that must also sign. */
  signers: readonly string[];
};

function operationMatches(operation: Transaction["operations"][number], expected: ExpectedTreasuryOperation, transactionSource: string): boolean {
  if (operation.type !== expected.type) return false;
  if (expected.source !== undefined && (operation.source ?? transactionSource) !== expected.source) return false;
  switch (operation.type) {
    case "payment":
      return expected.type === "payment" && operation.destination === expected.destination
        && decimalUnits(operation.amount) === expected.amountUnits
        && operation.asset.code === TREASURY_USDC_CODE && operation.asset.issuer === TREASURY_USDC_ISSUER;
    case "beginSponsoringFutureReserves":
      return expected.type === "beginSponsoringFutureReserves" && operation.sponsoredId === expected.sponsoredId;
    case "changeTrust":
      return operation.line instanceof Asset && operation.line.code === TREASURY_USDC_CODE
        && operation.line.issuer === TREASURY_USDC_ISSUER && operation.limit === DEFAULT_TRUSTLINE_LIMIT;
    case "endSponsoringFutureReserves":
      return true;
    default:
      return false;
  }
}

/**
 * The saved or freshly built treasury envelope, parsed, only when it is exactly the expected Testnet transaction: the
 * treasury as source, no memo, bounded time, the given hash, no extra signers, each expected operation in order and
 * a valid signature from each expected signer. Anything else is null and is never signed further or submitted.
 */
export function validTreasuryEnvelope(envelope: string, hash: string, treasury: string, expected: ExpectedTreasuryEnvelope): Transaction | null {
  try {
    const transaction = TransactionBuilder.fromXDR(envelope, Networks.TESTNET);
    if (!(transaction instanceof Transaction) || transaction.networkPassphrase !== Networks.TESTNET
      || transaction.source !== treasury || transaction.operations.length !== expected.operations.length
      || transaction.signatures.length !== expected.signers.length
      || transaction.memo.type !== "none" || !transaction.timeBounds
      || !/^(?:0|[1-9]\d{0,15})$/.test(transaction.timeBounds.minTime)
      || !/^[1-9]\d{0,15}$/.test(transaction.timeBounds.maxTime)
      || Number(transaction.timeBounds.maxTime) <= Number(transaction.timeBounds.minTime)
      || Buffer.from(transaction.hash()).toString("hex") !== hash || (transaction.extraSigners?.length ?? 0) !== 0) return null;
    for (let index = 0; index < expected.signers.length; index++) {
      const signer = Keypair.fromPublicKey(expected.signers[index]);
      if (!signer.verify(transaction.hash(), transaction.signatures[index].signature)) return null;
    }
    for (let index = 0; index < expected.operations.length; index++)
      if (!operationMatches(transaction.operations[index], expected.operations[index], transaction.source)) return null;
    return transaction;
  } catch { return null; }
}
