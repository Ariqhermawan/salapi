"use server";

import { CAUSE_V5_SETTINGS, settingBlock, settingHolds, type CauseV5SettingChange } from "@/lib/cause-v5-settings";
import type { CauseV5Failure, CauseV5ViewResult } from "@/lib/cause-v5-view";
import { CauseV5Refusal } from "@/lib/cause-v5-withdrawal";
import { saveOrganizerStep, sendOrganizerStep, settingOpen } from "@/lib/server/causeV5Operations";
import { causeV5Failure as failure, consumedReview, record } from "@/lib/server/causeV5Request";
import { failureOn, latest, nowSeconds, readOrganizerCause } from "@/lib/server/causeV5Views";
import { createConfirmationIntent } from "@/lib/server/confirmationIntent";
import { prepareContractCallAs, preparedContractCallHashAs, sc } from "@/lib/server/stellar";
import { getConfirmSigning } from "@/lib/server/userWallet";

/*
 * An organizer's settings on their own Cause v5 cause: stop donations and take them again, hide the cause and show it, end
 * it for good. Every action signs in, checks the organizer and reads the contract again itself. A change is saved with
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
  let routeId: string | undefined;
  try {
    const intent = await consumedReview(intentId, "cause_v5_setting");
    const review = record(intent.payload) ? intent.payload : {};
    if (typeof review.routeId !== "string") throw new CauseV5Refusal("expired");
    routeId = review.routeId;
    // The first Confirm may have sent it, and the screen looks up what became of it.
    if (intent.used) throw new CauseV5Refusal("checking");
    const { cause: { wallet, contractId, campaign }, call } = await settingCall(routeId, review.change);
    if (wallet.address !== intent.walletAddress || contractId !== review.contractId) throw new CauseV5Refusal("expired");
    const { signing } = await getConfirmSigning(intent);
    const expected = { source: wallet.address, contractId, feeStroops: intent.feeStroops, ...call };
    const step = await saveOrganizerStep({ ownerId: wallet.ownerId, walletAddress: wallet.address, contractId, campaign, action: call.method,
      hash: preparedContractCallHashAs(signing, intent.transactionXdr, expected), transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops });
    await sendOrganizerStep(step, signing, intent.transactionXdr, expected);
    return await latest(routeId).catch(() => ({ ok: false as const, code: "checking" as const }));
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5CheckSetting(routeId: string): Promise<CauseV5ViewResult> {
  try {
    const { wallet, contractId, campaign } = await readOrganizerCause(routeId);
    if (await settingOpen(wallet.ownerId, contractId, campaign.id, nowSeconds())) throw new CauseV5Refusal("checking");
    return await latest(routeId);
  } catch (error) { return failureOn(routeId, error); }
}
