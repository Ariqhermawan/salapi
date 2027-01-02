import "server-only";

import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { CauseV5Refusal, EXPIRY_MARGIN_SECONDS } from "@/lib/cause-v5-withdrawal";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { discardStepCover } from "@/lib/server/causeV1Drafts";
import { coverOf, serveLandedWords, type CauseV5SavedWords } from "@/lib/server/causeV5Edit";
import { causeV5Failure, networkFeeRefused, record } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { inTime } from "@/lib/server/early-read";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { dropCatalogSnapshots } from "@/lib/server/publicCatalogSnapshot";
import { submitPreparedContractCallAs } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The organizer's one-payment steps on a Cause v5 cause (a proof, a claim, a setting, an edit), saved with their hash in the shared
 * operations table before they are submitted. An outcome nobody saw is looked up here and never sent again.
 */

const INCOME = ["submit_proof", "claim_fee"] as const, SETTINGS = ["set_paused", "set_unlisted", "end", "edit_metadata", "update_goal"] as const;
export type OrganizerStepAction = typeof INCOME[number] | typeof SETTINGS[number];
const isSetting = (action: OrganizerStepAction) => (SETTINGS as readonly string[]).includes(action);
/** `landed`: an edit is on Stellar and the app does not serve its text yet. It stays open until it does. */
export type OrganizerStepStatus = "submitting" | "landed" | "confirmed" | "failed";
export type OrganizerStep = { id: string; ownerId: string; walletAddress: string; contractId: string; action: OrganizerStepAction; campaignId: bigint; hash: string; maxTime: bigint; mark: bigint;
  /** Only on `edit_metadata`: what the text becomes once it lands. */
  words: CauseV5SavedWords | null };

const TABLE = "cause_campaign_v2_operations";
const COLUMNS = "operation_id,owner_id,wallet_address,contract_id,campaign_id,action,transaction_hash,transaction_xdr,payload";
const timeout = () => AbortSignal.timeout(4_000);
/** How long the scheduled look may take, of the 60 seconds its route has for all its jobs. */
const LOOK_MS = 25_000;

/** The contract's own figure that only this step raises: higher now than before the step means the step landed. A setting
 *  has none: the organizer can turn it back. */
export function stepMark(action: OrganizerStepAction, campaign: CauseV5Campaign): bigint {
  return isSetting(action) ? 0n : action === "submit_proof" ? BigInt(campaign.proofCount) : campaign.incomeClaimed;
}

function stepOf(value: unknown): OrganizerStep {
  const row = value as Record<string, unknown>, payload = row.payload as Record<string, unknown> | null;
  const words = record(payload?.words) ? payload.words as CauseV5SavedWords : null;
  if (typeof row.operation_id !== "string" || typeof row.owner_id !== "string" || typeof row.wallet_address !== "string" || typeof row.contract_id !== "string"
    || (row.action === "edit_metadata") !== (words !== null) || ![...INCOME, ...SETTINGS].some(action => action === row.action) || typeof row.campaign_id !== "string"
    || typeof row.transaction_hash !== "string" || typeof row.transaction_xdr !== "string" || typeof payload?.mark !== "string")
    throw new Error("A saved cause step is unreadable.");
  const transaction = TransactionBuilder.fromXDR(row.transaction_xdr, Networks.TESTNET);
  const maxTime = "timeBounds" in transaction ? transaction.timeBounds?.maxTime : undefined;
  if (!maxTime) throw new Error("A saved cause step is unreadable.");
  return { id: row.operation_id, ownerId: row.owner_id, walletAddress: row.wallet_address, contractId: row.contract_id, action: row.action as OrganizerStepAction, campaignId: BigInt(row.campaign_id),
    hash: row.transaction_hash, maxTime: BigInt(maxTime), mark: BigInt(payload.mark), words };
}

/** Saves a signed step BEFORE it is submitted. Throws when it cannot be saved: then nothing may be submitted. */
export async function saveOrganizerStep(input: { ownerId: string; walletAddress: string; contractId: string; campaign: CauseV5Campaign;
  action: OrganizerStepAction; hash: string; transactionXdr: string; feeStroops: string; amount?: bigint; proofHash?: string; words?: CauseV5SavedWords }): Promise<OrganizerStep> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).insert({
    owner_id: input.ownerId, wallet_address: input.walletAddress, contract_id: input.contractId, campaign_id: input.campaign.id.toString(),
    action: input.action, status: "submitting", transaction_hash: input.hash, transaction_xdr: input.transactionXdr, fee_stroops: input.feeStroops,
    amount_stroops: input.amount?.toString() ?? null,
    payload: { kind: `cause_v5_${input.action}`, mark: stepMark(input.action, input.campaign).toString(), ...(input.proofHash ? { proofHash: input.proofHash } : {}),
      ...(input.words ? { words: input.words } : {}) },
  }).select(COLUMNS).single();
  if (error) throw new Error("The cause step could not be saved. Nothing was sent.");
  return stepOf(data);
}

/** Whether nothing of a step that landed is left to do. An edit is over once donors read it, so its text comes before its record. */
const wordsServed = async ({ ownerId, contractId, campaignId, words }: OrganizerStep): Promise<boolean> =>
  words === null || serveLandedWords(ownerId, contractId, campaignId, words);

/** Asks Stellar what became of a saved step and records the answer. It never sends anything. */
export async function settleOrganizerStep(step: OrganizerStep): Promise<OrganizerStepStatus> {
  const outcome = await callOutcome(step.hash, step.maxTime, async () => {
    // For a setting only the record of its hash can tell.
    if (isSetting(step.action)) return true;
    const read = await readCauseV5(step.campaignId);
    if (!read) throw new Error("The cause could not be read.");
    return stepMark(step.action, read.campaign) > step.mark;
  });
  if (!outcome) return "submitting";
  if (outcome.landed && !await wordsServed(step)) return "landed";
  const status = outcome.landed ? "confirmed" : "failed";
  await closeOrganizerStep(step, status);
  return status;
}

/** Records how a step ended. "failed" without asking Stellar is only for one that was certainly never sent. `paid` is what
 *  the contract said it paid for a claim. Every setting that landed passes here, also one only found later. */
export async function closeOrganizerStep(step: OrganizerStep, status: "confirmed" | "failed", paid?: unknown): Promise<void> {
  if (status === "confirmed") dropCatalogSnapshots(step.action);
  const now = new Date().toISOString();
  const { error } = await createSupabaseAdmin().from(TABLE).update({ status, updated_at: now, confirmed_at: now,
    ...(step.action === "claim_fee" && typeof paid === "bigint" ? { amount_stroops: paid.toString() } : {}) })
    .eq("operation_id", step.id).in("status", ["submitting", "pending"]);
  if (error) throw new Error("The cause step could not be saved.");
  // The photo of an edit that never landed is on no page. While that is unknown it stays: it may be on one.
  const cover = status === "failed" && coverOf(step.words?.edit);
  if (cover) await discardStepCover({ ownerId: step.ownerId, address: step.walletAddress }, step.campaignId.toString(), cover.path, step.contractId);
  // Pausing, hiding or ending a cause changes which causes (and organizers) the landing counts.
  if (status === "confirmed" && isSetting(step.action)) refreshLandingStatsAfter();
}

/** Submits a saved step, once, and records how it ended. Throws unless it is known to have landed. */
export async function sendOrganizerStep(step: OrganizerStep, ...call: Parameters<typeof submitPreparedContractCallAs>): Promise<void> {
  // From here it may have landed, so only Stellar's answer counts, never an error.
  let status: OrganizerStepStatus = "submitting", feeRefused = false;
  try {
    const sent = await submitPreparedContractCallAs(...call);
    feeRefused = !sent.ok && networkFeeRefused(sent.error);
    if (sent.ok && !await wordsServed(step)) status = "landed";
    else if (sent.ok) await closeOrganizerStep(step, status = "confirmed", sent.value);
    // Without a hash it never left (the sponsor refused the fee, say), so it can be reviewed again at once.
    else if (!sent.hash) await closeOrganizerStep(step, status = "failed");
    else status = await settleOrganizerStep(step);
  } catch (error) { causeV5Failure(error); }
  if (feeRefused) throw new CauseV5Refusal("network_fee");
  if (status !== "confirmed") throw new CauseV5Refusal(status === "failed" ? "unavailable" : "checking");
}

async function openSteps(ownerId: string, contractId: string, campaignId: bigint, actions: readonly OrganizerStepAction[] = INCOME): Promise<OrganizerStep[]> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).select(COLUMNS).eq("owner_id", ownerId).eq("contract_id", contractId)
    .eq("campaign_id", campaignId.toString()).in("action", [...actions]).in("status", ["submitting", "pending"])
    .limit(20).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved cause steps could not be read.");
  return (data as unknown[]).map(stepOf);
}

/** Settles this organizer's open proofs and claims on one cause. True while the outcome of any of them is still unknown. */
export async function organizerStepOpen(ownerId: string, contractId: string, campaignId: bigint): Promise<boolean> {
  return (await Promise.all((await openSteps(ownerId, contractId, campaignId)).map(settleOrganizerStep))).includes("submitting");
}

/** The same for the settings and edits. One past its expiry holds nothing back: it can never land any more, and the contract
 *  says how the cause stands. An edit that did land holds the others back until its text is served, however long that takes. */
export async function settingOpen(ownerId: string, contractId: string, campaignId: bigint, nowSeconds: bigint): Promise<boolean> {
  const steps = await openSteps(ownerId, contractId, campaignId, SETTINGS);
  return (await Promise.all(steps.map(async step => {
    const status = await settleOrganizerStep(step);
    return status === "landed" || status === "submitting" && nowSeconds <= step.maxTime + EXPIRY_MARGIN_SECONDS;
  }))).includes(true);
}

/** The scheduled look (app/api/cron/transaction-receipts) at every open edit, so donors read the story again when Stellar took an edit,
 *  its text could not be saved, and the organizer does not come back to Manage. It sends nothing. One that never landed is closed too,
 *  with its unused photo: the RPC can say so for a few days only, and a step nobody can judge any more would stay open for good. */
export async function serveLandedEdits(): Promise<{ ok: boolean; checked: number; served: number }> {
  const report = { ok: true, checked: 0, served: 0 }, contractId = causeDeployment("v5")?.contractId;
  if (causeV5Phase() === "off" || !contractId) return report;
  try {
    // ponytail: the newest 10 a run. Only an edit whose answer was lost stays open, and only in a cause's first 15 minutes.
    const { data, error } = await createSupabaseAdmin().from(TABLE).select(COLUMNS).eq("contract_id", contractId).eq("action", "edit_metadata")
      .in("status", ["submitting", "pending"]).order("created_at", { ascending: false }).limit(10).abortSignal(timeout());
    if (error || !Array.isArray(data)) throw new Error("The saved cause steps could not be read.");
    const looked = Promise.all((data as unknown[]).map(async row => {
      report.checked++;
      try {
        const status = await settleOrganizerStep(stepOf(row));
        if (status === "landed") report.ok = false;
        if (status === "confirmed") report.served++;
      } catch (error) { report.ok = false; causeV5Failure(error); }
    }));
    // A node that never answers must not hold the other jobs' answer. A save that ends later is as safe: it asks for the old hash.
    if (!await inTime(looked, LOOK_MS)) throw new Error("The open cause edits took too long to look up.");
  } catch (error) { report.ok = false; causeV5Failure(error); }
  // As it is now: a look that ends later changes its own count only.
  return { ...report };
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
