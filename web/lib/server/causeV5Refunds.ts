import "server-only";

import type { CauseV5Refund, CauseV5RefundFigures } from "@/lib/cause-v5-view";
import { causesGivenTo, closePayment, earlierPayment, paymentOutcome, readPayment, savedUnits, savePayment, tookItsNumber, type GiftOwner, type SavedPayment } from "@/lib/server/causeV5Gifts";
import { withdrawClosesAt } from "@/lib/cause-campaign-v5";
import { fee, FEE_BPS } from "@/lib/cause-v5-money";
import { withdrawalsOver } from "@/lib/cause-v5-view-model";
import { ledgerMs } from "@/lib/ledger-time";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { record } from "@/lib/server/causeV5Request";
import { donorPart } from "@/lib/server/causeV5Returns";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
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

/** How many of a wallet's causes are asked at the same time. */
const AT_ONCE = 40;

/** Every refund this wallet can take now, in the figures its refund card shows: the contract's and, from a stopped cause, their
 *  part of the withdrawal that never left its wallet. `complete`: false when a read failed, so one may be missing here. */
export async function openRefunds(donor: GiftOwner): Promise<{ refunds: { campaignId: string; title: string; payoutUnits: string; openedAt: bigint }[]; complete: boolean }> {
  if (causeV5Phase() === "off") return { refunds: [], complete: true };
  const causes = await causesGivenTo(donor).catch(() => null);
  let complete = causes !== null;
  const ask = async (id: bigint) => {
    const cause = await readCauseV5(id);
    if (!cause) throw new Error("The cause is unavailable.");
    const { contractId, campaign } = cause;
    if (!withdrawalsOver(campaign)) return [];
    const [{ title, payoutUnits }, part] = await Promise.all([refundQuote(contractId, campaign, donor.address),
      donorPart(cause, donor.address).catch(() => { complete = false; return null; })]);
    const units = BigInt(payoutUnits) + (part?.status === "waiting" ? part.units : 0n);
    return units === 0n ? [] : [{ campaignId: id.toString(), title, payoutUnits: units.toString(), openedAt: withdrawClosesAt(campaign) }];
  };
  const read: PromiseSettledResult<Awaited<ReturnType<typeof ask>>>[] = [];
  for (let from = 0; from < (causes?.length ?? 0); from += AT_ONCE) read.push(...await Promise.allSettled(causes!.slice(from, from + AT_ONCE).map(ask)));
  return { refunds: read.flatMap(one => one.status === "fulfilled" ? one.value : []),
    complete: complete && read.every(one => one.status === "fulfilled") };
}

/** What this donor already took back from this cause, before fees: their part of it, and of the held tips and fee. */
async function takenBack(contractId: string, campaignId: bigint, donor: string): Promise<{ share: bigint; income: bigint }> {
  const value = await readContract(contractId, "donor", [sc.u64(campaignId), sc.addr(donor)]);
  if (!record(value) || typeof value.refunded !== "bigint" || typeof value.income_refunded !== "bigint" || value.refunded < 0n || value.income_refunded < 0n)
    throw new Error("The donor record is unavailable.");
  return { share: value.refunded, income: value.income_refunded };
}

/** Both parts together. Only a refund raises it. */
export async function refundedSoFar(contractId: string, campaignId: bigint, donor: string): Promise<bigint> {
  const { share, income } = await takenBack(contractId, campaignId, donor);
  return share + income;
}

/** What a refund that landed at `at` paid, as the contract worked it out then: the share goes with a donor's first refund, and
 *  whole from a cause that was stopped by that time. Only a stopped cause pays income, so a refund with some came after the
 *  stop. ponytail: one without any, in the very second of the stop, is read as one before it. */
async function paidAt(refund: SavedRefund, at: number): Promise<Quote> {
  const [taken, cause] = await Promise.all([takenBack(refund.contractId, refund.campaignId, refund.wallet), readCauseV5(refund.campaignId)]);
  if (!cause) throw new Error("The refund figures are unavailable.");
  const share = refund.mark === 0n ? taken.share : 0n, income = taken.share + taken.income - refund.mark - share;
  const { frozenAt } = cause.campaign, stopped = income > 0n || frozenAt !== null && at > ledgerMs(frozenAt), cut = stopped ? 0n : fee(share, FEE_BPS);
  return quoteOf({ share, vault_fee: cut, salapi_fee: cut, income, payout: share - 2n * cut + income });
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

/** Records how a refund ended. `paid` is what the contract returned, which the RPC forgets after a few days. The figures it
 *  was signed on are never taken for it: the cause may have been stopped in between. */
export async function closeRefund(refund: SavedRefund, status: "confirmed" | "failed", at: number, paid?: unknown): Promise<CauseV5Refund> {
  const figures = status === "confirmed" ? { ...refund.figures, ...(paid ? quoteOf(paid) : await paidAt(refund, at)) } : refund.figures;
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
  const now = await paymentOutcome(refund, "refund", async () => await refundedSoFar(refund.contractId, refund.campaignId, refund.wallet) > refund.mark);
  return now ? closeRefund(refund, now.landed ? "confirmed" : "failed", now.at, now.value) : outcome(refund);
}

/** As `earlierPayment`, for a refund. */
export async function earlierRefund(owner: GiftOwner, campaignId: bigint, transactionXdr: string): Promise<SavedRefund | null> {
  const saved = await earlierPayment(owner, "refund", campaignId, transactionXdr);
  return saved && refundOf(saved);
}

/** One of this wallet's own refunds: by its hash, by its signed review, or the newest on a cause that did not fail. */
export async function readRefund(owner: GiftOwner, by: { hash: string } | { transactionXdr: string } | { campaignId: bigint }): Promise<SavedRefund | null> {
  const saved = await readPayment(owner, "refund", "campaignId" in by ? { ...by, landed: true } : by);
  return saved && refundOf(saved);
}
