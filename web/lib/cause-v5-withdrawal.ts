import type { CauseV5ActionCode, CauseV5Exchange, CauseV5WithdrawalState } from "./cause-v5-view.ts";

// Cause v5 withdrawals: what one saved row may become, and when a payment may be made again. Two payments per row: the
// contract pays the cause wallet, then the cause wallet pays the exchange. Pure: the reads and the writes are in
// lib/server/causeV5Withdrawals.ts, and the database refuses any other step (trigger cause_v5_withdrawals_guard).
//
//   withdrawing -> held | not_withdrawn        the contract's withdraw
//   held -> forwarding -> forwarded | held     the exchange payment; `held` again only when it provably did not land
//   held -> held                               another address, named by the organizer; everything else stays
//   held -> returning                          Salapi stopped the cause: the money is the donors' again, for good
//                                              (lib/cause-v5-returns.ts), and nothing can go to an exchange any more

export type CauseV5WithdrawalStatus = "withdrawing" | "not_withdrawn" | "held" | "forwarding" | "forwarded" | "returning";

export type CauseV5WithdrawalRow = {
  id: string;
  ownerId: string;
  walletAddress: string;
  contractId: string;
  campaignId: bigint;
  /** The contract's index: `withdrawal_count` just before it. */
  index: number;
  gross: bigint;
  arrive: bigint;
  /** Salapi's 2%, in the contract's two parts of 1%. */
  vault: bigint;
  salapi: bigint;
  organizer: bigint;
  note: string;
  /** Nobody had seen money arrive at `destination` when this was sent there: a small first withdrawal, or held money the
   *  organizer sent to another address. The screen asks whether it arrived. */
  first: boolean;
  practice: boolean;
  exchange: CauseV5Exchange;
  destination: string;
  memo: string;
  status: CauseV5WithdrawalStatus;
  withdrawHash: string;
  withdrawMaxTime: bigint;
  forwardAttempts: number;
  forwardHash: string | null;
  /** While `held`: the number a rebuilt payment must use, or null when the next free one is right. */
  forwardSequence: bigint | null;
  forwardMaxTime: bigint | null;
  seen: boolean;
  /** Milliseconds: when the withdrawal landed, or when it was saved while that is unknown. */
  at: number;
};

/** What Stellar said about one saved hash; null when it could not be asked. `value` is what the contract returned, `hash`
 *  the one its transaction is kept under: a fee-bump's own, also when it was asked for by the payment inside it.
 *  `ledgerTime` and `oldestTime` are the close times of the newest and the oldest ledger that answer covers. */
export type ChainAnswer = { status: "SUCCESS"; at: number; hash?: string; value?: unknown } | { status: "FAILED" } | { status: "NOT_FOUND"; ledgerTime: bigint; oldestTime: bigint } | null;

/** Leeway past an envelope's expiry before its absence proves anything. */
export const EXPIRY_MARGIN_SECONDS = 30n;
/** How long a reviewed payment is valid (lib/server/stellar.ts CONFIRMATION_TTL_SECONDS), and a little more. */
const ENVELOPE_SECONDS = 150n;

/** Not found in a ledger that closed well after the envelope's last valid second: it can never land any more. */
export function expiredUnseen(answer: ChainAnswer, maxTime: bigint): boolean {
  return answer?.status === "NOT_FOUND" && answer.ledgerTime > maxTime + EXPIRY_MARGIN_SECONDS;
}

/** Not found by a node that still holds every ledger this envelope was ever valid in (it is signed at most
 *  `ENVELOPE_SECONDS` before it expires): it never landed. */
export function neverLanded(answer: ChainAnswer, maxTime: bigint): boolean {
  return expiredUnseen(answer, maxTime) && answer?.status === "NOT_FOUND" && answer.oldestTime <= maxTime - ENVELOPE_SECONDS;
}

/**
 * The contract's withdraw. `withdrawalCount` is the cause's count read AFTER `answer`, or null when unread. A permit
 * fits one index only and a cause has one open row, so a count past this row's index means this withdraw landed even if
 * the RPC no longer knows its hash.
 */
export function withdrawOutcome(answer: ChainAnswer, row: Pick<CauseV5WithdrawalRow, "index" | "withdrawMaxTime">,
  withdrawalCount: number | null): "held" | "not_withdrawn" | "checking" {
  if (answer?.status === "SUCCESS") return "held";
  if (answer?.status === "FAILED") return "not_withdrawn";
  if (!expiredUnseen(answer, row.withdrawMaxTime) || withdrawalCount === null || withdrawalCount < row.index) return "checking";
  return withdrawalCount === row.index ? "not_withdrawn" : "held";
}

/**
 * A payment out of the cause wallet: to the exchange, or back to a donor. `after` is read AFTER `answer`: the cause wallet's
 * sequence number, and what Horizon says of the saved hash (`landed`: true, false for a failed one, null when unknown).
 * `held` answers the sequence number a rebuilt payment must use, so an old and a new envelope can never both land:
 * - failed on chain: its number is used up, so the one after it. A node that has not seen the failure yet still answers
 *   the used one, and a payment built on that could never land;
 * - expired with the number unused: that SAME number;
 * - expired with the number used: something landed. Never rebuilt unless Horizon says that very payment failed.
 */
export function forwardOutcome(answer: ChainAnswer, row: { forwardSequence: bigint; forwardMaxTime: bigint },
  after: { sequence: bigint; landed: boolean | null } | null,
): { status: "forwarded" | "checking" } | { status: "held"; sequence: bigint } {
  if (answer?.status === "SUCCESS") return { status: "forwarded" };
  const next = { status: "held" as const, sequence: row.forwardSequence + 1n };
  if (answer?.status === "FAILED") return next;
  if (!expiredUnseen(answer, row.forwardMaxTime) || !after || after.sequence < row.forwardSequence - 1n) return { status: "checking" };
  if (after.sequence === row.forwardSequence - 1n) return { status: "held", sequence: row.forwardSequence };
  if (after.landed === null) return { status: "checking" };
  return after.landed ? { status: "forwarded" } : next;
}

/** A row whose money or outcome is still open: at most one per cause (unique index in the database). */
export function withdrawalInFlight(row: Pick<CauseV5WithdrawalRow, "status">): boolean {
  return row.status === "withdrawing" || row.status === "held" || row.status === "forwarding";
}

export function withdrawalState(row: Pick<CauseV5WithdrawalRow, "status" | "first" | "seen">): CauseV5WithdrawalState {
  if (row.status === "not_withdrawn") return "failed";
  if (row.status === "held" || row.status === "returning") return "not_sent";
  if (row.status !== "forwarded") return "checking";
  return row.first && !row.seen ? "sent" : "arrived";
}

/** An address counts as verified for one organizer with one memo: another memo may be another person's account. */
export const destinationKey = (address: string, memo: string): string => `${address} ${memo}`;

/** Which exchange payment comes next for a withdrawal: its attempt and where it goes. A payment is sent only while the saved
 *  row still says what it was reviewed on. */
export const forwardMark = (row: Pick<CauseV5WithdrawalRow, "forwardAttempts" | "destination" | "memo">): string =>
  `${row.forwardAttempts} ${destinationKey(row.destination, row.memo)}`;

/** The note donors read for the first small withdrawal. It never names the exchange. */
export const FIRST_WITHDRAWAL_NOTE = "First small withdrawal to check the address";
const MAX_NOTE_CHARS = 140;

/** A donor-facing note the contract accepts: 1 to 140 characters (code points), not blank, well-formed. */
export function withdrawalNote(value: unknown): { ok: true; note: string } | { ok: false; code: "note_required" | "note_too_long" } {
  // A lone surrogate has no UTF-8 form, so the contract would hash other bytes than the permit.
  const note = typeof value === "string" && !/\p{Surrogate}/u.test(value) ? value.trim() : "";
  if (!note) return { ok: false, code: "note_required" };
  return [...note].length <= MAX_NOTE_CHARS ? { ok: true, note } : { ok: false, code: "note_too_long" };
}

/** Why the server did not do it, as the code the screens put into words. */
export class CauseV5Refusal extends Error {
  readonly code: CauseV5ActionCode;
  constructor(code: CauseV5ActionCode) { super(`Cause v5: ${code}`); this.code = code; }
}
