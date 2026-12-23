import "server-only";

import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The organizer's one-payment steps on a Cause v5 cause (a proof, a claim), saved with their hash in the shared
 * operations table before they are submitted. An outcome nobody saw is looked up here and never sent again.
 */

export type OrganizerStepAction = "submit_proof" | "claim_fee";
export type OrganizerStepStatus = "submitting" | "confirmed" | "failed";
export type OrganizerStep = { id: string; action: OrganizerStepAction; campaignId: bigint; hash: string; maxTime: bigint; mark: bigint };

const TABLE = "cause_campaign_v2_operations";
const COLUMNS = "operation_id,campaign_id,action,transaction_hash,transaction_xdr,payload";
const timeout = () => AbortSignal.timeout(4_000);

/** The contract's own figure that only this step raises: higher now than before the step means the step landed. */
export function stepMark(action: OrganizerStepAction, campaign: CauseV5Campaign): bigint {
  return action === "submit_proof" ? BigInt(campaign.proofCount) : campaign.incomeClaimed;
}

function stepOf(value: unknown): OrganizerStep {
  const row = value as Record<string, unknown>, payload = row.payload as Record<string, unknown> | null;
  if (typeof row.operation_id !== "string" || row.action !== "submit_proof" && row.action !== "claim_fee" || typeof row.campaign_id !== "string"
    || typeof row.transaction_hash !== "string" || typeof row.transaction_xdr !== "string" || typeof payload?.mark !== "string")
    throw new Error("A saved cause step is unreadable.");
  const transaction = TransactionBuilder.fromXDR(row.transaction_xdr, Networks.TESTNET);
  const maxTime = "timeBounds" in transaction ? transaction.timeBounds?.maxTime : undefined;
  if (!maxTime) throw new Error("A saved cause step is unreadable.");
  return { id: row.operation_id, action: row.action, campaignId: BigInt(row.campaign_id), hash: row.transaction_hash,
    maxTime: BigInt(maxTime), mark: BigInt(payload.mark) };
}

/** Saves a signed step BEFORE it is submitted. Throws when it cannot be saved: then nothing may be submitted. */
export async function saveOrganizerStep(input: { ownerId: string; walletAddress: string; contractId: string; campaign: CauseV5Campaign;
  action: OrganizerStepAction; hash: string; transactionXdr: string; feeStroops: string; amount?: bigint; proofHash?: string }): Promise<OrganizerStep> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).insert({
    owner_id: input.ownerId, wallet_address: input.walletAddress, contract_id: input.contractId, campaign_id: input.campaign.id.toString(),
    action: input.action, status: "submitting", transaction_hash: input.hash, transaction_xdr: input.transactionXdr, fee_stroops: input.feeStroops,
    amount_stroops: input.amount?.toString() ?? null,
    payload: { kind: `cause_v5_${input.action}`, mark: stepMark(input.action, input.campaign).toString(), ...(input.proofHash ? { proofHash: input.proofHash } : {}) },
  }).select(COLUMNS).single();
  if (error) throw new Error("The cause step could not be saved. Nothing was sent.");
  return stepOf(data);
}

/** Asks Stellar what became of a saved step and records the answer. It never sends anything. */
export async function settleOrganizerStep(step: OrganizerStep): Promise<OrganizerStepStatus> {
  const outcome = await callOutcome(step.hash, step.maxTime, async () => {
    const read = await readCauseV5(step.campaignId);
    if (!read) throw new Error("The cause could not be read.");
    return stepMark(step.action, read.campaign) > step.mark;
  });
  if (!outcome) return "submitting";
  const status = outcome.landed ? "confirmed" : "failed";
  await closeOrganizerStep(step, status);
  return status;
}

/** Records how a step ended. "failed" without asking Stellar is only for one that was certainly never sent. `paid` is what
 *  the contract said it paid for a claim. */
export async function closeOrganizerStep(step: OrganizerStep, status: "confirmed" | "failed", paid?: unknown): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await createSupabaseAdmin().from(TABLE).update({ status, updated_at: now, confirmed_at: now,
    ...(step.action === "claim_fee" && typeof paid === "bigint" ? { amount_stroops: paid.toString() } : {}) })
    .eq("operation_id", step.id).in("status", ["submitting", "pending"]);
  if (error) throw new Error("The cause step could not be saved.");
}

async function openSteps(ownerId: string, contractId: string, campaignId: bigint): Promise<OrganizerStep[]> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).select(COLUMNS).eq("owner_id", ownerId).eq("contract_id", contractId)
    .eq("campaign_id", campaignId.toString()).in("action", ["submit_proof", "claim_fee"]).in("status", ["submitting", "pending"])
    .limit(20).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved cause steps could not be read.");
  return (data as unknown[]).map(stepOf);
}

/** Settles this organizer's open steps on one cause. True while the outcome of any of them is still unknown. */
export async function organizerStepOpen(ownerId: string, contractId: string, campaignId: bigint): Promise<boolean> {
  return (await Promise.all((await openSteps(ownerId, contractId, campaignId)).map(settleOrganizerStep))).includes("submitting");
}

/** Whether the step with this hash is on record as one that never landed and never will. */
export async function organizerStepFailed(contractId: string, hash: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).select("operation_id").eq("contract_id", contractId)
    .eq("transaction_hash", hash).eq("status", "failed").limit(1).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved cause steps could not be read.");
  return data.length > 0;
}

/** Whether another step was saved in the same moment: two devices confirming at once. Asked after saving and before
 *  sending, so at least one of the two sees the other and neither is sent on the other's figures. */
export async function anotherStepOpen(step: OrganizerStep, ownerId: string, contractId: string): Promise<boolean> {
  return (await openSteps(ownerId, contractId, step.campaignId)).some(open => open.id !== step.id);
}
