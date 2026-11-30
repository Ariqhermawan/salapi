import { nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import { parseCauseV1Campaign, type CauseV1Campaign, type CauseV1Stage } from "@/lib/cause-campaign-v1";

export type CauseV2Stage = CauseV1Stage & { approvedAt: string | null };
export type CauseV2Campaign = Omit<CauseV1Campaign, "stages" | "state"> & {
  state: CauseV1Campaign["state"] | "TestnetWaived";
  stages: CauseV2Stage[];
  refundStarted: boolean;
};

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

export function causeV2Struct(fields: Record<string, xdr.ScVal | xdr.ScVal[]>): xdr.ScVal {
  return nativeToScVal(fields, { type: Object.fromEntries(Object.keys(fields).map(key => [key, ["symbol", null]])) });
}
