"use server";

import { causeV5RouteId } from "@/lib/cause-deployment";
import { refundClosesAt, type CauseV5Campaign } from "@/lib/cause-campaign-v5";
import type { CauseV5Refund, CauseV5RefundCode, CauseV5RefundFailure, CauseV5RefundFigures, CauseV5RefundResult, CauseV5RefundReview, CauseV5RefundStatus, CauseV5ReturnResult } from "@/lib/cause-v5-view";
import { withdrawalsOver } from "@/lib/cause-v5-view-model";
import { ledgerMs } from "@/lib/ledger-time";
import { causeV5FeeWalletsReady, readCauseV5 } from "@/lib/server/causeCampaignV5";
import { usdcLineState } from "@/lib/server/causeUsdcLines";
import { closeRefund, earlierRefund, readRefund, refundedSoFar, refundQuote, saveRefund, settleRefund } from "@/lib/server/causeV5Refunds";
import { causeV5Failure, consumedReview, networkFeeRefused, record } from "@/lib/server/causeV5Request";
import { anotherIsPaid, donorPart, readPart, returnView, settlePart } from "@/lib/server/causeV5Returns";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { sendCauseReturn } from "@/lib/server/causeWallet";
import { cancelConfirmationIntent, createConfirmationIntent, getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { prepareContractCallAs, preparedContractCallHashAs, prewarmSubmission, sc, submitPreparedContractCallAs } from "@/lib/server/stellar";
import { getConfirmSigning } from "@/lib/server/userWallet";

/*
 * Take a donor's money back from a Cause v5 cause (contract `refund`): from 60 days after its deadline, or at once when
 * Salapi stopped it. The donor names no amount; the contract pays each part once. As a gift, a refund is saved with its
 * hash before it is submitted, and an outcome nobody saw is only ever looked up.
 *
 * A stopped cause may also hold a withdrawal that never reached the exchange. That money is not in the contract any more:
 * causeV5TakeReturn pays the donor their part of it from the cause's own wallet (lib/server/causeV5Returns.ts).
 */

const KIND = "cause_v5_refund";
// ponytail: the database's list of review actions has no "cause_v5_refund", and adding it is a Production migration. The
// older refund's name is used with this file's own `kind`, which each refund checks; rename it with the next migration.
const ACTION = "cause_v2_refund";

/** How often a payment out of the cause wallet is asked about again, and the pause in between: a few seconds in all. */
const TRIES = 4;
const pause = () => new Promise(resolve => setTimeout(resolve, 1_000));

class RefundRefusal extends Error {
  constructor(readonly code: CauseV5RefundCode) { super(`Cause v5 refund: ${code}`); }
}

function refundFailure(error: unknown): CauseV5RefundFailure {
  if (error instanceof RefundRefusal) return { ok: false, code: error.code };
  const { code } = causeV5Failure(error);
  if (code === "not_owner") return { ok: false, code: "no_wallet" };
  return { ok: false, code: code === "signed_out" || code === "network_fee" || code === "too_many_reviews" || code === "expired" || code === "passkey_signature_needed" ? code : "unavailable" };
}

function routeOf(value: unknown): bigint {
  const route = causeV5RouteId(value);
  if (!route || causeV5Phase() === "off") throw new RefundRefusal("not_found");
  return route.id;
}

/** The cause while donors can take their money back from it. */
async function refundingCause(id: bigint): Promise<{ contractId: string; campaign: CauseV5Campaign }> {
  const cause = await readCauseV5(id);
  if (!cause) throw new RefundRefusal("unavailable");
  if (!withdrawalsOver(cause.campaign)) throw new RefundRefusal("not_open");
  return cause;
}

async function refuseLine(donor: string): Promise<void> {
  const line = await usdcLineState(donor);
  if (line !== "ok") throw new RefundRefusal(line === "unauthorized" ? "unauthorized" : "no_trustline");
}

/** A transfer to an account that cannot hold USDC fails the whole refund, with a code the contract also uses for something
 *  else, so every receiver is asked first: the donor and both Salapi fee wallets. */
async function refuseLines(figures: CauseV5RefundFigures, donor: string): Promise<void> {
  const [, feesReady] = await Promise.all([refuseLine(donor), figures.salapiUnits === "0" || causeV5FeeWalletsReady()]);
  if (!feesReady) throw new RefundRefusal("unavailable");
}

const refundArgs = (id: bigint, donor: string) => [sc.u64(id), sc.addr(donor)];

/** What this donor can take back now, and what became of their last refund here. Reads only. */
export async function causeV5RefundStatus(routeId: string): Promise<CauseV5RefundStatus | CauseV5RefundFailure> {
  try {
    const id = routeOf(routeId), wallet = await getConfirmationWallet();
    const cause = await refundingCause(id), { contractId, campaign } = cause;
    // What the contract owes them never waits for the other part, which has its own records.
    const part = donorPart(cause, wallet.address).then(mine => mine && returnView(mine), (error): "unavailable" => { causeV5Failure(error); return "unavailable"; });
    const [figures, saved] = await Promise.all([refundQuote(contractId, campaign, wallet.address), readRefund(wallet, { campaignId: id })]);
    const last = saved && await settleRefund(saved);
    const closesAt = ledgerMs(refundClosesAt(campaign)), back = await part;
    // While one is on its way its money is still in the quote, so nothing is offered until its outcome is known. One this
    // very read saw land was still in the quote too: read again.
    if (last?.state === "checking") return { ok: true, offer: null, last, closesAt, back };
    const offer = saved && saved.status !== "confirmed" ? await refundQuote(contractId, campaign, wallet.address) : figures;
    return { ok: true, offer: offer.payoutUnits === "0" ? null : offer, last: last?.state === "failed" ? null : last, closesAt, back };
  } catch (error) { return refundFailure(error); }
}

export async function causeV5PrepareRefund(routeId: string): Promise<CauseV5RefundReview | CauseV5RefundFailure> {
  try {
    const id = routeOf(routeId), wallet = await getConfirmationWallet();
    const { contractId, campaign } = await refundingCause(id);
    const open = await readRefund(wallet, { campaignId: id });
    if (open && (await settleRefund(open)).state === "checking") throw new RefundRefusal("refund_checking");
    const figures = await refundQuote(contractId, campaign, wallet.address);
    if (figures.payoutUnits === "0") throw new RefundRefusal("nothing_to_refund");
    await refuseLines(figures, wallet.address);
    const prepared = await prepareContractCallAs(wallet.address, contractId, "refund", refundArgs(id, wallet.address));
    const intent = await createConfirmationIntent({ action: ACTION, expectedWallet: wallet, transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops,
      payload: { kind: KIND, contractId, donor: wallet.address, asset: "USDC", token: campaign.token, ...figures } });
    return { ok: true, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt), ...figures };
  } catch (error) { return refundFailure(error); }
}

export async function causeV5ConfirmRefund(intentId: string): Promise<CauseV5RefundResult> {
  try {
    const intent = await consumedReview(intentId, ACTION);
    const review = record(intent.payload) ? intent.payload : {};
    if (review.kind !== KIND) throw new RefundRefusal("expired");
    if (intent.used) {
      // Say what that Confirm did. When it cannot be read, or may still be running, never "try again".
      const earlier = await readRefund({ ownerId: intent.ownerId, address: intent.walletAddress }, { transactionXdr: intent.transactionXdr })
        .then(refund => refund && settleRefund(refund)).catch((): CauseV5Refund => ({ state: "checking", hash: null }));
      if (!earlier) throw new RefundRefusal(intent.running ? "refund_checking" : "expired");
      return { ok: true, refund: earlier };
    }
    const id = routeOf(review.routeId);
    if (typeof review.payoutUnits !== "string" || !/^[1-9]\d{0,18}$/.test(review.payoutUnits)) throw new RefundRefusal("expired");
    const { publicKey, signing } = await getConfirmSigning(intent);
    prewarmSubmission();
    const causeRead = refundingCause(id);
    causeRead.catch(() => {});
    const open = await earlierRefund({ ownerId: intent.ownerId, address: publicKey }, id, intent.transactionXdr);
    // One that cannot be asked about right now may still land, or did.
    const earlier = open && await settleRefund(open).catch((error): CauseV5Refund => { causeV5Failure(error); return { state: "checking", hash: open.hash }; });
    if (earlier?.state === "checking") throw new RefundRefusal("refund_checking");
    // The donor's other tab already took it: that refund is the answer, not "nothing was sent".
    if (earlier?.state === "confirmed") return { ok: true, refund: earlier };
    const { contractId, campaign } = await causeRead;
    if (publicKey !== intent.walletAddress || review.donor !== publicKey || review.contractId !== contractId || review.token !== campaign.token)
      throw new RefundRefusal("expired");
    // The contract pays what it owes at that moment. A stopped cause or another donor's rounding can only add to it.
    const [figures, mark] = await Promise.all([refundQuote(contractId, campaign, publicKey), refundedSoFar(contractId, id, publicKey)]);
    if (BigInt(figures.payoutUnits) < BigInt(review.payoutUnits)) throw new RefundRefusal("expired");
    const expected = { source: publicKey, contractId, method: "refund", args: refundArgs(id, publicKey), feeStroops: intent.feeStroops };
    const hash = preparedContractCallHashAs(signing, intent.transactionXdr, expected);
    const refund = await saveRefund({ ownerId: intent.ownerId, address: publicKey, contractId, campaignId: id, figures, mark, hash,
      transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops });
    if (!refund) return { ok: true, refund: await readRefund({ ownerId: intent.ownerId, address: publicKey }, { hash }).then(same => same && settleRefund(same)).catch(() => null)
      ?? { state: "checking", hash } };
    // From here the money may move, so a refund is always the answer.
    try {
      const sent = await submitPreparedContractCallAs(signing, intent.transactionXdr, expected);
      if (sent.ok) return { ok: true, refund: await closeRefund(refund, "confirmed", Date.now(), sent.value) };
      if (!sent.pending) {
        const became = await closeRefund(refund, "failed", 0);
        return became.state !== "failed" ? { ok: true, refund: became } : { ok: false, code: networkFeeRefused(sent.error) ? "network_fee" : "unavailable" };
      }
    } catch (error) { causeV5Failure(error); }
    return { ok: true, refund: { state: "checking", hash } };
  } catch (error) { return refundFailure(error); }
}

export async function causeV5CheckRefund(hash: string): Promise<CauseV5RefundResult> {
  try {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash) || causeV5Phase() === "off") throw new RefundRefusal("not_found");
    const refund = await readRefund(await getConfirmationWallet(), { hash });
    if (!refund) throw new RefundRefusal("not_found");
    return { ok: true, refund: await settleRefund(refund) };
  } catch (error) { return refundFailure(error); }
}

/** Pays this donor their part of a withdrawal Salapi stopped, from the cause's own wallet to theirs. The saved part is the
 *  whole request: who gets it, how much, and that it is paid once. Asked again, it answers with what became of it. */
export async function causeV5TakeReturn(routeId: string): Promise<CauseV5ReturnResult> {
  try {
    const id = routeOf(routeId), wallet = await getConfirmationWallet();
    const cause = await refundingCause(id), { causeWallet } = cause.campaign;
    const part = await donorPart(cause, wallet.address);
    if (!part) throw new RefundRefusal("nothing_to_refund");
    if (part.status !== "waiting") return { ok: true, back: returnView(part) };
    await refuseLine(wallet.address);
    for (let tries = TRIES; await anotherIsPaid(part, causeWallet); tries--) {
      if (tries <= 1) throw new RefundRefusal("return_busy");
      await pause();
    }
    let failed = null as "network_fee" | "unavailable" | null;
    const landed = await sendCauseReturn({ returnId: part.id }).catch(error => { failed = causeV5Failure(error).code === "network_fee" ? "network_fee" : "unavailable"; return false; });
    // From here the money may have moved, so only the saved part says what became of it.
    let now = await readPart(part.id).catch(() => null);
    for (let tries = landed ? TRIES : 1; now?.status === "paying" && tries > 0; tries--) {
      const paying = now;
      now = await settlePart(paying, causeWallet).catch(() => paying);
      if (now.status === "paying" && tries > 1) await pause();
    }
    if (!now) return { ok: true, back: { ...returnView(part), state: "checking" } };
    if (now.status === "waiting") throw new RefundRefusal(failed ?? (now.attempts > part.attempts ? "unavailable" : "return_busy"));
    return { ok: true, back: returnView(now) };
  } catch (error) { return refundFailure(error); }
}

export async function causeV5CancelRefund(intentId: string): Promise<{ ok: boolean }> {
  try { return { ok: await cancelConfirmationIntent(intentId, ACTION) }; }
  catch { return { ok: false }; }
}
