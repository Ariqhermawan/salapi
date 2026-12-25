import type { CauseV5Campaign } from "./cause-campaign-v5.ts";
import type { CauseV5BlockReason, CauseV5Capability, CauseV5Exchange, CauseV5Income, CauseV5IncomeSend } from "./cause-v5-view.ts";
import { claimBlock, sendBlock, verifiedDestinations, type CauseV5OrganizerInput } from "./cause-v5-view-model.ts";
import { destinationKey, withdrawalInFlight, type CauseV5WithdrawalRow } from "./cause-v5-withdrawal.ts";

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
  /** The Personal wallet's own transaction inside the sponsor's fee-bump; the same hash without a sponsor. */
  forwardInnerHash: string | null;
  forwardSequence: bigint | null;
  forwardMaxTime: bigint | null;
  /** Milliseconds: when the claim landed, or when the send was saved while that is unknown. */
  at: number;
};

/** One cause's saved sends, newest first. "no_table": before their migration, so there are none and none can be saved.
 *  Null: they could not be read, so nobody knows now where claimed money went. */
export type CauseV5IncomeRecords = CauseV5IncomeRow[] | "no_table" | null;
export const savedSends = (records: CauseV5IncomeRecords): CauseV5IncomeRow[] => Array.isArray(records) ? records : [];

const OPEN: readonly CauseV5IncomeStatus[] = ["claiming", "held", "sending"];
const keyOf = (row: Pick<CauseV5IncomeRow, "destination" | "memo">) => destinationKey(row.destination, row.memo);
const lastWithdrawal = (rows: CauseV5WithdrawalRow[], campaignId: bigint) =>
  rows.find(row => row.campaignId === campaignId && row.status !== "not_withdrawn");

/**
 * Where the fee and tips of one cause may go: the exchange its last withdrawal arrived at, once the organizer has seen money
 * there with that memo. Null while that is not so: another small first payment is never made for it.
 */
export function incomeDestination(rows: CauseV5WithdrawalRow[], campaignId: bigint): CauseV5WithdrawalRow | null {
  const last = lastWithdrawal(rows, campaignId);
  return last?.status === "forwarded" && verifiedDestinations(rows).has(keyOf(last)) ? last : null;
}

/** Why nothing may go to the exchange of the last withdrawal now. */
function arrivalBlock(rows: CauseV5WithdrawalRow[], campaignId: bigint): CauseV5BlockReason | null {
  const last = lastWithdrawal(rows, campaignId);
  if (last && withdrawalInFlight(last)) return "withdrawal_in_flight";
  return incomeDestination(rows, campaignId) ? null : "address_not_confirmed";
}

type IncomeInput = Pick<CauseV5OrganizerInput, "rows" | "reports" | "held" | "passkey"> & { income: CauseV5IncomeRecords };

/** Why the open fee and tips can't go to the exchange now. They can still move to Personal: `claimBlock` alone says that. */
export function incomeSendBlock(campaign: CauseV5Campaign, input: IncomeInput): CauseV5BlockReason | null {
  if (!Array.isArray(input.income)) return "unavailable";
  const block = claimBlock(campaign, input) ?? sendBlock(campaign, input);
  if (block) return block;
  if (input.income.some(row => OPEN.includes(row.status))) return "withdrawal_in_flight";
  return arrivalBlock(input.rows!, campaign.id);
}

/** Why the money of a `held` send can't go on to the address it was approved for. It can always be left in Personal. The
 *  organizer may have left that address since, for a reason nobody told Salapi. */
export function incomeAgainBlock(campaign: Pick<CauseV5Campaign, "id" | "frozenAt">, input: Omit<IncomeInput, "income">,
  row: Pick<CauseV5IncomeRow, "destination" | "memo">): CauseV5BlockReason | null {
  if (input.passkey) return "passkey_wallet";
  const block = sendBlock(campaign, input);
  if (block) return block;
  const last = lastWithdrawal(input.rows!, campaign.id);
  return last && keyOf(last) === keyOf(row) ? arrivalBlock(input.rows!, campaign.id) : "address_not_confirmed";
}

const capability = (reason: CauseV5BlockReason | null): CauseV5Capability => reason === null ? { allowed: true } : { allowed: false, reason };

const SHOWN: Record<CauseV5IncomeStatus, CauseV5IncomeSend["state"]> =
  { claiming: "checking", sending: "checking", held: "not_sent", sent: "sent", not_claimed: "failed", kept: "unknown_amount" };

/** What the organizer sees of the newest send. One they left in Personal is over: the card's own total tells it. So is one
 *  that never landed, once the same money moved another way. One that stayed there because nobody can read what the claim
 *  paid is told: they approved a payment that will not come. */
function sendView(row: CauseV5IncomeRow | undefined, campaign: CauseV5Campaign, input: IncomeInput): CauseV5IncomeSend | null {
  if (!row || row.status === "kept" && row.amount !== null || row.status === "not_claimed" && campaign.incomeClaimed !== row.claimedBefore) return null;
  return { id: row.id, again: capability(incomeAgainBlock(campaign, input, row)), state: SHOWN[row.status],
    amountUnits: row.amount?.toString() ?? null, at: row.at, exchange: row.exchange, practice: row.practice, address: row.destination, memo: row.memo,
    hash: row.status === "sent" ? row.forwardHash : null };
}

export function causeV5IncomeView(campaign: CauseV5Campaign, input: IncomeInput): CauseV5Income {
  const to = incomeDestination(input.rows ?? [], campaign.id), sends = savedSends(input.income), recordsAvailable = input.income !== null;
  const total = (statuses: readonly CauseV5IncomeStatus[]) => sends.reduce((sum, row) => statuses.includes(row.status) ? sum + (row.amount ?? 0n) : sum, 0n);
  // Unread, some of what was claimed may be at the exchange: none of it is called moved to Personal.
  const sent = total(["sent"]), moved = recordsAvailable ? campaign.incomeClaimed - sent - total(OPEN) : 0n;
  return {
    can: capability(incomeSendBlock(campaign, input)),
    destination: to && { exchange: to.exchange, address: to.destination, memo: to.memo, practice: to.practice },
    recordsAvailable, last: sendView(sends[0], campaign, input),
    sentUnits: sent.toString(), movedUnits: (moved > 0n ? moved : 0n).toString(),
  };
}
