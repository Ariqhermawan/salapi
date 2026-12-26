"use server";

/*
 * Cause v2 "Edit cause" and "Edit goal" (v4.2 source Manage32 EditCause32b / EditGoal32c).
 *
 * The contract already exposes `edit_metadata` and `update_goal` to the organizer while funding is open.
 * These actions run them through the same Prepare -> Confirm -> Reconcile path as the Cause v2 settings:
 * the signed transaction hash is saved before it is submitted and is never resubmitted, and the public
 * metadata only switches to the new hashed JSON after the ledger shows the matching hash. The source keeps
 * editing open for 15 minutes after launch; that window is checked on the ledger clock at both steps.
 */

import { createHash } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { causeRaisedUnits } from "@/lib/cause-deployment";
import { preparedMaxTime } from "@/lib/transaction-receipt";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { CAUSE_V2_EDIT_METHODS, causeV2EditSnapshot, causeV2GoalCents, checkCauseV2EditAllowed,
  type CauseV2EditMethod } from "@/lib/cause-v2-edit";
import { causeV2SummaryText, checkedCauseV2GoalEdit, checkedCauseV2MetadataEdit, checkedCauseV2Text } from "@/lib/server/causeV2Edit";
import { marketUsdToStroops } from "@/lib/money";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";
import { failureSentence, peopleFailure } from "@/lib/spend-check";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { consumeConfirmationIntent, createConfirmationIntent, getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import { readCauseV2Campaign, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { causeActionDeployment, causeDeploymentRole, causeV2DeploymentByContract, pinnedCauseV2ContractIds,
  type CauseDeployment } from "@/lib/server/causeDeployments";
import { createCauseV1CoverEditTicket, discardCauseV1CoverEditAsset, finalizeCauseV1CoverEdit,
  readOwnedPublishedCauseV1Metadata, saveEditedPublishedCauseV1Metadata } from "@/lib/server/causeV1Drafts";
import { prepareContractCallAs, prepareContractCallsAs, preparedContractCallHashAs,
  preparedContractCallsHashAs, sc, submitPreparedContractCallAs, submitPreparedContractCallsAs,
  submittedTransactionStatus, txLink } from "@/lib/server/stellar";

const OP_TABLE = "cause_campaign_v2_operations";
const TX_HASH = /^[a-f0-9]{64}$/;
const MAX_GOAL_STROOPS = 9_223_372_036_854_775_807n;
const EDIT_PENDING = "A cause edit is still being confirmed. Check its transaction before editing again.";

/** The answer a screen shows, never network or chain text (lib/spend-check.ts). "Nothing was sent" only while preparing: any other
 *  action may have sent something. */
function fail(error: unknown, preparing = false) {
  return peopleFailure(error instanceof Error ? error.message : "The cause could not be edited.", preparing);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
}

const isAccount = (value: string) => StrKey.isValidEd25519PublicKey(value);

/**
 * [C2] Every edit names its cause by the full route id (`v2-5`, `v3-5`) and reads that deployment, never "current". For
 * one grace release a bare id still means Cause v2 (lib/cause-deployment.ts).
 */
const routeCause = causeActionDeployment;

/** [C1] Role rules, at prepare and again at confirm: an archive deployment's goal and details no longer change. */
function refuseArchivedEdit(deployment: CauseDeployment, ownerId: string) {
  if (causeDeploymentRole(deployment, ownerId) === "archive")
    throw new Error("This cause is archived (Testnet XLM). Its details and goal can no longer change.");
}

async function pendingEdit(wallet: { ownerId: string; address: string }, contractId: string, campaignId: string) {
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).select("campaign_id,action,status,transaction_hash")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("campaign_id", campaignId).in("action", [...CAUSE_V2_EDIT_METHODS]).in("status", ["submitting", "pending"])
    .order("created_at", { ascending: false }).limit(1);
  if (error || !Array.isArray(data)) throw new Error("Pending cause edit status is unavailable.");
  const row = data[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.campaign_id !== campaignId || !CAUSE_V2_EDIT_METHODS.some(action => action === row.action)
    || typeof row.transaction_hash !== "string" || !TX_HASH.test(row.transaction_hash))
    throw new Error("The pending cause edit is invalid.");
  return { action: row.action as CauseV2EditMethod, transactionHash: row.transaction_hash };
}

async function saveEditOperation(input: { ownerId: string; walletAddress: string; contractId: string; campaignId: string;
  action: CauseV2EditMethod; transactionHash: string; transactionXdr: string; feeStroops: string; payload: Record<string, unknown> }) {
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).insert({
    owner_id: input.ownerId, wallet_address: input.walletAddress, contract_id: input.contractId,
    campaign_id: input.campaignId, action: input.action, status: "submitting",
    transaction_hash: input.transactionHash, transaction_xdr: input.transactionXdr,
    fee_stroops: input.feeStroops, amount_stroops: null, payload: input.payload,
  }).select("operation_id").single();
  if (error || typeof data?.operation_id !== "string") throw new Error("The cause recovery key could not be saved. No transaction was submitted.");
}

async function setEditOperation(ownerId: string, walletAddress: string, contractId: string, hash: string,
  status: "pending" | "confirmed" | "failed", receipt?: Record<string, unknown>) {
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).update({ status,
    ...(receipt ? { receipt } : {}), updated_at: new Date().toISOString(),
    ...(status === "confirmed" || status === "failed" ? { confirmed_at: new Date().toISOString() } : {}),
  }).eq("owner_id", ownerId).eq("wallet_address", walletAddress).eq("contract_id", contractId)
    .eq("transaction_hash", hash).select("operation_id").maybeSingle();
  if (error || !data) throw new Error("The cause edit result could not be saved.");
}

/** The published JSON this cause was launched (or last edited) with, re-checked against the chain. */
async function verifiedMetadata(ownerId: string, campaign: CauseV2Campaign, contractId: string) {
  const stored = await readOwnedPublishedCauseV1Metadata(ownerId, campaign.id, contractId);
  if (!stored.ok) throw new Error(stored.error);
  if (stored.metadataHash !== campaign.metadataHash) throw new Error("Cause details changed. Refresh and try again.");
  const metadata = JSON.parse(stored.metadataJson) as Record<string, unknown>;
  if (metadata.version !== 1 || metadata.contractId !== contractId || metadata.title !== campaign.title
    || metadata.category !== campaign.category || metadata.summary !== campaign.summary
    || metadata.metadataUri !== campaign.metadataUri || typeof metadata.story !== "string")
    throw new Error("Published cause details could not be verified.");
  return { stored, metadata };
}

function metadataArgs(p: { campaignId: string; title: string; category: string; summary: string; metadataUri: string;
  metadataHash: string; photoCount: number }) {
  return [sc.u64(BigInt(p.campaignId)), sc.str(p.title), sc.str(p.category), sc.str(p.summary),
    sc.str(p.metadataUri), sc.bytes(Buffer.from(p.metadataHash, "hex")), sc.u32(p.photoCount)];
}

function goalCalls(p: Parameters<typeof metadataArgs>[0] & { goalStroops: string }) {
  return [
    { method: "edit_metadata", args: metadataArgs(p) },
    { method: "update_goal", args: [sc.u64(BigInt(p.campaignId)), sc.i128(BigInt(p.goalStroops))] },
  ];
}

/** A signed upload slot for a new cover, only while this organizer may still edit the cause. */
export async function causeV2CreateCoverEditTicket(routeIdValue: unknown, fileType: unknown, fileSize: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const { deployment, id } = routeCause(routeIdValue);
    refuseArchivedEdit(deployment, wallet.ownerId);
    const { contractId, campaign, now } = await readCauseV2Campaign(deployment, id);
    checkCauseV2EditAllowed(campaign, wallet.address, now, "edit_metadata");
    return await createCauseV1CoverEditTicket(wallet.ownerId, campaign.id, fileType, fileSize, contractId);
  } catch (error) { return fail(error, true); }
}

/** Removes a cover upload that never became part of a confirmed edit. */
export async function causeV2DiscardCoverEditAsset(routeIdValue: unknown, path: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const { deployment, id } = routeCause(routeIdValue);
    const contractId = await verifiedCauseDeployment(deployment);
    return await discardCauseV1CoverEditAsset(wallet.ownerId, id, path, contractId);
  } catch (error) { return fail(error); }
}

/** `changes` names only what the organizer edited (`title`, `story`); everything else keeps its published value. */
export async function causeV2PrepareMetadataEdit(routeIdValue: unknown, changesValue: unknown, coverValue?: unknown) {
  let unlinkedCoverPath = "";
  let cleanup: { ownerId: string; contractId: string; campaignId: string } | null = null;
  try {
    const wallet = await getConfirmationWallet();
    const changes = record(changesValue) ? changesValue : {};
    if (Object.keys(changes).some(key => key !== "title" && key !== "story")) throw new Error("Cause edit details are invalid.");
    const { deployment, id } = routeCause(routeIdValue);
    refuseArchivedEdit(deployment, wallet.ownerId);
    const { contractId, campaign, now } = await readCauseV2Campaign(deployment, id);
    cleanup = { ownerId: wallet.ownerId, contractId, campaignId: campaign.id };
    checkCauseV2EditAllowed(campaign, wallet.address, now, "edit_metadata");
    if (await pendingEdit(wallet, contractId, campaign.id)) throw new Error(EDIT_PENDING);
    const { stored, metadata } = await verifiedMetadata(wallet.ownerId, campaign, contractId);
    const { title, story } = checkedCauseV2Text(changes.title ?? campaign.title, changes.story ?? metadata.story);
    let media = stored.media;
    let newCover: Record<string, unknown> | undefined;
    if (coverValue !== undefined) {
      if (!record(coverValue) || typeof coverValue.path !== "string"
        || (coverValue.type !== "image/jpeg" && coverValue.type !== "image/png")
        || !Number.isSafeInteger(coverValue.size) || Number(coverValue.size) < 1 || Number(coverValue.size) > 10 * 1024 * 1024)
        throw new Error("The cause cover upload is invalid.");
      const cover = await finalizeCauseV1CoverEdit(wallet.ownerId, campaign.id, coverValue.path, coverValue.type, coverValue.size, contractId);
      if (!cover.ok) throw new Error(cover.error);
      unlinkedCoverPath = cover.newCoverPath;
      media = cover.media;
      newCover = cover.media.find(item => item.path === cover.newCoverPath);
      if (!newCover || newCover.path === cover.previousCoverPath) throw new Error("The cause cover could not be verified.");
    }
    if (title === campaign.title && story === metadata.story && !newCover) throw new Error("Nothing changed.");
    const summary = causeV2SummaryText(story);
    const updated = { ...metadata, title, story, summary,
      ...(newCover ? { media: media.map(item => ({ url: item.url, type: item.type, mimeType: item.mimeType,
        sizeBytes: item.sizeBytes, sha256: item.sha256, cover: item.cover === true,
        ...(item.width ? { width: item.width } : {}), ...(item.height ? { height: item.height } : {}) })) } : {}) };
    const metadataJson = JSON.stringify(updated);
    if (Buffer.byteLength(metadataJson, "utf8") > 24_000) throw new Error("Cause details exceed the published content limit.");
    const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
    const payload = { kind: "cause_v2_edit_metadata", contractId, campaignId: campaign.id, creator: wallet.address,
      oldHash: campaign.metadataHash, metadataHash, metadataJson, title, category: campaign.category, summary,
      metadataUri: campaign.metadataUri, photoCount: campaign.photoCount, ...(newCover ? { newCover } : {}),
      snapshot: causeV2EditSnapshot(campaign) };
    const prepared = await prepareContractCallAs(wallet.address, contractId, "edit_metadata", metadataArgs(payload));
    const intent = await createConfirmationIntent({ action: "cause_v2_edit_metadata", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    unlinkedCoverPath = "";
    return { ok: true as const, intentId: intent.id, expiresAt: intent.expiresAt, feeStroops: intent.feeStroops };
  } catch (error) {
    if (unlinkedCoverPath && cleanup) {
      try { await discardCauseV1CoverEditAsset(cleanup.ownerId, cleanup.campaignId, unlinkedCoverPath, cleanup.contractId); }
      catch { /* best-effort orphan cleanup */ }
    }
    return fail(error, true);
  }
}

async function persistConfirmedMetadataEdit(ownerId: string, deployment: CauseDeployment, contractId: string, operationHash: string,
  payloadValue: unknown, confirmedHash: string) {
  const payload = checkedCauseV2MetadataEdit(payloadValue, contractId, isAccount);
  const { campaign } = await readCauseV2Campaign(deployment, payload.campaignId);
  if (campaign.config.creator !== payload.creator || campaign.metadataHash !== payload.metadataHash
    || campaign.title !== payload.title || campaign.summary !== payload.summary)
    throw new Error("The cause edit is confirmed on Stellar; its public details are still syncing.");
  const saved = await saveEditedPublishedCauseV1Metadata(ownerId, payload.campaignId, payload.oldHash,
    payload.metadataJson, payload.metadataHash, payload.newCover, contractId);
  if (!saved.ok) throw new Error(saved.error);
  const receipt = { campaignId: payload.campaignId, action: "edit_metadata", title: payload.title,
    cover: !!payload.newCover, transactionHash: confirmedHash, transactionLink: txLink(confirmedHash) };
  await setEditOperation(ownerId, payload.creator, contractId, operationHash, "confirmed", receipt);
  return receipt;
}

export async function causeV2ConfirmMetadataEdit(intentId: string) {
  let saved: { ownerId: string; wallet: string; contractId: string; hash: string } | null = null;
  let cover: { ownerId: string; campaignId: string; path: string; contractId: string } | null = null;
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v2_edit_metadata");
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress)
      throw new Error("Your signed-in wallet changed. Review the cause edit again.");
    // [C1] The contract the edit was prepared on, never "current"; its role is checked again here.
    const deployment = record(intent.payload) ? causeV2DeploymentByContract(intent.payload.contractId) : null;
    if (!deployment || !record(intent.payload)) throw new Error("The saved cause edit could not be verified.");
    refuseArchivedEdit(deployment, intent.ownerId);
    const contractId = await verifiedCauseDeployment(deployment);
    const payload = checkedCauseV2MetadataEdit(intent.payload, contractId, isAccount);
    if (payload.newCover) cover = { ownerId: intent.ownerId, campaignId: payload.campaignId, path: String(payload.newCover.path), contractId };
    if (payload.creator !== signer.publicKey) throw new Error("The saved cause edit could not be verified.");
    const { campaign, now } = await readCauseV2Campaign(deployment, payload.campaignId);
    checkCauseV2EditAllowed(campaign, signer.publicKey, now, "edit_metadata");
    if (campaign.metadataHash !== payload.oldHash || canonicalJson(causeV2EditSnapshot(campaign)) !== canonicalJson(payload.snapshot))
      throw new Error("Cause details changed. Refresh and review the edit again.");
    const expected = { source: signer.publicKey, contractId, method: "edit_metadata", args: metadataArgs(payload), feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr, expected);
    await saveEditOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: payload.campaignId,
      action: "edit_metadata", transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      payload: intent.payload as Record<string, unknown> });
    saved = { ownerId: intent.ownerId, wallet: signer.publicKey, contractId, hash };
    const submitted = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, expected);
    if (!submitted.ok) {
      if (submitted.pending) {
        await setEditOperation(intent.ownerId, signer.publicKey, contractId, hash, "pending");
        return { ok: false as const, pending: true as const, hash, link: txLink(hash),
          error: "Cause edit is still being confirmed. Do not submit it again." };
      }
      await setEditOperation(intent.ownerId, signer.publicKey, contractId, hash, "failed", { error: submitted.error.slice(0, 500) });
      if (cover) { await discardCauseV1CoverEditAsset(cover.ownerId, cover.campaignId, cover.path, cover.contractId); cover = null; }
      return { ...fail(new Error(submitted.error)), hash, link: txLink(hash) };
    }
    const receipt = await persistConfirmedMetadataEdit(intent.ownerId, deployment, contractId, hash, payload, submitted.hash);
    cover = null;
    return { ok: true as const, ...receipt, hash: submitted.hash, link: txLink(submitted.hash) };
  } catch (error) {
    if (saved) {
      try { await setEditOperation(saved.ownerId, saved.wallet, saved.contractId, saved.hash, "pending"); } catch { /* reconcile recovers */ }
      return { ok: false as const, pending: true as const, hash: saved.hash, link: txLink(saved.hash),
        error: failureSentence(error, "Cause edit is still being confirmed. Do not submit it again.") };
    }
    if (cover) { try { await discardCauseV1CoverEditAsset(cover.ownerId, cover.campaignId, cover.path, cover.contractId); } catch { /* best effort */ } }
    return fail(error);
  }
}

export async function causeV2PrepareGoalEdit(routeIdValue: unknown, goalValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const cents = causeV2GoalCents(goalValue);
    const { deployment, id } = routeCause(routeIdValue);
    refuseArchivedEdit(deployment, wallet.ownerId);
    // A USDC goal is exact USD: no quote is read and none is kept (PR-08).
    if (deployment.asset === "USDC") return await prepareUsdcGoalEdit(wallet, deployment, id, cents);
    const [{ contractId, campaign, now }, quote] = await Promise.all([
      readCauseV2Campaign(deployment, id), getMarketPrices({ forceRefresh: true }),
    ]);
    checkCauseV2EditAllowed(campaign, wallet.address, now, "update_goal");
    if (quote.status !== "fresh") throw new Error("A current XLM/USD quote is unavailable. Try again.");
    const usdPerXlm = quote.assets.xlm.prices.usd;
    const goal = marketUsdToStroops(`${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`, usdPerXlm);
    if (goal === null || goal <= 0n || goal > MAX_GOAL_STROOPS) throw new Error("The USD goal is outside the supported Testnet range.");
    // Source EditGoal32c: the goal can't go under what donors already gave (the contract would close funding).
    if (goal < BigInt(causeRaisedUnits(campaign)))
      throw new Error("Donors already gave more than this goal at the current XLM/USD quote. Set a higher goal.");
    if (await pendingEdit(wallet, contractId, campaign.id)) throw new Error(EDIT_PENDING);
    const { metadata } = await verifiedMetadata(wallet.ownerId, campaign, contractId);
    const currentGoal = record(metadata.goal) ? metadata.goal : null;
    const stages = Array.isArray(metadata.stages) ? metadata.stages : [];
    if (metadata.recurring !== false || !currentGoal || currentGoal.netStroops !== campaign.goal
      || stages.length !== 1 || !record(stages[0]) || stages[0].amountStroops !== campaign.goal)
      throw new Error("Published cause goal could not be verified.");
    if (currentGoal.usdCents === cents) throw new Error("Nothing changed.");
    const updated = { ...metadata,
      goal: { ...currentGoal, usdCents: cents, netStroops: goal.toString(), quoteUsdPerXlm: usdPerXlm, quoteAt: quote.assets.xlm.updatedAt },
      stages: [{ ...stages[0], amountStroops: goal.toString() }] };
    const metadataJson = JSON.stringify(updated);
    if (Buffer.byteLength(metadataJson, "utf8") > 24_000) throw new Error("Cause details exceed the published content limit.");
    const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
    const payload = { kind: "cause_v2_update_goal", contractId, campaignId: campaign.id, creator: wallet.address,
      oldHash: campaign.metadataHash, metadataHash, metadataJson, goalUsdCents: cents, goalStroops: goal.toString(),
      title: campaign.title, category: campaign.category, summary: campaign.summary, metadataUri: campaign.metadataUri,
      photoCount: campaign.photoCount, snapshot: causeV2EditSnapshot(campaign) };
    const prepared = await prepareContractCallsAs(wallet.address, contractId, goalCalls(payload));
    const intent = await createConfirmationIntent({ action: "cause_v2_update_goal", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, expiresAt: intent.expiresAt, feeStroops: intent.feeStroops,
      goalStroops: goal.toString(), goalUsdCents: cents };
  } catch (error) { return fail(error, true); }
}

/**
 * Edit goal on a USDC cause (DESIGN PR-08): the typed dollars become the on-chain goal exactly (`cents × 100,000` USDC
 * units), with no market quote and no quote copy. The published goal `{ asset: "USDC", units, usdCents }` and the one
 * stage's `amountUnits` follow it. As on XLM, the goal can't go under what donors already gave.
 */
async function prepareUsdcGoalEdit(wallet: { ownerId: string; address: string }, deployment: CauseDeployment, id: string, cents: number) {
  const { contractId, campaign, now } = await readCauseV2Campaign(deployment, id);
  checkCauseV2EditAllowed(campaign, wallet.address, now, "update_goal");
  const goal = usdCentsToUsdcUnits(BigInt(cents));
  if (goal <= 0n || goal > MAX_GOAL_STROOPS) throw new Error("The USD goal is outside the supported Testnet range.");
  if (goal < BigInt(causeRaisedUnits(campaign))) throw new Error("Donors already gave more than this goal. Set a higher goal.");
  if (await pendingEdit(wallet, contractId, campaign.id)) throw new Error(EDIT_PENDING);
  const { metadata } = await verifiedMetadata(wallet.ownerId, campaign, contractId);
  const currentGoal = record(metadata.goal) ? metadata.goal : null;
  const stages = Array.isArray(metadata.stages) ? metadata.stages : [];
  if (metadata.recurring !== false || currentGoal?.asset !== "USDC" || currentGoal.units !== campaign.goal
    || stages.length !== 1 || !record(stages[0]) || stages[0].amountUnits !== campaign.goal)
    throw new Error("Published cause goal could not be verified.");
  if (currentGoal.usdCents === cents) throw new Error("Nothing changed.");
  const updated = { ...metadata, goal: { asset: "USDC", units: goal.toString(), usdCents: cents },
    stages: [{ ...stages[0], amountUnits: goal.toString() }] };
  const metadataJson = JSON.stringify(updated);
  if (Buffer.byteLength(metadataJson, "utf8") > 24_000) throw new Error("Cause details exceed the published content limit.");
  const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
  // `goalStroops` is the goal in the deployment's 7-decimal base units: USDC units here, as `asset` says.
  const payload = { kind: "cause_v2_update_goal", contractId, campaignId: campaign.id, creator: wallet.address, asset: "USDC" as const,
    oldHash: campaign.metadataHash, metadataHash, metadataJson, goalUsdCents: cents, goalStroops: goal.toString(),
    title: campaign.title, category: campaign.category, summary: campaign.summary, metadataUri: campaign.metadataUri,
    photoCount: campaign.photoCount, snapshot: causeV2EditSnapshot(campaign) };
  const prepared = await prepareContractCallsAs(wallet.address, contractId, goalCalls(payload));
  const intent = await createConfirmationIntent({ action: "cause_v2_update_goal", payload,
    transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
  return { ok: true as const, intentId: intent.id, expiresAt: intent.expiresAt, feeStroops: intent.feeStroops,
    goalStroops: goal.toString(), goalUsdCents: cents };
}

async function persistConfirmedGoalEdit(ownerId: string, deployment: CauseDeployment, contractId: string, operationHash: string,
  payloadValue: unknown, confirmedHash: string) {
  const payload = checkedCauseV2GoalEdit(payloadValue, contractId, isAccount, deployment.asset);
  const { campaign } = await readCauseV2Campaign(deployment, payload.campaignId);
  if (campaign.config.creator !== payload.creator || campaign.metadataHash !== payload.metadataHash
    || campaign.goal !== payload.goalStroops || campaign.stages[0]?.amount !== payload.goalStroops)
    throw new Error("The goal edit is confirmed on Stellar; its public details are still syncing.");
  const saved = await saveEditedPublishedCauseV1Metadata(ownerId, payload.campaignId, payload.oldHash,
    payload.metadataJson, payload.metadataHash, undefined, contractId);
  if (!saved.ok) throw new Error(saved.error);
  const receipt = { campaignId: payload.campaignId, action: "update_goal", goalUsdCents: payload.goalUsdCents,
    transactionHash: confirmedHash, transactionLink: txLink(confirmedHash) };
  await setEditOperation(ownerId, payload.creator, contractId, operationHash, "confirmed", receipt);
  return receipt;
}

export async function causeV2ConfirmGoalEdit(intentId: string) {
  let saved: { ownerId: string; wallet: string; contractId: string; hash: string } | null = null;
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v2_update_goal");
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress)
      throw new Error("Your signed-in wallet changed. Review the goal edit again.");
    // [C1] The contract the goal edit was prepared on, never "current"; its role is checked again here.
    const deployment = record(intent.payload) ? causeV2DeploymentByContract(intent.payload.contractId) : null;
    if (!deployment || !record(intent.payload)) throw new Error("The saved goal edit could not be verified.");
    refuseArchivedEdit(deployment, intent.ownerId);
    const contractId = await verifiedCauseDeployment(deployment);
    const payload = checkedCauseV2GoalEdit(intent.payload, contractId, isAccount, deployment.asset);
    if (payload.creator !== signer.publicKey) throw new Error("The saved goal edit could not be verified.");
    const { campaign, now } = await readCauseV2Campaign(deployment, payload.campaignId);
    checkCauseV2EditAllowed(campaign, signer.publicKey, now, "update_goal");
    if (campaign.metadataHash !== payload.oldHash || canonicalJson(causeV2EditSnapshot(campaign)) !== canonicalJson(payload.snapshot))
      throw new Error("Cause details changed. Refresh and review the goal edit again.");
    const expected = { source: signer.publicKey, contractId, calls: goalCalls(payload), feeStroops: intent.feeStroops };
    const hash = preparedContractCallsHashAs(signer.secret, intent.transactionXdr, expected);
    await saveEditOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: payload.campaignId,
      action: "update_goal", transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      payload: intent.payload as Record<string, unknown> });
    saved = { ownerId: intent.ownerId, wallet: signer.publicKey, contractId, hash };
    const submitted = await submitPreparedContractCallsAs(signer.secret, intent.transactionXdr, expected);
    if (!submitted.ok) {
      if (submitted.pending) {
        await setEditOperation(intent.ownerId, signer.publicKey, contractId, hash, "pending");
        return { ok: false as const, pending: true as const, hash, link: txLink(hash),
          error: "Cause goal edit is still being confirmed. Do not submit it again." };
      }
      await setEditOperation(intent.ownerId, signer.publicKey, contractId, hash, "failed", { error: submitted.error.slice(0, 500) });
      return { ...fail(new Error(submitted.error)), hash, link: txLink(hash) };
    }
    const receipt = await persistConfirmedGoalEdit(intent.ownerId, deployment, contractId, hash, payload, submitted.hash);
    return { ok: true as const, ...receipt, hash: submitted.hash, link: txLink(submitted.hash) };
  } catch (error) {
    if (saved) {
      try { await setEditOperation(saved.ownerId, saved.wallet, saved.contractId, saved.hash, "pending"); } catch { /* reconcile recovers */ }
      return { ok: false as const, pending: true as const, hash: saved.hash, link: txLink(saved.hash),
        error: failureSentence(error, "Cause goal edit is still being confirmed. Do not submit it again.") };
    }
    return fail(error);
  }
}

/** Any cause edit this organizer left in flight, so the screen blocks a second one until it is read back. */
export async function causeV2PendingEdit(routeIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { contractId, campaign } = await readCauseV2Campaign(route.deployment, route.id);
    if (campaign.config.creator !== wallet.address) throw new Error("This account cannot manage this cause.");
    const pending = await pendingEdit(wallet, contractId, campaign.id);
    return { ok: true as const, pending: pending && { ...pending, link: txLink(pending.transactionHash) } };
  } catch (error) { return fail(error); }
}

/** Reconcile an edit whose response never arrived, from its saved hash. Never resubmits. */
export async function causeV2CheckEdit(transactionHashValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof transactionHashValue !== "string" || !TX_HASH.test(transactionHashValue)) throw new Error("Invalid cause transaction hash.");
    // [C1] The row is found by this account's saved hash on any pinned Cause v2-WASM contract; its own contract is used.
    const contractIds = pinnedCauseV2ContractIds();
    if (!contractIds.length) throw new Error("Cause v2 is not configured.");
    const { data, error } = await createSupabaseAdmin().from(OP_TABLE)
      .select("contract_id,campaign_id,action,status,transaction_hash,transaction_xdr,payload,receipt")
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).in("contract_id", contractIds)
      .eq("transaction_hash", transactionHashValue).maybeSingle();
    if (error || !record(data)) throw new Error("Cause transaction could not be found for this account.");
    const deployment = causeV2DeploymentByContract(data.contract_id);
    const contractId = await verifiedCauseDeployment(deployment);
    if (!deployment) throw new Error("Cause transaction could not be found for this account.");
    const stored = String(data.transaction_hash);
    const action = CAUSE_V2_EDIT_METHODS.find(method => method === data.action);
    if (!action) throw new Error("This transaction is not a cause edit.");
    if (data.status === "confirmed") return { ok: true as const, action, receipt: data.receipt, hash: stored, link: txLink(stored) };
    const payload = record(data.payload) ? data.payload : {};
    const coverPath = record(payload.newCover) && typeof payload.newCover.path === "string" ? payload.newCover.path : "";
    if (data.status === "failed") {
      if (coverPath) await discardCauseV1CoverEditAsset(wallet.ownerId, data.campaign_id, coverPath, contractId);
      return { ok: false as const, failed: true as const, hash: stored, error: "The cause edit transaction failed. Review the details and try again." };
    }
    const status = await submittedTransactionStatus(stored, preparedMaxTime(String(data.transaction_xdr)));
    if (!status.ok) {
      await setEditOperation(wallet.ownerId, wallet.address, contractId, stored, status.pending ? "pending" : "failed");
      if (status.pending) return { ok: false as const, pending: true as const, hash: stored, link: txLink(stored),
        error: "Cause edit is still being confirmed. Do not submit it again." };
      if (coverPath) await discardCauseV1CoverEditAsset(wallet.ownerId, data.campaign_id, coverPath, contractId);
      return { ...fail(new Error(status.error)), failed: true as const, hash: stored };
    }
    const receipt = action === "edit_metadata"
      ? await persistConfirmedMetadataEdit(wallet.ownerId, deployment, contractId, stored, payload, status.hash)
      : await persistConfirmedGoalEdit(wallet.ownerId, deployment, contractId, stored, payload, status.hash);
    return { ok: true as const, action, receipt, hash: status.hash, link: txLink(status.hash) };
  } catch (error) { return fail(error); }
}
