"use server";

import { CAUSE_V5_SETTINGS, editBlock, settingBlock, settingHolds, type CauseV5SettingChange } from "@/lib/cause-v5-settings";
import type { CauseV5EditInput, CauseV5Failure, CauseV5ViewResult } from "@/lib/cause-v5-view";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { CauseV5Refusal } from "@/lib/cause-v5-withdrawal";
import { discardCauseV1CoverEditAsset, publishCauseV1CoverEdit, readOwnedPublishedCauseV1Metadata } from "@/lib/server/causeV1Drafts";
import { coverOf, editCall, typedEdit, type CauseV5Edit } from "@/lib/server/causeV5Edit";
import { saveOrganizerStep, sendOrganizerStep, settingOpen } from "@/lib/server/causeV5Operations";
import { causeV5Failure as failure, consumedReview, record } from "@/lib/server/causeV5Request";
import { failureOn, latest, nowSeconds, readOrganizerCause } from "@/lib/server/causeV5Views";
import { createConfirmationIntent } from "@/lib/server/confirmationIntent";
import { prepareContractCallAs, preparedContractCallHashAs, sc } from "@/lib/server/stellar";
import { getConfirmSigning } from "@/lib/server/userWallet";

/*
 * An organizer's settings on their own Cause v5 cause: stop donations and take them again, hide the cause and show it, end
 * it for good, and in its first 15 minutes change its title, goal, story and cover. Every action signs in, checks the organizer and reads the contract again itself. A change is saved with
 * its hash before it is submitted; one nobody saw land is only looked up.
 */

const isChange = (value: unknown): value is CauseV5SettingChange => typeof value === "string" && Object.hasOwn(CAUSE_V5_SETTINGS, value);

/** The organizer's cause and the call for this change, refused when the contract would refuse it, or when the cause already
 *  stands so. */
async function settingCall(routeId: unknown, change: unknown) {
  if (!isChange(change)) throw new CauseV5Refusal("not_found");
  const { method, value } = CAUSE_V5_SETTINGS[change];
  const cause = await readOrganizerCause(routeId), { campaign, wallet } = cause;
  const block = settingBlock(campaign, method === "set_unlisted" ? "listing" : "donations", cause.passkey);
  if (block) throw new CauseV5Refusal(block);
  if (await settingOpen(wallet.ownerId, cause.contractId, campaign.id, nowSeconds())) throw new CauseV5Refusal("checking");
  if (settingHolds(campaign, change)) throw new CauseV5Refusal("expired");
  return { cause, call: { method, args: [sc.u64(campaign.id), ...(value === null ? [] : [sc.bool(value)])] } };
}

/** The organizer's cause while its words, goal and cover may still change. */
async function editableCause(routeId: unknown) {
  const cause = await readOrganizerCause(routeId), { campaign, wallet, contractId } = cause;
  const block = editBlock(campaign, nowSeconds(), cause.passkey);
  if (block) throw new CauseV5Refusal(block);
  if (await settingOpen(wallet.ownerId, contractId, campaign.id, nowSeconds())) throw new CauseV5Refusal("checking");
  return cause;
}

const callOf = async (cause: Awaited<ReturnType<typeof editableCause>>, edit: CauseV5Edit) =>
  editCall({ ownerId: cause.wallet.ownerId, contractId: cause.contractId, campaign: cause.campaign }, edit);

async function reviewEdit(routeId: string, cause: Awaited<ReturnType<typeof editableCause>>, edit: CauseV5Edit) {
  const { wallet, contractId } = cause, call = await callOf(cause, edit);
  const prepared = await prepareContractCallAs(wallet.address, contractId, call.method, call.args);
  // Only what changes is saved with the review: the whole text may be larger than a review can hold.
  const intent = await createConfirmationIntent({ action: "cause_v5_setting", payload: { routeId, contractId, edit, ...(call.words ? { newHash: call.words.newHash } : {}) },
    transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
  return { ok: true as const, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt) };
}

export async function causeV5PrepareEdit(routeId: string, input: CauseV5EditInput): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure> {
  try { return await reviewEdit(routeId, await editableCause(routeId), typedEdit(input)); }
  catch (error) { return failureOn(routeId, error); }
}

/** A new cover. Its photo is in the public bucket before the review, on an address nobody is given, and is removed again when the
 *  edit is refused. */
export async function causeV5PrepareCover(form: FormData): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure> {
  const routeId = form instanceof FormData ? form.get("routeId") : null, photo = form instanceof FormData ? form.get("photo") : null;
  if (typeof routeId !== "string") return failure(new CauseV5Refusal("not_found"));
  let discard: (() => Promise<unknown>) | null = null;
  try {
    const cause = await editableCause(routeId), { wallet: { ownerId }, contractId } = cause, id = cause.campaign.id.toString();
    if (!(photo instanceof File)) throw new CauseV5Refusal("invalid_photos");
    const stored = await readOwnedPublishedCauseV1Metadata(ownerId, id, contractId);
    if (!stored.ok) throw new Error(stored.error);
    const made = await publishCauseV1CoverEdit(ownerId, id, stored.draftId, photo, contractId);
    if (!made.ok) throw new CauseV5Refusal("invalid_photos");
    discard = () => discardCauseV1CoverEditAsset(ownerId, id, made.newCoverPath, contractId);
    const cover = made.media.find(item => item.path === made.newCoverPath);
    if (!cover) throw new Error("The new cover could not be verified.");
    return await reviewEdit(routeId, cause, { cover });
  } catch (error) {
    await discard?.();
    return failureOn(routeId, error);
  }
}

/** The call a review was for, built again from the cause as it is now. */
async function reviewedCall(routeId: string, review: Record<string, unknown>) {
  if (!record(review.edit)) return settingCall(routeId, review.change);
  const cause = await editableCause(routeId), call = await callOf(cause, review.edit as CauseV5Edit);
  // Another edit landed in between, so this one was reviewed on an older text.
  if (call.words && call.words.newHash !== review.newHash) throw new CauseV5Refusal("expired");
  return { cause, call };
}

export async function causeV5PrepareSetting(routeId: string, change: CauseV5SettingChange): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure> {
  try {
    const { cause: { wallet, contractId }, call } = await settingCall(routeId, change);
    const prepared = await prepareContractCallAs(wallet.address, contractId, call.method, call.args);
    const intent = await createConfirmationIntent({ action: "cause_v5_setting", payload: { routeId, contractId, change },
      transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt) };
  } catch (error) { return failureOn(routeId, error); }
}

export async function causeV5ConfirmSetting(intentId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined, unusedCover: (() => Promise<unknown>) | null = null;
  try {
    const intent = await consumedReview(intentId, "cause_v5_setting");
    const review = record(intent.payload) ? intent.payload : {};
    if (typeof review.routeId !== "string") throw new CauseV5Refusal("expired");
    routeId = review.routeId;
    // The first Confirm may have sent it, and the screen looks up what became of it.
    if (intent.used) throw new CauseV5Refusal("checking");
    const cover = coverOf(review.edit), id = causeV5RouteId(routeId)?.id.toString();
    if (cover) unusedCover = () => discardCauseV1CoverEditAsset(intent.ownerId, id, cover.path, review.contractId);
    const { cause: { wallet, contractId, campaign }, call } = await reviewedCall(routeId, review);
    if (wallet.address !== intent.walletAddress || contractId !== review.contractId) throw new CauseV5Refusal("expired");
    const { signing } = await getConfirmSigning(intent);
    const words = "words" in call ? call.words : undefined;
    const expected = { source: wallet.address, contractId, feeStroops: intent.feeStroops, method: call.method, args: call.args };
    const step = await saveOrganizerStep({ ownerId: wallet.ownerId, walletAddress: wallet.address, contractId, campaign, action: call.method, words,
      hash: preparedContractCallHashAs(signing, intent.transactionXdr, expected), transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops });
    // On record from here, so what becomes of the step decides about its photo.
    unusedCover = null;
    await sendOrganizerStep(step, signing, intent.transactionXdr, expected);
    return await latest(routeId).catch(() => ({ ok: false as const, code: "checking" as const }));
  } catch (error) {
    await unusedCover?.();
    return routeId ? failureOn(routeId, error) : failure(error);
  }
}

export async function causeV5CheckSetting(routeId: string): Promise<CauseV5ViewResult> {
  try {
    const { wallet, contractId, campaign } = await readOrganizerCause(routeId);
    if (await settingOpen(wallet.ownerId, contractId, campaign.id, nowSeconds())) throw new CauseV5Refusal("checking");
    return await latest(routeId);
  } catch (error) { return failureOn(routeId, error); }
}
