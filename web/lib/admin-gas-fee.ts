// What the network-fee sponsor has and may spend (docs/usdc-migration/FEE-SPONSORSHIP.md), for the Gas fee page
// (lib/admin-money-view.ts) and the daily digest. lib/server/adminGasFee.ts reads it; who it paid for is in the fee ledger.
import { wibDay } from "./admin-users.ts";

export type GasFeeAccount = {
  nativeStroops: bigint;
  /** Native less the account's reserve (which counts every reserve it sponsors) and liabilities. */
  availableStroops: bigint;
  /** Entries whose base reserve the sponsor carries (a new wallet counts 2, a trustline 1). */
  sponsoring: number;
  baseReserveStroops: bigint;
};

export type SponsorLimits = {
  mode: "on" | "off" | "unavailable";
  /** The highest fee the sponsor offers per envelope; null when the sponsor key cannot be used, so the cap is unknown. */
  capStroops: bigint | null;
  dailyLimit: number;
  floorStroops: bigint;
  /** Sign-ups stop here, above that floor. */
  signupFloorStroops: bigint;
  /** null: Horizon could not be read. "missing": Horizon has no such account (never funded, or wiped by a Testnet reset). */
  account: GasFeeAccount | "missing" | null;
  /** Envelopes the app recorded in the window that never reached the ledger; null when it cannot be told. */
  unlanded: number | null;
};

/** The digest's: with what the sponsor paid in the window, newest first. null: Horizon could not be read. */
export type GasFeeData = SponsorLimits & { history: readonly { at: string; feeStroops: bigint }[] | null };

const WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const WIB_OFFSET_MS = 7 * 3_600_000;

/** The instant the 30-day window opens: 00:00 WIB, 29 days before today (WIB). */
export function gasFeeWindowStart(now: Date): number {
  return Date.parse(`${wibDay(now.toISOString())}T00:00:00Z`) - (WINDOW_DAYS - 1) * DAY_MS - WIB_OFFSET_MS;
}

/** Whole days the sponsor's headroom above its floor lasts at the last 7 days' average spend (fees plus reserves taken
 *  on); null when nothing was spent. */
export function runwayDays(headroomStroops: bigint, last7dStroops: bigint): bigint | null {
  if (last7dStroops <= 0n) return null;
  return headroomStroops <= 0n ? 0n : headroomStroops * 7n / last7dStroops;
}
