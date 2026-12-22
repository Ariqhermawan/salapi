import "server-only";

import type { CauseV5Refund, CauseV5RefundFigures } from "@/lib/cause-v5-view";
import { closePayment, readPayment, savedUnits, savePayment, tookItsNumber, type GiftOwner, type SavedPayment } from "@/lib/server/causeV5Gifts";
import { record } from "@/lib/server/causeV5Request";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { readContract, sc, txLink } from "@/lib/server/stellar";

/*
 * A donor's refunds from Cause v5 causes, saved with their hash in the shared operations table before they are submitted. An
 * outcome nobody saw is looked up here and never sent again. The contract alone decides every amount.
 */

type SavedRefund = SavedPayment & { figures: CauseV5RefundFigures };
type Quote = Pick<CauseV5RefundFigures, "shareUnits" | "vaultUnits" | "salapiUnits" | "incomeUnits" | "payoutUnits">;

/** The contract's `RefundQuote`. A record that does not add up is refused, never repaired. */
function quoteOf(value: unknown): Quote {
  const raw = record(value) ? value : {};
  const [share, vault, salapi, income, payout] = [raw.share, raw.vault_fee, raw.salapi_fee, raw.income, raw.payout].map(units => {
    if (typeof units !== "bigint" || units < 0n) throw new Error("The refund figures are unavailable.");
    return units;
  });
  if (share - vault - salapi + income !== payout) throw new Error("The refund figures are unavailable.");
  return { shareUnits: share.toString(), vaultUnits: vault.toString(), salapiUnits: salapi.toString(), incomeUnits: income.toString(), payoutUnits: payout.toString() };
}

/** What the contract would pay this donor now. It answers an amount before refunds open too: ask only once they are. */
export async function refundQuote(contractId: string, campaign: { id: bigint; title: string }, donor: string): Promise<CauseV5RefundFigures> {
  return { routeId: `v5-${campaign.id}`, title: campaign.title, ...quoteOf(await readContract(contractId, "refund_quote", [sc.u64(campaign.id), sc.addr(donor)])) };
}

/** Everything this donor already took back from this cause, before fees. Only a refund raises it. */
export async function refundedSoFar(contractId: string, campaignId: bigint, donor: string): Promise<bigint> {
  const value = await readContract(contractId, "donor", [sc.u64(campaignId), sc.addr(donor)]);
  if (!record(value) || typeof value.refunded !== "bigint" || typeof value.income_refunded !== "bigint" || value.refunded < 0n || value.income_refunded < 0n)
    throw new Error("The donor record is unavailable.");
  return value.refunded + value.income_refunded;
}

function refundOf(saved: SavedPayment): SavedRefund {
  // A confirmed one keeps what the contract paid; until then, what it was to pay when it was signed.
  const kept = saved.status === "confirmed" ? saved.receipt : saved.payload, units = (key: string) => savedUnits(kept[key]).toString();
  return { ...saved, figures: { routeId: `v5-${saved.campaignId}`, title: saved.title, shareUnits: units("shareUnits"), vaultUnits: units("vaultUnits"),
    salapiUnits: units("salapiUnits"), incomeUnits: units("incomeUnits"), payoutUnits: units("payoutUnits") } };
}

/** As `savePayment`: null when another Confirm already holds this very transaction. */
export async function saveRefund(input: GiftOwner & { contractId: string; campaignId: bigint; figures: CauseV5RefundFigures; mark: bigint;
  hash: string; transactionXdr: string; feeStroops: string }): Promise<SavedRefund | null> {
  const saved = await savePayment({ ...input, action: "refund", amount: BigInt(input.figures.payoutUnits),
    payload: { kind: "cause_v5_refund", asset: "USDC", ...input.figures, mark: input.mark.toString() } });
  return saved && refundOf(saved);
}

/** Records how a refund ended. `paid` is what the contract returned; without it (the RPC forgets after a few days) the
 *  figures it was signed on stand, which the contract never pays less than. */
export async function closeRefund(refund: SavedRefund, status: "confirmed" | "failed", at: number, paid?: unknown): Promise<CauseV5Refund> {
  const figures = status === "confirmed" && paid ? { ...refund.figures, ...quoteOf(paid) } : refund.figures;
  await closePayment(refund.id, status, at, { campaignId: refund.campaignId.toString(), action: "refund", asset: "USDC", amountStroops: figures.payoutUnits,
    ...figures, transactionHash: refund.hash, transactionLink: txLink(refund.hash) });
  return outcome({ ...refund, figures, status, at });
}

async function outcome(refund: SavedRefund): Promise<CauseV5Refund> {
  if (refund.status === "confirmed") return { state: "confirmed", receipt: { ...refund.figures, hash: refund.hash, at: refund.at } };
  if (refund.status !== "failed") return { state: "checking", hash: refund.hash };
  // Two tabs taking it at once: the one that lost its number answers with the one that landed.
  const other = await tookItsNumber(refund, "refund");
  return other ? settleRefund(refundOf(other)) : { state: "failed", hash: refund.hash };
}

/** Asks Stellar what became of an open refund and records the answer. It never sends anything. */
export async function settleRefund(refund: SavedRefund): Promise<CauseV5Refund> {
  if (refund.status === "confirmed" || refund.status === "failed") return outcome(refund);
  const now = await callOutcome(refund.hash, refund.maxTime, async () => await refundedSoFar(refund.contractId, refund.campaignId, refund.wallet) > refund.mark);
  return now ? closeRefund(refund, now.landed ? "confirmed" : "failed", now.at, now.value) : outcome(refund);
}

/** One of this wallet's own refunds: by its hash, by its signed review, or the newest on a cause that did not fail. */
export async function readRefund(owner: GiftOwner, by: { hash: string } | { transactionXdr: string } | { campaignId: bigint }): Promise<SavedRefund | null> {
  const saved = await readPayment(owner, "refund", "campaignId" in by ? { ...by, landed: true } : by);
  return saved && refundOf(saved);
}
