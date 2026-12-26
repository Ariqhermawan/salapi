"use server";

import { createHash } from "node:crypto";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { causeRaisedUnits } from "@/lib/cause-deployment";
import { causeV1Struct, parseCauseV1Campaign } from "@/lib/cause-campaign-v1";
import { parseCauseV2Campaign, parseCauseV2OwnedCampaignPage } from "@/lib/cause-campaign-v2";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { marketUsdToStroops } from "@/lib/money";
import { causeV1DonationSplit } from "@/lib/cause-v1-money";
import { failureSentence, peopleFailure } from "@/lib/spend-check";
import { USERNAME_PATTERN } from "@/lib/username-onboarding";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { getConfirmationWallet, consumeConfirmationIntent, createConfirmationIntent, cancelConfirmationIntent } from "@/lib/server/confirmationIntent";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import { causeCampaignV1Id, causeCampaignV2Id, CONTRACTS, readContract, readTransactionForReceipt, sc, prepareContractCallAs,
  preparedContractCallHashAs, prepareContractCallsAs, preparedContractCallsHashAs, submitPreparedContractCallAs,
  submitPreparedContractCallsAs, submittedTransactionStatus, txLink } from "@/lib/server/stellar";
import { markCauseV1Failed, markCauseV1Published, markCauseV1Submitted, readCauseV1PublishDraft,
  readEarlierCauseDraft, readLatestOwnedCauseV1Draft, readOwnedCauseV1Draft, readSubmittedCauseV1Draft, saveCauseV1Draft,
  savePreparedCauseV1Metadata, createCauseV1UploadTickets, finalizeCauseV1Media, uploadCauseV1PartnerLogo,
  publishCauseV1BeneficiaryProofs, readOwnedPublishedCauseV1Metadata,
  saveEditedPublishedCauseV1Metadata, createCauseV1CoverEditTicket,
  finalizeCauseV1CoverEdit, discardCauseV1CoverEditAsset, copyCauseV2DraftToDeployment,
  findOwnedCauseV2DraftContract } from "@/lib/server/causeV1Drafts";
import { readCauseV1Operation, readPendingCauseV1Donation, readPendingCauseV1Operation,
  saveCauseV1Operation, setCauseV1OperationStatus } from "@/lib/server/causeV1Operations";
import { publicCauseV1PublishedDetail } from "@/lib/server/causeCampaignV1";
import { causeDeployment, causeDeploymentByContract, causeDeploymentRole, causeV2DeploymentByContract, currentCauseDeployment,
  type CauseDeployment } from "@/lib/server/causeDeployments";
import { LAUNCH_FAILED, LAUNCH_PENDING } from "@/lib/server/causeV5Launch";
import { ARCHIVED_CREATE, USDC_CREATE_CLOSED, usdcGoalMatches, usdcLaunchSummary, usdcPayoutNote, usdcStageUnits } from "@/lib/server/causeUsdcLaunch";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { refuseLaunchWithoutKyc } from "@/lib/server/causeKyc";

const MAX_DONATION_STROOPS = 9_223_372_036_854_775_807n;
const APP_ORIGIN = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app");

type CauseV1DonationPreview = {
  ok: true; intentId: string; campaignId: string; title: string; amountUsd: string; quoteUsdPerXlm: number;
  amountStroops: string; netStroops: string; vaultFeeStroops: string; salapiFeeStroops: string;
  organizerFeeStroops: string; feeStroops: string; expiresAt: string;
} | { ok: false; error: string };
type CauseV1DonationResult = {
  ok: true; campaignId: string; title: string; action: "donate"; amountUsd: string; quoteUsdPerXlm: number;
  grossStroops: string; vaultFeeStroops: string; salapiFeeStroops: string; organizerFeeStroops: string;
  netStroops: string; transactionHash: string; transactionLink: string; hash: string; link: string;
} | { ok: false; error: string; pending?: true; hash?: string; link?: string };

/** The answer a screen shows, never network or chain text (lib/spend-check.ts). "Nothing was sent" only while preparing: any other
 *  action may have sent something. */
function fail(error: unknown, preparing = false) {
  return peopleFailure(error instanceof Error ? error.message : "Cause could not be saved.", preparing);
}

function amountUsd(cents: number) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

function amountStroops(cents: number, usdPerXlm: number) {
  const value = marketUsdToStroops(amountUsd(cents), usdPerXlm);
  if (value === null || value <= 0n || value > MAX_DONATION_STROOPS) throw new Error("The USD goal is outside the supported Testnet range.");
  return value;
}

function summaryText(story: string) {
  let value = Buffer.from(story, "utf8").subarray(0, 280).toString("utf8").replace(/\uFFFD+$/g, "").trim();
  if (Buffer.byteLength(value, "utf8") < 40) value = story;
  if (Buffer.byteLength(value, "utf8") > 280) throw new Error("The cause story cannot be shortened safely for the on-chain summary.");
  return value;
}

function unixSeconds(iso: string, label: string) {
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) throw new Error(`Choose a valid ${label}.`);
  return BigInt(Math.floor(value / 1000));
}

function siteUrl(path: string) {
  return new URL(path, `${APP_ORIGIN.origin}/`).href;
}

/**
 * What a launch is checked against: Cause v1, or a pinned Cause v2-WASM deployment (v2 XLM, v3 USDC). Its contract,
 * metadata namespace, token and asset all come from the registry, never from the client.
 */
type PublishTarget = { version: 1 | 2; contractId: string | null; namespace: CauseDeployment["apiNamespace"];
  tokenSac: string; asset: CauseDeployment["asset"] };

function causeV1Target(): PublishTarget {
  return { version: 1, contractId: causeCampaignV1Id(), namespace: "cause-campaign-v1", tokenSac: CONTRACTS.tokenXlmSac, asset: "XLM" };
}

function deploymentTarget(deployment: CauseDeployment): PublishTarget {
  return { version: 2, contractId: deployment.contractId, namespace: deployment.apiNamespace, tokenSac: deployment.tokenSac,
    asset: deployment.asset };
}

function checkedPayload(value: unknown, walletAddress: string, contractId: string, draft: {
  draftId: string; creatorWallet: string; metadataJson: string | null; metadataHash: string | null;
  beneficiaryWallet: string | null;
  proofs: Array<{ url: string; mimeType: string; sizeBytes: number; sha256: string }>;
}, target: PublishTarget = causeV1Target()) {
  const version = target.version;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The saved cause launch is invalid.");
  const p = value as Record<string, unknown>;
  const str = (key: string, max = 512) => {
    const field = p[key];
    if (typeof field !== "string" || !field || field.length > max) throw new Error("The saved cause launch is invalid.");
    return field;
  };
  const expectedContractId = target.contractId;
  if (p.kind !== `cause_v${version}_create` || str("draftId") !== draft.draftId || str("creator") !== walletAddress
    || draft.creatorWallet !== walletAddress || str("contractId") !== contractId || contractId !== expectedContractId
    || !draft.metadataJson || !draft.metadataHash || str("metadataHash", 64) !== draft.metadataHash
    || createHash("sha256").update(draft.metadataJson).digest("hex") !== draft.metadataHash)
    throw new Error("Cause launch details changed. Review the launch again.");
  const metadataUri = str("metadataUri");
  if (metadataUri !== siteUrl(`/api/public/${target.namespace}/metadata/${draft.draftId}`))
    throw new Error("The cause metadata URL changed. Review the launch again.");
  const title = str("title", 90), category = str("category", 40), summary = str("summary", 280);
  const token = str("token", 56), beneficiary = str("beneficiary", 56);
  if (!StrKey.isValidEd25519PublicKey(walletAddress) || beneficiary !== walletAddress
    || Buffer.byteLength(title, "utf8") < 3 || Buffer.byteLength(title, "utf8") > 90
    || Buffer.byteLength(category, "utf8") < 1 || Buffer.byteLength(category, "utf8") > 40
    || Buffer.byteLength(summary, "utf8") < 40 || Buffer.byteLength(summary, "utf8") > 280
    || token !== target.tokenSac || draft.beneficiaryWallet !== beneficiary
    // A USDC launch says so; an XLM launch (every launch before USDC) carries no asset. A mismatch is never converted.
    || (target.asset === "USDC" ? p.asset !== "USDC" : p.asset !== undefined)
    || p.photoCount !== 3 && p.photoCount !== 4 && p.photoCount !== 5 && p.photoCount !== 6 && p.photoCount !== 7
    || !Number.isInteger(p.organizerFeeBps) || Number(p.organizerFeeBps) < 0 || Number(p.organizerFeeBps) > 500 || Number(p.organizerFeeBps) % 50 !== 0
    || typeof p.recurring !== "boolean" || typeof p.fundingDeadline !== "string" || !/^[1-9]\d{0,19}$/.test(p.fundingDeadline)
    || !/^[a-f0-9]{64}$/.test(draft.metadataHash)) throw new Error("The saved cause launch is invalid.");
  const terms = p.terms;
  if (!Array.isArray(terms) || terms.length < 1 || terms.length > 6
    || p.recurring && terms.length < 2 || !p.recurring && terms.length !== 1)
    throw new Error("The saved cause payout stages are invalid.");
  const parsedTerms = terms.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("The saved cause payout stages are invalid.");
    const term = item as Record<string, unknown>;
    if (typeof term.title !== "string" || term.title.length < 2 || Buffer.byteLength(term.title, "utf8") > 40
      || typeof term.amountStroops !== "string" || !/^[1-9]\d{0,18}$/.test(term.amountStroops)
      || BigInt(term.amountStroops) > MAX_DONATION_STROOPS || typeof term.dueDate !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(term.dueDate))
      throw new Error("The saved cause payout stages are invalid.");
    return { title: term.title, amount: BigInt(term.amountStroops), dueDate: BigInt(term.dueDate) };
  });
  if (!p.recurring && parsedTerms[0].dueDate !== 0n) throw new Error("The one-time payout terms changed.");
  const metadata = JSON.parse(draft.metadataJson) as Record<string, unknown>;
  const metaBeneficiary = metadata.beneficiary as Record<string, unknown> | undefined;
  const metaGoal = metadata.goal as Record<string, unknown> | undefined;
  const metaTerms = metadata.stages;
  const proofManifest = metadata.beneficiaryProofs;
  const totalGoal = parsedTerms.reduce((sum, term) => sum + term.amount, 0n).toString();
  // USDC: the published goal is `{ asset: "USDC", units, usdCents }` with units = cents × 100,000 exactly, and each stage
  // names `amountUnits`. XLM keeps `netStroops` (with its quote) and `amountStroops`, exactly as before.
  const usdcGoal = target.asset === "USDC";
  const stageAmountKey = usdcGoal ? "amountUnits" : "amountStroops";
  const goalMatches = usdcGoal ? usdcGoalMatches(metaGoal, totalGoal) : metaGoal?.netStroops === totalGoal;
  if (metadata.version !== 1 || metadata.draftId !== draft.draftId || metadata.title !== title
    || metadata.category !== category || metadata.summary !== summary || metadata.metadataUri !== metadataUri
    || metaBeneficiary?.wallet !== beneficiary || metadata.organizerFeeBps !== p.organizerFeeBps
    || metadata.fundingDeadline !== p.fundingDeadline || metadata.recurring !== p.recurring
    || !goalMatches || p.goalStroops !== totalGoal
    || !Array.isArray(proofManifest) || proofManifest.length !== draft.proofs.length
    || proofManifest.some((item, index) => !item || typeof item !== "object"
      || (item as Record<string, unknown>).url !== draft.proofs[index].url
      || (item as Record<string, unknown>).mimeType !== draft.proofs[index].mimeType
      || (item as Record<string, unknown>).sizeBytes !== draft.proofs[index].sizeBytes
      || (item as Record<string, unknown>).sha256 !== draft.proofs[index].sha256)
    || !Array.isArray(metaTerms) || metaTerms.length !== parsedTerms.length
    || metaTerms.some((item, index) => !item || typeof item !== "object"
      || (item as Record<string, unknown>).title !== parsedTerms[index].title
      || (item as Record<string, unknown>)[stageAmountKey] !== parsedTerms[index].amount.toString()
      || (item as Record<string, unknown>).dueDate !== parsedTerms[index].dueDate.toString()))
    throw new Error("The saved cause metadata changed. Review the launch again.");
  const config = causeV1Struct({ creator: sc.addr(walletAddress), beneficiary: sc.addr(beneficiary), token: sc.addr(token),
    organizer_fee_bps: sc.u32(Number(p.organizerFeeBps)), funding_deadline: sc.u64(BigInt(p.fundingDeadline)),
    recurring: sc.bool(p.recurring) });
  const stageTerms = xdr.ScVal.scvVec(parsedTerms.map(term => causeV1Struct({ amount: sc.i128(term.amount),
    due_date: sc.u64(term.dueDate), title: sc.str(term.title) })));
  const args = [config, sc.str(title), sc.str(category), sc.str(summary), sc.str(metadataUri),
    sc.bytes(Buffer.from(draft.metadataHash, "hex")), sc.u32(Number(p.photoCount)), stageTerms];
  return { args, title, beneficiary, terms: parsedTerms, metadataUri, metadataHash: draft.metadataHash };
}

/** A Create page opened before this account's new causes moved to Cause v5: its draft goes on once the page is loaded again. */
const CREATE_MOVED = "Creating a cause has been updated. Reload this page to go on. What you saved is still here.";

/**
 * DESIGN §1.3: a new draft write names the contract it is for, and only the deployment this account creates on is
 * accepted (Cause v2 while the USDC rollout is off). Any other contract, pinned or not (the USDC one, Cause v1, an
 * unknown id), gets the same refusal as an unconfigured deployment, before anything is read or written.
 */
function draftWriteRefused(ownerId: unknown, contractIdValue: unknown) {
  try {
    const current = currentCauseDeployment(typeof ownerId === "string" ? ownerId : null);
    if (contractIdValue !== undefined && contractIdValue === current.contractId) return null;
    return fail(new Error(current.key === "v5" && causeV2DeploymentByContract(contractIdValue) ? CREATE_MOVED : "Cause deployment is not configured."));
  } catch (error) { return fail(error); }
}

export async function causeV1SaveDraft(ownerId: unknown, draftId: unknown, form: unknown, contractIdValue?: unknown) {
  return draftWriteRefused(ownerId, contractIdValue) ?? saveCauseV1Draft(ownerId, draftId, form, contractIdValue);
}

export async function causeV1Session() {
  try {
    if (APP_ORIGIN.protocol !== "https:" || APP_ORIGIN.username || APP_ORIGIN.password || APP_ORIGIN.search || APP_ORIGIN.hash)
      throw new Error("A secure Salapi address is required to publish a cause.");
    const wallet = await getConfirmationWallet("Sign in to start a cause.");
    const registered = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet.address)]).catch(() => null);
    const username = typeof registered === "string" && USERNAME_PATTERN.test(registered) ? registered : null;
    return { ok: true as const, ownerId: wallet.ownerId, walletAddress: wallet.address, username };
  } catch (error) { return fail(error); }
}

export async function causeV1ReadDraft(ownerId: unknown, draftId: unknown, contractIdValue?: unknown) {
  return readOwnedCauseV1Draft(ownerId, draftId, contractIdValue);
}

export async function causeV1ReadLatestDraft(ownerId: unknown, contractIdValue?: unknown) {
  return readLatestOwnedCauseV1Draft(ownerId, contractIdValue);
}

export async function causeV1CreateUploadTickets(ownerId: unknown, draftId: unknown,
  publicFiles: unknown, proofFiles: unknown, publicAcknowledged: unknown, contractIdValue?: unknown) {
  return draftWriteRefused(ownerId, contractIdValue)
    ?? createCauseV1UploadTickets(ownerId, draftId, publicFiles, proofFiles, publicAcknowledged, contractIdValue);
}

export async function causeV1FinalizeMedia(ownerId: unknown, draftId: unknown, coverIndex: unknown, contractIdValue?: unknown) {
  return finalizeCauseV1Media(ownerId, draftId, coverIndex, contractIdValue);
}

/**
 * [C1] DESIGN §1.2: the rollout phase decides where new causes are created. A Cause v2-WASM launch goes ahead only on the
 * deployment this account creates on right now (`currentCauseDeployment(ownerId)`), checked at prepare and again at
 * confirm. So a Cause v2 launch reviewed before the switch is refused once this account creates in USDC, and a USDC
 * launch from an old draft or tab is refused once the account is out of preview, or after a rollback. The deployment
 * itself always comes from the draft or the review, never from "current"; current is only compared. While the rollout
 * is off this is Cause v2 for everyone, so nothing changes there.
 */
function refuseCreateElsewhere(deployment: CauseDeployment, ownerId: string) {
  // In `default` with no USDC deployment this throws "Causes are temporarily unavailable." (no XLM fallback).
  const current = currentCauseDeployment(ownerId);
  if (current.contractId === deployment.contractId && causeDeploymentRole(deployment, ownerId) === "current") return;
  if (current.key === "v5") throw new Error(CREATE_MOVED);
  throw new Error(deployment.asset === "XLM" ? ARCHIVED_CREATE : USDC_CREATE_CLOSED);
}

export async function causeV1PreparePublish(ownerId: unknown, draftId: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof ownerId !== "string" || ownerId !== wallet.ownerId) throw new Error("Your account changed. Refresh and try again.");
    const contractId = contractIdValue === undefined ? causeCampaignV1Id() : contractIdValue;
    // Cause v1, or the pinned Cause v2-WASM deployment (v2 XLM, v3 USDC) the draft names; anything else is refused.
    const deployment = contractId === causeCampaignV1Id() ? null : causeV2DeploymentByContract(contractId);
    const version = deployment ? 2 : contractId === causeCampaignV1Id() ? 1 : 0;
    if (version === 0 || typeof contractId !== "string") throw new Error("Cause deployment is not configured.");
    if (deployment) refuseCreateElsewhere(deployment, wallet.ownerId);
    if (deployment) await refuseLaunchWithoutKyc(wallet);
    const target = deployment ? deploymentTarget(deployment) : causeV1Target();
    const usdc = target.asset === "USDC";
    const draft = await readCauseV1PublishDraft(wallet.ownerId, draftId, contractId);
    if (!draft.ok) throw new Error(draft.error);
    if (draft.contractId !== contractId || draft.creatorWallet !== wallet.address) throw new Error("This wallet cannot publish the saved cause draft.");
    // A USDC goal is exact USD, so no market quote is read for it (DESIGN §1.4); XLM goals keep the forced fresh quote.
    const [onChainVersion, token, nowValue, quote] = await Promise.all([
      readContract(draft.contractId, "version"), readContract(draft.contractId, "token"),
      readContract(draft.contractId, "clock"), usdc ? Promise.resolve(null) : getMarketPrices({ forceRefresh: true }),
    ]);
    // version() is the deployment's own (3 on K14's split-claims contract, route prefix v4), not its ABI family.
    if (onChainVersion !== (deployment ? deployment.version : 1) || token !== target.tokenSac || typeof nowValue !== "bigint" || nowValue <= 0n)
      throw new Error("Cause deployment is unavailable. No transaction was prepared.");
    if (!usdc && quote?.status !== "fresh") throw new Error("A current XLM/USD quote is unavailable. Try again before launch.");
    const usdPerXlm = quote?.status === "fresh" ? quote.assets.xlm.prices.usd : 0;
    const fundingDeadline = unixSeconds(draft.formData.fundingDeadline, "funding end time");
    if (fundingDeadline < nowValue + 86_400n || fundingDeadline > nowValue + 365n * 86_400n)
      throw new Error("The funding end time must be 1–365 days from now. Choose a later date.");
    const payoutWallet = await readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(draft.formData.payout)]);
    if (payoutWallet !== wallet.address)
      throw new Error("The payout username must belong to your signed-in Salapi wallet.");
    const beneficiaryUsername = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(payoutWallet)]);
    if (beneficiaryUsername !== draft.formData.payout)
      throw new Error(`@${draft.formData.payout} could not be verified. Check the payout username.`);
    const recurring = draft.formData.recurring;
    const terms = draft.formData.stages.map(stage => {
      const dueDate = recurring ? unixSeconds(stage.dueAt, "stage payout date") : 0n;
      if (recurring && (dueDate < nowValue + 86_400n || dueDate > nowValue + 730n * 86_400n))
        throw new Error("Each payout stage must be due within 1–730 days. Update the stage date.");
      return { title: stage.title, amount: usdc ? usdcStageUnits(stage.amountCents, MAX_DONATION_STROOPS) : amountStroops(stage.amountCents, usdPerXlm), dueDate };
    });
    if (terms.reduce((sum, term) => sum + term.amount, 0n) > MAX_DONATION_STROOPS)
      throw new Error("The total payout goal exceeds the supported Testnet range.");
    const summary = summaryText(draft.formData.story);
    const metadataUri = siteUrl(`/api/public/${target.namespace}/metadata/${draft.draftId}`);
    const totalGoal = terms.reduce((sum, term) => sum + term.amount, 0n).toString();
    const metadata = {
      version: 1,
      draftId: draft.draftId,
      contractId: draft.contractId,
      metadataUri,
      title: draft.formData.title,
      category: draft.formData.category,
      summary,
      story: draft.formData.story,
      organizer: { wallet: draft.creatorWallet },
      beneficiary: { kind: draft.formData.beneficiaryKind, name: draft.formData.beneficiaryName,
        location: draft.formData.location, about: draft.formData.about, links: draft.formData.links,
        username: draft.formData.payout, wallet: payoutWallet },
      goal: usdc ? { asset: "USDC", units: totalGoal, usdCents: draft.formData.goalCents }
        : { usdCents: draft.formData.goalCents, netStroops: totalGoal, quoteUsdPerXlm: usdPerXlm, quoteAt: quote?.status === "fresh" ? quote.assets.xlm.updatedAt : 0 },
      fundingDeadline: fundingDeadline.toString(), organizerFeeBps: draft.formData.organizerFeeBps,
      recurring, stages: terms.map(term => usdc ? { title: term.title, amountUnits: term.amount.toString(), dueDate: term.dueDate.toString() }
        : { title: term.title, amountStroops: term.amount.toString(), dueDate: term.dueDate.toString() }),
      media: draft.media.map(item => ({ url: item.url, type: item.type, mimeType: item.mimeType,
        sizeBytes: item.sizeBytes, sha256: item.sha256, cover: item.cover === true,
        ...(item.width ? { width: item.width } : {}), ...(item.height ? { height: item.height } : {}) })),
      beneficiaryProofs: draft.proofs.map(item => ({ url: item.url, mimeType: item.mimeType,
        sizeBytes: item.sizeBytes, sha256: item.sha256 })),
      // K13: the organizer's budget, only when they set one (it adds up to the goal: parseDraftForm checked it).
      ...(draft.formData.budget.length ? { budget: draft.formData.budget } : {}),
      ...(draft.formData.partner ? { partner: draft.formData.partner } : {}),
      publicContentNotice: "Cause photos, beneficiary details, and beneficiary proof files are public.",
    };
    const metadataJson = JSON.stringify(metadata);
    const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
    const saved = await savePreparedCauseV1Metadata(wallet.ownerId, draft.draftId, payoutWallet, metadataJson, metadataHash, contractId);
    if (!saved.ok) throw new Error(saved.error);
    // `goalStroops` and `terms[].amountStroops` are the deployment's 7-decimal base units (USDC units when `asset` is USDC).
    const payload = { kind: `cause_v${version}_create`, draftId: draft.draftId, contractId: draft.contractId,
      creator: draft.creatorWallet, beneficiary: payoutWallet, token: target.tokenSac, ...(usdc ? { asset: "USDC" as const } : {}),
      title: draft.formData.title, category: draft.formData.category, summary, metadataUri, metadataHash,
      photoCount: draft.media.filter(item => item.type === "image").length,
      organizerFeeBps: draft.formData.organizerFeeBps, fundingDeadline: fundingDeadline.toString(), recurring,
      goalStroops: totalGoal,
      terms: terms.map(term => ({ title: term.title, amountStroops: term.amount.toString(), dueDate: term.dueDate.toString() })) };
    const checked = checkedPayload(payload, wallet.address, draft.contractId, { draftId: draft.draftId,
      creatorWallet: draft.creatorWallet, metadataJson, metadataHash, beneficiaryWallet: payoutWallet, proofs: draft.proofs }, target);
    const prepared = await prepareContractCallAs(wallet.address, draft.contractId, "create", checked.args);
    const intent = await createConfirmationIntent({ action: version === 2 ? "cause_v2_create" : "cause_v1_create", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    if (usdc) {
      // The screen words this in the reader's language from `launch`; the English line is kept for older screens.
      const launch = { asset: "USDC" as const, title: draft.formData.title, payout: draft.formData.payout,
        goalCents: draft.formData.goalCents, organizerFeeBps: draft.formData.organizerFeeBps, networkFeeStroops: intent.feeStroops,
        payoutNote: await usdcPayoutNote(payoutWallet) };
      return { ok: true as const, intentId: intent.id, draftId: draft.draftId, launch,
        summary: usdcLaunchSummary({ title: draft.formData.title, payout: draft.formData.payout, goalCents: draft.formData.goalCents,
          organizerFeeBps: draft.formData.organizerFeeBps }),
        feeStroops: intent.feeStroops, expiresAt: intent.expiresAt, metadataHash };
    }
    return { ok: true as const, intentId: intent.id, draftId: draft.draftId,
      summary: `Launch “${draft.formData.title}” for @${draft.formData.payout}. Goal: $${amountUsd(draft.formData.goalCents)} net to the cause (${payload.goalStroops} XLM stroops). Organizer fee: ${draft.formData.organizerFeeBps / 100}%. XLM/USD quote: $${usdPerXlm.toFixed(4)}. Network fee: ${intent.feeStroops} stroops.`,
      feeStroops: intent.feeStroops, expiresAt: intent.expiresAt, metadataHash };
  } catch (error) { return fail(error, true); }
}

/** The cause is on Stellar: publish its files and its page. Anything that does not work out here is an answer, never a
 *  throw, so both callers keep the launch "still being checked": nothing invites a second launch of a live cause. */
async function completePublishedCause(ownerId: string, contractId: string, draft: {
  draftId: string; creatorWallet: string; metadataHash: string; beneficiaryWallet: string | null;
}, campaignId: string, transactionHash: string) {
  // The deployment the launch was submitted on (Cause v1, or a pinned Cause v2-WASM one), never "current".
  const deployment = contractId === causeCampaignV1Id() ? null : causeV2DeploymentByContract(contractId);
  let campaign: CauseV1Campaign | ReturnType<typeof parseCauseV2Campaign>;
  try {
    const raw = await readContract(contractId, "campaign", [sc.u64(BigInt(campaignId))]);
    campaign = deployment ? parseCauseV2Campaign(raw) : parseCauseV1Campaign(raw);
  } catch { return { ok: false as const, error: LAUNCH_PENDING }; }
  const metadataRoute = deployment ? deployment.apiNamespace : "cause-campaign-v1";
  const metadataUri = siteUrl(`/api/public/${metadataRoute}/metadata/${draft.draftId}`);
  if (campaign.id !== campaignId || campaign.config.creator !== draft.creatorWallet
    || campaign.config.beneficiary !== draft.beneficiaryWallet || campaign.metadataUri !== metadataUri
    || campaign.metadataHash !== draft.metadataHash)
    return { ok: false as const, error: "Cause was submitted, but its public chain record did not match the saved review." };
  const proofs = await publishCauseV1BeneficiaryProofs(ownerId, draft.draftId, draft.metadataHash, transactionHash, campaignId, contractId);
  if (!proofs.ok) return proofs;
  return markCauseV1Published(ownerId, draft.draftId, draft.metadataHash, transactionHash, campaignId, contractId);
}

function causeSnapshot(campaign: CauseV1Campaign) {
  return { id: campaign.id, title: campaign.title, metadataHash: campaign.metadataHash, state: campaign.state,
    creator: campaign.config.creator, beneficiary: campaign.config.beneficiary, token: campaign.config.token,
    organizerFeeBps: campaign.config.organizerFeeBps, fundingDeadline: campaign.config.fundingDeadline,
    recurring: campaign.config.recurring, total: campaign.total, netTotal: campaign.netTotal,
    donorCount: campaign.donorCount, goal: campaign.goal, escrow: campaign.escrow,
    currentStage: campaign.currentStage, paused: campaign.paused, unlisted: campaign.unlisted,
    stages: campaign.stages.map(stage => ({ amount: stage.amount, dueDate: stage.dueDate, title: stage.title,
      funded: stage.funded, grossFunded: stage.grossFunded, vaultFee: stage.vaultFee, salapiFee: stage.salapiFee,
      organizerFee: stage.organizerFee, proofHash: stage.proofHash, proofUri: stage.proofUri,
      reviewDeadline: stage.reviewDeadline, ratingsCount: stage.ratingsCount, ratingsSum: stage.ratingsSum,
      approved: stage.approved, released: stage.released })) };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

async function causeV1RatingEligibility(contractId: string, campaignId: string, walletAddress: string) {
  const [rawCampaign, contribution] = await Promise.all([
    readContract(contractId, "campaign", [sc.u64(BigInt(campaignId))]),
    readContract(contractId, "contribution", [sc.u64(BigInt(campaignId)), sc.addr(walletAddress)]),
  ]);
  const campaign = parseCauseV1Campaign(rawCampaign);
  if (campaign.id !== campaignId || campaign.state !== "InReview" || campaign.currentStage >= campaign.stages.length)
    throw new Error("This payout is not open for donor ratings.");
  if (!contribution || typeof contribution !== "object" || Array.isArray(contribution))
    throw new Error("This wallet has no eligible contribution to this payout.");
  const donated = contribution as Record<string, unknown>;
  if (donated.refunded !== false || !Array.isArray(donated.stages)
    || donated.stages.length !== campaign.stages.length || !donated.stages.every(value => typeof value === "bigint"))
    throw new Error("This wallet's cause contribution could not be verified.");
  const amount = donated.stages[campaign.currentStage] as bigint;
  if (amount <= 0n) throw new Error("Only donors to this payout stage can rate its proof.");
  const existing = await readContract(contractId, "rating", [
    sc.u64(BigInt(campaign.id)), sc.u32(campaign.currentStage), sc.addr(walletAddress),
  ]);
  if (existing !== null) throw new Error("This wallet has already rated the current payout.");
  return { campaign, stage: campaign.currentStage };
}

function causeV1RatingArgs(campaignId: string, walletAddress: string, stars: number) {
  // Soroban encodes Option::None as an empty ScVal vector.
  return [sc.u64(BigInt(campaignId)), sc.addr(walletAddress), sc.u32(stars), xdr.ScVal.scvVec([])];
}

/** What a launch confirm or reconcile answers: launched (with its `routeId` for a Cause v2-WASM cause), still pending
 *  on its saved hash, or refused / failed (nothing to follow). */
type PublishResult =
  | { ok: true; campaignId: string; routeId?: string; hash: string; link: string; draftId: string; pending?: undefined }
  | { ok: false; pending: true; hash: string; link: string; error: string }
  | { ok: false; pending?: undefined; error: string; hash?: string; link?: string };

export async function causeV1ConfirmPublish(intentId: string, contractIdValue?: unknown): Promise<PublishResult> {
  const contractId = contractIdValue === undefined ? causeCampaignV1Id() : contractIdValue;
  // A Cause v2-WASM launch is confirmed on the contract its own review names [C1] (causeV2ConfirmPublish).
  if (contractId !== causeCampaignV1Id() && causeV2DeploymentByContract(contractId)) return causeV2ConfirmPublish(intentId);
  try {
    if (contractId !== causeCampaignV1Id() || typeof contractId !== "string") throw new Error("Cause deployment is not configured.");
    const intent = await consumeConfirmationIntent(intentId, "cause_v1_create");
    return await submitPublish(intent, contractId, causeV1Target());
  } catch (error) { return fail(error); }
}

/** Sign, save the hash, submit and complete one reviewed launch on `contractId` (the one its payload names). */
async function submitPublish(intent: Awaited<ReturnType<typeof consumeConfirmationIntent>>, contractId: string,
  target: PublishTarget): Promise<PublishResult> {
  const signer = await getAuthenticatedSigner(intent.ownerId);
  if (signer.demo || signer.publicKey !== intent.walletAddress) throw new Error("Your signed-in wallet changed. Review the cause launch again.");
  const p = intent.payload as Record<string, unknown>;
  const draft = await readCauseV1PublishDraft(intent.ownerId, p.draftId, contractId);
  if (!draft.ok) throw new Error(draft.error);
  const checked = checkedPayload(intent.payload, signer.publicKey, contractId, {
    draftId: draft.draftId, creatorWallet: draft.creatorWallet, metadataJson: draft.metadataJson,
    metadataHash: draft.metadataHash, beneficiaryWallet: draft.beneficiaryWallet, proofs: draft.proofs,
  }, target);
  const hashOnly = await preparedContractCallHashAs(signer.secret, intent.transactionXdr,
    { source: signer.publicKey, contractId, method: "create", args: checked.args, feeStroops: intent.feeStroops });
  const marked = await markCauseV1Submitted(intent.ownerId, draft.draftId, checked.metadataHash, hashOnly, contractId);
  if (!marked.ok) throw new Error(marked.error);
  const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, {
    source: signer.publicKey, contractId, method: "create", args: checked.args, feeStroops: intent.feeStroops,
  });
  if (!result.ok) {
    if (result.pending) return { ok: false as const, pending: true as const, hash: result.hash,
      link: txLink(result.hash), error: "Cause launch is still being confirmed. Do not submit it again." };
    await markCauseV1Failed(intent.ownerId, draft.draftId, result.hash ?? hashOnly, contractId);
    return { ...fail(new Error(result.error)), hash: result.hash, link: result.hash ? txLink(result.hash) : undefined };
  }
  const campaignId = String(result.value);
  const published = await completePublishedCause(intent.ownerId, contractId, {
    draftId: draft.draftId, creatorWallet: draft.creatorWallet, metadataHash: checked.metadataHash,
    beneficiaryWallet: draft.beneficiaryWallet,
  }, campaignId, result.hash);
  if (!published.ok) return { ok: false as const, pending: true as const, hash: result.hash,
    link: txLink(result.hash), error: published.error };
  // A new cause (and maybe a new organizer) on the landing's figures.
  refreshLandingStatsAfter();
  return { ok: true as const, campaignId, ...launchedRoute(contractId, campaignId), hash: result.hash, link: txLink(result.hash), draftId: draft.draftId };
}

/** `routeId` (`v2-5`, `v3-5`) of a Cause v2-WASM launch, so the screen opens the launched cause of that deployment. */
function launchedRoute(contractId: string, campaignId: string) {
  const deployment = contractId === causeCampaignV1Id() ? null : causeV2DeploymentByContract(contractId);
  return deployment ? { routeId: `${deployment.key}-${campaignId}` } : {};
}

export async function causeV1PrepareDonation(campaignIdValue: unknown, amountUsdValue: unknown): Promise<CauseV1DonationPreview> {
  void campaignIdValue;
  void amountUsdValue;
  return { ok: false as const, error: "New donations to legacy Cause v1 are closed. Browse current Causes to give through Cause v2." };
}

export async function causeV1ConfirmDonation(intentId: string): Promise<CauseV1DonationResult> {
  try {
    await consumeConfirmationIntent(intentId, "cause_v1_donate");
    throw new Error("New donations to legacy Cause v1 are closed. Browse current Causes to give through Cause v2.");
  } catch (error) { return fail(error); }
}

export async function causeV1CheckDonation(transactionHash: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const operation = await readCauseV1Operation(wallet.ownerId, transactionHash);
    if (operation.action !== "donate") throw new Error("This transaction is not a donation.");
    if (operation.status === "confirmed") return { ok: true as const, receipt: operation.receipt,
      hash: operation.transaction_hash, link: txLink(operation.transaction_hash) };
    if (operation.status === "failed") return { ok: false as const, failed: true as const,
      error: "The donation transaction failed. Review and try again.", hash: operation.transaction_hash };
    const result = await submittedTransactionStatus(operation.transaction_hash);
    if (!result.ok) {
      if (result.pending) {
        await setCauseV1OperationStatus(wallet.ownerId, operation.transaction_hash, "pending");
        return { ok: false as const, pending: true as const, hash: operation.transaction_hash,
          link: txLink(operation.transaction_hash), error: "Donation is still being confirmed. Do not donate again yet." };
      }
      await setCauseV1OperationStatus(wallet.ownerId, operation.transaction_hash, "failed", { error: result.error.slice(0, 500) });
      return { ...fail(new Error(result.error)), failed: true as const, hash: operation.transaction_hash };
    }
    if (typeof operation.amount_stroops !== "string") throw new Error("Donation receipt is incomplete.");
    const p = operation.payload as Record<string, unknown>;
    const split = causeV1DonationSplit(BigInt(operation.amount_stroops), Number((p.snapshot as Record<string, unknown>)?.organizerFeeBps));
    const receipt = { campaignId: operation.campaign_id, title: typeof (p.snapshot as Record<string, unknown>)?.title === "string" ? (p.snapshot as Record<string, unknown>).title : "Cause",
      action: "donate", amountUsd: typeof p.amountUsd === "string" ? p.amountUsd : "", quoteUsdPerXlm: p.quoteUsdPerXlm,
      grossStroops: split.gross.toString(), vaultFeeStroops: split.vault.toString(), salapiFeeStroops: split.salapi.toString(),
      organizerFeeStroops: split.organizer.toString(), netStroops: split.net.toString(),
      transactionHash: result.hash, transactionLink: txLink(result.hash) };
    await setCauseV1OperationStatus(wallet.ownerId, operation.transaction_hash, "confirmed", receipt);
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error); }
}

export async function causeV1PrepareRating(campaignIdValue: unknown, starsValue: unknown, commentValue: unknown = "") {
  try {
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n || !Number.isInteger(starsValue)
      || Number(starsValue) < 1 || Number(starsValue) > 5) throw new Error("Choose a rating from 1 to 5 stars.");
    if (typeof commentValue !== "string" || commentValue.trim().length > 280)
      throw new Error("Rating comments must be 280 characters or fewer.");
    const wallet = await getConfirmationWallet();
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is not configured.");
    const pending = await readPendingCauseV1Operation(wallet.ownerId, campaignIdValue, "rate");
    if (pending) throw new Error("A previous rating is still being confirmed. Check its status before rating again.");
    const { campaign, stage } = await causeV1RatingEligibility(contractId, campaignIdValue, wallet.address);
    const stars = Number(starsValue);
    const comment = commentValue.trim();
    const usernameValue = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet.address)]).catch(() => null);
    const authorUsername = typeof usernameValue === "string" && USERNAME_PATTERN.test(usernameValue) ? usernameValue : null;
    const args = causeV1RatingArgs(campaign.id, wallet.address, stars);
    const prepared = await prepareContractCallAs(wallet.address, contractId, "rate", args);
    const intent = await createConfirmationIntent({ action: "cause_v1_rate",
      payload: { kind: "cause_v1_rate", campaignId: campaign.id, stage, stars, comment: comment || null, authorUsername, donor: wallet.address,
        snapshot: causeSnapshot(campaign) },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, campaignId: campaign.id, title: campaign.title,
      stage: stage + 1, stars, comment, feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) { return fail(error, true); }
}

export async function causeV1ConfirmRating(intentId: string) {
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v1_rate");
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress)
      throw new Error("Your signed-in wallet changed. Review the rating again.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is not configured.");
    const payload = intent.payload && typeof intent.payload === "object" && !Array.isArray(intent.payload)
      ? intent.payload as Record<string, unknown> : null;
    const campaignId = payload?.campaignId;
    const stage = payload?.stage;
    const stars = payload?.stars;
    const comment = payload?.comment;
    const authorUsername = payload?.authorUsername;
    if (payload?.kind !== "cause_v1_rate" || payload.donor !== signer.publicKey
      || typeof campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(campaignId)
      || BigInt(campaignId) > (1n << 64n) - 1n || !Number.isInteger(stage) || Number(stage) < 0
      || !Number.isInteger(stars) || Number(stars) < 1 || Number(stars) > 5
      || comment !== undefined && comment !== null
        && (typeof comment !== "string" || comment.length > 280 || comment.trim() !== comment)
      || authorUsername !== undefined && authorUsername !== null
        && (typeof authorUsername !== "string" || !USERNAME_PATTERN.test(authorUsername)))
      throw new Error("The saved rating review is invalid.");
    const normalizedComment = typeof comment === "string" && comment ? comment : null;
    const normalizedAuthorUsername = typeof authorUsername === "string" ? authorUsername : null;
    const { campaign, stage: currentStage } = await causeV1RatingEligibility(contractId, campaignId, signer.publicKey);
    if (currentStage !== stage || canonicalJson(payload.snapshot) !== canonicalJson(causeSnapshot(campaign)))
      throw new Error("Cause details changed. Refresh and review the rating again.");
    const args = causeV1RatingArgs(campaign.id, signer.publicKey, Number(stars));
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr,
      { source: signer.publicKey, contractId, method: "rate", args, feeStroops: intent.feeStroops });
    const operationPayload = { kind: "cause_v1_rate", campaignId: campaign.id, stage: currentStage, stars: Number(stars),
      comment: normalizedComment, authorUsername: normalizedAuthorUsername };
    await saveCauseV1Operation({ ownerId: intent.ownerId, campaignId: campaign.id, action: "rate",
      transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops,
      payload: operationPayload });
    const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr,
      { source: signer.publicKey, contractId, method: "rate", args, feeStroops: intent.feeStroops });
    if (!result.ok) {
      if (result.pending) {
        await setCauseV1OperationStatus(intent.ownerId, hash, "pending");
        return { ok: false as const, pending: true as const, hash, link: txLink(hash),
          error: "Rating is still being confirmed. Do not submit it again yet." };
      }
      await setCauseV1OperationStatus(intent.ownerId, hash, "failed", { error: result.error.slice(0, 500) });
      return { ...fail(new Error(result.error)), hash, link: txLink(hash) };
    }
    const receipt = { campaignId: campaign.id, action: "rate", stage: currentStage + 1, stars: Number(stars),
      transactionHash: result.hash, transactionLink: txLink(result.hash) };
    try { await setCauseV1OperationStatus(intent.ownerId, hash, "confirmed", receipt); }
    catch {
      return { ok: false as const, pending: true as const, hash, link: txLink(hash),
        error: "Rating confirmed on Stellar; review still syncing. Check status to finish saving it." };
    }
    return { ok: true as const, ...receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error); }
}

export async function causeV1CheckRating(transactionHash: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const operation = await readCauseV1Operation(wallet.ownerId, transactionHash);
    if (operation.action !== "rate") throw new Error("This transaction is not a rating.");
    if (operation.status === "confirmed") return { ok: true as const, receipt: operation.receipt,
      hash: operation.transaction_hash, link: txLink(operation.transaction_hash) };
    if (operation.status === "failed") return { ok: false as const,
      error: "The rating transaction failed. Review and try again.", hash: operation.transaction_hash };
    const result = await submittedTransactionStatus(operation.transaction_hash);
    if (!result.ok) {
      if (result.pending) {
        await setCauseV1OperationStatus(wallet.ownerId, operation.transaction_hash, "pending");
        return { ok: false as const, pending: true as const, hash: operation.transaction_hash,
          link: txLink(operation.transaction_hash), error: "Rating is still being confirmed. Do not submit it again yet." };
      }
      await setCauseV1OperationStatus(wallet.ownerId, operation.transaction_hash, "failed", { error: result.error.slice(0, 500) });
      return { ...fail(new Error(result.error)), hash: operation.transaction_hash };
    }
    const payload = operation.payload as Record<string, unknown>;
    const receipt = { campaignId: operation.campaign_id, action: "rate", stage: Number(payload.stage) + 1,
      stars: Number(payload.stars), transactionHash: result.hash, transactionLink: txLink(result.hash) };
    try { await setCauseV1OperationStatus(wallet.ownerId, operation.transaction_hash, "confirmed", receipt); }
    catch {
      return { ok: false as const, pending: true as const, hash: operation.transaction_hash,
        link: txLink(operation.transaction_hash),
        error: "Rating confirmed on Stellar; review still syncing. Check status to finish saving it." };
    }
    return { ok: true as const, receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error); }
}

export async function causeV1PendingRating(campaignIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const pending = await readPendingCauseV1Operation(wallet.ownerId, campaignIdValue, "rate");
    return { ok: true as const, pending };
  } catch (error) { return fail(error); }
}

export async function causeV1CancelRating(intentId: string) {
  try { return { ok: await cancelConfirmationIntent(intentId, "cause_v1_rate") }; }
  catch { return { ok: false as const }; }
}

export async function causeV1PendingDonation(campaignIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
    const operation = await readPendingCauseV1Donation(wallet.ownerId, campaignIdValue);
    return { ok: true as const, pending: operation };
  } catch (error) { return fail(error); }
}

export async function causeV1CancelDonation(intentId: string) {
  try { return { ok: await cancelConfirmationIntent(intentId, "cause_v1_donate") }; }
  catch { return { ok: false as const }; }
}

type CauseV1ManageAction = "pause" | "unlist" | "end";
const MANAGE_OPERATION: Record<CauseV1ManageAction, { action: "set_paused" | "set_unlisted" | "end"; intent: "cause_v1_set_paused" | "cause_v1_set_unlisted" | "cause_v1_end"; method: string }> = {
  pause: { action: "set_paused", intent: "cause_v1_set_paused", method: "set_paused" },
  unlist: { action: "set_unlisted", intent: "cause_v1_set_unlisted", method: "set_unlisted" },
  end: { action: "end", intent: "cause_v1_end", method: "end" },
};

function parseManageAction(value: unknown): CauseV1ManageAction {
  if (value === "pause" || value === "unlist" || value === "end") return value;
  throw new Error("This cause setting is unavailable.");
}

function checkedManageCampaign(campaign: CauseV1Campaign, walletAddress: string, action: CauseV1ManageAction, value: unknown) {
  if (campaign.config.creator !== walletAddress) throw new Error("Only the verified cause organizer can change these settings.");
  if (action === "pause") {
    if (campaign.state !== "Funding" || typeof value !== "boolean") throw new Error("Donations can only be paused while funding is open.");
    return { args: [sc.u64(BigInt(campaign.id)), sc.bool(value)], before: campaign.paused };
  }
  if (action === "unlist") {
    if (campaign.state === "Released" || campaign.state === "Closed" || typeof value !== "boolean")
      throw new Error("Search visibility can no longer be changed for this cause.");
    return { args: [sc.u64(BigInt(campaign.id)), sc.bool(value)], before: campaign.unlisted };
  }
  if (campaign.state !== "Funding" || value !== null) throw new Error("Only an open cause can be ended.");
  return { args: [sc.u64(BigInt(campaign.id))], before: null };
}

function manageSnapshot(campaign: CauseV1Campaign) {
  return { id: campaign.id, creator: campaign.config.creator, state: campaign.state,
    paused: campaign.paused, unlisted: campaign.unlisted, goal: campaign.goal, total: campaign.total };
}

const CAUSE_EDIT_WINDOW_SECONDS = 15n * 60n;

function metadataEditSnapshot(campaign: CauseV1Campaign) {
  return { ...manageSnapshot(campaign), createdAt: campaign.createdAt, title: campaign.title,
    category: campaign.category, summary: campaign.summary, metadataUri: campaign.metadataUri,
    metadataHash: campaign.metadataHash, photoCount: campaign.photoCount };
}

function checkCauseEditWindow(campaign: CauseV1Campaign) {
  if (campaign.state !== "Funding") throw new Error("This cause can no longer be edited.");
  if (BigInt(Math.floor(Date.now() / 1000)) >= BigInt(campaign.createdAt) + CAUSE_EDIT_WINDOW_SECONDS)
    throw new Error("This cause can only be edited for 15 minutes after launch.");
}

function checkedMetadataEdit(value: unknown, contractId: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The saved cause edit is invalid.");
  const p = value as Record<string, unknown>;
  if (p.kind !== "cause_v1_edit_metadata" || typeof p.campaignId !== "string"
    || !/^[1-9]\d{0,19}$/.test(p.campaignId) || BigInt(p.campaignId) > (1n << 64n) - 1n
    || typeof p.creator !== "string" || !StrKey.isValidEd25519PublicKey(p.creator)
    || typeof p.oldHash !== "string" || !/^[a-f0-9]{64}$/.test(p.oldHash)
    || typeof p.metadataHash !== "string" || !/^[a-f0-9]{64}$/.test(p.metadataHash)
    || typeof p.metadataJson !== "string" || Buffer.byteLength(p.metadataJson, "utf8") > 24_000
    || createHash("sha256").update(p.metadataJson).digest("hex") !== p.metadataHash
    || !p.snapshot || typeof p.snapshot !== "object" || Array.isArray(p.snapshot))
    throw new Error("The saved cause edit is invalid.");
  const metadata = JSON.parse(p.metadataJson) as Record<string, unknown>;
  const newCover = p.newCover && typeof p.newCover === "object" && !Array.isArray(p.newCover)
    ? p.newCover as Record<string, unknown> : null;
  if (metadata.version !== 1 || metadata.contractId !== contractId || metadata.draftId === undefined
    || metadata.title !== p.title || metadata.summary !== p.summary || metadata.category !== p.category
    || typeof p.title !== "string" || Buffer.byteLength(p.title, "utf8") < 3 || Buffer.byteLength(p.title, "utf8") > 90
    || typeof p.category !== "string" || Buffer.byteLength(p.category, "utf8") < 1 || Buffer.byteLength(p.category, "utf8") > 40
    || typeof p.summary !== "string" || Buffer.byteLength(p.summary, "utf8") < 40 || Buffer.byteLength(p.summary, "utf8") > 280
    || typeof p.metadataUri !== "string" || p.metadataUri !== metadata.metadataUri
    || typeof p.photoCount !== "number" || !Number.isInteger(p.photoCount) || p.photoCount < 3 || p.photoCount > 7)
    throw new Error("The saved cause edit does not match its metadata.");
  if (p.newCover !== undefined && (!newCover || typeof newCover.path !== "string" || typeof newCover.url !== "string"
    || newCover.type !== "image" || newCover.mimeType !== "image/jpeg" || newCover.cover !== true
    || !Number.isSafeInteger(newCover.sizeBytes) || Number(newCover.sizeBytes) <= 0
    || typeof newCover.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(newCover.sha256)
    || !Array.isArray(metadata.media) || !metadata.media.some(item => item && typeof item === "object"
      && (item as Record<string, unknown>).url === newCover.url && (item as Record<string, unknown>).cover === true)))
    throw new Error("The saved cause cover does not match its metadata.");
  return p as typeof p & { campaignId: string; creator: string; oldHash: string; metadataHash: string;
    metadataJson: string; title: string; category: string; summary: string; metadataUri: string; photoCount: number;
    newCover?: Record<string, unknown> };
}

/** Authenticated owner-only list. The chain page includes ended and unlisted campaigns; only this wallet's records are returned. */
export async function causeV1ReadOwnedCauses(beforeValue: unknown = "0") {
  try {
    const wallet = await getConfirmationWallet("Sign in to see your causes.");
    const contractId = causeCampaignV1Id();
    if (!contractId || typeof beforeValue !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(beforeValue)
      || BigInt(beforeValue) > (1n << 64n) - 1n) throw new Error("Cause history is unavailable.");
    const [version, token, rawValue] = await Promise.all([
      readContract(contractId, "version"), readContract(contractId, "token"),
      readContract(contractId, "campaigns", [sc.u64(BigInt(beforeValue)), sc.u32(20)]),
    ]);
    if (version !== 1 || token !== CONTRACTS.tokenXlmSac || !Array.isArray(rawValue) || rawValue.length > 20)
      throw new Error("Cause history is unavailable.");
    const campaigns = rawValue.map(parseCauseV1Campaign);
    if (campaigns.some((campaign, index) => index > 0 && BigInt(campaign.id) >= BigInt(campaigns[index - 1].id)
      || index === 0 && beforeValue !== "0" && BigInt(campaign.id) >= BigInt(beforeValue)))
      throw new Error("Cause history could not be verified.");
    return { ok: true as const, ownerId: wallet.ownerId, walletAddress: wallet.address,
      causes: campaigns.filter(campaign => campaign.config.creator === wallet.address),
      nextBefore: rawValue.length === 20 ? campaigns.at(-1)?.id ?? null : null };
  } catch (error) { return { ...fail(error), guest: (error as { code?: unknown } | null)?.code === "guest" }; }
}

/** Cause settings are returned only after the current signed-in wallet matches the on-chain organizer. */
export async function causeV1ReadOwnedCause(campaignIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
    const result = await publicCauseV1PublishedDetail(campaignIdValue);
    if (!result.ok || result.campaign.config.creator !== wallet.address)
      throw new Error("This account cannot manage this cause.");
    return { ok: true as const, ownerId: wallet.ownerId, walletAddress: wallet.address,
      campaign: result.campaign, metadata: result.metadata };
  } catch (error) { return fail(error); }
}

async function editableCause(campaignIdValue: unknown) {
  const wallet = await getConfirmationWallet();
  if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
    || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const campaign = parseCauseV1Campaign(await readContract(contractId, "campaign", [sc.u64(BigInt(campaignIdValue))]));
  if (campaign.config.creator !== wallet.address) throw new Error("Only the verified cause organizer can edit this cause.");
  checkCauseEditWindow(campaign);
  return { wallet };
}

export async function causeV1CreateCoverEditTicket(ownerId: unknown, campaignIdValue: unknown,
  fileType: unknown, fileSize: unknown) {
  try {
    const { wallet } = await editableCause(campaignIdValue);
    if (typeof ownerId !== "string" || ownerId !== wallet.ownerId)
      throw new Error("Your account changed. Refresh and try again.");
    return createCauseV1CoverEditTicket(wallet.ownerId, campaignIdValue, fileType, fileSize);
  } catch (error) { return fail(error, true); }
}

export async function causeV1DiscardCoverEditAsset(ownerId: unknown, campaignIdValue: unknown, path: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof ownerId !== "string" || ownerId !== wallet.ownerId)
      throw new Error("Your account changed. Refresh and try again.");
    return discardCauseV1CoverEditAsset(wallet.ownerId, campaignIdValue, path);
  } catch (error) { return fail(error); }
}

export async function causeV1PrepareMetadataEdit(campaignIdValue: unknown, titleValue: unknown, storyValue: unknown,
  coverPathValue?: unknown) {
  let unlinkedCoverPath = "";
  let ownerForCleanup = "";
  try {
    const wallet = await getConfirmationWallet();
    ownerForCleanup = wallet.ownerId;
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n || typeof titleValue !== "string" || typeof storyValue !== "string")
      throw new Error("Cause edit details are invalid.");
    const title = titleValue.trim(), story = storyValue.trim();
    if (title.length < 3 || title.length > 90 || Buffer.byteLength(title, "utf8") > 90)
      throw new Error("Use a title between 3 and 90 characters.");
    if (story.length < 40 || story.length > 1500 || Buffer.byteLength(story, "utf8") > 1500)
      throw new Error("Use a story between 40 and 1,500 characters.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is not configured.");
    const campaign = parseCauseV1Campaign(await readContract(contractId, "campaign", [sc.u64(BigInt(campaignIdValue))]));
    if (campaign.config.creator !== wallet.address) throw new Error("Only the verified cause organizer can edit this cause.");
    checkCauseEditWindow(campaign);
    if (await readPendingCauseV1Operation(wallet.ownerId, campaign.id, "edit_metadata")
      || await readPendingCauseV1Operation(wallet.ownerId, campaign.id, "update_goal"))
      throw new Error("A cause edit is still being confirmed. Check its transaction before editing again.");
    const stored = await readOwnedPublishedCauseV1Metadata(wallet.ownerId, campaign.id);
    if (!stored.ok) throw new Error(stored.error);
    if (campaign.metadataHash !== stored.metadataHash) throw new Error("Cause details changed. Refresh and try again.");
    const published = await publicCauseV1PublishedDetail(campaign.id);
    if (!published.ok || published.campaign.metadataHash !== stored.metadataHash)
      throw new Error("Published cause details could not be verified.");
    const metadata = JSON.parse(stored.metadataJson) as Record<string, unknown>;
    if (metadata.title !== campaign.title || metadata.category !== campaign.category || metadata.summary !== campaign.summary
      || metadata.metadataUri !== campaign.metadataUri || metadata.story === undefined)
      throw new Error("Published cause details could not be verified.");
    let currentMedia = stored.media;
    let newCover: Record<string, unknown> | undefined;
    if (coverPathValue !== undefined) {
      if (!coverPathValue || typeof coverPathValue !== "object" || Array.isArray(coverPathValue))
        throw new Error("The cause cover upload is invalid.");
      const ticket = coverPathValue as Record<string, unknown>;
      if (typeof ticket.path !== "string" || (ticket.type !== "image/jpeg" && ticket.type !== "image/png")
        || !Number.isSafeInteger(ticket.size) || Number(ticket.size) < 1 || Number(ticket.size) > 10 * 1024 * 1024)
        throw new Error("The cause cover upload is invalid.");
      const cover = await finalizeCauseV1CoverEdit(wallet.ownerId, campaign.id, ticket.path, ticket.type, ticket.size);
      if (!cover.ok) throw new Error(cover.error);
      unlinkedCoverPath = cover.newCoverPath;
      currentMedia = cover.media;
      newCover = cover.media.find(item => item.path === cover.newCoverPath);
      if (!newCover || newCover.path === cover.previousCoverPath) throw new Error("The cause cover could not be verified.");
    }
    const summary = summaryText(story);
    const updatedMetadata = { ...metadata, title, story, summary,
      ...(newCover ? { media: currentMedia.map(item => ({ url: item.url, type: item.type, mimeType: item.mimeType,
        sizeBytes: item.sizeBytes, sha256: item.sha256, cover: item.cover === true,
        ...(item.width ? { width: item.width } : {}), ...(item.height ? { height: item.height } : {}) })) } : {}) };
    const metadataJson = JSON.stringify(updatedMetadata);
    if (Buffer.byteLength(metadataJson, "utf8") > 24_000) throw new Error("Cause details exceed the published content limit.");
    const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
    const payload = { kind: "cause_v1_edit_metadata", campaignId: campaign.id, creator: wallet.address,
      oldHash: campaign.metadataHash, metadataHash, metadataJson, title, category: campaign.category,
      summary, metadataUri: campaign.metadataUri, photoCount: campaign.photoCount,
      ...(newCover ? { newCover } : {}), snapshot: metadataEditSnapshot(campaign) };
    const prepared = await prepareContractCallAs(wallet.address, contractId, "edit_metadata", [
      sc.u64(BigInt(campaign.id)), sc.str(title), sc.str(campaign.category), sc.str(summary),
      sc.str(campaign.metadataUri), sc.bytes(Buffer.from(metadataHash, "hex")), sc.u32(campaign.photoCount),
    ]);
    const intent = await createConfirmationIntent({ action: "cause_v1_edit_metadata", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    unlinkedCoverPath = "";
    return { ok: true as const, intentId: intent.id, expiresAt: intent.expiresAt, feeStroops: intent.feeStroops };
  } catch (error) {
    if (unlinkedCoverPath && ownerForCleanup) {
      try { await discardCauseV1CoverEditAsset(ownerForCleanup, campaignIdValue, unlinkedCoverPath); } catch { /* best-effort orphan cleanup */ }
    }
    return fail(error, true);
  }
}

function checkedGoalEdit(value: unknown, contractId: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The saved goal edit is invalid.");
  const p = value as Record<string, unknown>;
  if (p.kind !== "cause_v1_update_goal" || typeof p.campaignId !== "string"
    || !/^[1-9]\d{0,19}$/.test(p.campaignId) || BigInt(p.campaignId) > (1n << 64n) - 1n
    || typeof p.creator !== "string" || !StrKey.isValidEd25519PublicKey(p.creator)
    || typeof p.oldHash !== "string" || !/^[a-f0-9]{64}$/.test(p.oldHash)
    || typeof p.metadataHash !== "string" || !/^[a-f0-9]{64}$/.test(p.metadataHash)
    || typeof p.metadataJson !== "string" || Buffer.byteLength(p.metadataJson, "utf8") > 24_000
    || createHash("sha256").update(p.metadataJson).digest("hex") !== p.metadataHash
    || !p.snapshot || typeof p.snapshot !== "object" || Array.isArray(p.snapshot)
    || typeof p.goalStroops !== "string" || !/^[1-9]\d{0,18}$/.test(p.goalStroops)
    || typeof p.goalUsdCents !== "number" || !Number.isSafeInteger(p.goalUsdCents) || p.goalUsdCents < 100
    || typeof p.title !== "string" || typeof p.category !== "string" || typeof p.summary !== "string"
    || typeof p.metadataUri !== "string" || typeof p.photoCount !== "number" || !Number.isInteger(p.photoCount))
    throw new Error("The saved goal edit is invalid.");
  const metadata = JSON.parse(p.metadataJson) as Record<string, unknown>;
  const goal = metadata.goal && typeof metadata.goal === "object" && !Array.isArray(metadata.goal)
    ? metadata.goal as Record<string, unknown> : null;
  const stages = Array.isArray(metadata.stages) ? metadata.stages : [];
  if (metadata.version !== 1 || metadata.contractId !== contractId || metadata.recurring !== false
    || metadata.title !== p.title || metadata.category !== p.category || metadata.summary !== p.summary
    || metadata.metadataUri !== p.metadataUri || goal?.usdCents !== p.goalUsdCents || goal?.netStroops !== p.goalStroops
    || stages.length !== 1 || !stages[0] || typeof stages[0] !== "object"
    || (stages[0] as Record<string, unknown>).amountStroops !== p.goalStroops
    || p.photoCount < 3 || p.photoCount > 7)
    throw new Error("The saved goal does not match its metadata.");
  return p as typeof p & { campaignId: string; creator: string; oldHash: string; metadataHash: string;
    metadataJson: string; goalStroops: string; goalUsdCents: number; title: string; category: string;
    summary: string; metadataUri: string; photoCount: number };
}

export async function causeV1PrepareGoalEdit(campaignIdValue: unknown, goalValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n || typeof goalValue !== "string"
      || !/^\d{1,6}(?:\.\d{1,2})?$/.test(goalValue.trim())) throw new Error("Enter a valid goal amount in USD.");
    const amount = goalValue.trim();
    const [whole, fraction = ""] = amount.split(".");
    const cents = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
    if (!Number.isSafeInteger(cents) || cents < 100) throw new Error("Enter a goal of at least $1.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is not configured.");
    const [version, token, raw, quote] = await Promise.all([
      readContract(contractId, "version"), readContract(contractId, "token"),
      readContract(contractId, "campaign", [sc.u64(BigInt(campaignIdValue))]), getMarketPrices({ forceRefresh: true }),
    ]);
    const campaign = parseCauseV1Campaign(raw);
    if (version !== 1 || token !== CONTRACTS.tokenXlmSac || campaign.id !== campaignIdValue)
      throw new Error("Cause v1 is unavailable. Try again.");
    checkCauseEditWindow(campaign);
    if (campaign.config.recurring) throw new Error("A recurring cause goal is fixed by its payout stages.");
    if (quote.status !== "fresh") throw new Error("A current XLM/USD quote is unavailable. Try again.");
    const goal = amountStroops(cents, quote.assets.xlm.prices.usd);
    if (goal < BigInt(causeRaisedUnits(campaign)))
      throw new Error("Donors already gave more than this goal at the current XLM/USD quote. Set a higher goal.");
    if (await readPendingCauseV1Operation(wallet.ownerId, campaign.id, "edit_metadata")
      || await readPendingCauseV1Operation(wallet.ownerId, campaign.id, "update_goal"))
      throw new Error("A cause edit is still being confirmed. Check its transaction before editing again.");
    const stored = await readOwnedPublishedCauseV1Metadata(wallet.ownerId, campaign.id);
    if (!stored.ok) throw new Error(stored.error);
    if (campaign.metadataHash !== stored.metadataHash) throw new Error("Cause details changed. Refresh and try again.");
    const published = await publicCauseV1PublishedDetail(campaign.id);
    if (!published.ok || published.campaign.metadataHash !== stored.metadataHash)
      throw new Error("Published cause details could not be verified.");
    const metadata = JSON.parse(stored.metadataJson) as Record<string, unknown>;
    const currentGoal = metadata.goal && typeof metadata.goal === "object" && !Array.isArray(metadata.goal)
      ? metadata.goal as Record<string, unknown> : null;
    const stages = Array.isArray(metadata.stages) ? metadata.stages : [];
    if (metadata.title !== campaign.title || metadata.category !== campaign.category || metadata.summary !== campaign.summary
      || metadata.metadataUri !== campaign.metadataUri || metadata.recurring !== false || !currentGoal
      || currentGoal.netStroops !== campaign.goal || stages.length !== 1 || !stages[0]
      || typeof stages[0] !== "object" || (stages[0] as Record<string, unknown>).amountStroops !== campaign.goal)
      throw new Error("Published cause goal could not be verified.");
    const updatedMetadata = { ...metadata,
      goal: { ...currentGoal, usdCents: cents, netStroops: goal.toString(),
        quoteUsdPerXlm: quote.assets.xlm.prices.usd, quoteAt: quote.assets.xlm.updatedAt },
      stages: stages.map((stage, index) => index === 0 && stage && typeof stage === "object"
        ? { ...stage as Record<string, unknown>, amountStroops: goal.toString() } : stage) };
    const metadataJson = JSON.stringify(updatedMetadata);
    if (Buffer.byteLength(metadataJson, "utf8") > 24_000) throw new Error("Cause details exceed the published content limit.");
    const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
    const payload = { kind: "cause_v1_update_goal", campaignId: campaign.id, creator: wallet.address,
      oldHash: campaign.metadataHash, metadataHash, metadataJson, goalUsdCents: cents,
      goalStroops: goal.toString(), title: campaign.title, category: campaign.category,
      summary: campaign.summary, metadataUri: campaign.metadataUri, photoCount: campaign.photoCount,
      snapshot: metadataEditSnapshot(campaign) };
    const calls = [
      { method: "edit_metadata", args: [sc.u64(BigInt(campaign.id)), sc.str(campaign.title), sc.str(campaign.category),
        sc.str(campaign.summary), sc.str(campaign.metadataUri), sc.bytes(Buffer.from(metadataHash, "hex")), sc.u32(campaign.photoCount)] },
      { method: "update_goal", args: [sc.u64(BigInt(campaign.id)), sc.i128(goal)] },
    ];
    const prepared = await prepareContractCallsAs(wallet.address, contractId, calls);
    const intent = await createConfirmationIntent({ action: "cause_v1_update_goal", payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, expiresAt: intent.expiresAt,
      feeStroops: intent.feeStroops, goalStroops: goal.toString(), goalUsdCents: cents };
  } catch (error) { return fail(error, true); }
}

async function persistConfirmedGoalEdit(ownerId: string, transactionHash: string, payloadValue: unknown, confirmedHash: string) {
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const payload = checkedGoalEdit(payloadValue, contractId);
  const current = parseCauseV1Campaign(await readContract(contractId, "campaign", [sc.u64(BigInt(payload.campaignId))]));
  if (current.config.creator !== payload.creator || current.metadataHash !== payload.metadataHash
    || current.goal !== payload.goalStroops || current.stages[0]?.amount !== payload.goalStroops)
    throw new Error("The goal edit transaction is confirmed, but its public details are still syncing.");
  const saved = await saveEditedPublishedCauseV1Metadata(ownerId, payload.campaignId, payload.oldHash,
    payload.metadataJson, payload.metadataHash);
  if (!saved.ok) throw new Error(saved.error);
  const receipt = { campaignId: payload.campaignId, action: "update_goal", goalUsdCents: payload.goalUsdCents,
    transactionHash: confirmedHash, transactionLink: txLink(confirmedHash) };
  await setCauseV1OperationStatus(ownerId, transactionHash, "confirmed", receipt);
  return receipt;
}

export async function causeV1ConfirmGoalEdit(intentId: string) {
  let operationHash = "";
  let operationOwner = "";
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v1_update_goal");
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress)
      throw new Error("Your signed-in wallet changed. Review the goal edit again.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is not configured.");
    const payload = checkedGoalEdit(intent.payload, contractId);
    if (payload.creator !== signer.publicKey) throw new Error("The saved goal edit could not be verified.");
    const campaign = parseCauseV1Campaign(await readContract(contractId, "campaign", [sc.u64(BigInt(payload.campaignId))]));
    checkCauseEditWindow(campaign);
    if (campaign.config.creator !== signer.publicKey || campaign.metadataHash !== payload.oldHash
      || canonicalJson(metadataEditSnapshot(campaign)) !== canonicalJson(payload.snapshot))
      throw new Error("Cause details changed. Refresh and review the goal edit again.");
    const calls = [
      { method: "edit_metadata", args: [sc.u64(BigInt(payload.campaignId)), sc.str(payload.title), sc.str(payload.category),
        sc.str(payload.summary), sc.str(payload.metadataUri), sc.bytes(Buffer.from(payload.metadataHash, "hex")), sc.u32(payload.photoCount)] },
      { method: "update_goal", args: [sc.u64(BigInt(payload.campaignId)), sc.i128(BigInt(payload.goalStroops))] },
    ];
    const expected = { source: signer.publicKey, contractId, calls, feeStroops: intent.feeStroops };
    const hash = preparedContractCallsHashAs(signer.secret, intent.transactionXdr, expected);
    await saveCauseV1Operation({ ownerId: intent.ownerId, campaignId: payload.campaignId, action: "update_goal",
      transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops, payload: intent.payload });
    operationHash = hash;
    operationOwner = intent.ownerId;
    const submitted = await submitPreparedContractCallsAs(signer.secret, intent.transactionXdr, expected);
    if (!submitted.ok) {
      if (submitted.pending) {
        await setCauseV1OperationStatus(intent.ownerId, hash, "pending");
        return { ok: false as const, pending: true as const, hash, link: txLink(hash),
          error: "Cause goal edit is still being confirmed. Do not submit it again." };
      }
      await setCauseV1OperationStatus(intent.ownerId, hash, "failed", { error: submitted.error.slice(0, 500) });
      return { ...fail(new Error(submitted.error)), hash, link: txLink(hash) };
    }
    const receipt = await persistConfirmedGoalEdit(intent.ownerId, hash, intent.payload, submitted.hash);
    return { ok: true as const, ...receipt, hash: submitted.hash, link: txLink(submitted.hash) };
  } catch (error) {
    if (operationHash && operationOwner) {
      try { await setCauseV1OperationStatus(operationOwner, operationHash, "pending"); } catch { /* reconciliation can recover */ }
      return { ok: false as const, pending: true as const, hash: operationHash, link: txLink(operationHash),
        error: failureSentence(error, "Cause goal edit is still being confirmed. Do not submit it again.") };
    }
    return fail(error);
  }
}

export async function causeV1CheckGoalEdit(transactionHash: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const current = await readCauseV1Operation(wallet.ownerId, transactionHash);
    if (current.action !== "update_goal") throw new Error("This transaction is not a Cause goal edit.");
    if (current.status === "confirmed") return { ok: true as const, receipt: current.receipt,
      hash: current.transaction_hash, link: txLink(current.transaction_hash) };
    if (current.status === "failed") return { ok: false as const, failed: true as const,
      error: "The cause goal edit transaction failed. Review the goal and try again.", hash: current.transaction_hash };
    const result = await submittedTransactionStatus(current.transaction_hash);
    if (!result.ok) {
      if (result.pending) {
        await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "pending");
        return { ok: false as const, pending: true as const, hash: current.transaction_hash,
          link: txLink(current.transaction_hash), error: "Cause goal edit is still being confirmed. Do not submit again." };
      }
      await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "failed", { error: result.error.slice(0, 500) });
      return { ...fail(new Error(result.error)), failed: true as const, hash: current.transaction_hash };
    }
    const receipt = await persistConfirmedGoalEdit(wallet.ownerId, current.transaction_hash, current.payload, result.hash);
    return { ok: true as const, receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error); }
}

async function persistConfirmedMetadataEdit(ownerId: string, transactionHash: string, payloadValue: unknown,
  confirmedHash: string) {
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const payload = checkedMetadataEdit(payloadValue, contractId);
  const current = parseCauseV1Campaign(await readContract(contractId, "campaign", [sc.u64(BigInt(payload.campaignId))]));
  if (current.config.creator !== payload.creator || current.metadataHash !== payload.metadataHash
    || current.title !== payload.title || current.category !== payload.category || current.summary !== payload.summary)
    throw new Error("The cause edit transaction is confirmed, but its public details are still syncing.");
  const saved = await saveEditedPublishedCauseV1Metadata(ownerId, payload.campaignId, payload.oldHash,
    payload.metadataJson, payload.metadataHash, payload.newCover);
  if (!saved.ok) throw new Error(saved.error);
  const receipt = { campaignId: payload.campaignId, action: "edit_metadata", title: payload.title,
    transactionHash: confirmedHash, transactionLink: txLink(confirmedHash) };
  await setCauseV1OperationStatus(ownerId, transactionHash, "confirmed", receipt);
  return receipt;
}

export async function causeV1ConfirmMetadataEdit(intentId: string) {
  let operationHash = "";
  let operationOwner = "";
  let cleanupCover: { ownerId: string; campaignId: string; path: string } | null = null;
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v1_edit_metadata");
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress)
      throw new Error("Your signed-in wallet changed. Review the cause edit again.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is not configured.");
    const payload = checkedMetadataEdit(intent.payload, contractId);
    if (payload.newCover) cleanupCover = { ownerId: intent.ownerId, campaignId: payload.campaignId, path: String(payload.newCover.path) };
    if (payload.creator !== signer.publicKey) throw new Error("The saved cause edit could not be verified.");
    const campaign = parseCauseV1Campaign(await readContract(contractId, "campaign", [sc.u64(BigInt(payload.campaignId))]));
    checkCauseEditWindow(campaign);
    if (campaign.config.creator !== signer.publicKey || campaign.metadataHash !== payload.oldHash
      || canonicalJson(metadataEditSnapshot(campaign)) !== canonicalJson(payload.snapshot))
      throw new Error("Cause details changed. Refresh and review the edit again.");
    const args = [sc.u64(BigInt(payload.campaignId)), sc.str(payload.title), sc.str(payload.category),
      sc.str(payload.summary), sc.str(payload.metadataUri), sc.bytes(Buffer.from(payload.metadataHash, "hex")),
      sc.u32(payload.photoCount)];
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr,
      { source: signer.publicKey, contractId, method: "edit_metadata", args, feeStroops: intent.feeStroops });
    await saveCauseV1Operation({ ownerId: intent.ownerId, campaignId: payload.campaignId, action: "edit_metadata",
      transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops, payload: intent.payload });
    operationHash = hash;
    operationOwner = intent.ownerId;
    const submitted = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr,
      { source: signer.publicKey, contractId, method: "edit_metadata", args, feeStroops: intent.feeStroops });
    if (!submitted.ok) {
      if (submitted.pending) {
        await setCauseV1OperationStatus(intent.ownerId, hash, "pending");
        return { ok: false as const, pending: true as const, hash, link: txLink(hash),
          error: "Cause edit is still being confirmed. Do not submit it again." };
      }
      if (cleanupCover) {
        await discardCauseV1CoverEditAsset(cleanupCover.ownerId, cleanupCover.campaignId, cleanupCover.path);
        cleanupCover = null;
      }
      await setCauseV1OperationStatus(intent.ownerId, hash, "failed", { error: submitted.error.slice(0, 500) });
      return { ...fail(new Error(submitted.error)), hash, link: txLink(hash) };
    }
    const receipt = await persistConfirmedMetadataEdit(intent.ownerId, hash, intent.payload, submitted.hash);
    cleanupCover = null;
    return { ok: true as const, ...receipt, hash: submitted.hash, link: txLink(submitted.hash) };
  } catch (error) {
    if (operationHash && operationOwner) {
      try { await setCauseV1OperationStatus(operationOwner, operationHash, "pending"); } catch { /* check status can recover */ }
      return { ok: false as const, pending: true as const, hash: operationHash, link: txLink(operationHash),
        error: failureSentence(error, "Cause edit is still being confirmed. Do not submit it again.") };
    }
    if (cleanupCover) {
      await discardCauseV1CoverEditAsset(cleanupCover.ownerId, cleanupCover.campaignId, cleanupCover.path);
      cleanupCover = null;
    }
    return fail(error);
  }
}

export async function causeV1CheckMetadataEdit(transactionHash: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const current = await readCauseV1Operation(wallet.ownerId, transactionHash);
    if (current.action !== "edit_metadata") throw new Error("This transaction is not a cause edit.");
    if (current.status === "confirmed") return { ok: true as const, receipt: current.receipt,
      hash: current.transaction_hash, link: txLink(current.transaction_hash) };
    if (current.status === "failed") {
      const payload = current.payload as Record<string, unknown>;
      const cover = payload?.newCover as Record<string, unknown> | undefined;
      if (typeof cover?.path === "string") await discardCauseV1CoverEditAsset(wallet.ownerId, current.campaign_id, cover.path);
      return { ok: false as const, failed: true as const,
        error: "The cause edit transaction failed. Review the details and try again.", hash: current.transaction_hash };
    }
    const result = await submittedTransactionStatus(current.transaction_hash);
    if (!result.ok) {
      if (result.pending) {
        await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "pending");
        return { ok: false as const, pending: true as const, hash: current.transaction_hash,
          link: txLink(current.transaction_hash), error: "Cause edit is still being confirmed. Do not submit it again." };
      }
      await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "failed", { error: result.error.slice(0, 500) });
      const payload = current.payload as Record<string, unknown>;
      const cover = payload?.newCover as Record<string, unknown> | undefined;
      if (typeof cover?.path === "string") await discardCauseV1CoverEditAsset(wallet.ownerId, current.campaign_id, cover.path);
      return { ...fail(new Error(result.error)), failed: true as const, hash: current.transaction_hash };
    }
    const receipt = await persistConfirmedMetadataEdit(wallet.ownerId, current.transaction_hash, current.payload, result.hash);
    return { ok: true as const, receipt, hash: result.hash, link: txLink(result.hash) };
  } catch (error) { return fail(error); }
}

export async function causeV1PendingManageAction(campaignIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is unavailable.");
    const [version, token, raw] = await Promise.all([readContract(contractId, "version"), readContract(contractId, "token"),
      readContract(contractId, "campaign", [sc.u64(BigInt(campaignIdValue))])]);
    if (version !== 1 || token !== CONTRACTS.tokenXlmSac) throw new Error("Cause v1 is unavailable.");
    const campaign = parseCauseV1Campaign(raw);
    if (campaign.config.creator !== wallet.address) throw new Error("This account cannot manage this cause.");
    for (const action of ["set_paused", "set_unlisted", "end", "edit_metadata", "update_goal"] as const) {
      const pending = await readPendingCauseV1Operation(wallet.ownerId, campaign.id, action);
      if (pending) return { ok: true as const, pending: { ...pending, action }, link: txLink(pending.transactionHash) };
    }
    return { ok: true as const, pending: null };
  } catch (error) { return fail(error); }
}

export async function causeV1PrepareManageAction(campaignIdValue: unknown, actionValue: unknown, value: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const action = parseManageAction(actionValue);
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
    const contractId = causeCampaignV1Id();
    if (!contractId) throw new Error("Cause v1 is unavailable.");
    const [version, token, raw] = await Promise.all([readContract(contractId, "version"), readContract(contractId, "token"),
      readContract(contractId, "campaign", [sc.u64(BigInt(campaignIdValue))])]);
    if (version !== 1 || token !== CONTRACTS.tokenXlmSac) throw new Error("Cause v1 is unavailable.");
    const campaign = parseCauseV1Campaign(raw);
    const checked = checkedManageCampaign(campaign, wallet.address, action, value);
    if (await readPendingCauseV1Operation(wallet.ownerId, campaign.id, MANAGE_OPERATION[action].action))
      throw new Error("A cause setting is still being confirmed. Check its transaction before changing settings again.");
    const operation = MANAGE_OPERATION[action];
    const payload = { kind: "cause_v1_manage", contractId, campaignId: campaign.id, creator: wallet.address,
      action, value, before: checked.before, snapshot: manageSnapshot(campaign) };
    const prepared = await prepareContractCallAs(wallet.address, contractId, operation.method, checked.args);
    const intent = await createConfirmationIntent({ action: operation.intent, payload,
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true as const, intentId: intent.id, expiresAt: intent.expiresAt };
  } catch (error) { return fail(error, true); }
}

export async function causeV1ConfirmManageAction(intentId: string, actionValue: unknown) {
  try {
    const action = parseManageAction(actionValue);
    const operation = MANAGE_OPERATION[action];
    const intent = await consumeConfirmationIntent(intentId, operation.intent);
    const signer = await getAuthenticatedSigner(intent.ownerId);
    if (signer.demo || signer.publicKey !== intent.walletAddress) throw new Error("Your signed-in wallet changed. Review the setting again.");
    const contractId = causeCampaignV1Id();
    const p = intent.payload as Record<string, unknown>;
    if (!contractId || p.kind !== "cause_v1_manage" || p.action !== action || p.contractId !== contractId
      || typeof p.campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(p.campaignId)
      || BigInt(p.campaignId) > (1n << 64n) - 1n || p.creator !== signer.publicKey)
      throw new Error("The saved setting could not be verified.");
    const [version, token, raw] = await Promise.all([readContract(contractId, "version"), readContract(contractId, "token"),
      readContract(contractId, "campaign", [sc.u64(BigInt(p.campaignId))])]);
    const campaign = parseCauseV1Campaign(raw);
    if (version !== 1 || token !== CONTRACTS.tokenXlmSac || canonicalJson(manageSnapshot(campaign)) !== canonicalJson(p.snapshot))
      throw new Error("Cause details changed. Refresh and review the setting again.");
    const checked = checkedManageCampaign(campaign, signer.publicKey, action, p.value);
    if (checked.before !== p.before) throw new Error("This cause setting changed. Refresh and try again.");
    const hash = preparedContractCallHashAs(signer.secret, intent.transactionXdr,
      { source: signer.publicKey, contractId, method: operation.method, args: checked.args, feeStroops: intent.feeStroops });
    await saveCauseV1Operation({ ownerId: intent.ownerId, campaignId: campaign.id, action: operation.action,
      transactionHash: hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops, payload: intent.payload });
    const submitted = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr,
      { source: signer.publicKey, contractId, method: operation.method, args: checked.args, feeStroops: intent.feeStroops });
    if (!submitted.ok) {
      if (submitted.pending) {
        await setCauseV1OperationStatus(intent.ownerId, hash, "pending");
        return { ok: false as const, pending: true as const, hash, link: txLink(hash),
          error: "Cause setting is still being confirmed. Do not submit it again." };
      }
      await setCauseV1OperationStatus(intent.ownerId, hash, "failed", { error: submitted.error.slice(0, 500) });
      return { ...fail(new Error(submitted.error)), hash, link: txLink(hash) };
    }
    const receipt = { campaignId: campaign.id, action: operation.action, value: p.value,
      transactionHash: submitted.hash, transactionLink: txLink(submitted.hash) };
    await setCauseV1OperationStatus(intent.ownerId, hash, "confirmed", receipt);
    return { ok: true as const, ...receipt, hash: submitted.hash, link: txLink(submitted.hash) };
  } catch (error) { return fail(error); }
}

export async function causeV1CheckManageAction(transactionHash: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const current = await readCauseV1Operation(wallet.ownerId, transactionHash);
    if (!["set_paused", "set_unlisted", "end"].includes(current.action)) throw new Error("This transaction is not a cause setting.");
    if (current.status === "confirmed") return { ok: true as const, receipt: current.receipt,
      hash: current.transaction_hash, link: txLink(current.transaction_hash) };
    if (current.status === "failed") return { ok: false as const, failed: true as const,
      error: "The cause setting transaction failed. Refresh settings before retrying.", hash: current.transaction_hash };
    const status = await submittedTransactionStatus(current.transaction_hash);
    if (!status.ok) {
      if (status.pending) {
        await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "pending");
        return { ok: false as const, pending: true as const, hash: current.transaction_hash,
          link: txLink(current.transaction_hash), error: "Cause setting is still being confirmed. Do not submit it again." };
      }
      await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "failed", { error: status.error.slice(0, 500) });
      return { ...fail(new Error(status.error)), failed: true as const, hash: current.transaction_hash };
    }
    const receipt = { campaignId: current.campaign_id, action: current.action, transactionHash: status.hash,
      transactionLink: txLink(status.hash) };
    await setCauseV1OperationStatus(wallet.ownerId, current.transaction_hash, "confirmed", receipt);
    return { ok: true as const, receipt, hash: status.hash, link: txLink(status.hash) };
  } catch (error) { return fail(error); }
}

export async function causeV1CancelManageAction(intentId: string, actionValue: unknown) {
  try { return { ok: await cancelConfirmationIntent(intentId, MANAGE_OPERATION[parseManageAction(actionValue)].intent) }; }
  catch { return { ok: false as const }; }
}

export async function causeV1ViewerState(campaignIdValue: unknown) {
  try {
    const wallet = await getConfirmationWallet();
    const contractId = causeCampaignV1Id();
    if (!contractId || typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
    const id = BigInt(campaignIdValue);
    const [rawCampaign, rawContribution] = await Promise.all([
      readContract(contractId, "campaign", [sc.u64(id)]),
      readContract(contractId, "contribution", [sc.u64(id), sc.addr(wallet.address)]),
    ]);
    const campaign = parseCauseV1Campaign(rawCampaign);
    const contribution = rawContribution && typeof rawContribution === "object" && !Array.isArray(rawContribution)
      ? rawContribution as Record<string, unknown> : null;
    if (campaign.id !== campaignIdValue || !contribution || typeof contribution.amount !== "bigint"
      || typeof contribution.net_amount !== "bigint" || typeof contribution.refunded !== "boolean"
      || !Array.isArray(contribution.stages) || !Array.isArray(contribution.gross_stages)
      || contribution.stages.length !== campaign.stages.length || contribution.gross_stages.length !== campaign.stages.length
      || !contribution.stages.every(value => typeof value === "bigint")
      || !contribution.gross_stages.every(value => typeof value === "bigint")) throw new Error("Cause contribution data is unavailable.");
    let rating: number | null = null;
    if (campaign.currentStage < campaign.stages.length) {
      const rawRating = await readContract(contractId, "rating", [sc.u64(id), sc.u32(campaign.currentStage), sc.addr(wallet.address)]);
      if (rawRating !== null) {
        if (!rawRating || typeof rawRating !== "object" || Array.isArray(rawRating)
          || typeof (rawRating as Record<string, unknown>).stars !== "number") throw new Error("Cause rating data is unavailable.");
        rating = (rawRating as Record<string, unknown>).stars as number;
      }
    }
    return { ok: true as const, viewer: { address: wallet.address, isOrganizer: wallet.address === campaign.config.creator,
      grossDonatedStroops: contribution.amount.toString(), netDonatedStroops: contribution.net_amount.toString(),
      stageDonationsStroops: (contribution.stages as bigint[]).map(value => value.toString()),
      refunded: contribution.refunded, currentStageRating: rating,
      canRate: campaign.state === "InReview" && !contribution.refunded && (contribution.stages as bigint[])[campaign.currentStage] > 0n && rating === null } };
  } catch {
    return { ok: true as const, viewer: null };
  }
}

export async function causeV1SignedInState() {
  const account = await readAccountWallet();
  return { ok: true as const, signedIn: account.ok || account.code === "no_wallet",
    available: account.ok || account.code === "no_wallet" || account.code === "guest" };
}

export async function causeV1ReconcilePublish(ownerId: unknown, draftId: unknown, contractIdValue?: unknown): Promise<PublishResult> {
  const contractId = contractIdValue === undefined ? causeCampaignV1Id() : contractIdValue;
  // A Cause v2-WASM launch is reconciled on the contract its own draft row names [C1] (causeV2ReconcilePublish).
  if (contractId !== causeCampaignV1Id() && causeV2DeploymentByContract(contractId)) return causeV2ReconcilePublish(ownerId, draftId);
  try {
    if (typeof contractId !== "string" || contractId !== causeCampaignV1Id()) throw new Error("Cause deployment is not configured.");
    return await reconcilePublishOn(ownerId, draftId, contractId);
  } catch (error) { return fail(error); }
}

/** Long past the two minutes a reviewed launch is valid for, by the network's own clock: it can never land any more. */
const LAUNCH_EXPIRED_SECONDS = 600;
const LAUNCH_SCAN_PAGES = 25;

/**
 * How a launch ended that the RPC does not know by its hash: one that never landed, or one it forgot after a few days.
 * The contract never forgets, and no other cause carries this draft's metadata hash (its JSON names the draft). Null
 * while the launch may still land, or when that could not be read: then it stays "still being confirmed".
 */
async function expiredLaunch(draft: Extract<Awaited<ReturnType<typeof readSubmittedCauseV1Draft>>, { ok: true }>): Promise<{ campaignId: string | null } | null> {
  if (!causeV2DeploymentByContract(draft.contractId)) return null;
  try {
    const seen = await readTransactionForReceipt(draft.transactionHash);
    if (seen?.status !== "NOT_FOUND" || !(seen.latestLedgerCloseTime > draft.sentAt + LAUNCH_EXPIRED_SECONDS)) return null;
    // ponytail: reads at most 500 causes, newest first; a launch behind more than that stays "still being confirmed".
    for (let before = "0", page = 0; page < LAUNCH_SCAN_PAGES; page++) {
      const { causes, nextBefore } = parseCauseV2OwnedCampaignPage(
        await readContract(draft.contractId, "campaigns", [sc.u64(BigInt(before)), sc.u32(20)]), draft.creatorWallet, before);
      const cause = causes.find(item => item.metadataHash === draft.metadataHash);
      if (cause || !nextBefore) return { campaignId: cause?.id ?? null };
      before = nextBefore;
    }
  } catch { /* Not read: the launch stays "still being confirmed". */ }
  return null;
}

/** Reconcile a submitted launch by its saved hash on `contractId`, the draft row's own. Never resubmits. */
async function reconcilePublishOn(ownerId: unknown, draftId: unknown, contractId: string): Promise<PublishResult> {
  const draft = await readSubmittedCauseV1Draft(ownerId, draftId, contractId);
  if (!draft.ok) throw new Error(draft.error);
  const result = await submittedTransactionStatus(draft.transactionHash);
  const hash = result.hash ?? draft.transactionHash, link = txLink(hash);
  const pending = (error: string) => ({ ok: false as const, pending: true as const, hash, link, error });
  const expired = !result.ok && result.pending ? await expiredLaunch(draft) : null;
  if (!result.ok && result.pending && !expired) return pending(LAUNCH_PENDING);
  const campaignId = result.ok ? String(result.value) : expired?.campaignId ?? null;
  if (campaignId === null) {
    // Until the row says "failed" its draft cannot go on, so an unsaved failure is asked for again.
    if (!await markCauseV1Failed(draft.ownerId, draft.draftId, draft.transactionHash, contractId)) return pending(LAUNCH_PENDING);
    return { ...fail(new Error(expired || result.ok ? LAUNCH_FAILED : result.error)), hash, link };
  }
  const published = await completePublishedCause(draft.ownerId, draft.contractId, {
    draftId: draft.draftId, creatorWallet: draft.creatorWallet, metadataHash: draft.metadataHash,
    beneficiaryWallet: typeof draft.beneficiaryWallet === "string" ? draft.beneficiaryWallet : null,
  }, campaignId, hash);
  if (!published.ok) return pending(published.error);
  return { ok: true as const, campaignId, ...launchedRoute(draft.contractId, campaignId), hash, link, draftId: draft.draftId };
}

export async function causeV1CancelPublish(intentId: string, contractIdValue?: unknown) {
  const contractId = contractIdValue === undefined ? causeCampaignV1Id() : contractIdValue;
  const action = contractId !== causeCampaignV1Id() && causeV2DeploymentByContract(contractId) ? "cause_v2_create" : "cause_v1_create";
  try { return { ok: await cancelConfirmationIntent(intentId, action) }; }
  catch { return { ok: false as const }; }
}

// Versioned v2 names keep the client adapter explicit while sharing the exact organizer wizard and confirmation
// behavior with the legacy v1 flow. They serve every Cause v2-WASM deployment: `contractIdValue` is the deployment the
// /create page resolved for this account (currentCauseDeployment: Cause v2 while the USDC rollout is off, v3 for a
// preview owner). Left out (an older open page), it is Cause v2, as before. Draft writes go only to the deployment this
// account creates on (draftWriteRefused, DESIGN §1.3); reads accept any pinned deployment the owner has a draft on.
const causeV2Contract = (value: unknown) => value === undefined ? causeCampaignV2Id() : value;

export async function causeV2Session() { return causeV1Session(); }
export async function causeV2SaveDraft(ownerId: unknown, draftId: unknown, form: unknown, contractIdValue?: unknown) {
  const contractId = causeV2Contract(contractIdValue);
  return draftWriteRefused(ownerId, contractId) ?? saveCauseV1Draft(ownerId, draftId, form, contractId);
}
export async function causeV2ReadDraft(ownerId: unknown, draftId: unknown, contractIdValue?: unknown) {
  const contractId = causeV2Contract(contractIdValue);
  const draft = await readOwnedCauseV1Draft(ownerId, draftId, contractId);
  if (draft.ok) return draft;
  // The link may name a draft started on a deployment this account created on before [C23].
  return (await resumedCauseDraft(ownerId, contractId, String(draftId))) ?? draft;
}
export async function causeV2ReadLatestDraft(ownerId: unknown, contractIdValue?: unknown) {
  const contractId = causeV2Contract(contractIdValue);
  // The empty form Create keeps on this deployment does not hide an earlier draft: both are read, at once.
  const [latest, resumed] = await Promise.all([readLatestOwnedCauseV1Draft(ownerId, contractId), resumedCauseDraft(ownerId, contractId, null)]);
  return latest.ok && latest.draft?.status !== "submitted" && resumed ? { ok: true as const, draft: resumed } : latest;
}
export async function causeV2CreateUploadTickets(ownerId: unknown, draftId: unknown,
  publicFiles: unknown, proofFiles: unknown, publicAcknowledged: unknown, contractIdValue?: unknown) {
  const contractId = causeV2Contract(contractIdValue);
  return draftWriteRefused(ownerId, contractId)
    ?? createCauseV1UploadTickets(ownerId, draftId, publicFiles, proofFiles, publicAcknowledged, contractId);
}
/** K7: the partner NGO logo picked in Create, re-encoded and stored for this draft (FormData field "logo"). */
export async function causeV2UploadPartnerLogo(ownerId: unknown, draftId: unknown, data: FormData, contractIdValue?: unknown) {
  const contractId = causeV2Contract(contractIdValue);
  return draftWriteRefused(ownerId, contractId) ?? uploadCauseV1PartnerLogo(ownerId, draftId, data, contractId);
}
export async function causeV2FinalizeMedia(ownerId: unknown, draftId: unknown, coverIndex: unknown, contractIdValue?: unknown) {
  const contractId = causeV2Contract(contractIdValue);
  return draftWriteRefused(ownerId, contractId) ?? finalizeCauseV1Media(ownerId, draftId, coverIndex, contractId);
}
export async function causeV2PreparePublish(ownerId: unknown, draftId: unknown, contractIdValue?: unknown) {
  return causeV1PreparePublish(ownerId, draftId, causeV2Contract(contractIdValue));
}
/**
 * [C1] Confirm a Cause v2-WASM launch on the contract its own review names (`causeV2DeploymentByContract(p?.contractId)`),
 * never "current" or the page's, with the archive closure checked again: a Cause v2 launch reviewed before this account
 * switched to USDC is refused, and a USDC one goes to the USDC contract.
 */
export async function causeV2ConfirmPublish(intentId: string): Promise<PublishResult> {
  try {
    const intent = await consumeConfirmationIntent(intentId, "cause_v2_create");
    const p = intent.payload && typeof intent.payload === "object" && !Array.isArray(intent.payload)
      ? intent.payload as Record<string, unknown> : null;
    const deployment = causeV2DeploymentByContract(p?.contractId);
    if (!deployment?.contractId) throw new Error("The saved cause launch is invalid.");
    refuseCreateElsewhere(deployment, intent.ownerId);
    return await submitPublish(intent, deployment.contractId, deploymentTarget(deployment));
  } catch (error) { return fail(error); }
}
/** [C1] Reconcile on the contract the owner's draft row names (any pinned Cause v2-WASM one), never "current". */
export async function causeV2ReconcilePublish(ownerId: unknown, draftId: unknown): Promise<PublishResult> {
  try {
    const contractId = await findOwnedCauseV2DraftContract(ownerId, draftId);
    if (!contractId.ok) throw new Error(contractId.error);
    return await reconcilePublishOn(ownerId, draftId, contractId.contractId);
  } catch (error) { return fail(error); }
}
export async function causeV2CancelPublish(intentId: string) {
  try { return { ok: await cancelConfirmationIntent(intentId, "cause_v2_create") }; }
  catch { return { ok: false as const }; }
}

/** Where an unfinished draft may come from, newest first. Cause v1 kept its drafts in a table and wizard of its own. */
const DRAFT_DEPLOYMENTS = ["v5", "v4", "v3", "v2"] as const;
/** A launch sent longer ago than this is not one its organizer is waiting for on the screen. */
const LAUNCH_LEFT_MS = 86_400_000;

/**
 * [C23] Resume after this account starts creating on a newer deployment (USDC, K14, Cause v5): its earlier draft is never
 * deleted. A `draft`, `media_uploaded`, `prepared` or `failed` one is copied to a draft of the current deployment (the old
 * row stays as it is), and that copy is what the wizard continues. A `prepared` review or a failed launch can no longer be
 * confirmed on the earlier deployment ([C1] refuses it), so its form and verified files move on with the copy. A
 * `submitted` one is returned as it is, so the screen reconciles it on its own contract first (causeV2ReconcilePublish
 * uses the row's contract): a launch in flight is never duplicated on the new deployment. One nobody came back to for a
 * day is reconciled here first: Stellar knows by then how it ended, so Create goes on from that, not from the wait.
 *
 * One copy per source, ever: the copy's draft id is derived from the source's (copyCauseV2DraftToDeployment), so a draft
 * that was continued is not offered any more, also once its copy launched, and a link that names it opens that copy (or
 * the launched cause). Null when there is nothing to resume, or when `contractId` is not where this account creates.
 */
async function resumedCauseDraft(ownerId: unknown, contractId: unknown, draftId: string | null) {
  try {
    const target = causeDeploymentByContract(contractId);
    if (!target?.contractId || target.key === "v1" || typeof ownerId !== "string" || currentCauseDeployment(ownerId).contractId !== target.contractId) return null;
    const earlier = DRAFT_DEPLOYMENTS.slice(DRAFT_DEPLOYMENTS.indexOf(target.key) + 1).flatMap(key => causeDeployment(key)?.contractId ?? []);
    if (!earlier.length) return null;
    const read = () => readEarlierCauseDraft(ownerId, [target.contractId!, ...earlier], draftId);
    let found = await read();
    if (draftId === null && found?.status === "submitted" && Date.now() - found.at > LAUNCH_LEFT_MS) {
      const ended = await causeV2ReconcilePublish(ownerId, found.draftId);
      if (ended.ok || !ended.pending) found = await read();
    }
    if (!found) return null;
    let from = found;
    if (found.contractId !== target.contractId && found.status !== "submitted" && found.status !== "published") {
      const copied = await copyCauseV2DraftToDeployment(ownerId, found.draftId, found.contractId, target.contractId);
      if (!copied.ok) return null;
      from = { ...found, draftId: copied.draftId, contractId: target.contractId };
    }
    const draft = await readOwnedCauseV1Draft(ownerId, from.draftId, from.contractId);
    if (!draft.ok) return null;
    return from.contractId === target.contractId ? draft : { ...draft, contractId: from.contractId, routeKey: causeDeploymentByContract(from.contractId)?.key };
  } catch { return null; }
}
