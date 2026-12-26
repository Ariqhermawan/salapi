"use server";

import { BASE_FEE, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { incomeAgainBlock, incomeDestination, incomeSendBlock, savedSends, type CauseV5IncomeRow } from "@/lib/cause-v5-income";
import { parseExchangeMemo, withdrawRule, withdrawSplit } from "@/lib/cause-v5-money";
import type {
  CauseV5ActionCode, CauseV5AddressCode, CauseV5AddressInput, CauseV5AgainReview, CauseV5DestinationInput, CauseV5Failure, CauseV5IncomeReview, CauseV5OwnedResult, CauseV5ViewResult, CauseV5WithdrawInput, CauseV5WithdrawReview,
} from "@/lib/cause-v5-view";
import { addressBlock, claimBlock, proofBlock, sendBlock, verifiedDestinations, withdrawBlock } from "@/lib/cause-v5-view-model";
import { CauseV5Refusal, destinationKey, FIRST_WITHDRAWAL_NOTE, forwardMark, withdrawalInFlight, withdrawalNote, type CauseV5WithdrawalRow } from "@/lib/cause-v5-withdrawal";
import { CONFIRMATION_INTENT_TTL_SECONDS } from "@/lib/confirmation-intent";
import { causeV5FeeWalletsReady, readCauseV5, verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { prepareCauseForwardPayment } from "@/lib/server/causeForwardPayment";
import { requirePermitKey, signWithdrawPermit, withdrawArgs, type CauseV5Permit } from "@/lib/server/causeV5Attestation";
import { destinationRefusal, practiceExchange, savedAddressRefusal, type ExchangeDestination } from "@/lib/server/causeV5Destination";
import { stoppedNow } from "@/lib/server/causeControls";
import { closeClaim, keepIncome, readIncomeSend, requireIncomeReady, saveIncomeSend, sendIncome, settleIncomeSend } from "@/lib/server/causeV5Income";
import { anotherStepOpen, closeOrganizerStep, organizerStepOpen, saveOrganizerStep, settleOrganizerStep, type OrganizerStepStatus } from "@/lib/server/causeV5Operations";
import { ownedCausesV5 } from "@/lib/server/causeV5Lists";
import { proofPhotos, saveProof } from "@/lib/server/causeV5Proofs";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { causeV5Failure as failure, consumedReview, networkFeeRefused, record } from "@/lib/server/causeV5Request";
import { failureOn, latest, nowSeconds, readCauseV5Stops, readOrganizerCause, type OrganizerCause } from "@/lib/server/causeV5Views";
import { changeDestination, markWithdrawalSeen, readWithdrawal, saveWithdrawal, settleWithdrawal, withdrawNeverLeft } from "@/lib/server/causeV5Withdrawals";
import { ensureCauseWalletReadyFor, sendCauseForward } from "@/lib/server/causeWallet";
import { usdcLineState } from "@/lib/server/causeUsdcLines";
import { createConfirmationIntent, getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { prepareContractCallAs, preparedContractCallHashAs, sc, submitPreparedContractCallAs } from "@/lib/server/stellar";
import { getConfirmSigning } from "@/lib/server/userWallet";

/*
 * What an organizer can do with their Cause v5 cause: take money out to their exchange, show donors what it bought, and
 * take the fee and tips that proof unlocks, to their Personal wallet or on to their exchange. Every action signs in, checks
 * the organizer and reads the contract again itself; what the screen sends is only a request.
 *
 * Every payment is reviewed first (Prepare saves a review that lives 2 minutes and counts once; Confirm uses it), and saved
 * with its hash before it is submitted, the one to the exchange included. An outcome nobody saw is only ever looked up
 * (reconcile), and "Send again" pays only what provably did not land.
 */

/** How often a payment Stellar just confirmed is asked for again, while the RPC node that answers has not seen it yet. */
const SETTLE_TRIES = 4;
const SETTLE_PAUSE_MS = 1_000;

function destinationOf(input: unknown): ExchangeDestination {
  if (!record(input) || input.exchange !== "binance" && input.exchange !== "other" || typeof input.address !== "string"
    || typeof input.memo !== "string") throw new CauseV5Refusal("not_stellar");
  return { exchange: input.exchange, address: input.address.trim(), memo: input.memo.trim() };
}

/** The signed-in organizer's own Cause v5 causes, for Home and Your causes. While the switch is off: none, and nothing is read. */
export async function causeV5OwnedCauses(): Promise<CauseV5OwnedResult> {
  try {
    if (causeV5Phase() === "off") return { ok: true, rows: [] };
    const wallet = await getConfirmationWallet();
    return { ok: true, rows: await ownedCausesV5(wallet.ownerId, wallet.address) };
  } catch (error) {
    // Signed in without a wallet: nobody who launched one is ever in that state.
    if (record(error) && error.code === "no_wallet") return { ok: true, rows: [] };
    return { ok: false, code: failure(error).code === "signed_out" ? "signed_out" : "unavailable" };
  }
}

const ownWallets = ({ campaign }: OrganizerCause) => [campaign.creator, campaign.causeWallet];

export async function causeV5CheckDestination(input: CauseV5DestinationInput): Promise<{ ok: true } | { ok: false; code: CauseV5AddressCode }> {
  try {
    const destination = destinationOf(input);
    const code = await destinationRefusal(destination, ownWallets(await readOrganizerCause(input.routeId)));
    return code ? { ok: false, code } : { ok: true };
  } catch (error) {
    return { ok: false, code: error instanceof CauseV5Refusal && error.code === "not_stellar" ? "not_stellar" : "unavailable" };
  }
}

/** Every account a withdrawal pays has to take USDC now: the exchange's, and both Salapi fee wallets, which the contract pays in
 *  the same call. One that cannot would fail the whole withdrawal on Stellar. */
async function refuseReceivers(cause: OrganizerCause, destination: ExchangeDestination, toCause: bigint): Promise<void> {
  const [refusal, feesReady] = await Promise.all([destinationRefusal(destination, ownWallets(cause), toCause), causeV5FeeWalletsReady()]);
  if (refusal) throw new CauseV5Refusal(refusal);
  if (!feesReady) throw new CauseV5Refusal("unavailable");
}

type WithdrawTerms = { gross: bigint; note: string; first: boolean; vault: bigint; salapi: bigint; organizer: bigint; toCause: bigint };

/** What this organizer may withdraw to this address now, worked out from fresh reads. The amounts are the server's. */
function withdrawTerms({ campaign, rows, reports, held, passkey }: OrganizerCause, destination: ExchangeDestination, grossUnits: unknown, noteText: unknown): WithdrawTerms {
  const block = withdrawBlock(campaign, { rows, reports, held, passkey, nowSeconds: nowSeconds() }, destination);
  if (block) throw new CauseV5Refusal(block);
  const verified = verifiedDestinations(rows ?? []).has(destinationKey(destination.address, destination.memo));
  const rule = withdrawRule({ pool: campaign.pool, verified, organizerFeeBps: campaign.organizerFeeBps });
  const gross = typeof grossUnits === "string" && /^[1-9]\d{0,18}$/.test(grossUnits) ? BigInt(grossUnits) : 0n;
  if (rule.kind === "none" || (rule.kind === "test" ? gross !== rule.gross : gross < rule.min || gross > rule.max)) throw new CauseV5Refusal("invalid_amount");
  const written = rule.kind === "test" ? { ok: true as const, note: FIRST_WITHDRAWAL_NOTE } : withdrawalNote(noteText);
  if (!written.ok) throw new CauseV5Refusal(written.code);
  return { gross, note: written.note, first: rule.kind === "test", ...withdrawSplit(gross, campaign.organizerFeeBps) };
}

type SavedReview = ExchangeDestination & { routeId: string; contractId: string; index: number; grossUnits: string; note: string; first: boolean;
  maxTime: string; permit: CauseV5Permit };

/** The review as Prepare saved it. Its digest was checked when it was consumed; this only gives it its type back. */
function savedReview(value: unknown): SavedReview {
  const permit = record(value) ? value.permit : null;
  if (!record(value) || !record(permit) || typeof value.routeId !== "string" || typeof value.contractId !== "string" || typeof value.index !== "number"
    || typeof value.grossUnits !== "string" || typeof value.note !== "string" || typeof value.first !== "boolean"
    || typeof value.maxTime !== "string" || !/^[1-9]\d{0,18}$/.test(value.maxTime)
    || typeof permit.issuedAt !== "string" || typeof permit.nonce !== "string" || typeof permit.signature !== "string") throw new CauseV5Refusal("expired");
  return { ...destinationOf(value), routeId: value.routeId, contractId: value.contractId, index: value.index, grossUnits: value.grossUnits,
    note: value.note, first: value.first, maxTime: value.maxTime,
    permit: { issuedAt: permit.issuedAt, nonce: permit.nonce, signature: permit.signature } };
}

export async function causeV5PrepareWithdraw(input: CauseV5WithdrawInput): Promise<CauseV5WithdrawReview | CauseV5Failure> {
  try {
    const destination = destinationOf(input);
    const cause = await readOrganizerCause(input.routeId);
    const { campaign, contractId, wallet } = cause;
    const terms = withdrawTerms(cause, destination, input.grossUnits, input.note);
    await refuseReceivers(cause, destination, terms.toCause);
    const { attestor } = await verifiedCauseV5();
    requirePermitKey(attestor);
    // The contract pays the cause wallet, so its account and USDC line must exist before the money can move.
    await ensureCauseWalletReadyFor({ causeWallet: campaign.causeWallet, contractId, campaignId: campaign.id });
    const call = { contractId, campaignId: campaign.id, gross: terms.gross, index: campaign.withdrawalCount, note: terms.note };
    const permit = await signWithdrawPermit(call, attestor);
    const prepared = await prepareContractCallAs(wallet.address, contractId, "withdraw", withdrawArgs(call, permit));
    const review: SavedReview = { ...destination, routeId: input.routeId, contractId, index: call.index, grossUnits: terms.gross.toString(),
      note: terms.note, first: terms.first, maxTime: prepared.maxTime, permit };
    const intent = await createConfirmationIntent({ action: "cause_v5_withdraw", payload: review, transactionXdr: prepared.transactionXdr,
      feeStroops: prepared.feeStroops, expectedWallet: wallet });
    return { ok: true, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt), first: terms.first, note: terms.note,
      grossUnits: terms.gross.toString(), arriveUnits: terms.toCause.toString(), vaultUnits: terms.vault.toString(),
      salapiUnits: terms.salapi.toString(), organizerUnits: terms.organizer.toString() };
  } catch (error) { return failureOn(input?.routeId, error); }
}

/** Records what Stellar says about an open row. `landed`: Stellar already confirmed it, so a node that has not seen it
 *  yet is asked again for a few seconds. */
async function settled(row: CauseV5WithdrawalRow, causeWallet: string, landed: boolean): Promise<CauseV5WithdrawalRow> {
  for (let tries = landed ? SETTLE_TRIES : 1; ; tries--) {
    const now = await settleWithdrawal(row, causeWallet);
    if (now.status !== row.status || tries <= 1) return now;
    await new Promise(resolve => setTimeout(resolve, SETTLE_PAUSE_MS));
  }
}

/** Pays the exchange once from a `held` row and records the outcome. The cause, the reports on it and an admin's hold are read
 *  again first: while Salapi reviews one or holds the cause, and once it stopped it, that money stays in the cause wallet. */
async function forward(row: CauseV5WithdrawalRow, causeWallet: string): Promise<CauseV5WithdrawalRow> {
  const cause = await readCauseV5(row.campaignId);
  if (!cause) throw new CauseV5Refusal("unavailable");
  const block = sendBlock(cause.campaign, { rows: [row], ...await readCauseV5Stops(cause) });
  if (block) throw new CauseV5Refusal(block);
  const landed = await sendCauseForward({ withdrawalId: row.id, ownerId: row.ownerId, reviewed: forwardMark(row) });
  const now = await readWithdrawal(row.id, row.ownerId);
  return now?.status === "forwarding" ? settled(now, causeWallet, landed) : now ?? row;
}

/** The page after a Confirm that may have moved money. A payment to the exchange `refused` at once is no failure of that
 *  Confirm: the card of the money that waits says why it went no further. */
async function pageAfterForward(routeId: string, refused: CauseV5ActionCode | undefined): Promise<CauseV5ViewResult> {
  const page = await latest(routeId).catch(() => ({ ok: false as const, code: "checking" as const }));
  if (!refused || !page.ok || page.view.withdrawals[0]?.state !== "not_sent") return page;
  const [last, ...earlier] = page.view.withdrawals;
  return { ok: true, view: { ...page.view, withdrawals: [{ ...last, refused }, ...earlier] } };
}

export async function causeV5ConfirmWithdraw(intentId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const intent = await consumedReview(intentId, "cause_v5_withdraw");
    const review = savedReview(intent.payload);
    routeId = review.routeId;
    // Never "nothing was sent": the first Confirm may have sent it. Refused with the cause as it is now, which lists it.
    if (intent.used) throw new CauseV5Refusal("checking");
    const cause = await readOrganizerCause(routeId);
    const { campaign, contractId, wallet } = cause;
    const terms = withdrawTerms(cause, review, review.grossUnits, review.note);
    if (wallet.address !== intent.walletAddress || contractId !== review.contractId || campaign.withdrawalCount !== review.index
      || terms.first !== review.first || terms.note !== review.note) throw new CauseV5Refusal("expired");
    // These accounts may have changed since the review: money the exchange cannot take must not leave the cause.
    await refuseReceivers(cause, review, terms.toCause);
    const { signing } = await getConfirmSigning(intent);
    const expected = { source: wallet.address, contractId, method: "withdraw", feeStroops: intent.feeStroops,
      args: withdrawArgs({ contractId, campaignId: campaign.id, gross: terms.gross, index: review.index, note: terms.note }, review.permit) };
    const withdrawHash = preparedContractCallHashAs(signing, intent.transactionXdr, expected);
    const row = await saveWithdrawal({ ownerId: wallet.ownerId, walletAddress: wallet.address, contractId, campaignId: campaign.id, index: review.index,
      gross: terms.gross, arrive: terms.toCause, vault: terms.vault, salapi: terms.salapi, organizer: terms.organizer, note: terms.note, first: terms.first,
      practice: practiceExchange(wallet.ownerId)?.address === review.address, exchange: review.exchange, destination: review.address, memo: review.memo,
      withdrawHash, withdrawMaxTime: BigInt(review.maxTime),
      withdrawInnerHash: Buffer.from(TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET).hash()).toString("hex") });
    if (!row) throw new CauseV5Refusal("withdrawal_in_flight");
    const stopped = await stoppedNow(contractId, campaign.id);
    if (stopped) { await withdrawNeverLeft(row); throw new CauseV5Refusal(stopped); }
    // From here the money may move, so whatever happens next is told by the saved row, never by an error.
    let refused: CauseV5ActionCode | undefined;
    try {
      const sent = await submitPreparedContractCallAs(signing, intent.transactionXdr, expected);
      const now = await settled(row, campaign.causeWallet, sent.ok);
      if (now.status === "held") await forward(now, campaign.causeWallet);
    } catch (error) { refused = failure(error).code; }
    return await pageAfterForward(routeId, refused);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

/** One of the signed-in organizer's own withdrawals with its cause, both read fresh. */
async function ownWithdrawal(withdrawalId: unknown): Promise<{ row: CauseV5WithdrawalRow; routeId: string; cause: OrganizerCause }> {
  const wallet = await getConfirmationWallet();
  const row = typeof withdrawalId === "string" ? await readWithdrawal(withdrawalId, wallet.ownerId) : null;
  if (!row) throw new CauseV5Refusal("not_found");
  const routeId = `v5-${row.campaignId}`;
  const cause = await readOrganizerCause(routeId);
  if (cause.contractId !== row.contractId) throw new CauseV5Refusal("not_found");
  return { row, routeId, cause };
}

// "Send again": the payment to the exchange that provably did not land, once more. What it pays and where is on the saved row;
// the review says it back and holds it to that row as it stood. It is kept as a review of the kind of payment it repeats, and
// its shape is its own: no other Confirm accepts it, and this one accepts no other.

type AgainKind = "withdrawal" | "income";
type AgainRow = Pick<CauseV5WithdrawalRow, "id" | "exchange" | "destination" | "memo" | "practice" | "forwardAttempts">;
type AgainReview = { again: AgainKind; id: string; attempt: number; amount: string; exchange: string; address: string; memo: string };
const AGAIN_ACTION = { withdrawal: "cause_v5_withdraw", income: "cause_v5_claim" } as const;

const againReview = (again: AgainKind, row: AgainRow, units: bigint): AgainReview =>
  ({ again, id: row.id, attempt: row.forwardAttempts, amount: units.toString(), exchange: row.exchange, address: row.destination, memo: row.memo });

/** Saves the review of paying `units` from `source` once more. The payment is built again when it is sent. */
async function reviewAgain(again: AgainKind, row: AgainRow, units: bigint, { wallet }: OrganizerCause, source: string, expectedSequence: bigint | null): Promise<CauseV5AgainReview> {
  const memo = parseExchangeMemo(row.memo);
  if (memo.type === "invalid") throw new CauseV5Refusal("memo_invalid");
  const payment = await prepareCauseForwardPayment({ source, destination: row.destination, amountStroops: units, memo,
    maxTimeSeconds: CONFIRMATION_INTENT_TTL_SECONDS, expectedSequence });
  const review = againReview(again, row, units);
  const intent = await createConfirmationIntent({ action: AGAIN_ACTION[again], payload: review, transactionXdr: payment.xdr, feeStroops: BASE_FEE, expectedWallet: wallet });
  return { ok: true, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt), amountUnits: review.amount, exchange: row.exchange,
    practice: row.practice, address: review.address, memo: review.memo };
}

/** Uses a review of this kind once, and answers whether the row, read again, is still exactly the one it was made for. */
async function usedAgain<O extends { row: AgainRow; routeId: string; cause: OrganizerCause }>(intentId: string, again: AgainKind, read: (id: unknown) => Promise<O>) {
  const intent = await consumedReview(intentId, AGAIN_ACTION[again]);
  const review = record(intent.payload) ? intent.payload : {};
  if (review.again !== again) throw new CauseV5Refusal("expired");
  // The first Confirm may have sent it, so for a second one a failed read is never "nothing was sent".
  const own = await read(review.id).catch(error => { throw intent.used ? new CauseV5Refusal("checking") : error; });
  return { own, used: intent.used, holds: (units: bigint) => {
    const now: Record<string, unknown> = againReview(again, own.row, units);
    return own.cause.wallet.address === intent.walletAddress && Object.keys(now).every(key => now[key] === review[key]);
  } };
}

/** After an error only the saved row can say whether money went out: it counts the attempt before anything is sent. */
async function toldByRow(row: { status: string; forwardAttempts: number }, read: () => Promise<typeof row | null>, error: unknown): Promise<never> {
  if (error instanceof CauseV5Refusal) throw error;
  const now = await read().catch(() => null);
  if (now?.status === row.status && now.forwardAttempts === row.forwardAttempts) throw error;
  failure(error);
  throw new CauseV5Refusal("checking");
}

/** Refuses unless the money of a saved withdrawal waits in the cause wallet. */
function requireHeld({ status }: CauseV5WithdrawalRow): void {
  if (status !== "held") throw new CauseV5Refusal(status === "not_withdrawn" ? "not_found" : status === "returning" ? "frozen" : "checking");
}

export async function causeV5PrepareSendAgain(withdrawalId: string): Promise<CauseV5AgainReview | CauseV5Failure> {
  let routeId: string | undefined;
  try {
    const own = await ownWithdrawal(withdrawalId), { cause } = own, { causeWallet } = cause.campaign;
    routeId = own.routeId;
    const row = await settled(own.row, causeWallet, false);
    requireHeld(row);
    const block = sendBlock(cause.campaign, cause)
      ?? await destinationRefusal({ exchange: row.exchange, address: row.destination, memo: row.memo }, ownWallets(cause), row.arrive);
    if (block) throw new CauseV5Refusal(block);
    return await reviewAgain("withdrawal", row, row.arrive, cause, causeWallet, row.forwardSequence);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5ConfirmSendAgain(intentId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const { own, used, holds } = await usedAgain(intentId, "withdrawal", ownWithdrawal);
    routeId = own.routeId;
    if (used) throw new CauseV5Refusal("checking");
    const { row } = own;
    requireHeld(row);
    if (!holds(row.arrive)) throw new CauseV5Refusal("expired");
    const now = await forward(row, own.cause.campaign.causeWallet).catch(error => toldByRow(row, () => readWithdrawal(row.id, row.ownerId), error));
    if (now.status !== "forwarded") throw new CauseV5Refusal(now.status === "held" ? "not_sent" : "checking");
    return await latest(routeId).catch(() => ({ ok: false as const, code: "checking" as const }));
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

/** Whether this organizer may send the money of a held withdrawal to that address now. `first`: nobody has seen money
 *  arrive there yet, so the page asks afterwards. */
async function newAddressTerms({ row, cause }: { row: CauseV5WithdrawalRow; cause: OrganizerCause }, to: ExchangeDestination): Promise<{ first: boolean }> {
  const block = addressBlock(cause.campaign, cause, row, to);
  if (block) throw new CauseV5Refusal(block);
  const refusal = await destinationRefusal(to, ownWallets(cause), row.arrive);
  if (refusal) throw new CauseV5Refusal(refusal);
  return { first: !verifiedDestinations(cause.rows ?? []).has(destinationKey(to.address, to.memo)) };
}

/** Reviews sending money that waits in the cause wallet to another address: all of it, however much (Ariq, 24 Dec 2026).
 *  The review is kept as a `cause_v5_withdraw` one: it is that withdrawal's own payment, and neither Confirm accepts
 *  the other's review. The payment is built again, from the saved row, when it is sent. */
export async function causeV5PrepareAddress(input: CauseV5AddressInput): Promise<CauseV5WithdrawReview | CauseV5Failure> {
  let routeId: string | undefined;
  try {
    const to = destinationOf(input);
    const own = await ownWithdrawal(input.withdrawalId);
    routeId = own.routeId;
    const { row, cause } = own;
    const { first } = await newAddressTerms(own, to), memo = parseExchangeMemo(to.memo);
    if (memo.type === "invalid") throw new CauseV5Refusal("memo_invalid");
    const payment = await prepareCauseForwardPayment({ source: cause.campaign.causeWallet, destination: to.address, amountStroops: row.arrive, memo,
      maxTimeSeconds: CONFIRMATION_INTENT_TTL_SECONDS, expectedSequence: row.forwardSequence });
    const intent = await createConfirmationIntent({ action: "cause_v5_withdraw", transactionXdr: payment.xdr, feeStroops: BASE_FEE, expectedWallet: cause.wallet,
      payload: { ...to, withdrawalId: row.id, from: destinationKey(row.destination, row.memo) } });
    return { ok: true, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt), first, note: row.note, grossUnits: row.gross.toString(),
      arriveUnits: row.arrive.toString(), vaultUnits: row.vault.toString(), salapiUnits: row.salapi.toString(), organizerUnits: row.organizer.toString() };
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5ConfirmAddress(intentId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const intent = await consumedReview(intentId, "cause_v5_withdraw");
    const review = record(intent.payload) ? intent.payload : {};
    // The first Confirm may have sent it, so for a second one a failed read is never "nothing was sent".
    const own = await ownWithdrawal(review.withdrawalId).catch(error => { throw intent.used ? new CauseV5Refusal("checking") : error; });
    routeId = own.routeId;
    if (intent.used) throw new CauseV5Refusal("checking");
    const { row, cause } = own, to = destinationOf(review);
    const { first } = await newAddressTerms(own, to);
    // Reviewed for the address on record then: an older review never brings a dropped address back.
    if (review.from !== destinationKey(row.destination, row.memo)) throw new CauseV5Refusal("expired");
    const moved = await changeDestination(row, { exchange: to.exchange, destination: to.address, memo: to.memo, first,
      practice: practiceExchange(row.ownerId)?.address === to.address });
    if (!moved) throw new CauseV5Refusal("checking");
    // From here the money may move, so whatever happens next is told by the saved row, never by an error.
    let refused: CauseV5ActionCode | undefined;
    try { await forward(moved, cause.campaign.causeWallet); } catch (error) { refused = failure(error).code; }
    return await pageAfterForward(routeId, refused);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5Reconcile(routeId: string): Promise<CauseV5ViewResult> {
  try {
    const cause = await readOrganizerCause(routeId);
    const open = cause.rows?.find(row => row.campaignId === cause.campaign.id && withdrawalInFlight(row));
    if (open && open.status !== "held") await settled(open, cause.campaign.causeWallet, false);
    // The money on its way to the exchange comes first; then a proof or a claim nobody saw land.
    const income = savedSends(cause.income).find(row => row.status === "claiming" || row.status === "sending");
    if (income) await settleIncomeSend(income);
    if (await organizerStepOpen(cause.wallet.ownerId, cause.contractId, cause.campaign.id)) throw new CauseV5Refusal("checking");
    return await latest(routeId);
  } catch (error) { return failureOn(routeId, error); }
}

export async function causeV5MarkSeen(withdrawalId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const own = await ownWithdrawal(withdrawalId);
    routeId = own.routeId;
    if (!await markWithdrawalSeen(own.row.id, own.row.ownerId)) throw new CauseV5Refusal("checking");
    return await latest(routeId);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

// ── Proof, and the fee and tips it unlocks ─────────────────────────────────────────────────────────────────────────

type StepReview = { routeId: string; contractId: string; proofHash: string | null; withdrawals: number; proofs: number; claimable: string;
  /** Where the claimed money goes on to, or null when it stays in Personal. */
  sendTo: string | null };

/** What a proof or a claim was reviewed on: another withdrawal, proof or claim since then asks for a new review. */
function stepReview(routeId: string, { contractId, campaign }: OrganizerCause, proofHash: string | null, to: CauseV5WithdrawalRow | null): StepReview {
  return { routeId, contractId, proofHash, withdrawals: campaign.withdrawalCount, proofs: campaign.proofCount, claimable: campaign.incomeClaimable.toString(),
    sendTo: to && destinationKey(to.destination, to.memo) };
}

/** The confirmed exchange address the open fee and tips go to, checked on Stellar again: a payment it cannot credit is lost. */
async function checkedIncomeDestination(cause: OrganizerCause): Promise<CauseV5WithdrawalRow> {
  const to = incomeDestination(cause.rows ?? [], cause.campaign.id);
  if (!to) throw new CauseV5Refusal("address_not_confirmed");
  const refusal = await savedAddressRefusal({ exchange: to.exchange, address: to.destination, memo: to.memo }, ownWallets(cause), cause.campaign.incomeClaimable);
  if (refusal) throw new CauseV5Refusal(refusal);
  return to;
}

/** The organizer's cause for a proof or a claim, refused while an earlier one's outcome is unknown. */
async function stepCause(routeId: unknown): Promise<OrganizerCause> {
  const cause = await readOrganizerCause(routeId);
  if (await organizerStepOpen(cause.wallet.ownerId, cause.contractId, cause.campaign.id)) throw new CauseV5Refusal("checking");
  return cause;
}

/** Pays the exchange once from a `held` send, as `forward` does for a withdrawal: the cause and what may hold it are read
 *  again first, and money that may not go out now stays in the Personal wallet. */
async function payIncome(row: CauseV5IncomeRow, claimSequence?: bigint): Promise<CauseV5IncomeRow> {
  const cause = await readCauseV5(row.campaignId);
  if (!cause) throw new CauseV5Refusal("unavailable");
  const block = sendBlock(cause.campaign, { rows: [], ...await readCauseV5Stops(cause) });
  if (block) throw new CauseV5Refusal(block);
  return sendIncome(row, cause.campaign.causeWallet, claimSequence);
}

/** Signs, saves and submits a reviewed step, then says what became of it. "send" is a claim whose money goes on to the
 *  exchange: its row is saved before the claim is sent, and from then on that row tells what became of the money. */
async function takeStep(intentId: string, kind: "proof" | "claim" | "send"): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const intent = await consumedReview(intentId, kind === "proof" ? "cause_v5_proof" : "cause_v5_claim");
    const payload = record(intent.payload) ? intent.payload : {};
    if (typeof payload.routeId !== "string") throw new CauseV5Refusal("expired");
    routeId = payload.routeId;
    // A second Confirm of one review may meet the first still on its way, so a failed read is never "nothing was sent".
    const cause = await stepCause(routeId).catch(error => { throw intent.used ? new CauseV5Refusal("checking") : error; });
    const { wallet, contractId, campaign } = cause;
    if (intent.used && kind === "send") throw new CauseV5Refusal("checking");
    const block = kind === "proof" ? proofBlock(campaign, { ...cause, nowSeconds: nowSeconds() }) : kind === "send" ? incomeSendBlock(campaign, cause) : claimBlock(campaign, cause);
    // The same for a hold that came after the first: that one may still be on its way, or may have landed.
    if (intent.used && (!block || block === "unavailable" || block === "hold_unread" || block === "held")) throw new CauseV5Refusal("checking");
    if (block) throw new CauseV5Refusal(block);
    const to = kind === "send" ? await checkedIncomeDestination(cause) : null;
    const proofHash = typeof payload.proofHash === "string" && /^[a-f0-9]{64}$/.test(payload.proofHash) ? payload.proofHash : null;
    const now: Record<string, unknown> = stepReview(routeId, cause, proofHash, to);
    if (wallet.address !== intent.walletAddress || (kind === "proof") !== (proofHash !== null)
      || Object.keys(now).some(key => now[key] !== payload[key])) throw new CauseV5Refusal("expired");
    const { signing } = await getConfirmSigning(intent);
    const expected = { source: wallet.address, contractId, feeStroops: intent.feeStroops, ...stepCall(campaign.id, proofHash) };
    const hash = preparedContractCallHashAs(signing, intent.transactionXdr, expected);
    const step = await saveOrganizerStep({ ownerId: wallet.ownerId, walletAddress: wallet.address, contractId, campaign,
      action: kind === "proof" ? "submit_proof" : "claim_fee", hash,
      transactionXdr: intent.transactionXdr, feeStroops: intent.feeStroops, ...(proofHash ? { proofHash } : { amount: campaign.incomeClaimable }) });
    if (await anotherStepOpen(step, wallet.ownerId, contractId)) {
      await closeOrganizerStep(step, "failed");
      throw new CauseV5Refusal("checking");
    }
    const claim = TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET);
    let send: CauseV5IncomeRow | null = null;
    if (to) try {
      send = await saveIncomeSend({ ownerId: wallet.ownerId, walletAddress: wallet.address, contractId, campaignId: campaign.id, exchange: to.exchange,
        destination: to.destination, memo: to.memo, practice: to.practice, claimHash: hash, claimInnerHash: Buffer.from(claim.hash()).toString("hex"),
        claimMaxTime: step.maxTime, claimedBefore: campaign.incomeClaimed });
      if (!send) throw new CauseV5Refusal("checking");
    } catch (error) {
      // Nothing was submitted: without its row, nobody would know where the claimed money was meant to go.
      await closeOrganizerStep(step, "failed");
      throw error;
    }
    // A hold stops the fee and tips, never the photos.
    const stopped = kind === "proof" ? null : await stoppedNow(contractId, campaign.id);
    if (stopped) {
      if (send) await closeClaim(send, { landed: false, at: 0 });
      await closeOrganizerStep(step, "failed");
      throw new CauseV5Refusal(stopped);
    }
    // From here it may have landed, so only Stellar's answer counts, never an error.
    let status: OrganizerStepStatus = "submitting", feeRefused = false;
    try {
      const sent = await submitPreparedContractCallAs(signing, intent.transactionXdr, expected);
      if (send) send = sent.ok ? await closeClaim(send, { landed: true, at: Date.now(), value: sent.value })
        : sent.hash ? await settleIncomeSend(send) : await closeClaim(send, { landed: false, at: 0 });
      feeRefused = !sent.ok && networkFeeRefused(sent.error);
      if (sent.ok) await closeOrganizerStep(step, status = "confirmed", sent.value);
      // Without a hash it never left (the sponsor refused the fee, say), so it can be reviewed again at once.
      else if (!sent.hash) await closeOrganizerStep(step, status = "failed");
      else status = await settleOrganizerStep(step);
    } catch (error) { failure(error); }
    // The money is in Personal: whatever happens now is told by the saved row, never by an error.
    let refused: CauseV5ActionCode | undefined;
    if (send?.status === "held" && "sequence" in claim) try { await payIncome(send, BigInt(claim.sequence)); } catch (error) { refused = failure(error).code; }
    if (feeRefused) throw new CauseV5Refusal("network_fee");
    if (status !== "confirmed" && !(send && status === "submitting")) throw new CauseV5Refusal(status === "failed" ? "unavailable" : "checking");
    const page = await latest(routeId).catch(() => ({ ok: false as const, code: "checking" as const }));
    // The claim worked, so this is no failure: the card of the money that waits says why it went no further.
    if (refused && page.ok && page.view.income.last?.state === "not_sent")
      return { ok: true, view: { ...page.view, income: { ...page.view.income, last: { ...page.view.income.last, refused } } } };
    return page;
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

function stepCall(campaignId: bigint, proofHash: string | null) {
  return proofHash === null ? { method: "claim_income", args: [sc.u64(campaignId)] }
    : { method: "post_proof", args: [sc.u64(campaignId), sc.bytes(Buffer.from(proofHash, "hex"))] };
}

/** Saves the review of a step on the cause just read. */
async function prepareStep(routeId: string, cause: OrganizerCause, proofHash: string | null, to: CauseV5WithdrawalRow | null = null) {
  const { wallet, contractId, campaign } = cause;
  const { method, args } = stepCall(campaign.id, proofHash);
  const prepared = await prepareContractCallAs(wallet.address, contractId, method, args);
  const intent = await createConfirmationIntent({ action: proofHash === null ? "cause_v5_claim" : "cause_v5_proof",
    payload: stepReview(routeId, cause, proofHash, to), transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops, expectedWallet: wallet });
  return { ok: true as const, intentId: intent.id, expiresAt: Date.parse(intent.expiresAt) };
}

export async function causeV5PrepareProof(form: FormData): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure> {
  let routeId: string | undefined;
  try {
    const value = form instanceof FormData ? form.get("routeId") : null;
    if (typeof value !== "string") throw new CauseV5Refusal("not_found");
    const cause = await stepCause(value);
    routeId = value;
    const block = proofBlock(cause.campaign, { ...cause, nowSeconds: nowSeconds() });
    if (block) throw new CauseV5Refusal(block);
    const photos = await proofPhotos(form);
    if (!photos) throw new CauseV5Refusal("invalid_photos");
    const { wallet, contractId, campaign } = cause;
    const hash = await saveProof({ ownerId: wallet.ownerId, walletAddress: wallet.address, contractId, campaignId: campaign.id, photos });
    return await prepareStep(value, cause, hash);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5ConfirmProof(intentId: string): Promise<CauseV5ViewResult> {
  return takeStep(intentId, "proof");
}

/** The contract pays the Personal wallet, which must be able to hold USDC. */
async function requirePersonalLine({ campaign }: OrganizerCause): Promise<void> {
  const line = await usdcLineState(campaign.creator);
  if (line !== "ok") throw new CauseV5Refusal(line);
}

export async function causeV5PrepareShare(routeId: string): Promise<{ ok: true; intentId: string; expiresAt: number; amountUnits: string } | CauseV5Failure> {
  try {
    const cause = await stepCause(routeId);
    const block = claimBlock(cause.campaign, cause);
    if (block) throw new CauseV5Refusal(block);
    await requirePersonalLine(cause);
    return { ...await prepareStep(routeId, cause, null), amountUnits: cause.campaign.incomeClaimable.toString() };
  } catch (error) { return failureOn(routeId, error); }
}

export async function causeV5ConfirmShare(intentId: string): Promise<CauseV5ViewResult> {
  return takeStep(intentId, "claim");
}

/** One approval for both payments: the claim into the Personal wallet, and that same amount on to the exchange. */
export async function causeV5PrepareIncomeSend(routeId: string): Promise<CauseV5IncomeReview | CauseV5Failure> {
  try {
    const cause = await stepCause(routeId);
    const block = incomeSendBlock(cause.campaign, cause);
    if (block) throw new CauseV5Refusal(block);
    await requirePersonalLine(cause);
    const to = await checkedIncomeDestination(cause);
    return { ...await prepareStep(routeId, cause, null, to), amountUnits: cause.campaign.incomeClaimable.toString(),
      exchange: to.exchange, address: to.destination, memo: to.memo };
  } catch (error) { return failureOn(routeId, error); }
}

export async function causeV5ConfirmIncomeSend(intentId: string): Promise<CauseV5ViewResult> {
  return takeStep(intentId, "send");
}

/** One of the signed-in organizer's own sends with its cause, both read fresh, and what Stellar says of it by now. */
async function ownIncomeSend(sendId: unknown): Promise<{ row: CauseV5IncomeRow; routeId: string; cause: OrganizerCause }> {
  const wallet = await getConfirmationWallet();
  const row = typeof sendId === "string" ? await readIncomeSend(sendId, wallet.ownerId) : null;
  if (!row) throw new CauseV5Refusal("not_found");
  const routeId = `v5-${row.campaignId}`;
  const cause = await readOrganizerCause(routeId);
  if (cause.contractId !== row.contractId || cause.wallet.address !== row.walletAddress) throw new CauseV5Refusal("not_found");
  return { row: await settleIncomeSend(row), routeId, cause };
}

/** What waits in the Personal wallet to go on to the exchange, or a refusal. The cause and the reports on it were just read. */
function heldIncome({ row, cause }: { row: CauseV5IncomeRow; cause: OrganizerCause }): bigint {
  if (row.status !== "held" || row.amount === null) throw new CauseV5Refusal(row.status === "not_claimed" || row.status === "kept" ? "not_found" : "checking");
  const block = incomeAgainBlock(cause.campaign, cause, row);
  if (block) throw new CauseV5Refusal(block);
  return row.amount;
}

export async function causeV5PrepareIncomeAgain(sendId: string): Promise<CauseV5AgainReview | CauseV5Failure> {
  let routeId: string | undefined;
  try {
    const own = await ownIncomeSend(sendId), { row, cause } = own;
    routeId = own.routeId;
    const units = heldIncome(own);
    await requireIncomeReady(row, cause.campaign.causeWallet);
    return await reviewAgain("income", row, units, cause, row.walletAddress, null);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5ConfirmIncomeAgain(intentId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const { own, used, holds } = await usedAgain(intentId, "income", ownIncomeSend);
    routeId = own.routeId;
    if (used) throw new CauseV5Refusal("checking");
    const { row } = own;
    if (!holds(heldIncome(own))) throw new CauseV5Refusal("expired");
    const { status } = await payIncome(row).catch(error => toldByRow(row, () => readIncomeSend(row.id, row.ownerId), error));
    if (status !== "sent") throw new CauseV5Refusal(status === "held" ? "not_sent" : "checking");
    return await latest(routeId).catch(() => ({ ok: false as const, code: "checking" as const }));
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}

export async function causeV5KeepIncome(sendId: string): Promise<CauseV5ViewResult> {
  let routeId: string | undefined;
  try {
    const own = await ownIncomeSend(sendId);
    routeId = own.routeId;
    if (!await keepIncome(own.row)) throw new CauseV5Refusal("checking");
    return await latest(routeId);
  } catch (error) { return routeId ? failureOn(routeId, error) : failure(error); }
}
