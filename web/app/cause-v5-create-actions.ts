"use server";

import { StrKey } from "@stellar/stellar-sdk";
import { causeV2TestnetKycWaiverEnabled } from "@/lib/server/causeCampaignV2";
import { readCauseV5, verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { requireCauseDeployment } from "@/lib/server/causeDeployments";
import { KYC_BEFORE_LAUNCH, kycReady, refuseLaunchWithoutKyc } from "@/lib/server/causeKyc";
import { markCauseV1Failed, markCauseV1Submitted, readCauseV1PublishDraft, savePreparedCauseV1Metadata } from "@/lib/server/causeV1Drafts";
import { contractClock, createArgs, requirePermitKey, signCreatePermit, type CauseV5Permit } from "@/lib/server/causeV5Attestation";
import { LAUNCH_FAILED, LAUNCH_PENDING, launchMetadata, LaunchRefusal, launchTerms, onlyOwnKey, publishLaunch, readLaunch, settleLaunch,
  type CauseV5LaunchResult, type LaunchRow } from "@/lib/server/causeV5Launch";
import { causeV5Failure, consumedReview, networkFeeRefused, record } from "@/lib/server/causeV5Request";
import { causeV5CreateFor, causeV5Phase } from "@/lib/server/causeV5Rollout";
import { causeWalletForDraft } from "@/lib/server/causeWallet";
import { cancelConfirmationIntent, createConfirmationIntent, getConfirmationWallet, TOO_MANY_REVIEWS, type ConfirmationWallet } from "@/lib/server/confirmationIntent";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { CONTRACTS, prepareContractCallAs, preparedContractCallHashAs, prewarmSubmission, readContract, sc, submitPreparedContractCallAs, txLink } from "@/lib/server/stellar";
import { getConfirmSigning } from "@/lib/server/userWallet";

/*
 * Launch a Cause v5 cause from a saved draft (the drafts and photos themselves are saved by app/cause-v1-actions.ts, as
 * for every cause). Prepare, Confirm and "check again" answer in the shapes the Create wizard already reads. A draft is
 * launched once: its hash is saved before it is sent, and from then on only Stellar says what became of it.
 */

export type CauseV5LaunchReview = { ok: true; intentId: string; draftId: string; metadataHash: string; feeStroops: string; expiresAt: string; summary: string;
  launch: { asset: "USDC"; title: string; payout: string; goalCents: number; organizerFeeBps: number; networkFeeStroops: string; payoutNote: null } };
export type CauseV5LaunchError = { ok: false; pending?: undefined; error: string };

const UNAVAILABLE = "The cause could not be launched right now. Nothing was published. Try again.";
/** After a launch was sent, a read that fails says nothing about it: never "nothing was published". */
const UNCHECKED = "This launch could not be checked right now. Check it again in a moment.";
const CHANGED = "Cause launch details changed. Review the launch again.";

function launchError(error: unknown, unknown = UNAVAILABLE): CauseV5LaunchError {
  const message = error instanceof Error ? error.message : "";
  // Signing in, setting up a wallet, the identity check, the network fee and the review limit already have their own sentences.
  const known = error instanceof LaunchRefusal || message === KYC_BEFORE_LAUNCH || networkFeeRefused(message) || message === TOO_MANY_REVIEWS || record(error) && ["guest", "no_wallet"].includes(String(error.code));
  if (known) return { ok: false, error: message };
  return { ok: false, error: causeV5Failure(error).code === "expired" ? CHANGED : unknown };
}

async function organizer(ownerId: unknown): Promise<ConfirmationWallet> {
  const wallet = await getConfirmationWallet("Sign in to start a cause.");
  if (ownerId !== wallet.ownerId) throw new LaunchRefusal("Your account changed. Refresh and try again.");
  return wallet;
}

async function ownLaunch(wallet: { ownerId: string; address: string }, draftId: unknown): Promise<LaunchRow> {
  const row = await readLaunch(wallet.ownerId, draftId);
  if (row?.wallet !== wallet.address) throw new LaunchRefusal("The cause draft could not be found. Start again.");
  return row;
}

/** The landing counts its causes and organizers again once a launch is public. */
function told(result: CauseV5LaunchResult): CauseV5LaunchResult {
  if (result.ok) refreshLandingStatsAfter();
  return result;
}

/** Only a launch that was sent has a cause wallet to look for; asking for one here would make it. */
async function settle(row: LaunchRow, running = false): Promise<CauseV5LaunchResult> {
  if (!row.hash) throw new LaunchRefusal(running ? LAUNCH_PENDING : "There is no pending cause launch to check.");
  const result = await settleLaunch(row, (await causeWalletForDraft(row)).publicKey);
  return row.status === "published" ? result : told(result);
}

/** The server signs this cause's withdrawals, proofs and claims, so the wallet must answer to its own key alone. */
async function refuseSharedWallet(address: string): Promise<void> {
  const ownKey = await onlyOwnKey(address);
  if (ownKey === null) throw new Error("The organizer's account could not be read.");
  if (!ownKey) throw new LaunchRefusal("This wallet signs with a passkey or another key, so it can't run a cause yet.");
}

/** The organizer's @username must be this wallet's own: it is the name donors see on the cause. */
async function refuseForeignName(username: string, address: string): Promise<void> {
  const [holder, name] = await Promise.all([readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(username)]), readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(address)])]);
  if (holder !== address || name !== username) throw new LaunchRefusal("The username on this cause must belong to your signed-in Salapi wallet.");
}

export async function causeV5PrepareCreate(ownerId: unknown, draftId: unknown): Promise<CauseV5LaunchReview | CauseV5LaunchError> {
  try {
    const wallet = await organizer(ownerId);
    if (!causeV5CreateFor(wallet.ownerId)) throw new LaunchRefusal("This kind of cause is not available for your account yet.");
    // Approved by the identity check once one is connected; until then only the explicit Testnet waiver lets a cause start.
    await refuseLaunchWithoutKyc(wallet);
    const testnetWaiver = !kycReady();
    if (testnetWaiver && !causeV2TestnetKycWaiverEnabled(requireCauseDeployment("v5"))) throw new LaunchRefusal(KYC_BEFORE_LAUNCH);
    const { contractId, attestor } = await verifiedCauseV5();
    const row = await ownLaunch(wallet, draftId);
    if (row.status === "published") throw new LaunchRefusal("This cause is already live.");
    // Whatever the draft says now, a launch that was sent is settled first, so one draft never becomes two causes.
    if (row.hash && row.status !== "failed") {
      const earlier = await settle(row);
      if (earlier.ok || earlier.pending) throw new LaunchRefusal(earlier.ok ? "This cause is already live." : LAUNCH_PENDING);
    }
    const draft = await readCauseV1PublishDraft(wallet.ownerId, row.draftId, contractId);
    if (!draft.ok) throw new LaunchRefusal(draft.error);
    const [now] = await Promise.all([contractClock(contractId), refuseSharedWallet(wallet.address), refuseForeignName(draft.formData.payout, wallet.address)]);
    const launchTo = (causeWallet: string) => {
      const { json, hash } = launchMetadata(draft, causeWallet, now);
      return { json, hash, terms: launchTerms(json, hash, contractId, testnetWaiver) };
    };
    // Tried first with an address that stands in for the wallet: an account with a cause wallet cannot be deleted, so a
    // launch refused for any reason must not leave one behind.
    launchTo(StrKey.encodeEd25519PublicKey(Buffer.from(attestor, "hex")));
    requirePermitKey(attestor);
    const { publicKey: causeWallet } = await causeWalletForDraft(row);
    const { json, hash, terms } = launchTo(causeWallet);
    const saved = await savePreparedCauseV1Metadata(wallet.ownerId, row.draftId, wallet.address, json, hash, contractId);
    if (!saved.ok) throw new LaunchRefusal(saved.error);
    const permit = signCreatePermit(terms, attestor, now);
    const prepared = await prepareContractCallAs(wallet.address, contractId, "create", createArgs(terms, permit));
    const intent = await createConfirmationIntent({ action: "cause_v5_create", expectedWallet: wallet, transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops,
      payload: { kind: "cause_v5_create", draftId: row.draftId, contractId, metadataHash: hash, causeWallet, testnetWaiver, permit } });
    const { title, payout, goalCents, organizerFeeBps } = draft.formData;
    return { ok: true, intentId: intent.id, draftId: row.draftId, metadataHash: hash, feeStroops: intent.feeStroops, expiresAt: intent.expiresAt,
      summary: `Launch “${title}” in USDC. Organizer fee: ${organizerFeeBps / 100}%.`,
      launch: { asset: "USDC", title, payout, goalCents, organizerFeeBps, networkFeeStroops: intent.feeStroops, payoutNote: null } };
  } catch (error) { return launchError(error); }
}

export async function causeV5ConfirmCreate(intentId: string): Promise<CauseV5LaunchResult> {
  let unknown = UNAVAILABLE;
  try {
    const intent = await consumedReview(intentId, "cause_v5_create");
    const review = record(intent.payload) ? intent.payload : {}, owner = { ownerId: intent.ownerId, address: intent.walletAddress };
    if (intent.used) unknown = UNCHECKED;
    const row = await ownLaunch(owner, review.draftId);
    // Confirm sent again, or its answer lost: say what that launch did.
    if (intent.used) return await settle(row, intent.running);
    const { contractId } = await verifiedCauseV5();
    if (!causeV5CreateFor(intent.ownerId)) throw new LaunchRefusal("This kind of cause is not available for your account yet.");
    const { publicKey, signing } = await getConfirmSigning(intent);
    prewarmSubmission();
    const draft = await readCauseV1PublishDraft(intent.ownerId, row.draftId, contractId);
    if (!draft.ok) throw new LaunchRefusal(draft.error);
    if (draft.status !== "prepared" || !draft.metadataJson || draft.metadataHash === null || review.metadataHash !== draft.metadataHash || review.contractId !== contractId
      || typeof review.testnetWaiver !== "boolean" || !record(review.permit)) throw new LaunchRefusal(CHANGED);
    const terms = launchTerms(draft.metadataJson, draft.metadataHash, contractId, review.testnetWaiver);
    if (publicKey !== intent.walletAddress || terms.creator !== publicKey || terms.causeWallet !== review.causeWallet) throw new LaunchRefusal(CHANGED);
    const expected = { source: publicKey, contractId, method: "create", args: createArgs(terms, review.permit as CauseV5Permit), feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(signing, intent.transactionXdr, expected);
    await refuseSharedWallet(publicKey);
    // Only a prepared draft becomes a submitted one, so of two Confirms at once one stops here.
    const marked = await markCauseV1Submitted(intent.ownerId, row.draftId, draft.metadataHash, hash, contractId);
    if (!marked.ok) throw new LaunchRefusal(marked.error);
    // From here the cause may exist, so an unknown outcome is always "still being checked".
    try {
      const sent = await submitPreparedContractCallAs(signing, intent.transactionXdr, expected);
      if (sent.ok && typeof sent.value === "bigint") {
        const cause = await readCauseV5(sent.value);
        if (cause) return told(await publishLaunch({ ...row, metadataHash: draft.metadataHash }, hash, cause.campaign));
      } else if (!sent.ok && !sent.pending) {
        await markCauseV1Failed(intent.ownerId, row.draftId, hash, contractId);
        return { ok: false, error: networkFeeRefused(sent.error) ? sent.error : LAUNCH_FAILED };
      }
    } catch (error) { causeV5Failure(error); }
    return { ok: false, pending: true, hash, link: txLink(hash), error: LAUNCH_PENDING };
  } catch (error) { return launchError(error, unknown); }
}

export async function causeV5ReconcileCreate(ownerId: unknown, draftId: unknown): Promise<CauseV5LaunchResult> {
  try {
    const wallet = await organizer(ownerId);
    if (causeV5Phase() === "off") throw new LaunchRefusal("There is no pending cause launch to check.");
    return await settle(await ownLaunch(wallet, draftId));
  } catch (error) { return launchError(error, UNCHECKED); }
}

export async function causeV5CancelCreate(intentId: string): Promise<{ ok: boolean }> {
  try { return { ok: causeV5Phase() !== "off" && await cancelConfirmationIntent(intentId, "cause_v5_create") }; }
  catch { return { ok: false }; }
}
