import type { CauseV5Campaign } from "./cause-campaign-v5.ts";
import type { CauseV5BlockReason, CauseV5Exchange, CauseV5Income, CauseV5IncomeSend } from "./cause-v5-view.ts";
import { claimBlock, sendBlock, verifiedDestinations, type CauseV5OrganizerInput } from "./cause-v5-view-model.ts";
import { destinationKey, type CauseV5WithdrawalRow } from "./cause-v5-withdrawal.ts";

// The organizer's fee and tips on their way to the exchange. The contract pays them only to the Personal wallet, so it is
// two payments under one approval: the claim, then the Personal wallet pays the exchange exactly what the claim paid. Pure:
// the reads and writes are in lib/server/causeV5Income.ts, and the database refuses any other step (trigger
// cause_v5_income_sends_guard).
//
//   claiming -> held | not_claimed | kept    the contract's claim_income; `kept` when it landed and nobody knows how much
//   held -> sending -> sent | held           the exchange payment; `held` again only when it provably did not land
//   held -> kept                             the organizer leaves the money in the Personal wallet

export type CauseV5IncomeStatus = "claiming" | "not_claimed" | "held" | "sending" | "sent" | "kept";

export type CauseV5IncomeRow = {
  id: string;
  ownerId: string;
  /** The Personal wallet: the claim pays it, and it pays the exchange. */
  walletAddress: string;
  contractId: string;
  campaignId: bigint;
  exchange: CauseV5Exchange;
  destination: string;
  memo: string;
  practice: boolean;
  status: CauseV5IncomeStatus;
  claimHash: string;
  claimMaxTime: bigint;
  /** The contract's `income_claimed` just before the claim. */
  claimedBefore: bigint;
  /** What the contract said the claim paid; null until it landed. */
  amount: bigint | null;
  forwardAttempts: number;
  forwardHash: string | null;
  forwardSequence: bigint | null;
  forwardMaxTime: bigint | null;
  /** Milliseconds: when the claim landed, or when the send was saved while that is unknown. */
  at: number;
};

const OPEN: readonly CauseV5IncomeStatus[] = ["claiming", "held", "sending"];

/**
 * Where the fee and tips of one cause may go: the exchange its last withdrawal went to, once the organizer has seen money
 * arrive there with that memo. Null while that is not so: another small first payment is never made for it.
 */
export function incomeDestination(rows: CauseV5WithdrawalRow[], campaignId: bigint): CauseV5WithdrawalRow | null {
  const last = rows.find(row => row.campaignId === campaignId && row.status !== "not_withdrawn");
  return last && verifiedDestinations(rows).has(destinationKey(last.destination, last.memo)) ? last : null;
}

type IncomeInput = Pick<CauseV5OrganizerInput, "rows" | "reports" | "passkey"> & {
  /** This cause's saved sends, newest first; null when they could not be read, or their table is not there yet. */
  income: CauseV5IncomeRow[] | null;
};

/** Why the open fee and tips can't go to the exchange now. They can still move to Personal: `claimBlock` alone says that. */
export function incomeSendBlock(campaign: CauseV5Campaign, input: IncomeInput): CauseV5BlockReason | null {
  if (input.income === null) return "unavailable";
  const block = claimBlock(campaign, input) ?? sendBlock(campaign, input);
  if (block) return block;
  if (input.income.some(row => OPEN.includes(row.status))) return "withdrawal_in_flight";
  return incomeDestination(input.rows!, campaign.id) ? null : "address_not_confirmed";
}

/** What the organizer sees of the newest send. One left in Personal is over: the card's own total tells it. So is one that
 *  never landed, once the same money moved another way. */
function sendView(row: CauseV5IncomeRow | undefined, claimed: bigint): CauseV5IncomeSend | null {
  if (!row || row.status === "kept" || row.status === "not_claimed" && claimed !== row.claimedBefore) return null;
  return { id: row.id, state: row.status === "sent" ? "sent" : row.status === "held" ? "not_sent" : row.status === "not_claimed" ? "failed" : "checking",
    amountUnits: row.amount?.toString() ?? null, at: row.at, exchange: row.exchange, practice: row.practice, address: row.destination, memo: row.memo,
    hash: row.status === "sent" ? row.forwardHash : null };
}

export function causeV5IncomeView(campaign: CauseV5Campaign, input: IncomeInput): CauseV5Income {
  const to = incomeDestination(input.rows ?? [], campaign.id), block = incomeSendBlock(campaign, input), sends = input.income ?? [];
  const total = (statuses: readonly CauseV5IncomeStatus[]) => sends.reduce((sum, row) => statuses.includes(row.status) ? sum + (row.amount ?? 0n) : sum, 0n);
  const sent = total(["sent"]), moved = campaign.incomeClaimed - sent - total(OPEN);
  return {
    can: block === null ? { allowed: true } : { allowed: false, reason: block },
    destination: to && { exchange: to.exchange, address: to.destination, memo: to.memo, practice: to.practice },
    last: sendView(sends[0], campaign.incomeClaimed),
    sentUnits: sent.toString(), movedUnits: (moved > 0n ? moved : 0n).toString(),
  };
}
