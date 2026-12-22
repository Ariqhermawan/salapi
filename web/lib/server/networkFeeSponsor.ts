import "server-only";

import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { availableFromLedger } from "@/lib/available-balance";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The policy half of network fee sponsorship (docs/usdc-migration/FEE-SPONSORSHIP.md). lib/server/stellar.ts builds the
 * fee-bump (or the sponsored-reserve transaction) and loads this module only while NETWORK_FEE_SPONSOR_MODE is `on`, so
 * with the mode off nothing here runs: no network read, no database row.
 *
 * Before the sponsor signs anything, it must hold:
 *   1. the sponsor's available XLM (native less its reserve, which counts every reserve it sponsors, and liabilities)
 *      covers the floor NETWORK_FEE_SPONSOR_MIN_XLM plus this fee and any reserve this envelope adds;
 *   2. the wallet has fewer than NETWORK_FEE_SPONSOR_DAILY_LIMIT sponsored envelopes in the last 24 h, and this
 *      envelope's hashes are recorded (reserve_network_fee_sponsorship) before it is submitted;
 *   3. those envelopes and this one offer at most WALLET_DAILY_FEE_XLM together.
 * Any failure refuses the write. Nothing ever falls back to the user's own XLM.
 */

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
/** The RPC lib/server/stellar.ts submits through. It sits behind a CDN, so a new connection costs ~40 ms where Horizon's
 *  costs ~750 ms from Singapore: the sponsor's account is read here, live, on every check. */
const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const READ_TIMEOUT_MS = 4_000;
const STROOPS_PER_XLM = 10_000_000n;

export const DEFAULT_DAILY_LIMIT = 50;
export const DEFAULT_MIN_XLM = 100n;
/** New accounts stop at this much, well above the floor for everyone else, so sign-ups never use up what the people who
 *  already have a wallet need for their own fees (owner decision, 22 Dec 2026). */
export const NEW_ACCOUNT_MIN_XLM = 1_000n;
/** The most one wallet's envelopes may offer in 24 h, so a few wallets cannot use up everyone's fees (owner decision,
 *  22 Dec 2026, for Testnet: the busiest wallet that day had offered 1.7 XLM). Two envelopes at the 10 XLM cap still fit.
 *  Count it again before Mainnet. */
export const WALLET_DAILY_FEE_XLM = 20n;

export type SponsoredEnvelopeKind = "fee_bump" | "account" | "trustline" | "signer";

export type SponsoredEnvelope = {
  /** The wallet whose write this is (the inner source, or the new account). */
  walletAddress: string;
  sponsorPublic: string;
  outerHash: string;
  innerHash: string;
  /** The fee the sponsor offers for this envelope, in stroops. */
  feeStroops: bigint;
  /** Base reserves the sponsor takes on for this envelope (2 for a new account, 1 for a trustline or a passkey wallet's
   *  signer, 0 otherwise). */
  newReserves: number;
  kind: SponsoredEnvelopeKind;
};

export type SponsorRefusal = "daily_limit" | "sponsor_low" | "unavailable";

export type SponsorPolicy = { dailyLimit: number; minXlmStroops: bigint };

/** NETWORK_FEE_SPONSOR_DAILY_LIMIT (1–10,000, default 50) and NETWORK_FEE_SPONSOR_MIN_XLM (whole XLM, default 100). */
export function sponsorPolicy(env: Record<string, string | undefined> = process.env): SponsorPolicy {
  const limitText = (env.NETWORK_FEE_SPONSOR_DAILY_LIMIT ?? "").trim();
  const limit = /^[1-9]\d{0,4}$/.test(limitText) && Number(limitText) <= 10_000 ? Number(limitText) : DEFAULT_DAILY_LIMIT;
  const floorText = (env.NETWORK_FEE_SPONSOR_MIN_XLM ?? "").trim();
  const floor = /^(?:0|[1-9]\d{0,8})$/.test(floorText) ? BigInt(floorText) : DEFAULT_MIN_XLM;
  return { dailyLimit: limit, minXlmStroops: floor * STROOPS_PER_XLM };
}

const HASH = /^[a-f0-9]{64}$/;
const ADDRESS = /^G[A-Z2-7]{55}$/;

function validEnvelope(envelope: SponsoredEnvelope) {
  return ADDRESS.test(envelope.walletAddress) && ADDRESS.test(envelope.sponsorPublic)
    && envelope.walletAddress !== envelope.sponsorPublic
    && HASH.test(envelope.outerHash) && HASH.test(envelope.innerHash)
    && typeof envelope.feeStroops === "bigint" && envelope.feeStroops > 0n && envelope.feeStroops <= 1_000_000_000n
    && Number.isInteger(envelope.newReserves) && envelope.newReserves >= 0 && envelope.newReserves <= 2
    && (envelope.kind === "fee_bump" || envelope.kind === "account" || envelope.kind === "trustline" || envelope.kind === "signer");
}

async function horizonJson(path: string): Promise<unknown> {
  const response = await fetch(`${HORIZON_TESTNET}/${path}`, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("Horizon read failed");
  return response.json();
}

async function rpcResult(method: string, params?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(RPC_URL, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params === undefined ? {} : { params }) }),
  });
  if (!response.ok) throw new Error("RPC read failed");
  const result = (await response.json() as { result?: unknown })?.result;
  if (!result || typeof result !== "object") throw new Error("RPC read failed");
  return result as Record<string, unknown>;
}

/**
 * How long the network's base reserve, once read, stands for it. It is a protocol parameter (0.5 XLM since 2019) that
 * only a validator vote changes, unlike the sponsor's balance, which is read live on every check. RPC's only source for
 * it is getLatestLedger, which carries the whole ledger's metadata (~0.5 MB, ~0.8 s), so it is read from Horizon.
 */
export const BASE_RESERVE_READ_MS = 60 * 60_000;
let keptBaseReserve: { at: number; value: bigint } | null = null;

/** The network's base reserve in stroops: the value read in the last BASE_RESERVE_READ_MS, else a live Horizon read.
 *  Only an answered read is kept; a read in flight is never shared, so no check waits on one started elsewhere. */
async function networkBaseReserve(now: () => number): Promise<bigint | null> {
  if (keptBaseReserve && now() - keptBaseReserve.at <= BASE_RESERVE_READ_MS) return keptBaseReserve.value;
  try {
    const ledgers = await horizonJson("ledgers?order=desc&limit=1") as { _embedded?: { records?: Array<{ base_reserve_in_stroops?: unknown }> } };
    const value = ledgers?._embedded?.records?.[0]?.base_reserve_in_stroops;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
    keptBaseReserve = { at: now(), value: BigInt(value) };
    return keptBaseReserve.value;
  } catch { return null; }
}

/** Starts the base reserve read when none is kept (lib/server/stellar.ts calls it at Prepare). */
export function warmBaseReserve(now: () => number = Date.now): void {
  void networkBaseReserve(now);
}

/** The sponsor's available XLM in stroops, or null when it cannot be read (never a made-up zero or balance): its account
 *  entry, read live from the ledger through the RPC, under the one reserve rule (lib/available-balance.ts) Horizon's
 *  figures go through too. */
export async function sponsorAvailableStroops(sponsorPublic: string, now: () => number = Date.now): Promise<{ availableStroops: bigint; baseReserveStroops: bigint } | null> {
  try {
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(sponsorPublic).xdrAccountId() }));
    const [entries, baseReserveStroops] = await Promise.all([
      rpcResult("getLedgerEntries", { keys: [key.toXDR("base64")] }),
      networkBaseReserve(now),
    ]);
    const found = Array.isArray(entries.entries) && entries.entries.length === 1 ? entries.entries[0] as { xdr?: unknown } : null;
    if (typeof found?.xdr !== "string" || baseReserveStroops === null) return null;
    const data = xdr.LedgerEntryData.fromXDR(found.xdr, "base64").toXdrObject();
    if (!("account" in data)) return null;
    const account = data.account;
    if (account.accountId.type !== 0 || StrKey.encodeEd25519PublicKey(Buffer.from(account.accountId.ed25519)) !== sponsorPublic) return null;
    const v1 = account.ext.v === 1 ? account.ext.v1 : null;
    const v2 = v1?.ext.v === 2 ? v1.ext.v2 : null;
    const balance = availableFromLedger({ nativeStroops: account.balance, liabilitiesStroops: v1?.liabilities.selling ?? 0n,
      subentries: account.numSubEntries, sponsoring: v2?.numSponsoring ?? 0, sponsored: v2?.numSponsored ?? 0, baseReserveStroops });
    return balance ? { availableStroops: BigInt(balance.availableStroops), baseReserveStroops } : null;
  } catch { return null; }
}

/** How old (from its start) a warmed sponsor read may be when the floor check uses it. Used once. */
export const WARM_SPONSOR_READ_MS = 5_000;
type SponsorBalance = Awaited<ReturnType<typeof sponsorAvailableStroops>>;
let warmed: { sponsorPublic: string; at: number; read: Promise<SponsorBalance> } | null = null;

/** Starts the sponsor read the floor check will need, while the caller does its own steps (lib/server/stellar.ts). */
export function warmSponsorBalance(sponsorPublic: string, now: () => number = Date.now): void {
  warmed = { sponsorPublic, at: now(), read: sponsorAvailableStroops(sponsorPublic, now) };
}

/** The warmed read when it is this sponsor's, at most WARM_SPONSOR_READ_MS old and answered; otherwise a live read. */
async function sponsorBalanceForCheck(sponsorPublic: string, now: () => number): Promise<SponsorBalance> {
  const warm = warmed;
  warmed = null;
  const reused = warm && warm.sponsorPublic === sponsorPublic && now() - warm.at <= WARM_SPONSOR_READ_MS ? await warm.read : null;
  return reused ?? sponsorAvailableStroops(sponsorPublic, now);
}

/** What the sponsor already offered for this wallet's other envelopes in the last 24 h, in stroops, or null when unread.
 *  ponytail: a read of its own next to the reservation, whose count stays the hard limit. Move the sum into
 *  reserve_network_fee_sponsorship when Mainnet needs one figure for both. */
async function offeredToday(envelope: SponsoredEnvelope, policy: SponsorPolicy, now: () => number): Promise<bigint | null> {
  try {
    const { data, error } = await createSupabaseAdmin().from("network_fee_sponsorships").select("fee_stroops")
      .eq("wallet_address", envelope.walletAddress).neq("outer_hash", envelope.outerHash)
      .gt("created_at", new Date(now() - 86_400_000).toISOString()).limit(policy.dailyLimit);
    return error || !Array.isArray(data) ? null : data.reduce((sum, row) => sum + BigInt(row.fee_stroops), 0n);
  } catch { return null; }
}

/**
 * Checks the sponsor's floor and what the wallet's day already offered, then records the envelope against the wallet's
 * daily limit, before anything is signed by the sponsor or submitted. `{ ok: true }` only when all pass; a retry of the
 * identical envelope (same outer hash) is not counted again.
 */
export async function authorizeSponsoredEnvelope(
  envelope: SponsoredEnvelope,
  policy: SponsorPolicy = sponsorPolicy(),
  now: () => number = Date.now,
): Promise<{ ok: true } | { ok: false; reason: SponsorRefusal }> {
  if (!validEnvelope(envelope)) return { ok: false, reason: "unavailable" };
  const [sponsor, offered] = await Promise.all([sponsorBalanceForCheck(envelope.sponsorPublic, now), offeredToday(envelope, policy, now)]);
  if (!sponsor || offered === null) return { ok: false, reason: "unavailable" };
  const accountFloor = NEW_ACCOUNT_MIN_XLM * STROOPS_PER_XLM;
  const floor = envelope.kind === "account" && accountFloor > policy.minXlmStroops ? accountFloor : policy.minXlmStroops;
  const needed = floor + envelope.feeStroops + BigInt(envelope.newReserves) * sponsor.baseReserveStroops;
  if (sponsor.availableStroops < needed) return { ok: false, reason: "sponsor_low" };
  if (offered + envelope.feeStroops > WALLET_DAILY_FEE_XLM * STROOPS_PER_XLM) return { ok: false, reason: "daily_limit" };
  try {
    const { data, error } = await createSupabaseAdmin().rpc("reserve_network_fee_sponsorship", {
      p_wallet_address: envelope.walletAddress,
      p_outer_hash: envelope.outerHash,
      p_inner_hash: envelope.innerHash,
      // bigint as a decimal string: PostgREST casts it to bigint, and no float ever touches it.
      p_fee_stroops: envelope.feeStroops.toString(),
      p_kind: envelope.kind,
      p_daily_limit: policy.dailyLimit,
    });
    if (error) return { ok: false, reason: "unavailable" };
    if (data === "reserved" || data === "existing") return { ok: true };
    if (data === "limited") return { ok: false, reason: "daily_limit" };
    return { ok: false, reason: "unavailable" };
  } catch { return { ok: false, reason: "unavailable" }; }
}

/**
 * The outer (fee-bump) hash Horizon knows for a user-signed inner hash, or null when the hash is not the inner
 * transaction of a fee-bump (or Horizon cannot say). Horizon answers /transactions/<hash> for either hash of a fee-bump.
 */
export async function feeBumpHashForInner(innerHash: string): Promise<string | null> {
  if (!HASH.test(innerHash)) return null;
  try {
    const record = await horizonJson(`transactions/${innerHash}`) as {
      hash?: unknown; fee_bump_transaction?: { hash?: unknown }; inner_transaction?: { hash?: unknown };
    };
    const outer = record?.fee_bump_transaction?.hash;
    if (record?.inner_transaction?.hash !== innerHash || typeof outer !== "string" || !HASH.test(outer) || outer === innerHash) return null;
    return outer;
  } catch { return null; }
}
