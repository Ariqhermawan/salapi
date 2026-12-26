"use server";

import { causeV5RouteId } from "@/lib/cause-deployment";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import type { CauseV5Gift, CauseV5GiftCode, CauseV5GiftFailure, CauseV5GiftInput, CauseV5GiftResult, CauseV5GiftReview } from "@/lib/cause-v5-view";
import { tipSplit } from "@/lib/cause-v5-money";
import { readAccountBalances } from "@/lib/server/accountSpending";
import { causeV5FeeWalletsReady, readCauseV5, verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeHeld, stoppedNow } from "@/lib/server/causeControls";
import { closeGift, donorTotal, earlierGift, giftFigures, readGift, saveGift, settleGift } from "@/lib/server/causeV5Gifts";
import { causeV5Failure, consumedReview, networkFeeRefused, record } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { nowSeconds } from "@/lib/server/causeV5Views";
import { recordCauseV2DonorDisplay } from "@/lib/server/causeV2Activity";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { cancelConfirmationIntent, createConfirmationIntent, getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { prepareContractCallAs, preparedContractCallHashAs, prewarmSubmission, sc, submitPreparedContractCallAs } from "@/lib/server/stellar";
import { getConfirmSigning } from "@/lib/server/userWallet";
import { NETWORK_FEE_ESTIMATE_STROOPS } from "@/lib/spend-check";
import { usdcBalanceUnavailableResult, usdcContractSubmitFailure, usdcShortfallResult, usdcSpendCheck } from "@/lib/usdc-spend-check";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";

/*
 * Give to a Cause v5 cause: the gift and the organizer's tip in one payment (contract `donate`). The typed dollars are the
 * USDC, exactly; no price is read. The gift is saved with its hash before it is submitted, and from then on only Stellar
 * says what became of it: an unknown outcome is looked up, never sent again.
 */

const MIN_GIFT_CENTS = 100n;
const MAX_CENTS = 100_000_000_00n;

class GiftRefusal extends Error {
  constructor(readonly code: CauseV5GiftCode) { super(`Cause v5 gift: ${code}`); }
}

function giftFailure(error: unknown): CauseV5GiftFailure {
  if (error instanceof GiftRefusal) return { ok: false, code: error.code };
  const { code } = causeV5Failure(error);
  if (code === "not_owner") return { ok: false, code: "no_wallet" };
  return { ok: false, code: code === "signed_out" || code === "network_fee" || code === "too_many_reviews" || code === "expired" || code === "not_found" || code === "passkey_signature_needed" ? code : "unavailable" };
}

/** Typed dollars to USDC units; `min` cents or a refusal. Empty text is zero, which only a tip may be. */
function typedUnits(value: unknown, min: bigint, code: "invalid_amount" | "invalid_tip"): bigint {
  const text = typeof value === "string" ? value.trim() : null;
  if (text === null || !/^(?:\d{1,9}(?:\.\d{1,2})?)?$/.test(text)) throw new GiftRefusal(code);
  const [whole, fraction = ""] = text.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (cents < min || cents > MAX_CENTS) throw new GiftRefusal(code);
  return usdCentsToUsdcUnits(cents);
}

function routeOf(value: unknown): { routeId: string; id: bigint } {
  const route = causeV5RouteId(value);
  if (!route || causeV5Phase() === "off") throw new GiftRefusal("not_found");
  return { routeId: `v5-${route.id}`, id: route.id };
}

/** Whether the cause takes this donor's gift now. The contract checks the same again, except an admin's hold (null: nobody could
 *  say) and the tip: an organizer may give to their own cause, but a tip to themselves would count as someone's thanks on their
 *  public profile. */
function refuseGift(campaign: CauseV5Campaign, held: boolean | null, donor: string, tip: bigint): void {
  if (campaign.causeWallet === donor) throw new GiftRefusal("own_wallet");
  if (campaign.state === "Paused") throw new GiftRefusal("paused");
  if (campaign.state !== "Open" || nowSeconds() >= campaign.deadline) throw new GiftRefusal("closed");
  if (held !== false) throw new GiftRefusal(held ? "held" : "hold_unread");
  if (tip > 0n && campaign.creator === donor) throw new GiftRefusal("invalid_tip");
}

const giftArgs = (id: bigint, donor: string, amount: bigint, tip: bigint) => [sc.u64(id), sc.addr(donor), sc.i128(amount), sc.i128(tip)];

/** Why Stellar would not take the payment, from the donor's balances and Salapi's fee wallets read again. The contract's
 *  codes are never decoded. */
async function notTaken(message: string, address: string, amount: bigint, tip: bigint, fee: bigint): Promise<CauseV5GiftFailure> {
  if (networkFeeRefused(message)) return { ok: false, code: "network_fee" };
  const now = await readAccountBalances(address).catch(() => null);
  const failure = usdcContractSubmitFailure(message, { amountUnits: amount + tip, feeStroops: now?.ok && now.networkFeeSponsored ? 0n : fee,
    usdc: now?.ok ? now.usdc ?? null : null, xlm: now?.ok ? now.balance : null });
  if ("code" in failure) return failure;
  // A gift pays no fee when it is given, but its tip does, in the same call: the donation alone can still go through.
  if (tip > 0n && !await causeV5FeeWalletsReady().catch(() => true)) return { ok: false, code: "invalid_tip" };
  return giftFailure(new Error(message));
}

export async function causeV5PrepareGift(input: CauseV5GiftInput): Promise<CauseV5GiftReview | CauseV5GiftFailure> {
  try {
    if (!record(input)) throw new GiftRefusal("not_found");
    const { routeId, id } = routeOf(input.routeId);
    const amount = typedUnits(input.amountUsd, MIN_GIFT_CENTS, "invalid_amount"), tip = typedUnits(input.tipUsd, 0n, "invalid_tip");
    const wallet = await getConfirmationWallet();
    const { contractId } = await verifiedCauseV5();
    // Together, because each is a round trip. They are read in order below, so the first refusal still decides.
    const causeRead = readCauseV5(id), heldRead = causeHeld(contractId, id).catch(() => null), openRead = readGift(wallet, { campaignId: id }), balancesRead = readAccountBalances(wallet.address);
    const preparing = prepareContractCallAs(wallet.address, contractId, "donate", giftArgs(id, wallet.address, amount, tip));
    for (const read of [causeRead, openRead, balancesRead, preparing]) read.catch(() => {});
    const cause = await causeRead;
    if (!cause) throw new GiftRefusal("unavailable");
    refuseGift(cause.campaign, await heldRead, wallet.address, tip);
    // Also when it landed after all: the donor has not heard of it yet, and a new review would ask someone who wanted to give
    // once for a second gift. The screen then shows it (`causeV5PendingGift`).
    const open = await openRead;
    if (open && (await settleGift(open, "tell")).state !== "failed") throw new GiftRefusal("gift_checking");
    const balances = await balancesRead;
    if (!balances.ok || balances.ownerId !== wallet.ownerId || !balances.usdc) return usdcBalanceUnavailableResult();
    const { usdc, balance: xlm, networkFeeSponsored } = balances;
    const check = (fee: bigint) => usdcSpendCheck({ amountUnits: amount + tip, usdc, xlm, feeStroops: networkFeeSponsored ? 0n : fee });
    const before = check(NETWORK_FEE_ESTIMATE_STROOPS);
    if (!before.ok) return usdcShortfallResult(before);
    let prepared: Awaited<typeof preparing>;
    try { prepared = await preparing; }
    catch (error) { return await notTaken(error instanceof Error ? error.message : "", wallet.address, amount, tip, NETWORK_FEE_ESTIMATE_STROOPS); }
    const withFee = check(BigInt(prepared.feeStroops));
    if (!withFee.ok) return usdcShortfallResult(withFee);
    const intent = await createConfirmationIntent({ action: "cause_v5_donate", expectedWallet: wallet, transactionXdr: prepared.transactionXdr,
      feeStroops: prepared.feeStroops, payload: { kind: "cause_v5_donate", routeId, contractId, donor: wallet.address, asset: "USDC", token: cause.campaign.token,
        title: cause.campaign.title, organizerFeeBps: cause.campaign.organizerFeeBps, amountUnits: amount.toString(), tipUnits: tip.toString() } });
    return { ok: true, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt), ...giftFigures(routeId, cause.campaign.title, amount, tip) };
  } catch (error) { return giftFailure(error); }
}

export async function causeV5ConfirmGift(intentId: string, showUsername: boolean): Promise<CauseV5GiftResult> {
  try {
    const intent = await consumedReview(intentId, "cause_v5_donate");
    if (intent.used) {
      // Say what that Confirm did. When it cannot be read, or may still be running, never "try again": it can still pay.
      const earlier = await readGift({ ownerId: intent.ownerId, address: intent.walletAddress }, { transactionXdr: intent.transactionXdr })
        .then(gift => gift && settleGift(gift)).catch((): CauseV5Gift => ({ state: "checking", hash: null }));
      if (!earlier) throw new GiftRefusal(intent.running ? "gift_checking" : "expired");
      return { ok: true, gift: earlier };
    }
    const review = record(intent.payload) ? intent.payload : {};
    const { id } = routeOf(review.routeId);
    const units = /^(?:0|[1-9]\d{0,18})$/;
    if (typeof review.amountUnits !== "string" || typeof review.tipUnits !== "string" || !units.test(review.amountUnits) || !units.test(review.tipUnits))
      throw new GiftRefusal("expired");
    const amount = BigInt(review.amountUnits), tip = BigInt(review.tipUnits);
    const { publicKey, signing } = await getConfirmSigning(intent);
    prewarmSubmission();
    // A tip pays both Salapi fee wallets in the same call (Prepare's own simulation asked them). When nobody can say, Stellar does.
    const [cause, open, tipTaken, held] = await Promise.all([readCauseV5(id).catch(error => { causeV5Failure(error); return null; }),
      earlierGift({ ownerId: intent.ownerId, address: publicKey }, id, intent.transactionXdr), tip === 0n || causeV5FeeWalletsReady().catch(() => true),
      causeHeld(String(review.contractId), id).catch(() => null)]);
    // A gift from another tab is the answer: "try again" would ask for a second one.
    // Read, then save: two confirms in the same instant can both pass. They hold the same sequence number, so one lands.
    // One that cannot be asked about right now may still land, or did.
    const earlier = open && await settleGift(open).catch((error): CauseV5Gift => { causeV5Failure(error); return { state: "checking", hash: open.hash }; });
    if (earlier && earlier.state !== "failed") return { ok: false, code: "gift_checking", gift: earlier };
    if (!cause) throw new GiftRefusal("unavailable");
    const { campaign, contractId } = cause;
    refuseGift(campaign, held, publicKey, tip);
    if (publicKey !== intent.walletAddress || review.donor !== publicKey || review.contractId !== contractId || review.token !== campaign.token
      || review.organizerFeeBps !== campaign.organizerFeeBps) throw new GiftRefusal("expired");
    if (!tipTaken) throw new GiftRefusal("invalid_tip");
    const mark = await donorTotal(contractId, id, publicKey);
    const expected = { source: publicKey, contractId, method: "donate", args: giftArgs(id, publicKey, amount, tip), feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(signing, intent.transactionXdr, expected);
    const gift = await saveGift({ ownerId: intent.ownerId, address: publicKey, contractId, campaignId: id, title: campaign.title,
      organizerFeeBps: campaign.organizerFeeBps, amount, tip, mark, hash, transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops });
    if (!gift) return { ok: true, gift: await readGift({ ownerId: intent.ownerId, address: publicKey }, { hash }).then(same => same && settleGift(same)).catch(() => null)
      ?? { state: "checking", hash } };
    const stopped = await stoppedNow(contractId, id);
    if (stopped) {
      const became = await closeGift(gift, "failed", 0);
      if (became.state !== "failed") return { ok: false, code: "gift_checking", gift: became };
      throw new GiftRefusal(stopped);
    }
    // From here the money may move, so a gift is always the answer. A name that cannot be saved leaves the donor Anonymous.
    try {
      if (showUsername === true)
        await recordCauseV2DonorDisplay({ ownerId: intent.ownerId, contractId, campaignId: id.toString(), transactionHash: hash, showUsername: true });
      const sent = await submitPreparedContractCallAs(signing, intent.transactionXdr, expected);
      if (sent.ok) {
        const given = await closeGift(gift, "confirmed", Date.now());
        // What the cause got, and the organizer's part of the tip apart, as the full count has them. Only here: one found later is counted whole (settleGift).
        refreshLandingStatsAfter({ add: { kind: "gift", contractId, campaignId: id.toString(), unlisted: campaign.unlisted, units: amount, tip: tipSplit(tip).organizer } });
        return { ok: true, gift: given };
      }
      if (!sent.pending) {
        // Refused before it was sent, or failed on Stellar: this one moved nothing, and the balances say why. When it lost
        // its number to the donor's other tab, that gift is the answer: "try again" would ask for a second donation.
        const became = await closeGift(gift, "failed", 0);
        if (became.state !== "failed") return { ok: false, code: "gift_checking", gift: became };
        return await notTaken(sent.error, publicKey, amount, tip, BigInt(intent.feeStroops));
      }
    } catch (error) { causeV5Failure(error); }
    return { ok: true, gift: { state: "checking", hash } };
  } catch (error) { return giftFailure(error); }
}

export async function causeV5CheckGift(hash: string): Promise<CauseV5GiftResult> {
  try {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash) || causeV5Phase() === "off") throw new GiftRefusal("not_found");
    const gift = await readGift(await getConfirmationWallet(), { hash });
    if (!gift) throw new GiftRefusal("not_found");
    return { ok: true, gift: await settleGift(gift) };
  } catch (error) { return giftFailure(error); }
}

/** The gift to this cause the donor has not heard the end of. One that landed is told again until `causeV5CheckGift` asks for it. */
export async function causeV5PendingGift(routeId: string): Promise<{ ok: true; gift: CauseV5Gift | null } | CauseV5GiftFailure> {
  try {
    const { id } = routeOf(routeId);
    const open = await readGift(await getConfirmationWallet(), { campaignId: id });
    const gift = open && await settleGift(open, "tell");
    return { ok: true, gift: gift?.state === "failed" ? null : gift };
  } catch (error) { return giftFailure(error); }
}

export async function causeV5CancelGift(intentId: string): Promise<{ ok: boolean }> {
  try { return { ok: await cancelConfirmationIntent(intentId, "cause_v5_donate") }; }
  catch { return { ok: false }; }
}
