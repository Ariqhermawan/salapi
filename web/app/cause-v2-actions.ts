"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Keypair, Networks, StrKey, xdr } from "@stellar/stellar-sdk";
import { causeV2Struct, parseCauseV2OwnedCampaignPage, type CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { selectCauseV2PayoutKycMode } from "@/lib/cause-v2-kyc-mode";
import { causeV2Claimable, causeV2ClaimHold, causeV2FeeStage, causeV2ManageApplied, causeV2ManageSnapshot, CAUSE_V2_MANAGE_METHODS, CAUSE_V2_MANAGE_OPERATION,
  checkCauseV2ManageAction, parseCauseV2ManageAction,
  type CauseV2ManageMethod } from "@/lib/cause-v2-manage";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createConfirmationIntent, consumeConfirmationIntent, getConfirmationWallet, readConsumedConfirmationIntent } from "@/lib/server/confirmationIntent";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { marketUsdToStroops } from "@/lib/money";
import { causeV1DonationSplit } from "@/lib/cause-v1-money";
import { readAccountBalances, readAccountSpending } from "@/lib/server/accountSpending";
import { insufficientBalanceResult, NETWORK_FEE_ESTIMATE_STROOPS, peopleFailure, spendShortfall, stellarBalanceFailure, stellarFailure, submitFailure,
  unknownFeeShortfall } from "@/lib/spend-check";
import { preparedMaxTime } from "@/lib/transaction-receipt";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";
import { usdcBalanceUnavailableResult, usdcContractSubmitFailure, usdcShortfallResult, usdcSpendCheck } from "@/lib/usdc-spend-check";
import { causeClaimFeeLineRefusal, causeRefundLineRefusal, causeReleaseLineRefusal } from "@/lib/server/causeUsdcLines";
import { causeV2DonorShown, recordCauseV2DonorDisplay } from "@/lib/server/causeV2Activity";
import { getAuthenticatedSigner, getConfirmSigning } from "@/lib/server/userWallet";
import { readApprovedKycPassForWallet } from "@/lib/server/causeKyc";
import { attestCauseV2KycPass, causeV2TestnetKycWaiverEnabled,
  readCauseV2Campaign, verifiedCauseDeployment, withReleasedFeeClaims } from "@/lib/server/causeCampaignV2";
import { causeActionDeployment, causeDeployment, causeDeploymentRole, causeV2DeploymentByContract, pinnedCauseV2ContractIds,
  requireCauseDeployment, type CauseDeployment } from "@/lib/server/causeDeployments";
import { causeHeld, refuseHeldCause } from "@/lib/server/causeControls";
import { usdcForUser } from "@/lib/server/usdcRollout";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { dropCatalogSnapshots } from "@/lib/server/publicCatalogSnapshot";
import { readContract, sc, prepareContractCallAs, prewarmSubmission,
  preparedContractCallHashAs, submitPreparedContractCallAs, submittedTransactionStatus, txLink } from "@/lib/server/stellar";

const PROOF_BUCKET = "cause-campaign-v2-proof";
const PROOF_TABLE = "cause_campaign_v2_proofs";
const OP_TABLE = "cause_campaign_v2_operations";
const APP_ORIGIN = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app");
const MAX_U64 = (1n << 64n) - 1n;
const TX_HASH = /^[a-f0-9]{64}$/;

type CauseV2OperationAction = "donate" | "submit_proof" | "rate" | "release" | "claim_fee" | "refund"
  | "set_paused" | "set_unlisted" | "end";

/** The answer a screen shows. A money action also names itself, so the team sees why it failed (never whose or how much).
 *  `sent` is the hash of a transaction that was saved and may have gone through while its outcome could not be read or saved:
 *  still to be checked by that hash, never an error that offers the same action again. */
function fail(error: unknown, action?: string, sent?: string) {
  if (action) noteActionFailure(action, error);
  // Network text is never shown. "Nothing was sent" only while preparing: any other action may have sent something.
  const { error: shown } = peopleFailure(error instanceof Error ? error.message : "Cause action could not be completed.", action?.endsWith(".prepare"));
  return { ok: false as const, error: shown,
    ...(sent ? { pending: true as const, hash: sent, link: txLink(sent) } : {}) };
}

/**
 * [C2] Every action that names a cause takes its full route id (`v2-5`, `v3-5`) and reads that deployment, never
 * "current". For one grace release a bare id still means Cause v2, as it did before (lib/cause-deployment.ts).
 */
const routeCause = causeActionDeployment;

/**
 * [C1] Role rules, checked at prepare and again at confirm against the deployment the intent names: an archive
 * deployment takes no new gifts. Refund, release, rate, proof and the settings that move no money stay open.
 */
function refuseArchivedGift(deployment: CauseDeployment, ownerId: string) {
  if (causeDeploymentRole(deployment, ownerId) === "archive")
    throw new Error("This cause is archived (Testnet XLM). New gifts go to current causes.");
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

function siteUrl(path: string) {
  if (APP_ORIGIN.protocol !== "https:" || APP_ORIGIN.username || APP_ORIGIN.password || APP_ORIGIN.search || APP_ORIGIN.hash)
    throw new Error("A secure Salapi address is required for public proof.");
  return new URL(path, `${APP_ORIGIN.origin}/`).href;
}

function stateSnapshot(campaign: CauseV2Campaign, stageIndex = campaign.currentStage) {
  const stage = campaign.stages[stageIndex];
  if (!stage) throw new Error("Cause payout stage is unavailable.");
  return { campaignId: campaign.id, creator: campaign.config.creator, beneficiary: campaign.config.beneficiary,
    stageIndex, state: campaign.state, proofHash: stage.proofHash, proofUri: stage.proofUri,
    reviewDeadline: stage.reviewDeadline, approvedAt: stage.approvedAt, released: stage.released };
}

function sameSnapshot(value: unknown, campaign: CauseV2Campaign, stageIndex: number) {
  return canonicalJson(value) === canonicalJson(stateSnapshot(campaign, stageIndex));
}

function safeStage(campaign: CauseV2Campaign) {
  if (!Number.isInteger(campaign.currentStage) || campaign.currentStage < 0 || campaign.currentStage >= campaign.stages.length)
    throw new Error("There is no open payout stage.");
  return { index: campaign.currentStage, stage: campaign.stages[campaign.currentStage] };
}

function proofImageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && Buffer.from(bytes.subarray(1, 4)).toString("ascii") === "PNG") return "image/png";
  if (bytes.length >= 12 && Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "RIFF"
    && Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

async function requireOrganizer(campaign: CauseV2Campaign, walletAddress: string) {
  if (campaign.config.creator !== walletAddress) throw new Error("Only this cause's organizer can manage its payout.");
}

async function requireV2ProofRow(input: { proofId: unknown; ownerId: string; walletAddress: string; contractId: string;
  campaignId: string; stageIndex: number; proofHash: string; proofUri: string; metadataJson: string; storagePath: string }) {
  if (typeof input.proofId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.proofId)) throw new Error("The saved proof is invalid.");
  const { data, error } = await createSupabaseAdmin().from(PROOF_TABLE)
    .select("proof_id,owner_id,wallet_address,contract_id,campaign_id,stage_index,proof_hash,proof_uri,storage_path,metadata_json,status")
    .eq("proof_id", input.proofId).eq("owner_id", input.ownerId).eq("wallet_address", input.walletAddress)
    .eq("contract_id", input.contractId).eq("campaign_id", input.campaignId).eq("stage_index", input.stageIndex)
    .eq("proof_hash", input.proofHash).eq("proof_uri", input.proofUri).eq("storage_path", input.storagePath)
    .eq("metadata_json", input.metadataJson).eq("status", "prepared").maybeSingle();
  if (error || !record(data)) throw new Error("The saved proof could not be confirmed.");
  return data;
}

async function saveOperation(input: { ownerId: string; walletAddress: string; contractId: string; campaignId: string;
  action: CauseV2OperationAction; transactionHash: string; transactionXdr: string;
  feeStroops: string; amountStroops?: string; payload: Record<string, unknown> }) {
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).insert({
    owner_id: input.ownerId, wallet_address: input.walletAddress, contract_id: input.contractId,
    campaign_id: input.campaignId, action: input.action, status: "submitting",
    transaction_hash: input.transactionHash, transaction_xdr: input.transactionXdr,
    fee_stroops: input.feeStroops, amount_stroops: input.amountStroops ?? null, payload: input.payload,
  }).select("operation_id").single();
  if (error || typeof data?.operation_id !== "string") throw new Error("The cause recovery key could not be saved. No transaction was submitted.");
}

async function updateOperation(ownerId: string, walletAddress: string, contractId: string, hash: string,
  status: "pending" | "confirmed" | "failed", receipt?: Record<string, unknown>) {
  if (status === "confirmed") dropCatalogSnapshots(receipt?.action);
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).update({ status,
    ...(receipt ? { receipt } : {}), updated_at: new Date().toISOString(),
    ...(status === "confirmed" || status === "failed" ? { confirmed_at: new Date().toISOString() } : {}),
  }).eq("owner_id", ownerId).eq("wallet_address", walletAddress).eq("contract_id", contractId)
    .eq("transaction_hash", hash).select("operation_id").maybeSingle();
  if (error || !data) throw new Error("The cause operation result could not be saved.");
}

/** Asked last of all, once the payment is on record and before it is sent: an admin may have held the cause since Confirm asked.
 *  Then it never leaves: it is on record as failed, and people read why. */
async function refuseHeldSubmit(ownerId: string, walletAddress: string, contractId: string, campaignId: string, hash: string) {
  try { await refuseHeldCause(contractId, campaignId); }
  catch (error) { await updateOperation(ownerId, walletAddress, contractId, hash, "failed"); throw error; }
}

/**
 * [C1] Every pinned Cause v2-WASM contract (v2 now, v3 once pinned): a saved transaction hash is looked up on any of
 * them, and the caller then uses that row's own contract, never "current".
 */
function operationContractIds() {
  const contractIds = pinnedCauseV2ContractIds();
  if (!contractIds.length) throw new Error("Cause v2 is not configured.");
  return contractIds;
}

function checkedKycSecret(deployment: CauseDeployment, pinned: unknown) {
  const secret = deployment.attestorEnv ? process.env[deployment.attestorEnv] : undefined;
  if (!secret || secret !== secret.trim()) throw new Error("Cause v2 payout attestation is not configured.");
  const key = Keypair.fromSecret(secret);
  if (!(pinned instanceof Uint8Array) || pinned.length !== 32
    || Buffer.from(key.rawPublicKey()).toString("hex") !== Buffer.from(pinned).toString("hex"))
    throw new Error("Cause v2 payout attestation key does not match this deployment.");
  return { secret, key };
}

async function payoutKycMode(campaign: CauseV2Campaign, stageIndex: number, waiverOptIn: unknown, deployment: CauseDeployment) {
  return selectCauseV2PayoutKycMode({
    waiverOptIn,
    waiverEnabled: causeV2TestnetKycWaiverEnabled(deployment),
    readPass: () => readApprovedKycPassForWallet(campaign.config.beneficiary),
    recordPass: async pass => {
      const marked = await attestCauseV2KycPass(pass, deployment);
      if (!marked.ok) throw new Error(marked.error);
    },
  });
}

function makePayoutAttestation(input: { contractId: string; campaignId: string; stageIndex: number; wallet: string; now: bigint; key: Keypair }) {
  const nonce = randomBytes(32);
  const fields = {
    domain: sc.str("salapi:cause:v2:payout:1"),
    network_id: sc.bytes(createHash("sha256").update(Networks.TESTNET).digest()),
    contract_id: sc.addr(input.contractId),
    campaign_id: sc.u64(BigInt(input.campaignId)),
    stage_index: sc.u32(input.stageIndex),
    payout_wallet: sc.addr(input.wallet),
    issued_at: sc.u64(input.now),
    expires_at: sc.u64(input.now + 300n),
    nonce: sc.bytes(nonce),
  };
  const attestation = causeV2Struct(fields);
  const signature = input.key.sign(attestation.toXDR());
  return { attestation, signature, payload: {
    domain: "salapi:cause:v2:payout:1", networkId: createHash("sha256").update(Networks.TESTNET).digest("hex"),
    contractId: input.contractId, campaignId: input.campaignId, stageIndex: input.stageIndex,
    payoutWallet: input.wallet, issuedAt: input.now.toString(), expiresAt: (input.now + 300n).toString(),
    nonce: nonce.toString("hex"), signature: Buffer.from(signature).toString("hex"),
  } };
}

function parsePayoutAttestation(value: unknown, pinned: unknown, deployment: CauseDeployment) {
  if (!record(value) || value.domain !== "salapi:cause:v2:payout:1"
    || typeof value.contractId !== "string" || !StrKey.isValidContract(value.contractId)
    || typeof value.campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(value.campaignId) || BigInt(value.campaignId) > MAX_U64
    || !Number.isInteger(value.stageIndex) || Number(value.stageIndex) < 0 || Number(value.stageIndex) > 5
    || typeof value.payoutWallet !== "string" || !StrKey.isValidEd25519PublicKey(value.payoutWallet)
    || typeof value.issuedAt !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(value.issuedAt)
    || typeof value.expiresAt !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(value.expiresAt)
    || typeof value.networkId !== "string" || !/^[a-f0-9]{64}$/.test(value.networkId)
    || typeof value.nonce !== "string" || !/^[a-f0-9]{64}$/.test(value.nonce)
    || typeof value.signature !== "string" || !/^[a-f0-9]{128}$/.test(value.signature))
    throw new Error("The payout attestation is invalid.");
  if (value.contractId !== deployment.contractId) throw new Error("The payout attestation is invalid.");
  const signer = checkedKycSecret(deployment, pinned);
  if (BigInt(value.expiresAt) <= BigInt(value.issuedAt)
    || BigInt(value.expiresAt) > BigInt(value.issuedAt) + 300n) throw new Error("The payout attestation expired or changed.");
  const fields = {
    domain: sc.str(value.domain), network_id: sc.bytes(Buffer.from(value.networkId, "hex")),
    contract_id: sc.addr(value.contractId), campaign_id: sc.u64(BigInt(value.campaignId)),
    stage_index: sc.u32(Number(value.stageIndex)), payout_wallet: sc.addr(value.payoutWallet),
    issued_at: sc.u64(BigInt(value.issuedAt)), expires_at: sc.u64(BigInt(value.expiresAt)),
    nonce: sc.bytes(Buffer.from(value.nonce, "hex")),
  };
  const attestation = causeV2Struct(fields);
  const signature = Buffer.from(value.signature, "hex");
  if (!Buffer.from(signer.key.sign(attestation.toXDR())).equals(signature)) throw new Error("The payout attestation signature changed.");
  return { attestation, signature };
}

/** Prepare a signed-in organizer's proof upload; evidence stays private until its hash is on chain. */
export async function causeV2PrepareProof(routeIdValue: unknown, noteValue: unknown, fileValue: unknown) {
  try {
    if (typeof noteValue !== "string" || !noteValue.trim() || noteValue.trim().length > 200 || !(fileValue instanceof File))
      throw new Error("Add a receipt photo and a short note before sending proof.");
    const file = fileValue;
    if (file.size < 1 || file.size > 10 * 1024 * 1024) throw new Error("Proof photos must be 10 MB or smaller.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = proofImageType(bytes);
    if (!mimeType || file.type !== mimeType) throw new Error("Choose a valid JPEG, PNG, or WebP receipt photo.");
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { contractId, campaign, now } = await readCauseV2Campaign(route.deployment, route.id);
    await requireOrganizer(campaign, wallet.address);
    const { index, stage } = safeStage(campaign);
    const baseStart = campaign.currentStage === 0
      ? BigInt(campaign.fundingClosedAt ?? campaign.config.fundingDeadline)
      : BigInt(campaign.lastReleaseAt ?? campaign.config.fundingDeadline);
    const eligibleAt = campaign.config.recurring ? baseStart > BigInt(stage.dueDate) ? baseStart : BigInt(stage.dueDate) : baseStart;
    const deadline = eligibleAt + 7n * 86_400n;
    if (campaign.state !== "AwaitingProof" || stage.proofHash || BigInt(stage.grossFunded) <= 0n
      || now < eligibleAt || now >= deadline) throw new Error("Proof upload is not open for this payout stage.");

    const proofHash = createHash("sha256").update(bytes).digest("hex");
    // Cause v2 keeps its unprefixed paths; a newer deployment's evidence lives under its key (`v3/<id>/<stage>/…`).
    const prefix = route.deployment.key === "v2" ? "" : `${route.deployment.key}/`;
    const storagePath = `${prefix}${campaign.id}/${index}/${randomUUID()}.${mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "webp"}`;
    const storage = createSupabaseAdmin().storage.from(PROOF_BUCKET);
    const uploaded = await storage.upload(storagePath, Buffer.from(bytes), { contentType: mimeType, cacheControl: "31536000", upsert: false });
    if (uploaded.error) throw new Error("Receipt photo could not be saved. Try again.");
    const imageUrl = siteUrl(`/api/public/${route.deployment.apiNamespace}/${campaign.id}/proof/${index}/image`);
    const metadata = { version: 1, contractId, campaignId: campaign.id, stageIndex: index,
      note: noteValue.trim(), image: { url: imageUrl, mimeType, sizeBytes: bytes.byteLength, sha256: proofHash } };
    const metadataJson = JSON.stringify(metadata);
    const anchorHash = createHash("sha256").update(metadataJson).digest("hex");
    const proofUri = siteUrl(`/api/public/${route.deployment.apiNamespace}/${campaign.id}/proof/${index}`);
    const { error: rowError } = await createSupabaseAdmin().from(PROOF_TABLE).insert({ owner_id: wallet.ownerId,
      wallet_address: wallet.address, contract_id: contractId, campaign_id: campaign.id, stage_index: index,
      proof_hash: anchorHash, proof_uri: proofUri, storage_path: storagePath, metadata_json: metadataJson, status: "prepared" });
    if (rowError) throw new Error("Receipt proof metadata could not be bound safely.");
    const args = [sc.u64(BigInt(campaign.id)), sc.bytes(Buffer.from(anchorHash, "hex")), sc.str(proofUri)];
    const prepared = await prepareContractCallAs(wallet.address, contractId, "submit_proof", args);
    const payload = { kind: "cause_v2_submit_proof", contractId, campaignId: campaign.id, stageIndex: index,
      creator: wallet.address, proofId: (await createSupabaseAdmin().from(PROOF_TABLE).select("proof_id")
        .eq("contract_id", contractId).eq("campaign_id", campaign.id).eq("stage_index", index)
        .eq("proof_hash", anchorHash).single()).data?.proof_id,
      proofHash: anchorHash, proofUri, storagePath, metadataJson, note: noteValue.trim(), imageUrl,
      imageMimeType: mimeType, imageSizeBytes: bytes.byteLength, snapshot: stateSnapshot(campaign, index) };
    if (typeof payload.proofId !== "string") throw new Error("Receipt proof metadata could not be confirmed.");
    const intent = await createConfirmationIntent({ action: "cause_v2_submit_proof", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, stageIndex: index,
      title: campaign.title, proofHash: anchorHash, feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) { return fail(error, "proof.prepare"); }
}

export async function causeV2ConfirmProof(intentId: string) {
  let hash = "";
  let ownerId = "";
  let walletAddress = "";
  let usedContractId = "";
  let sent = "";
  try {
    const { intent, earlier } = await takeReview(intentId, "submit_proof");
    if (!intent) return earlier;
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress) throw new Error("Your signed-in wallet changed. Review proof submission again.");
    ownerId = intent.ownerId;
    walletAddress = signer.publicKey;
    const p = record(intent.payload) ? intent.payload : null;
    // [C1] The contract the intent was prepared on, never "current".
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (p?.kind !== "cause_v2_submit_proof" || p.creator !== signer.publicKey || typeof p.campaignId !== "string"
      || !/^[1-9]\d{0,19}$/.test(p.campaignId) || BigInt(p.campaignId) > MAX_U64
      || !Number.isInteger(p.stageIndex) || typeof p.proofHash !== "string" || !/^[a-f0-9]{64}$/.test(p.proofHash)
      || typeof p.proofUri !== "string" || typeof p.storagePath !== "string" || typeof p.metadataJson !== "string"
      || typeof p.proofId !== "string" || !deployment
      || createHash("sha256").update(p.metadataJson).digest("hex") !== p.proofHash)
      throw new Error("The saved proof review is invalid.");
    const contractId = await verifiedCauseDeployment(deployment);
    usedContractId = contractId;
    const { campaign } = await readCauseV2Campaign(deployment, p.campaignId);
    await requireOrganizer(campaign, signer.publicKey);
    const stageIndex = Number(p.stageIndex);
    if (!sameSnapshot(p.snapshot, campaign, stageIndex) || campaign.state !== "AwaitingProof" || campaign.stages[stageIndex]?.proofHash)
      throw new Error("Payout stage changed. Refresh and review proof submission again.");
    const row = await requireV2ProofRow({ proofId: p.proofId, ownerId: intent.ownerId, walletAddress: signer.publicKey,
      contractId, campaignId: campaign.id, stageIndex, proofHash: p.proofHash, proofUri: p.proofUri,
      metadataJson: p.metadataJson, storagePath: p.storagePath });
    const bytes = await createSupabaseAdmin().storage.from(PROOF_BUCKET).download(p.storagePath);
    const metadata = JSON.parse(p.metadataJson) as Record<string, unknown>;
    const image = record(metadata.image) ? metadata.image : null;
    if (bytes.error || !bytes.data || !image || bytes.data.size !== image.sizeBytes || bytes.data.type !== image.mimeType
      || createHash("sha256").update(Buffer.from(await bytes.data.arrayBuffer())).digest("hex") !== image.sha256)
      throw new Error("Receipt photo changed. Review proof submission again.");
    void row;
    const args = [sc.u64(BigInt(campaign.id)), sc.bytes(Buffer.from(p.proofHash, "hex")), sc.str(p.proofUri)];
    const expected = { source: signer.publicKey, contractId, method: "submit_proof", args, feeStroops: intent.feeStroops };
    hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: "submit_proof", transactionHash: hash, transactionXdr: intent.transactionXdr,
      feeStroops: intent.feeStroops, payload: p });
    sent = hash;
    const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (!result.pending) await createSupabaseAdmin().from(PROOF_TABLE).update({ status: "failed" }).eq("proof_id", p.proofId);
      if (!result.pending) noteActionFailure("proof.confirm", result.error);
      return { ok: false as const, pending: result.pending, hash, link: txLink(hash), error: peopleFailure(result.error).error };
    }
    const current = await readCauseV2Campaign(deployment, campaign.id);
    const stage = current.campaign.stages[stageIndex];
    if (stage?.proofHash !== p.proofHash || stage.proofUri !== p.proofUri)
      throw new Error("Proof confirmed; public ledger evidence is still syncing.");
    const receipt = { campaignId: campaign.id, stageIndex, action: "submit_proof", proofHash: p.proofHash,
      transactionHash: result.hash, transactionLink: txLink(result.hash) };
    const { error } = await createSupabaseAdmin().from(PROOF_TABLE).update({ status: "confirmed", transaction_hash: result.hash })
      .eq("proof_id", p.proofId).eq("status", "prepared");
    if (error) throw new Error("Proof is on chain; evidence status is still syncing.");
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) {
    if (hash && ownerId && walletAddress && usedContractId) {
      try { await updateOperation(ownerId, walletAddress, usedContractId, hash, "pending"); } catch { /* status check can recover by transaction hash */ }
    }
    return fail(error, "proof.confirm", sent);
  }
}

async function ratingEligibility(deployment: CauseDeployment, campaignIdValue: unknown, walletAddress: string) {
  const { contractId, campaign } = await readCauseV2Campaign(deployment, campaignIdValue);
  if (campaign.state !== "InReview" || campaign.currentStage >= campaign.stages.length)
    throw new Error("This payout is not open for donor ratings.");
  // An organizer never rates their own cause (docs/product/plan-v42.md), nor does the wallet it pays.
  if (walletAddress === campaign.config.creator || walletAddress === campaign.config.beneficiary)
    throw new Error("You can't rate your own cause.");
  const stage = campaign.stages[campaign.currentStage];
  const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(walletAddress)]);
  if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.stages)
    || contribution.stages.length !== campaign.stages.length || contribution.stages.some(value => typeof value !== "bigint")
    || (contribution.stages[campaign.currentStage] as bigint) <= 0n)
    throw new Error("Only donors to this payout stage can rate its proof.");
  const rating = await readContract(contractId, "rating", [sc.u64(BigInt(campaign.id)), sc.u32(campaign.currentStage), sc.addr(walletAddress)]);
  if (rating !== null) throw new Error("This wallet has already rated the current payout.");
  return { contractId, campaign, stageIndex: campaign.currentStage, stage };
}

export async function causeV2ReadRatingStatus(routeIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const result = await ratingEligibility(route.deployment, route.id, wallet.address);
    return { ok: true as const, eligible: true as const, stageIndex: result.stageIndex };
  } catch (error) { return { ...fail(error), eligible: false as const }; }
}

export async function causeV2PrepareRating(routeIdValue: unknown, starsValue: unknown) {
  try {
    if (!Number.isInteger(starsValue) || Number(starsValue) < 1 || Number(starsValue) > 5) throw new Error("Choose a rating from 1 to 5.");
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { contractId, campaign, stageIndex } = await ratingEligibility(route.deployment, route.id, wallet.address);
    const args = [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address), sc.u32(Number(starsValue)), xdr.ScVal.scvVoid()];
    const prepared = await prepareContractCallAs(wallet.address, contractId, "rate", args);
    const intent = await createConfirmationIntent({ action: "cause_v2_rate",
      payload: { kind: "cause_v2_rate", contractId, campaignId: campaign.id, stageIndex, donor: wallet.address,
        stars: Number(starsValue), snapshot: stateSnapshot(campaign, stageIndex) },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, stageIndex, stars: Number(starsValue), feeStroops: intent.feeStroops };
  } catch (error) { return fail(error, "rating.prepare"); }
}

export async function causeV2ConfirmRating(intentId: string) {
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v2_rate");
    // Signed as a donation is (causeV2ConfirmDonation): Salapi's key, or the passkey's signature over this review.
    const confirm = await getConfirmSigning(intent);
    const signer = { publicKey: confirm.publicKey, demo: false };
    const p = record(intent.payload) ? intent.payload : null;
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (signer.demo || signer.publicKey !== intent.walletAddress || p?.kind !== "cause_v2_rate"
      || p.donor !== signer.publicKey || !deployment || typeof p.campaignId !== "string"
      || !Number.isInteger(p.stageIndex) || !Number.isInteger(p.stars)) throw new Error("The saved rating review is invalid.");
    const { contractId, campaign, stageIndex } = await ratingEligibility(deployment, p.campaignId, signer.publicKey);
    if (stageIndex !== p.stageIndex || !sameSnapshot(p.snapshot, campaign, stageIndex))
      throw new Error("Payout stage changed. Refresh and review your rating again.");
    const args = [sc.u64(BigInt(campaign.id)), sc.addr(signer.publicKey), sc.u32(Number(p.stars)), xdr.ScVal.scvVoid()];
    const expected = { source: signer.publicKey, contractId, method: "rate", args, feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(confirm.signing, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: "rate", transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      payload: p });
    const result = await submitPreparedContractCallAs(confirm.signing, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (!result.pending) noteActionFailure("rating.confirm", result.error);
      return { ok: false as const, pending: result.pending, hash, link: txLink(hash), error: peopleFailure(result.error).error };
    }
    const rating = await readContract(contractId, "rating", [sc.u64(BigInt(campaign.id)), sc.u32(stageIndex), sc.addr(signer.publicKey)]);
    if (!rating) throw new Error("Rating confirmed; ledger state is still syncing.");
    const receipt = { campaignId: campaign.id, stageIndex, stars: Number(p.stars), action: "rate",
      transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error, "rating.confirm"); }
}

export async function causeV2ReadPayout(routeIdValue: unknown) {
  try {
    const { deployment, id } = routeCause(routeIdValue);
    const { contractId, campaign, now } = await readCauseV2Campaign(deployment, id);
    const wallet = await getConfirmationWallet().catch(() => null);
    const owner = wallet?.address === campaign.config.creator;
    if (!owner) return { ok: true as const, campaign, contractId, now: now.toString(), owner: false,
      kycApproved: false, kycVerifiedAt: null, kycMarkedAt: null,
      testnetKycWaiverEnabled: false, testnetKycWaivedAt: null, claimHold: null, feeHold: null };
    const beneficiaryKyc = await readApprovedKycPassForWallet(campaign.config.beneficiary).catch(() => null);
    const feeStage = causeV2FeeStage(campaign);
    // Only explains the wait on the page: Review and Confirm check it themselves.
    const heldRead = causeV2Claimable(campaign) || feeStage >= 0 ? causeHeld(contractId, campaign.id) : null;
    const holdOf = (stageIndex: number) => Promise.all([claimHold(deployment, campaign, stageIndex, now), heldRead])
      .then(([hold, held]) => held ? { reason: "held" as const, until: null } : hold).catch(() => null);
    const [marker, waiverMarker, payoutHold, feeHold] = await Promise.all([
      readContract(contractId, "kyc_passed", [sc.addr(campaign.config.beneficiary)]),
      readContract(contractId, "testnet_kyc_waived", [sc.u64(BigInt(campaign.id)), sc.u32(campaign.currentStage),
        sc.addr(campaign.config.beneficiary)]),
      causeV2Claimable(campaign) ? holdOf(campaign.currentStage) : null,
      feeStage >= 0 ? holdOf(feeStage) : null,
    ]);
    return { ok: true as const, campaign, contractId, now: now.toString(), owner, claimHold: payoutHold, feeHold,
      kycApproved: !!beneficiaryKyc, kycVerifiedAt: beneficiaryKyc?.verifiedAt ?? null,
      kycMarkedAt: typeof marker === "bigint" ? marker.toString() : null,
      testnetKycWaiverEnabled: causeV2TestnetKycWaiverEnabled(deployment),
      testnetKycWaivedAt: typeof waiverMarker === "bigint" ? waiverMarker.toString() : null };
  } catch (error) { return fail(error); }
}

/**
 * Whether the organizer's USDC causes are worth a chain read: this account creates in USDC, or it has published there.
 * While the rollout is off no USDC cause exists outside the team's preview tests, so the owner list makes no extra
 * Testnet read for anyone else; an unreadable answer counts as "not published", never as a failed list.
 */
async function ownerHasUsdcCauses(wallet: { ownerId: string; address: string }, contractId: string) {
  if (usdcForUser(wallet.ownerId)) return true;
  try {
    const { data, error } = await createSupabaseAdmin().from("cause_campaign_v2_drafts").select("draft_id")
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address).eq("contract_id", contractId)
      .eq("status", "published").limit(1);
    return !error && Array.isArray(data) && data.length > 0;
  } catch { return false; }
}

/**
 * One page of a deployment's campaigns, used only once the deployment itself verifies. The two Testnet reads do not
 * depend on each other (the contract id is pinned), so they start together instead of one after the other (perf round
 * 4); the page is still returned only after the verification succeeds, and a failed verification fails the read.
 */
async function verifiedOwnedPage(deployment: Parameters<typeof verifiedCauseDeployment>[0], beforeValue: string) {
  const verified = verifiedCauseDeployment(deployment);
  const page = deployment?.contractId
    ? readContract(deployment.contractId, "campaigns", [sc.u64(BigInt(beforeValue)), sc.u32(20)]) : null;
  page?.catch(() => {});
  const contractId = await verified;
  if (!page || contractId !== deployment?.contractId) throw new Error("Cause history is unavailable.");
  return page;
}

/**
 * Return only campaigns created by the signed-in wallet, with a chain cursor for older causes. `keyValue` names the
 * deployment: `v2` (XLM, the default, as before), `v3` (USDC, PR-08) or `v4` (USDC, K14), so "Your causes" lists all [§1.3].
 */
export async function causeV2ReadOwnedCauses(beforeValue: unknown = "0", keyValue: unknown = "v2") {
  try {
    if (typeof beforeValue !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(beforeValue)
      || BigInt(beforeValue) > MAX_U64 || (keyValue !== "v2" && keyValue !== "v3" && keyValue !== "v4")) throw new Error("Cause history is unavailable.");
    const wallet = await getConfirmationWallet("Sign in to see your causes.");
    if (keyValue !== "v2") {
      const usdc = causeDeployment(keyValue);
      if (!usdc?.contractId || !(await ownerHasUsdcCauses(wallet, usdc.contractId)))
        return { ok: true as const, causes: [] as CauseV2Campaign[], nextBefore: null };
      const usdcPage = await verifiedOwnedPage(usdc, beforeValue);
      const { causes, nextBefore } = parseCauseV2OwnedCampaignPage(usdcPage, wallet.address, beforeValue);
      return { ok: true as const, causes: await Promise.all(causes.map(cause => withReleasedFeeClaims(usdc, cause))), nextBefore };
    }
    // The organizer's Cause v2 (XLM) causes.
    const rawValue = await verifiedOwnedPage(requireCauseDeployment("v2"), beforeValue);
    return { ok: true as const, ...parseCauseV2OwnedCampaignPage(rawValue, wallet.address, beforeValue) };
  } catch (error) { return { ...fail(error), guest: (error as { code?: unknown } | null)?.code === "guest" }; }
}

export async function causeV2IsOrganizer(routeIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { campaign } = await readCauseV2Campaign(route.deployment, route.id);
    return { ok: true as const, owner: campaign.config.creator === wallet.address };
  } catch {
    return { ok: true as const, owner: false };
  }
}

export async function causeV2PrepareDonation(routeIdValue: unknown, amountUsdValue: unknown) {
  try {
    const route = routeCause(routeIdValue);
    if (typeof amountUsdValue !== "string"
      || !/^\d{1,9}(?:\.\d{1,2})?$/.test(amountUsdValue.trim())) throw new Error("Enter a valid donation amount in USD.");
    const amountUsd = amountUsdValue.trim();
    const [wholeUsd, fractionUsd = ""] = amountUsd.split(".");
    const cents = BigInt(wholeUsd) * 100n + BigInt(fractionUsd.padEnd(2, "0"));
    if (cents < 100n || cents > 100_000_000_00n) throw new Error("Enter a donation of at least $1.");
    const wallet = await getConfirmationWallet();
    const { deployment } = route;
    refuseArchivedGift(deployment, wallet.ownerId);
    // A USDC cause takes exact USDC: no quote, and the amount and the network fee are checked on their own assets.
    if (deployment.asset === "USDC") return await prepareUsdcDonation(route, wallet, amountUsd, cents);
    const [{ contractId, campaign, now }] = await Promise.all([readCauseV2Campaign(deployment, route.id), refuseHeldCause(deployment.contractId ?? "", route.id)]);
    if (campaign.state !== "Funding" || campaign.paused || now >= BigInt(campaign.config.fundingDeadline))
      throw new Error("Cause funding is closed. Refresh before donating.");
    const { data: pending, error: pendingError } = await createSupabaseAdmin().from(OP_TABLE).select("transaction_hash")
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
      .eq("campaign_id", campaign.id).eq("action", "donate").in("status", ["submitting", "pending"])
      .order("created_at", { ascending: false }).limit(1);
    if (pendingError || !Array.isArray(pending)) throw new Error("Pending donation status is unavailable.");
    if (pending.length) throw new Error("A previous donation is still being confirmed. Check its status before donating again.");
    const quote = await getMarketPrices({ forceRefresh: true });
    if (quote.status !== "fresh") throw new Error("A current XLM/USD quote is unavailable. Try again before donating.");
    const amount = marketUsdToStroops(amountUsd, quote.assets.xlm.prices.usd);
    if (amount === null || amount <= 0n || amount > (1n << 63n) - 1n) throw new Error("The USD amount could not be converted to XLM.");
    const spending = await readAccountSpending(wallet.address);
    if (!spending.ok || spending.ownerId !== wallet.ownerId || !/^\d{1,20}$/.test(spending.balance.availableStroops))
      throw new Error("Your available Testnet XLM balance could not be confirmed. No donation was prepared.");
    // Spendable is the native balance less Stellar's minimum reserve and liabilities. The amount is checked first,
    // then the amount with the network fee the donor pays, on the exact transaction the intent keeps.
    const beforeFee = spendShortfall(amount, spending.balance);
    if (beforeFee) return insufficientBalanceResult(beforeFee);
    const split = causeV1DonationSplit(amount, campaign.config.organizerFeeBps);
    const args = [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address), sc.i128(amount)];
    let prepared: Awaited<ReturnType<typeof prepareContractCallAs>>;
    try { prepared = await prepareContractCallAs(wallet.address, contractId, "donate", args); }
    catch (error) {
      if (stellarBalanceFailure(error instanceof Error ? error.message : ""))
        return insufficientBalanceResult(unknownFeeShortfall(spending.balance));
      throw error;
    }
    if (!/^[1-9]\d{0,15}$/.test(prepared.feeStroops)) throw new Error("The network fee could not be verified.");
    const withFee = spendShortfall(amount, spending.balance, BigInt(prepared.feeStroops));
    if (withFee) return insufficientBalanceResult(withFee);
    const payload = { kind: "cause_v2_donate", contractId, campaignId: campaign.id, donor: wallet.address,
      token: campaign.config.token, amountUsd, amountStroops: amount.toString(),
      quoteUsdPerXlm: quote.assets.xlm.prices.usd, quoteAt: quote.assets.xlm.updatedAt,
      organizerFeeBps: campaign.config.organizerFeeBps,
      split: { gross: split.gross.toString(), vault: split.vault.toString(), salapi: split.salapi.toString(),
        organizer: split.organizer.toString(), net: split.net.toString() } };
    const intent = await createConfirmationIntent({ action: "cause_v2_donate", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    // [C2] The saved review names its cause in full, so a v2-5 review is never restored or confirmed on v3-5.
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, routeId: route.routeId, contractId, title: campaign.title,
      amountUsd, amountStroops: split.gross.toString(), netStroops: split.net.toString(),
      vaultFeeStroops: split.vault.toString(), salapiFeeStroops: split.salapi.toString(),
      organizerFeeStroops: split.organizer.toString(), feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) {
    noteActionFailure("donate.prepare", error);
    return stellarFailure(error instanceof Error ? error.message : "The donation could not be prepared.", { preparing: true });
  }
}

/**
 * Donate to a USDC cause (DESIGN.md PR-09): the typed dollars are the USDC amount, exactly (`cents × 100,000` units), with
 * no market quote and no "stale quote" gate. The amount is checked against the USDC line and the network fee against XLM
 * (`usdcSpendCheck`), first with the fee ceiling and then with the prepared transaction's own fee. The token is checked
 * at prepare and again at confirm against the deployment's USDC SAC [C1]. The donation reaches the contract, so no
 * recipient trustline is involved; a failed preparation is never read through SAC error codes (they collide with the
 * cause contract's own), both balances are read again instead.
 */
async function prepareUsdcDonation(route: ReturnType<typeof routeCause>, wallet: { ownerId: string; address: string },
  amountUsd: string, cents: bigint) {
  const { deployment } = route;
  // [B1] The cause's record, the pending check, both balances and the prepared call (read-only: no intent, nothing
  // signed) run together, on the pinned contract and the route's campaign id. Each is awaited in the old order, so the
  // first failing check still decides the answer, and nothing is used before the record verifies that contract and id;
  // the intent is still made last. Each starts inside its own async call, so one that fails at once still answers in turn.
  const campaignRead = readCauseV2Campaign(deployment, route.id);
  const contractId = deployment.contractId ?? "";
  const amount = usdCentsToUsdcUnits(cents);
  const pendingRead = (async () => createSupabaseAdmin().from(OP_TABLE).select("transaction_hash")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("campaign_id", route.id).eq("action", "donate").in("status", ["submitting", "pending"])
    .order("created_at", { ascending: false }).limit(1))();
  const holdRead = refuseHeldCause(contractId, route.id);
  const balancesRead = (async () => readAccountBalances(wallet.address))();
  const preparing = (async () => prepareContractCallAs(wallet.address, contractId, "donate",
    [sc.u64(BigInt(route.id)), sc.addr(wallet.address), sc.i128(amount)]))();
  // Awaited below unless an earlier check answers first; either way a failure is never left unhandled.
  for (const read of [campaignRead, holdRead, pendingRead, balancesRead, preparing]) read.catch(() => {});
  const { contractId: verified, campaign, now } = await campaignRead;
  if (verified !== contractId || campaign.id !== route.id || campaign.config.token !== deployment.tokenSac)
    throw new Error("Cause v2 is unavailable.");
  if (campaign.state !== "Funding" || campaign.paused || now >= BigInt(campaign.config.fundingDeadline))
    throw new Error("Cause funding is closed. Refresh before donating.");
  await holdRead;
  const { data: pending, error: pendingError } = await pendingRead;
  if (pendingError || !Array.isArray(pending)) throw new Error("Pending donation status is unavailable.");
  if (pending.length) throw new Error("A previous donation is still being confirmed. Check its status before donating again.");
  const balances = await balancesRead;
  if (!balances.ok || balances.ownerId !== wallet.ownerId || !balances.usdc) {
    noteActionFailure("donate.prepare", `Wallet balance read failed: ${balances.ok ? "no USDC line" : balances.code}`);
    return usdcBalanceUnavailableResult();
  }
  const usdc = balances.usdc;
  // While Salapi pays network fees (FEE-SPONSORSHIP.md) the donor's XLM pays none, so only the USDC amount is checked.
  const donorFee = (fee: bigint) => balances.networkFeeSponsored ? 0n : fee;
  const beforeFee = usdcSpendCheck({ amountUnits: amount, usdc, xlm: balances.balance, feeStroops: donorFee(NETWORK_FEE_ESTIMATE_STROOPS) });
  if (!beforeFee.ok) return usdcShortfallResult(beforeFee);
  const split = causeV1DonationSplit(amount, campaign.config.organizerFeeBps);
  let prepared: Awaited<ReturnType<typeof prepareContractCallAs>>;
  try { prepared = await preparing; }
  catch (error) {
    noteActionFailure("donate.prepare", error);
    const fresh = await readAccountBalances(wallet.address).catch(() => null);
    return usdcContractSubmitFailure(error instanceof Error ? error.message : "", { preparing: true, amountUnits: amount,
      feeStroops: donorFee(NETWORK_FEE_ESTIMATE_STROOPS), usdc: fresh?.ok ? fresh.usdc ?? null : null, xlm: fresh?.ok ? fresh.balance : null });
  }
  if (!/^[1-9]\d{0,15}$/.test(prepared.feeStroops)) throw new Error("The network fee could not be verified.");
  const withFee = usdcSpendCheck({ amountUnits: amount, usdc, xlm: balances.balance, feeStroops: donorFee(BigInt(prepared.feeStroops)) });
  if (!withFee.ok) return usdcShortfallResult(withFee);
  // Amounts are the deployment's 7-decimal base units (USDC units here); `asset` says so, and no quote is kept.
  const payload = { kind: "cause_v2_donate", contractId, campaignId: campaign.id, donor: wallet.address,
    token: campaign.config.token, asset: "USDC" as const, amountUsd, amountStroops: amount.toString(),
    organizerFeeBps: campaign.config.organizerFeeBps,
    split: { gross: split.gross.toString(), vault: split.vault.toString(), salapi: split.salapi.toString(),
      organizer: split.organizer.toString(), net: split.net.toString() } };
  const intent = await createConfirmationIntent({ action: "cause_v2_donate", payload,
    transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
  return { ok: true as const, intentId: intent.id, campaignId: campaign.id, routeId: route.routeId, contractId, title: campaign.title,
    asset: "USDC" as const, amountUsd, amountStroops: split.gross.toString(), netStroops: split.net.toString(),
    vaultFeeStroops: split.vault.toString(), salapiFeeStroops: split.salapi.toString(),
    organizerFeeStroops: split.organizer.toString(), feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
}

/** The actions whose Confirm sends one transaction for one review and saves it (saveOperation) before it is sent. */
const REVIEWED_ACTIONS = ["donate", "submit_proof", "release", "claim_fee", "refund"] as const;
type ReviewedAction = typeof REVIEWED_ACTIONS[number];

/**
 * What a review that was already used did, or null when it sent nothing. A Confirm that arrives again for it (its first
 * answer was lost and the request was sent again, as on salapi.app on 20 Dec 2026, or another tab confirmed it) is answered
 * with the operation saved before that one submission: its receipt, or its hash to check, never a refusal that invites a
 * second one. The operation is found by the review's own transaction, so another gift to the same cause never answers.
 */
async function earlierOperation(intentId: unknown, action: ReviewedAction) {
  const intent = await readConsumedConfirmationIntent(intentId, `cause_v2_${action}`);
  if (!intent) return null;
  const donate = action === "donate";
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).select("status,transaction_hash,receipt")
    .eq("owner_id", intent.ownerId).eq("wallet_address", intent.walletAddress).in("contract_id", operationContractIds())
    .eq("action", action).eq("transaction_xdr", intent.transactionXdr).limit(1);
  if (error || !Array.isArray(data)) throw new Error(unverified(action));
  const row = data[0] as Record<string, unknown> | undefined;
  if (!row) {
    // Used, with nothing saved yet: the Confirm that used it may still be on its way to saving and sending. Its transaction
    // is valid no longer than the review, so only then is "it sent nothing" known.
    if (Date.now() < Date.parse(intent.expiresAt)) throw new Error(unverified(action));
    return null;
  }
  const hash = row.transaction_hash;
  if (typeof hash !== "string" || !TX_HASH.test(hash)) throw new Error("The saved transaction is invalid.");
  const link = txLink(hash);
  if (row.status === "confirmed" && record(row.receipt) && row.receipt.transactionHash === hash)
    return { ok: true as const, ...(row.receipt as { amountUsd?: unknown; asset?: unknown }), hash, link };
  if (row.status === "failed") return { ok: false as const, pending: false as const, hash, link,
    error: donate ? "This donation failed. Nothing was sent." : "This cause transaction failed. Review and try again." };
  return { ok: false as const, pending: true as const, hash, link, error: donate
    ? `Donation status is unknown. Do not donate again. Check Testnet hash ${hash}.` : STILL_CONFIRMING };
}
const STILL_CONFIRMING = "The transaction may still be confirming. Check its on-chain status before trying again.";
const unverified = (action: ReviewedAction) => action === "donate"
  ? "Donation status could not be verified. Check it before trying again." : STILL_CONFIRMING;

/** Uses a review up for its one submission, or answers with what it already did. */
async function takeReview(intentId: unknown, action: ReviewedAction) {
  try { return { intent: await consumeConfirmationIntent(intentId, `cause_v2_${action}`) }; }
  catch (error) {
    // Nobody is signed in any more: the review was not touched, and signing in again is what helps.
    if (["guest", "no_wallet"].includes(String((error as { code?: unknown } | null)?.code))) throw error;
    let earlier: Awaited<ReturnType<typeof earlierOperation>>;
    try { earlier = await earlierOperation(intentId, action); }
    catch { return { earlier: { ok: false as const, pending: true as const, hash: null, link: null, error: unverified(action) } }; }
    if (earlier) return { earlier };
    throw error;
  }
}

/** Read-only, for a Donate screen that never got Confirm's answer: what its review did (earlierOperation), never sent again. */
export async function causeV2CheckDonation(intentId: unknown) {
  try { return { ok: true as const, donation: await earlierOperation(intentId, "donate") }; }
  catch (error) { return fail(error); }
}

/** The same for the manage screen's reviews: a claim, a refund or a proof whose answer never came. */
export async function causeV2CheckReview(intentId: unknown, actionValue: unknown) {
  try {
    const action = REVIEWED_ACTIONS.find(known => known === actionValue);
    if (!action) throw new Error("Invalid Cause v2 operation.");
    return { ok: true as const, operation: await earlierOperation(intentId, action) };
  } catch (error) { return fail(error); }
}

/**
 * `showUsernameValue` is the opposite of Review's "Donate anonymously" box (owner decision, 7 Dec 2026): unticked by
 * default, so Review sends `true` for a donor with a @username unless they tick it. Only an explicit `true` shows the name: a missing or
 * any other value (an older client, a malformed call) stays Anonymous, so no request that asked for Anonymous is ever
 * named. It is stored for this donation of the intent's own owner, and never changes what is signed or sent.
 */
export async function causeV2ConfirmDonation(intentId: string, showUsernameValue: unknown = false) {
  let sent = "";
  try {
    const showUsername = showUsernameValue === true;
    const { intent, earlier } = await takeReview(intentId, "donate");
    if (!intent) return earlier;
    // The key Salapi holds, or for a passkey wallet the signature its owner made on wallet.salapi.app for this review.
    const confirm = await getConfirmSigning(intent);
    const signer = { publicKey: confirm.publicKey, demo: false };
    const p = record(intent.payload) ? intent.payload : null;
    // [C1] The contract the review was prepared on, never "current"; its role is checked again here.
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (signer.demo || signer.publicKey !== intent.walletAddress || !p || p.kind !== "cause_v2_donate"
      || !deployment || p.donor !== signer.publicKey || p.token !== deployment.tokenSac
      // A USDC review says so; an XLM review (every review before USDC) carries no asset. A mismatch is never converted.
      || (deployment.asset === "USDC" ? p.asset !== "USDC" : p.asset !== undefined)
      || typeof p.campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(p.campaignId)
      || typeof p.amountStroops !== "string" || !/^[1-9]\d{0,18}$/.test(p.amountStroops)
      || !p.split || !record(p.split) || !Number.isInteger(p.organizerFeeBps))
      throw new Error("The saved donation review is invalid.");
    refuseArchivedGift(deployment, intent.ownerId);
    // The network and sponsor reads the submit needs run while the cause is read and the operation saved.
    prewarmSubmission();
    const contractId = await verifiedCauseDeployment(deployment);
    // Asked again here, before anything is saved or sent: an admin may have held the cause since Review.
    const [{ campaign, now }] = await Promise.all([readCauseV2Campaign(deployment, p.campaignId), refuseHeldCause(contractId, p.campaignId)]);
    if (campaign.state !== "Funding" || campaign.paused || now >= BigInt(campaign.config.fundingDeadline)
      || campaign.config.token !== p.token || campaign.config.organizerFeeBps !== p.organizerFeeBps)
      throw new Error("Cause funding changed. Review the donation again.");
    const amount = BigInt(p.amountStroops);
    const split = causeV1DonationSplit(amount, campaign.config.organizerFeeBps);
    const expectedSplit = p.split;
    if (expectedSplit.gross !== split.gross.toString() || expectedSplit.vault !== split.vault.toString()
      || expectedSplit.salapi !== split.salapi.toString() || expectedSplit.organizer !== split.organizer.toString()
      || expectedSplit.net !== split.net.toString()) throw new Error("The donation fee split changed. Review again.");
    const args = [sc.u64(BigInt(campaign.id)), sc.addr(signer.publicKey), sc.i128(amount)];
    const expected = { source: signer.publicKey, contractId, method: "donate", args, feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(confirm.signing, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: "donate", transactionHash: hash, transactionXdr: intent.transactionXdr,
      feeStroops: intent.feeStroops, amountStroops: amount.toString(), payload: p });
    // How the donor appears in Activity, keyed by this transaction. Best effort: a failure leaves them Anonymous.
    await recordCauseV2DonorDisplay({ ownerId: intent.ownerId, contractId, campaignId: campaign.id, transactionHash: hash, showUsername });
    await refuseHeldSubmit(intent.ownerId, signer.publicKey, contractId, campaign.id, hash);
    sent = hash;
    const result = await submitPreparedContractCallAs(confirm.signing, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (result.pending) return { ok: false as const, pending: true as const, hash, link: txLink(hash), error: peopleFailure(result.error).error };
      noteActionFailure("donate.confirm", result.error);
      // USDC: both lines are read again (the amount is USDC, the fee XLM), and nested SAC codes are never decoded.
      if (deployment.asset === "USDC") {
        const balances = await readAccountBalances(signer.publicKey).catch(() => null);
        return { ...usdcContractSubmitFailure(result.error, { amountUnits: amount,
          feeStroops: balances?.ok && balances.networkFeeSponsored ? 0n : BigInt(intent.feeStroops),
          usdc: balances?.ok ? balances.usdc ?? null : null, xlm: balances?.ok ? balances.balance : null }),
        pending: false as const, hash, link: txLink(hash) };
      }
      // A rejected or failed submission never shows network codes. The wallet is read again: a Soroban balance failure
      // arrives as a trapped call, so "the amount and fee no longer fit" is decided from what is spendable now.
      const fresh = await readAccountSpending(signer.publicKey).catch(() => null);
      return { ...submitFailure(result.error, { amountStroops: amount, feeStroops: BigInt(intent.feeStroops), balance: fresh?.ok ? fresh.balance : null }),
        pending: false as const, hash, link: txLink(hash) };
    }
    const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(signer.publicKey)]);
    if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.gross_stages)
      || !contribution.gross_stages.some(value => typeof value === "bigint" && value > 0n))
      throw new Error("Donation confirmed; its ledger allocation is still syncing.");
    // A USDC receipt names its asset and keeps no quote (old rows keep `quoteUsdPerXlm`; readers accept both).
    const receipt = { campaignId: campaign.id, title: campaign.title, action: "donate",
      amountUsd: p.amountUsd, ...(deployment.asset === "USDC" ? { asset: "USDC" as const } : { quoteUsdPerXlm: p.quoteUsdPerXlm }),
      grossStroops: split.gross.toString(), vaultFeeStroops: split.vault.toString(),
      salapiFeeStroops: split.salapi.toString(), organizerFeeStroops: split.organizer.toString(),
      netStroops: split.net.toString(), transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    refreshLandingStatsAfter({ add: { kind: "gift", contractId, campaignId: campaign.id, unlisted: campaign.unlisted === true, units: amount } });
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error, "donate.confirm", sent); }
}

/** What holds a rated stage's payout, or its separate organizer fee, now: the day after its third rating, or a report
 *  about the cause that is still open. */
async function claimHold(deployment: CauseDeployment, campaign: CauseV2Campaign, stageIndex: number, now: bigint) {
  const { data, error } = await createSupabaseAdmin().from("cause_reports").select("id")
    .eq("cause_id", `${deployment.key}-${campaign.id}`).in("status", ["received", "under_review"]).limit(1);
  if (error || !Array.isArray(data)) throw new Error("Reports about this cause could not be checked. Nothing was sent. Try again.");
  return causeV2ClaimHold(campaign.stages[stageIndex].approvedAt, now, data.length > 0);
}

/** Checked at Review and again at Confirm; when it cannot be checked, nothing is prepared or sent. An admin's hold on the
 *  cause (lib/server/causeControls.ts) stops a claim as well as a report does, and has no day it ends on: the panel and the daily
 *  digest say when the contract opens refunds of an approved payout nobody claimed (30 days). */
async function refuseHeldClaim(...stage: Parameters<typeof claimHold>) {
  const [hold] = await Promise.all([claimHold(...stage), refuseHeldCause(stage[0].contractId ?? "", stage[1].id)]);
  if (hold) throw new Error(hold.reason === "report" ? "Salapi is checking a report about this cause. You can claim once it is closed."
    : "A payout opens 24 hours after the third rating.");
}

export async function causeV2PrepareRelease(routeIdValue: unknown, waiverOptIn: unknown = false) {
  try {
    const wallet = await getConfirmationWallet();
    const { deployment, id } = routeCause(routeIdValue);
    const { contractId, campaign, now: ledgerNow } = await readCauseV2Campaign(deployment, id);
    await requireOrganizer(campaign, wallet.address);
    if (campaign.state !== "Approved" && campaign.state !== "TestnetWaived") throw new Error(campaign.state === "Refundable"
      ? "Refunds are open for this stage." : "Three donor ratings are required before claim.");
    const { index, stage } = safeStage(campaign);
    if (!stage.approved || stage.ratingsCount < 3 || stage.released || BigInt(stage.grossFunded) <= 0n)
      throw new Error("This payout stage is not ready to claim.");
    await refuseHeldClaim(deployment, campaign, index, ledgerNow);
    // USDC: every account the claim pays must hold an authorized USDC line, checked before any KYC record is written
    // or anything is prepared, so the claim never traps on chain. Nothing to check for an XLM cause.
    const lines = await causeReleaseLineRefusal(deployment, contractId, campaign, index);
    if (lines) return lines;
    const kycMode = await payoutKycMode(campaign, index, waiverOptIn, deployment);
    const refreshed = await readCauseV2Campaign(deployment, campaign.id);
    const claimCampaign = refreshed.campaign;
    const claimStage = claimCampaign.stages[index];
    if (claimCampaign.currentStage !== index || !claimStage || claimStage.grossFunded !== stage.grossFunded
      || (claimCampaign.state !== "Approved" && claimCampaign.state !== "TestnetWaived"))
      throw new Error("Payout stage changed while its KYC evidence was being recorded. Review the claim again.");
    let method: "release" | "release_testnet";
    let args: ReturnType<typeof sc.u64>[];
    let attestation: Record<string, unknown> | null = null;
    let signerCheck: string | null = null;
    if (kycMode === "testnet_waiver") {
      method = "release_testnet";
      args = [sc.u64(BigInt(campaign.id))];
    } else {
      const pinned = await readContract(contractId, "payout_attestation_key");
      const { key } = checkedKycSecret(deployment, pinned);
      const now = await readContract(contractId, "clock");
      if (typeof now !== "bigint" || now <= 0n) throw new Error("The Testnet clock is unavailable.");
      const claim = makePayoutAttestation({ contractId, campaignId: claimCampaign.id, stageIndex: index,
        wallet: claimCampaign.config.beneficiary, now, key });
      method = "release";
      args = [sc.u64(BigInt(campaign.id)), claim.attestation, sc.bytes(claim.signature)];
      attestation = claim.payload;
      signerCheck = createHash("sha256").update(key.rawPublicKey()).digest("hex");
    }
    const prepared = await prepareContractCallAs(wallet.address, contractId, method, args);
    const intent = await createConfirmationIntent({ action: "cause_v2_release",
      payload: { kind: "cause_v2_release", contractId, campaignId: campaign.id, stageIndex: index,
        creator: wallet.address, amountStroops: releasedStroops(deployment, stage), attestation, kycMode,
        testnetWaiverOptIn: kycMode === "testnet_waiver",
        snapshot: stateSnapshot(claimCampaign, index), signerCheck },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, stageIndex: index,
      stageTitle: stage.title, amountStroops: releasedStroops(deployment, stage), beneficiary: campaign.config.beneficiary,
      feeStroops: intent.feeStroops, expiresAt: intent.expiresAt, kycMode };
  } catch (error) { return fail(error, "release.prepare"); }
}

export async function causeV2ConfirmRelease(intentId: string) {
  let sent = "";
  try {
    const { intent, earlier } = await takeReview(intentId, "release");
    if (!intent) return earlier;
    const signer = await getAuthenticatedSigner(intent.ownerId);
    const p = record(intent.payload) ? intent.payload : null;
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (signer.demo || signer.publicKey !== intent.walletAddress || p?.kind !== "cause_v2_release"
      || !deployment || p.creator !== signer.publicKey || typeof p.campaignId !== "string"
      || !Number.isInteger(p.stageIndex) || typeof p.amountStroops !== "string"
      || (p.kycMode !== "identity" && p.kycMode !== "testnet_waiver")
      || p.testnetWaiverOptIn !== (p.kycMode === "testnet_waiver")) throw new Error("The saved claim review is invalid.");
    const { contractId, campaign, now } = await readCauseV2Campaign(deployment, p.campaignId);
    await requireOrganizer(campaign, signer.publicKey);
    const stageIndex = Number(p.stageIndex);
    if ((campaign.state !== "Approved" && campaign.state !== "TestnetWaived") || !sameSnapshot(p.snapshot, campaign, stageIndex)
      || campaign.currentStage !== stageIndex || !campaign.stages[stageIndex]
      || releasedStroops(deployment, campaign.stages[stageIndex]) !== p.amountStroops)
      throw new Error("Payout stage changed. Refresh and review your claim again.");
    await refuseHeldClaim(deployment, campaign, stageIndex, now);
    // Read again at confirm: a line can be removed or frozen after Review. Nothing is signed when one is missing.
    const lines = await causeReleaseLineRefusal(deployment, contractId, campaign, stageIndex);
    if (lines) return lines;
    const expected = await (async () => {
      if (p.kycMode === "testnet_waiver") {
        if (!causeV2TestnetKycWaiverEnabled(deployment)) throw new Error("The Testnet-only KYC waiver is disabled.");
        return { source: signer.publicKey, contractId, method: "release_testnet",
          args: [sc.u64(BigInt(campaign.id))], feeStroops: intent.feeStroops };
      }
      await payoutKycMode(campaign, stageIndex, false, deployment);
      const pinned = await readContract(contractId, "payout_attestation_key");
      const { key } = checkedKycSecret(deployment, pinned);
      const now = await readContract(contractId, "clock");
      if (typeof now !== "bigint") throw new Error("The Testnet clock is unavailable.");
      if (!record(p.attestation) || p.attestation.contractId !== contractId
        || p.attestation.campaignId !== campaign.id || p.attestation.stageIndex !== stageIndex
        || p.attestation.payoutWallet !== campaign.config.beneficiary
        || BigInt(String(p.attestation.issuedAt)) > now || now - BigInt(String(p.attestation.issuedAt)) > 300n
        || BigInt(String(p.attestation.expiresAt)) <= now
        || createHash("sha256").update(key.rawPublicKey()).digest("hex") !== p.signerCheck)
        throw new Error("The payout attestation expired. Review the claim again.");
      const { attestation, signature } = parsePayoutAttestation(p.attestation, pinned, deployment);
      return { source: signer.publicKey, contractId, method: "release",
        args: [sc.u64(BigInt(campaign.id)), attestation, sc.bytes(signature)], feeStroops: intent.feeStroops };
    })();
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: "release", transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      amountStroops: p.amountStroops, payload: p });
    await refuseHeldSubmit(intent.ownerId, signer.publicKey, contractId, campaign.id, hash);
    sent = hash;
    const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (!result.pending) noteActionFailure("release.confirm", result.error);
      return { ok: false as const, pending: result.pending, hash, link: txLink(hash), error: peopleFailure(result.error).error };
    }
    const after = await readCauseV2Campaign(deployment, campaign.id);
    if (!after.campaign.stages[stageIndex]?.released || after.campaign.currentStage <= stageIndex)
      throw new Error("Claim confirmed; ledger state is still syncing.");
    if (p.kycMode === "testnet_waiver") {
      const waiver = await readContract(contractId, "testnet_kyc_waived", [
        sc.u64(BigInt(campaign.id)), sc.u32(stageIndex), sc.addr(campaign.config.beneficiary),
      ]);
      if (typeof waiver !== "bigint") throw new Error("Claim confirmed; Testnet waiver state is still syncing.");
    }
    const receipt = { campaignId: campaign.id, stageIndex, amountStroops: p.amountStroops, beneficiary: campaign.config.beneficiary,
      action: "release", kycMode: p.kycMode, transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error, "release.confirm", sent); }
}

/** What a release moves out of escrow: the stage's gross, less the organizer fee on K14's split-claims contract
 *  (version 3), which holds that fee for claim_fee. Bound in the release intent and compared again at confirm. */
function releasedStroops(deployment: { version: number }, stage: { grossFunded: string; organizerFee: string }) {
  return deployment.version === 3 ? (BigInt(stage.grossFunded) - BigInt(stage.organizerFee)).toString() : stage.grossFunded;
}

/** K14 (contract version 3): a released stage's organizer fee, still unclaimed. Throws the reason it cannot be claimed. */
function claimableFee(campaign: CauseV2Campaign, stageIndex: number) {
  const stage = campaign.stages[stageIndex];
  if (!stage || !campaign.feeClaims) throw new Error("This cause has no separate organizer fee to claim.");
  if (!stage.released) throw new Error("Claim this stage's cause funds first. The fee opens after them.");
  if (BigInt(stage.organizerFee) <= 0n) throw new Error("This stage has no organizer fee.");
  if (campaign.feeClaims[stageIndex] !== null) throw new Error("This stage's organizer fee is already claimed.");
  return stage.organizerFee;
}

/**
 * K14: the organizer claims a released stage's fee in its own transaction (contract `claim_fee`, creator auth). Only the
 * version-3 contract (route prefix v4) holds the fee apart; on earlier ones release already paid it.
 */
export async function causeV2PrepareClaimFee(routeIdValue: unknown, stageValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const { deployment, id } = routeCause(routeIdValue);
    if (deployment.version !== 3 || !Number.isInteger(stageValue)) throw new Error("This cause has no separate organizer fee to claim.");
    const stageIndex = Number(stageValue);
    const { contractId, campaign, now } = await readCauseV2Campaign(deployment, id);
    await requireOrganizer(campaign, wallet.address);
    const amountStroops = claimableFee(campaign, stageIndex);
    await refuseHeldClaim(deployment, campaign, stageIndex, now);
    // The fee goes to the creator: their USDC line must be authorized, or the claim would trap on chain.
    const line = await causeClaimFeeLineRefusal(deployment, campaign);
    if (line) return line;
    const prepared = await prepareContractCallAs(wallet.address, contractId, "claim_fee",
      [sc.u64(BigInt(campaign.id)), sc.u32(stageIndex)]);
    const intent = await createConfirmationIntent({ action: "cause_v2_claim_fee",
      payload: { kind: "cause_v2_claim_fee", contractId, campaignId: campaign.id, stageIndex, creator: wallet.address, amountStroops },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, stageIndex, stageTitle: campaign.stages[stageIndex].title,
      amountStroops, feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) { return fail(error, "claim_fee.prepare"); }
}

export async function causeV2ConfirmClaimFee(intentId: string) {
  let sent = "";
  try {
    const { intent, earlier } = await takeReview(intentId, "claim_fee");
    if (!intent) return earlier;
    const signer = await getAuthenticatedSigner(intent.ownerId);
    const p = record(intent.payload) ? intent.payload : null;
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (signer.demo || signer.publicKey !== intent.walletAddress || p?.kind !== "cause_v2_claim_fee" || deployment?.version !== 3
      || p.creator !== signer.publicKey || typeof p.campaignId !== "string" || !Number.isInteger(p.stageIndex)
      || typeof p.amountStroops !== "string") throw new Error("The saved fee claim review is invalid.");
    const stageIndex = Number(p.stageIndex);
    const { contractId, campaign, now } = await readCauseV2Campaign(deployment, p.campaignId);
    await requireOrganizer(campaign, signer.publicKey);
    if (claimableFee(campaign, stageIndex) !== p.amountStroops) throw new Error("The organizer fee changed. Review the claim again.");
    await refuseHeldClaim(deployment, campaign, stageIndex, now);
    // Read again at confirm: a line can be removed or frozen after Review. Nothing is signed when it is missing.
    const line = await causeClaimFeeLineRefusal(deployment, campaign);
    if (line) return line;
    const expected = { source: signer.publicKey, contractId, method: "claim_fee",
      args: [sc.u64(BigInt(campaign.id)), sc.u32(stageIndex)], feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: "claim_fee", transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      amountStroops: p.amountStroops, payload: p });
    await refuseHeldSubmit(intent.ownerId, signer.publicKey, contractId, campaign.id, hash);
    sent = hash;
    const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (!result.pending) noteActionFailure("claim_fee.confirm", result.error);
      return { ok: false as const, pending: result.pending, hash, link: txLink(hash), error: peopleFailure(result.error).error };
    }
    const after = await readCauseV2Campaign(deployment, campaign.id);
    if (after.campaign.feeClaims?.[stageIndex] === null) throw new Error("Fee claim confirmed; ledger state is still syncing.");
    const receipt = { campaignId: campaign.id, stageIndex, amountStroops: p.amountStroops, creator: campaign.config.creator,
      action: "claim_fee", transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error, "claim_fee.confirm", sent); }
}

export async function causeV2PrepareRefund(routeIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { contractId, campaign } = await readCauseV2Campaign(route.deployment, route.id);
    if (campaign.state !== "Refundable") throw new Error("Donor refunds are not open for this cause.");
    const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address)]);
    if (record(contribution) && contribution.refunded === true) throw new Error("Your refund from this cause was already sent to your wallet.");
    if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.gross_stages)
      || contribution.gross_stages.length !== campaign.stages.length || !contribution.gross_stages.every(value => typeof value === "bigint"))
      throw new Error("This wallet has no refundable cause allocation.");
    const amount = contribution.gross_stages.slice(campaign.currentStage).reduce((sum, value) => sum + (value as bigint), 0n);
    if (amount <= 0n) throw new Error("There is no unreleased allocation to refund.");
    // USDC: the refund pays this donor back, so their own USDC line must be authorized. Nothing to check for XLM.
    const lines = await causeRefundLineRefusal(route.deployment, wallet.address);
    if (lines) return lines;
    const args = [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address)];
    const prepared = await prepareContractCallAs(wallet.address, contractId, "refund", args);
    const intent = await createConfirmationIntent({ action: "cause_v2_refund",
      payload: { kind: "cause_v2_refund", contractId, campaignId: campaign.id, donor: wallet.address,
        stageIndex: campaign.currentStage, amountStroops: amount.toString(), snapshot: stateSnapshot(campaign, campaign.currentStage) },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, amountStroops: amount.toString(),
      feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) { return fail(error, "refund.prepare"); }
}

export async function causeV2ConfirmRefund(intentId: string) {
  let sent = "";
  try {
    const { intent, earlier } = await takeReview(intentId, "refund");
    if (!intent) return earlier;
    // Signed as a donation is (causeV2ConfirmDonation): Salapi's key, or the passkey's signature over this review.
    const confirm = await getConfirmSigning(intent);
    const signer = { publicKey: confirm.publicKey, demo: false };
    const p = record(intent.payload) ? intent.payload : null;
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (signer.demo || signer.publicKey !== intent.walletAddress || p?.kind !== "cause_v2_refund"
      || p.donor !== signer.publicKey || !deployment || typeof p.campaignId !== "string"
      || typeof p.amountStroops !== "string" || !Number.isInteger(p.stageIndex)) throw new Error("The saved refund review is invalid.");
    const { contractId, campaign } = await readCauseV2Campaign(deployment, p.campaignId);
    const stageIndex = Number(p.stageIndex);
    if (campaign.state !== "Refundable" || campaign.currentStage !== stageIndex
      || !sameSnapshot(p.snapshot, campaign, stageIndex)) throw new Error("Refund eligibility changed. Refresh and review again.");
    const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(signer.publicKey)]);
    if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.gross_stages)
      || !contribution.gross_stages.every(value => typeof value === "bigint")) throw new Error("This wallet's refund is unavailable.");
    const amount = contribution.gross_stages.slice(stageIndex).reduce((sum, value) => sum + (value as bigint), 0n);
    if (amount.toString() !== p.amountStroops || amount <= 0n) throw new Error("Refund amount changed. Review again.");
    const lines = await causeRefundLineRefusal(deployment, signer.publicKey);
    if (lines) return lines;
    const args = [sc.u64(BigInt(campaign.id)), sc.addr(signer.publicKey)];
    const expected = { source: signer.publicKey, contractId, method: "refund", args, feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(confirm.signing, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: "refund", transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      amountStroops: amount.toString(), payload: p });
    sent = hash;
    const result = await submitPreparedContractCallAs(confirm.signing, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (!result.pending) noteActionFailure("refund.confirm", result.error);
      return { ok: false as const, pending: result.pending, hash, link: txLink(hash), error: peopleFailure(result.error).error };
    }
    const after = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(signer.publicKey)]);
    if (!record(after) || after.refunded !== true) throw new Error("Refund confirmed; ledger state is still syncing.");
    const receipt = { campaignId: campaign.id, amountStroops: amount.toString(), action: "refund",
      transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    refreshLandingStatsAfter();
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error, "refund.confirm", sent); }
}

export async function causeV2CheckOperation(transactionHashValue: unknown) {
  let sent = "";
  try {
    const wallet = await getConfirmationWallet();
    if (typeof transactionHashValue !== "string" || !/^[a-f0-9]{64}$/.test(transactionHashValue)) throw new Error("Invalid cause transaction hash.");
    const { data, error } = await createSupabaseAdmin().from(OP_TABLE)
      .select("owner_id,wallet_address,contract_id,campaign_id,action,status,transaction_hash,transaction_xdr,payload,receipt")
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).in("contract_id", operationContractIds())
      .eq("transaction_hash", transactionHashValue).maybeSingle();
    if (error || !record(data)) throw new Error("Cause transaction could not be found for this account.");
    // [C1] The row's own contract, never "current": a v2 hash still resolves while another deployment is current.
    const deployment = causeV2DeploymentByContract(data.contract_id);
    const contractId = await verifiedCauseDeployment(deployment);
    // [C2] The cause the row belongs to, in full: a screen shows a receipt only under that same cause (v2-5 is not v3-5).
    const routeId = `${deployment!.key}-${String(data.campaign_id)}`;
    // K15: a donate row says whether its donor showed their @username, so Thank you after a reload draws Anonymous right.
    if (data.status === "confirmed") return { ok: true as const, routeId, receipt: data.receipt, hash: data.transaction_hash, link: txLink(String(data.transaction_hash)),
      shown: data.action === "donate" ? await causeV2DonorShown({ ownerId: wallet.ownerId, contractId, transactionHash: String(data.transaction_hash) }) : null };
    if (data.status === "failed") return { ok: false as const, error: "This cause transaction failed. Review and try again.", hash: data.transaction_hash };
    const stored = String(data.transaction_hash);
    const status = await submittedTransactionStatus(stored, preparedMaxTime(String(data.transaction_xdr)));
    if (!status.ok) {
      if (!status.pending) await updateOperation(wallet.ownerId, wallet.address, contractId, stored, "failed");
      return { ok: false as const, pending: status.pending, error: peopleFailure(status.error).error, hash: data.transaction_hash, link: txLink(stored) };
    }
    sent = stored;
    const campaignId = String(data.campaign_id);
    const { campaign } = await readCauseV2Campaign(deployment, campaignId);
    const payload = record(data.payload) ? data.payload : {};
    let receipt: Record<string, unknown>;
    if (data.action === "donate") {
      const amount = typeof payload.amountStroops === "string" && /^[1-9]\d{0,18}$/.test(payload.amountStroops)
        ? BigInt(payload.amountStroops) : 0n;
      const organizerFeeBps = Number(payload.organizerFeeBps);
      if (amount <= 0n || !Number.isInteger(organizerFeeBps)) throw new Error("Donation receipt is incomplete.");
      const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaignId)), sc.addr(wallet.address)]);
      if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.gross_stages)
        || !contribution.gross_stages.some(value => typeof value === "bigint" && value > 0n))
        throw new Error("Donation transaction is still syncing.");
      const split = causeV1DonationSplit(amount, organizerFeeBps);
      receipt = { campaignId, title: campaign.title, action: "donate", amountUsd: payload.amountUsd,
        ...(payload.asset === "USDC" ? { asset: "USDC" as const } : { quoteUsdPerXlm: payload.quoteUsdPerXlm }), grossStroops: split.gross.toString(),
        vaultFeeStroops: split.vault.toString(), salapiFeeStroops: split.salapi.toString(),
        organizerFeeStroops: split.organizer.toString(), netStroops: split.net.toString(),
        transactionHash: status.hash, transactionLink: txLink(status.hash) };
    } else if (data.action === "submit_proof") {
      const stageIndex = Number(payload.stageIndex);
      const stage = campaign.stages[stageIndex];
      if (!stage || stage.proofHash !== payload.proofHash || stage.proofUri !== payload.proofUri) throw new Error("Proof transaction is still syncing.");
      const { error: proofError } = await createSupabaseAdmin().from(PROOF_TABLE).update({ status: "confirmed", transaction_hash: status.hash })
        .eq("proof_id", payload.proofId).eq("status", "prepared");
      if (proofError) throw new Error("Proof evidence is still syncing.");
      receipt = { campaignId, stageIndex, action: "submit_proof", proofHash: payload.proofHash, transactionHash: status.hash, transactionLink: txLink(status.hash) };
    } else if (data.action === "rate") {
      const stageIndex = Number(payload.stageIndex);
      const rating = await readContract(contractId, "rating", [sc.u64(BigInt(campaignId)), sc.u32(stageIndex), sc.addr(wallet.address)]);
      if (!rating) throw new Error("Rating transaction is still syncing.");
      receipt = { campaignId, stageIndex, action: "rate", transactionHash: status.hash, transactionLink: txLink(status.hash) };
    } else if (data.action === "release") {
      const stageIndex = Number(payload.stageIndex);
      if (!campaign.stages[stageIndex]?.released || campaign.currentStage <= stageIndex) throw new Error("Claim transaction is still syncing.");
      if (payload.kycMode === "testnet_waiver") {
        const waiver = await readContract(contractId, "testnet_kyc_waived", [
          sc.u64(BigInt(campaignId)), sc.u32(stageIndex), sc.addr(campaign.config.beneficiary),
        ]);
        if (typeof waiver !== "bigint") throw new Error("Testnet waiver is still syncing.");
      }
      receipt = { campaignId, stageIndex, amountStroops: payload.amountStroops, action: "release",
        kycMode: payload.kycMode, transactionHash: status.hash, transactionLink: txLink(status.hash) };
    } else if (data.action === "claim_fee") {
      const stageIndex = Number(payload.stageIndex);
      if (!campaign.feeClaims || campaign.feeClaims[stageIndex] == null) throw new Error("Fee claim transaction is still syncing.");
      receipt = { campaignId, stageIndex, amountStroops: payload.amountStroops, creator: campaign.config.creator, action: "claim_fee",
        transactionHash: status.hash, transactionLink: txLink(status.hash) };
    } else if (data.action === "refund") {
      const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaignId)), sc.addr(wallet.address)]);
      if (!record(contribution) || contribution.refunded !== true) throw new Error("Refund transaction is still syncing.");
      receipt = { campaignId, amountStroops: payload.amountStroops, action: "refund", transactionHash: status.hash, transactionLink: txLink(status.hash) };
    } else throw new Error("This transaction is not a Cause v2 operation.");
    await updateOperation(wallet.ownerId, wallet.address, contractId, stored, "confirmed", receipt);
    // A gift or refund changes the landing's figures; reconciled late, it still updates them now.
    if (receipt.action === "donate" || receipt.action === "refund") refreshLandingStatsAfter();
    return { ok: true as const, routeId, receipt, hash: status.hash, link: txLink(status.hash) };
  } catch (error) { return fail(error, undefined, sent); }
}

export async function causeV2ReadPendingOperation(routeIdValue: unknown, actionValue: unknown) {
  try {
    if (typeof actionValue !== "string" || !["donate", "submit_proof", "rate", "release", "claim_fee", "refund"].includes(actionValue))
      throw new Error("Invalid Cause v2 operation.");
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { contractId, campaign } = await readCauseV2Campaign(route.deployment, route.id);
    const { data, error } = await createSupabaseAdmin().from(OP_TABLE).select("campaign_id,action,status,transaction_hash")
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
      .eq("campaign_id", campaign.id).eq("action", actionValue).in("status", ["submitting", "pending"])
      .order("created_at", { ascending: false }).limit(1);
    if (error || !Array.isArray(data)) throw new Error("Pending cause transaction status is unavailable.");
    const operation = data[0] as Record<string, unknown> | undefined;
    if (!operation) return { ok: true as const, pending: null };
    if (operation.campaign_id !== campaign.id || operation.action !== actionValue
      || !["submitting", "pending"].includes(String(operation.status))
      || typeof operation.transaction_hash !== "string" || !/^[a-f0-9]{64}$/.test(operation.transaction_hash))
      throw new Error("The pending cause transaction is invalid.");
    return { ok: true as const, pending: { action: actionValue, status: operation.status,
      transactionHash: operation.transaction_hash, link: txLink(operation.transaction_hash) } };
  } catch (error) { return fail(error); }
}

/*
 * Cause v2 organizer settings. The contract already exposes set_paused,
 * set_unlisted and end; these actions put them behind the same
 * Prepare -> Confirm -> Reconcile path Cause v1 uses, so an interrupted
 * response is always recoverable from the saved transaction hash.
 */

/** Build the contract arguments for one checked setting. Money never flows through these calls. */
function causeV2ManageArgs(campaignId: string, checked: { value: boolean | null }) {
  return checked.value === null ? [sc.u64(BigInt(campaignId))]
    : [sc.u64(BigInt(campaignId)), sc.bool(checked.value)];
}

async function pendingCauseV2ManageRow(wallet: { ownerId: string; address: string }, contractId: string,
  campaignId: string, action: CauseV2ManageMethod) {
  const { data, error } = await createSupabaseAdmin().from(OP_TABLE).select("campaign_id,action,status,transaction_hash")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("campaign_id", campaignId).eq("action", action).in("status", ["submitting", "pending"])
    .order("created_at", { ascending: false }).limit(1);
  if (error || !Array.isArray(data)) throw new Error("Pending cause setting status is unavailable.");
  const operation = data[0] as Record<string, unknown> | undefined;
  if (!operation) return null;
  if (operation.campaign_id !== campaignId || operation.action !== action
    || !["submitting", "pending"].includes(String(operation.status))
    || typeof operation.transaction_hash !== "string" || !TX_HASH.test(operation.transaction_hash))
    throw new Error("The pending cause setting is invalid.");
  return { action, status: String(operation.status), transactionHash: operation.transaction_hash };
}

/** Any settings transaction this organizer left in flight, so the screen can block a second submission. */
export async function causeV2PendingManageAction(routeIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const route = routeCause(routeIdValue);
    const { contractId, campaign } = await readCauseV2Campaign(route.deployment, route.id);
    if (campaign.config.creator !== wallet.address) throw new Error("This account cannot manage this cause.");
    for (const action of CAUSE_V2_MANAGE_METHODS) {
      const pending = await pendingCauseV2ManageRow(wallet, contractId, campaign.id, action);
      if (pending) return { ok: true as const, pending, link: txLink(pending.transactionHash) };
    }
    return { ok: true as const, pending: null };
  } catch (error) { return fail(error); }
}

export async function causeV2PrepareManageAction(routeIdValue: unknown, actionValue: unknown, value: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const action = parseCauseV2ManageAction(actionValue);
    const operation = CAUSE_V2_MANAGE_OPERATION[action];
    const route = routeCause(routeIdValue);
    const { contractId, campaign } = await readCauseV2Campaign(route.deployment, route.id);
    const checked = checkCauseV2ManageAction(campaign, wallet.address, action, value);
    if (await pendingCauseV2ManageRow(wallet, contractId, campaign.id, operation.action))
      throw new Error("A cause setting is still being confirmed. Check its transaction before changing settings again.");
    const prepared = await prepareContractCallAs(wallet.address, contractId, operation.method,
      causeV2ManageArgs(campaign.id, checked));
    const intent = await createConfirmationIntent({ action: operation.intent,
      payload: { kind: "cause_v2_manage", contractId, campaignId: campaign.id, creator: wallet.address,
        action, value: checked.value, before: checked.before, snapshot: causeV2ManageSnapshot(campaign) },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id,
      feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) { return fail(error, "manage.prepare"); }
}

export async function causeV2ConfirmManageAction(intentId: string, actionValue: unknown) {
  try {
    const action = parseCauseV2ManageAction(actionValue);
    const operation = CAUSE_V2_MANAGE_OPERATION[action];
    const intent = await consumeConfirmationIntent(intentId, operation.intent);
    const signer = await getAuthenticatedSigner(intent.ownerId);
    const p = record(intent.payload) ? intent.payload : null;
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (signer.demo || signer.publicKey !== intent.walletAddress || p?.kind !== "cause_v2_manage"
      || p.action !== action || !deployment || p.creator !== signer.publicKey
      || typeof p.campaignId !== "string") throw new Error("The saved setting could not be verified.");
    const { contractId, campaign } = await readCauseV2Campaign(deployment, p.campaignId);
    if (canonicalJson(causeV2ManageSnapshot(campaign)) !== canonicalJson(p.snapshot))
      throw new Error("Cause details changed. Refresh and review the setting again.");
    const checked = checkCauseV2ManageAction(campaign, signer.publicKey, action, p.value);
    if (checked.before !== p.before) throw new Error("This cause setting changed. Refresh and try again.");
    const expected = { source: signer.publicKey, contractId, method: operation.method,
      args: causeV2ManageArgs(campaign.id, checked), feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr, expected);
    await saveOperation({ ownerId: intent.ownerId, walletAddress: signer.publicKey, contractId, campaignId: campaign.id,
      action: operation.action, transactionHash: hash, transactionXdr: intent.transactionXdr,
      feeStroops: intent.feeStroops, payload: p });
    const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, expected);
    if (!result.ok) {
      await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, result.pending ? "pending" : "failed");
      if (!result.pending) noteActionFailure("manage.confirm", result.error);
      return { ok: false as const, pending: result.pending, hash, link: txLink(hash), error: peopleFailure(result.error).error };
    }
    const after = await readCauseV2Campaign(deployment, campaign.id);
    if (!causeV2ManageApplied(after.campaign, action, checked.value))
      throw new Error("Cause setting confirmed; ledger state is still syncing.");
    const receipt = { campaignId: campaign.id, action: operation.action, value: checked.value,
      transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await updateOperation(intent.ownerId, signer.publicKey, contractId, hash, "confirmed", receipt);
    // Pausing, unlisting or ending a cause changes which causes (and organizers) the landing counts.
    refreshLandingStatsAfter();
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error, "manage.confirm"); }
}

/** Reconcile a settings transaction whose response never arrived. Never resubmits. */
export async function causeV2CheckManageAction(transactionHashValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof transactionHashValue !== "string" || !TX_HASH.test(transactionHashValue))
      throw new Error("Invalid cause transaction hash.");
    const { data, error } = await createSupabaseAdmin().from(OP_TABLE)
      .select("contract_id,campaign_id,action,status,transaction_hash,transaction_xdr,payload,receipt")
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).in("contract_id", operationContractIds())
      .eq("transaction_hash", transactionHashValue).maybeSingle();
    if (error || !record(data)) throw new Error("Cause transaction could not be found for this account.");
    // [C1] The row's own contract, never "current".
    const deployment = causeV2DeploymentByContract(data.contract_id);
    const contractId = await verifiedCauseDeployment(deployment);
    const routeId = `${deployment!.key}-${String(data.campaign_id)}`;
    const stored = String(data.transaction_hash);
    if (!CAUSE_V2_MANAGE_METHODS.some(action => action === data.action))
      throw new Error("This transaction is not a cause setting.");
    if (data.status === "confirmed") return { ok: true as const, routeId, receipt: data.receipt, hash: stored, link: txLink(stored) };
    if (data.status === "failed") return { ok: false as const, failed: true as const, hash: stored,
      error: "The cause setting transaction failed. Refresh settings before retrying." };
    const status = await submittedTransactionStatus(stored, preparedMaxTime(String(data.transaction_xdr)));
    if (!status.ok) {
      await updateOperation(wallet.ownerId, wallet.address, contractId, stored, status.pending ? "pending" : "failed");
      if (status.pending) return { ok: false as const, pending: true as const, hash: stored, link: txLink(stored),
        error: "Cause setting is still being confirmed. Do not submit it again." };
      return { ok: false as const, failed: true as const, error: peopleFailure(status.error).error, hash: stored };
    }
    const payload = record(data.payload) ? data.payload : {};
    const { campaign } = await readCauseV2Campaign(deployment, String(data.campaign_id));
    if (!causeV2ManageApplied(campaign, parseCauseV2ManageAction(payload.action), payload.value ?? null))
      throw new Error("Cause setting transaction is still syncing.");
    const receipt = { campaignId: String(data.campaign_id), action: String(data.action), value: payload.value ?? null,
      transactionHash: status.hash, transactionLink: txLink(status.hash) };
    await updateOperation(wallet.ownerId, wallet.address, contractId, stored, "confirmed", receipt);
    refreshLandingStatsAfter();
    return { ok: true as const, routeId, receipt, hash: status.hash, link: txLink(status.hash) };
  } catch (error) { return fail(error); }
}

/*
 * Donate · Amount → Review → Success (v4.2 routes under /donate/v2-<id>). Leaving Review for Amount, or opening
 * Amount again, retires the unused review so it can never be confirmed later. Money never moves here.
 */
export async function causeV2CancelDonation(intentId: unknown) {
  try {
    const { cancelConfirmationIntent } = await import("@/lib/server/confirmationIntent");
    return { ok: await cancelConfirmationIntent(intentId, "cause_v2_donate") };
  }
  catch { return { ok: false as const }; }
}
