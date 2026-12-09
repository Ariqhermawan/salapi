import "server-only";

import { availableBalanceFromHorizon } from "@/lib/available-balance";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The policy half of network fee sponsorship (docs/usdc-migration/FEE-SPONSORSHIP.md). lib/server/stellar.ts builds the
 * fee-bump (or the sponsored-reserve transaction) and loads this module only while NETWORK_FEE_SPONSOR_MODE is `on`, so
 * with the mode off nothing here runs: no Horizon read, no database row.
 *
 * Before the sponsor signs anything, it must hold:
 *   1. the sponsor's available XLM (native less its reserve, which counts every reserve it sponsors, and liabilities)
 *      covers the floor NETWORK_FEE_SPONSOR_MIN_XLM plus this fee and any reserve this envelope adds;
 *   2. the wallet has fewer than NETWORK_FEE_SPONSOR_DAILY_LIMIT sponsored envelopes in the last 24 h, and this
 *      envelope's hashes are recorded (reserve_network_fee_sponsorship) before it is submitted.
 * Any failure refuses the write. Nothing ever falls back to the user's own XLM.
 */

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const READ_TIMEOUT_MS = 4_000;
const STROOPS_PER_XLM = 10_000_000n;

export const DEFAULT_DAILY_LIMIT = 50;
export const DEFAULT_MIN_XLM = 100n;

export type SponsoredEnvelopeKind = "fee_bump" | "account" | "trustline";

export type SponsoredEnvelope = {
  /** The wallet whose write this is (the inner source, or the new account). */
  walletAddress: string;
  sponsorPublic: string;
  outerHash: string;
  innerHash: string;
  /** The fee the sponsor offers for this envelope, in stroops. */
  feeStroops: bigint;
  /** Base reserves the sponsor takes on for this envelope (2 for a new account, 1 for a trustline, 0 otherwise). */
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
    && (envelope.kind === "fee_bump" || envelope.kind === "account" || envelope.kind === "trustline");
}

async function horizonJson(path: string): Promise<unknown> {
  const response = await fetch(`${HORIZON_TESTNET}/${path}`, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("Horizon read failed");
  return response.json();
}

/** The sponsor's available XLM in stroops, or null when it cannot be read (never a made-up zero or balance). */
export async function sponsorAvailableStroops(sponsorPublic: string): Promise<{ availableStroops: bigint; baseReserveStroops: bigint } | null> {
  try {
    const [account, ledgers] = await Promise.all([
      horizonJson(`accounts/${sponsorPublic}`),
      horizonJson("ledgers?order=desc&limit=1"),
    ]);
    const ledger = (ledgers as { _embedded?: { records?: unknown[] } })?._embedded?.records?.[0];
    const balance = availableBalanceFromHorizon(account, ledger, sponsorPublic);
    const baseReserve = (ledger as { base_reserve_in_stroops?: unknown } | undefined)?.base_reserve_in_stroops;
    if (!balance || typeof baseReserve !== "number" || !Number.isSafeInteger(baseReserve) || baseReserve <= 0) return null;
    return { availableStroops: BigInt(balance.availableStroops), baseReserveStroops: BigInt(baseReserve) };
  } catch { return null; }
}

/** How old (from its start) a warmed sponsor read may be when the floor check uses it. Used once. */
export const WARM_SPONSOR_READ_MS = 5_000;
type SponsorBalance = Awaited<ReturnType<typeof sponsorAvailableStroops>>;
let warmed: { sponsorPublic: string; at: number; read: Promise<SponsorBalance> } | null = null;

/** Starts the sponsor read the floor check will need, while the caller does its own steps (lib/server/stellar.ts). */
export function warmSponsorBalance(sponsorPublic: string, now: () => number = Date.now): void {
  warmed = { sponsorPublic, at: now(), read: sponsorAvailableStroops(sponsorPublic) };
}

/** The warmed read when it is this sponsor's, at most WARM_SPONSOR_READ_MS old and answered; otherwise a live read. */
async function sponsorBalanceForCheck(sponsorPublic: string, now: () => number): Promise<SponsorBalance> {
  const warm = warmed;
  warmed = null;
  const reused = warm && warm.sponsorPublic === sponsorPublic && now() - warm.at <= WARM_SPONSOR_READ_MS ? await warm.read : null;
  return reused ?? sponsorAvailableStroops(sponsorPublic);
}

/**
 * Checks the sponsor's floor, then records the envelope against the wallet's daily limit, before anything is signed by
 * the sponsor or submitted. `{ ok: true }` only when both pass; a retry of the identical envelope (same outer hash) is
 * not counted again.
 */
export async function authorizeSponsoredEnvelope(
  envelope: SponsoredEnvelope,
  policy: SponsorPolicy = sponsorPolicy(),
  now: () => number = Date.now,
): Promise<{ ok: true } | { ok: false; reason: SponsorRefusal }> {
  if (!validEnvelope(envelope)) return { ok: false, reason: "unavailable" };
  const sponsor = await sponsorBalanceForCheck(envelope.sponsorPublic, now);
  if (!sponsor) return { ok: false, reason: "unavailable" };
  const needed = policy.minXlmStroops + envelope.feeStroops + BigInt(envelope.newReserves) * sponsor.baseReserveStroops;
  if (sponsor.availableStroops < needed) return { ok: false, reason: "sponsor_low" };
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
