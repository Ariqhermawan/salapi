import { StrKey, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import { parseCauseV1Campaign, type CauseV1Campaign, type CauseV1Stage } from "./cause-campaign-v1.ts";

export type CauseV2Stage = CauseV1Stage & { approvedAt: string | null };
export type CauseV2Campaign = Omit<CauseV1Campaign, "stages" | "state"> & {
  state: CauseV1Campaign["state"] | "TestnetWaived";
  stages: CauseV2Stage[];
  refundStarted: boolean;
  /** K14 contract (version 3, route prefix v4): when each stage's organizer fee was claimed (unix seconds), null while
   *  unclaimed. Absent for earlier contracts, whose release pays the fee in the same transaction. */
  feeClaims?: (string | null)[];
};

const U64_MAX = (1n << 64n) - 1n;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Parse the v2-only approval and refund fields while reusing v1's bounded ABI checks. */
export function parseCauseV2Campaign(value: unknown): CauseV2Campaign {
  const raw = value as Record<string, unknown>;
  const state = Array.isArray(raw.state) && raw.state.length === 1 ? raw.state[0] : raw.state;
  const testnetWaived = state === "TestnetWaived";
  const campaign = parseCauseV1Campaign(testnetWaived ? { ...raw, state: "Approved" } : value);
  if (typeof raw.refund_started !== "boolean" || !Array.isArray(raw.stages))
    throw new Error("Invalid Cause v2 campaign state.");
  const stages = raw.stages.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Invalid Cause v2 stage ${index + 1}.`);
    const approvedAt = (item as Record<string, unknown>).approved_at;
    if (approvedAt !== null && (typeof approvedAt !== "bigint" || approvedAt < 0n || approvedAt > (1n << 64n) - 1n))
      throw new Error(`Invalid Cause v2 stage ${index + 1} approval time.`);
    return { ...campaign.stages[index], approvedAt: typeof approvedAt === "bigint" ? approvedAt.toString() : null };
  });
  return { ...campaign, ...(testnetWaived ? { state: "TestnetWaived" as const } : {}), stages, refundStarted: raw.refund_started };
}

/**
 * What donors read about the organizer fee on the K14 contract: null when nothing is due yet (no stage with a fee is
 * released) or the fee is not held apart; otherwise the latest claim time once every due fee is claimed, or null claimedAt
 * while one is still unclaimed.
 */
export function causeFeeClaimStatus(campaign: Pick<CauseV2Campaign, "stages" | "feeClaims">): { claimedAt: string | null } | null {
  const claims = campaign.feeClaims;
  if (!claims) return null;
  const due = campaign.stages.flatMap((stage, index) => stage.released && BigInt(stage.organizerFee) > 0n ? [claims[index] ?? null] : []);
  if (!due.length) return null;
  if (due.includes(null)) return { claimedAt: null };
  return { claimedAt: due.reduce((latest, at) => BigInt(at!) > BigInt(latest!) ? at : latest) };
}

/**
 * K14: organizer fees of released stages that are not claimed yet. The split-claims contract drops them from
 * `escrow` at release but keeps them until claim_fee, so every screen adds them back to what is held.
 */
export function causeHeldFeeStroops(campaign: Pick<CauseV2Campaign, "stages" | "feeClaims">): bigint {
  const claims = campaign.feeClaims;
  if (!claims) return 0n;
  return campaign.stages.reduce((sum, stage, index) => stage.released && claims[index] === null ? sum + BigInt(stage.organizerFee) : sum, 0n);
}

/** `fee_claims(id)` of the K14 contract: one entry per stage, a u64 claim time or None. */
export function parseCauseFeeClaims(value: unknown, stageCount: number): (string | null)[] {
  if (!Array.isArray(value) || value.length !== stageCount) throw new Error("Invalid organizer fee claims.");
  return value.map(item => {
    if (item === null || item === undefined) return null;
    if (typeof item !== "bigint" || item <= 0n || item > U64_MAX) throw new Error("Invalid organizer fee claim time.");
    return item.toString();
  });
}

/**
 * Validate the chain cursor for every row, then strictly parse only this wallet's causes. A creator may be an account
 * (`G…`) or a contract (`C…`): Soroban accepts both, and causes #17/#18 of the USDC deployment were made by a smart
 * wallet. A contract-created row still counts for the cursor and ordering checks; it never matches the signed-in
 * account wallet, so it is skipped. Any other creator value fails the page.
 */
export function parseCauseV2OwnedCampaignPage(value: unknown, wallet: string, before: string) {
  if (!Array.isArray(value) || value.length > 20 || !StrKey.isValidEd25519PublicKey(wallet)
    || typeof before !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(before) || BigInt(before) > U64_MAX)
    throw new Error("Invalid Cause v2 owner history.");
  const rows = value.map(item => {
    if (!record(item) || !record(item.config)) throw new Error("Invalid Cause v2 owner history.");
    const rawId = item.id;
    const id = typeof rawId === "bigint" ? rawId
      : typeof rawId === "number" && Number.isSafeInteger(rawId) ? BigInt(rawId) : null;
    const creator = item.config.creator;
    if (id === null || id < 1n || id > U64_MAX
      || typeof creator !== "string" || !(StrKey.isValidEd25519PublicKey(creator) || StrKey.isValidContract(creator)))
      throw new Error("Invalid Cause v2 owner history.");
    return { item, id, creator };
  });
  if (rows.some((row, index) => index > 0 && row.id >= rows[index - 1].id
    || index === 0 && before !== "0" && row.id >= BigInt(before)))
    throw new Error("Cause v2 history could not be verified.");
  return {
    causes: rows.filter(row => row.creator === wallet).map(row => parseCauseV2Campaign(row.item)),
    nextBefore: rows.length === 20 ? rows.at(-1)!.id.toString() : null,
  };
}

export function causeV2Struct(fields: Record<string, xdr.ScVal | xdr.ScVal[]>): xdr.ScVal {
  return nativeToScVal(fields, { type: Object.fromEntries(Object.keys(fields).map(key => [key, ["symbol", null]])) });
}
