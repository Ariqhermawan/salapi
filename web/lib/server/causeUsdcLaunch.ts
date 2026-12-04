import "server-only";

import { CAUSE_USDC_NOTES } from "@/lib/cause-usdc-lines";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { usdcLineState } from "@/lib/server/causeUsdcLines";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";

/*
 * What Create needs for a cause on the USDC deployment (DESIGN.md §1.4, PR-08): the goal in USD cents becomes USDC units
 * exactly (`cents × 100,000`), with no market quote, and is published as `{ asset: "USDC", units, usdCents }`.
 */

/** The Create refusal on an archive deployment (the Cause v2 XLM one once this account creates in USDC). */
export const ARCHIVED_CREATE = CAUSE_USDC_NOTES.archivedCreate;
/** The Create refusal on the USDC deployment for an account that no longer creates there (out of preview, a rollback). */
export const USDC_CREATE_CLOSED = CAUSE_USDC_NOTES.usdcCreateClosed;

/** One USDC stage amount, exactly: `cents × 100,000` units. No quote is read. */
export function usdcStageUnits(cents: number, max: bigint): bigint {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("The USD goal is outside the supported Testnet range.");
  const value = usdCentsToUsdcUnits(BigInt(cents));
  if (value <= 0n || value > max) throw new Error("The USD goal is outside the supported Testnet range.");
  return value;
}

/** The published USDC goal `{ asset: "USDC", units, usdCents }` for `units`, with units exactly `usdCents × 100,000`. */
export function usdcGoalMatches(goal: Record<string, unknown> | undefined, units: string): boolean {
  return goal?.asset === "USDC" && goal.units === units && typeof goal.usdCents === "number" && Number.isSafeInteger(goal.usdCents)
    && goal.usdCents > 0 && usdCentsToUsdcUnits(BigInt(goal.usdCents)).toString() === units;
}

/**
 * [C26] A note for Review, never a block: a payout wallet that does not exist on Stellar yet, or that cannot receive USDC
 * yet, cannot be paid until it can. Null when it can, or when it could not be read.
 */
export async function usdcPayoutNote(payoutWallet: string): Promise<string | null> {
  try {
    const state = await usdcLineState(payoutWallet);
    return state === "ok" ? null : state === "no_account" ? CAUSE_USDC_NOTES.missingAccount : CAUSE_USDC_NOTES.payoutWarning;
  } catch { return null; }
}

/** The English launch line (screens word it in the reader's language from the structured `launch`). No quote, no stroops. */
export function usdcLaunchSummary(input: { title: string; payout: string; goalCents: number; organizerFeeBps: number; feeStroops: string }) {
  const goal = `$${Math.floor(input.goalCents / 100)}.${String(input.goalCents % 100).padStart(2, "0")}`;
  return `Launch “${input.title}” for @${input.payout}. Goal: ${goal} net to the cause, in USDC. Organizer fee: ${input.organizerFeeBps / 100}%. `
    + `Network fee: up to ${formatXlmDisplay(input.feeStroops, 7)} XLM.`;
}
