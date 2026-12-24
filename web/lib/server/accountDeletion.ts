// Self-serve account deletion (Google Play's account-deletion rule; owner decisions 12 Dec 2026: the wallet's Testnet
// USDC goes back to the treasury first, organizers are deleted by request at hallo@salapi.app). Type imports only, so the
// order of the steps is tested on its own (scripts/account-deletion.test.mts); app/account-delete-actions.ts wires
// the real Supabase and Stellar calls in.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { DiditKycRow } from "@/lib/server/diditKyc";

export type AccountDeletionCode = "signed_out" | "organizer" | "sweep_failed" | "passkey" | "unavailable";
export type AccountDeletionResult = { ok: true } | { ok: false; code: AccountDeletionCode };

export type AccountDeletionDeps = {
  /** Causes this account submitted or published. Their public metadata lives in rows that cascade with the account. */
  launchedCauseCount(userId: string): Promise<number>;
  /** The stored wallet: null when there is none, "invalid" when its key cannot be read, "passkey" when its owner has it. */
  wallet(userId: string): Promise<{ publicKey: string; secret: string } | null | "invalid" | "passkey">;
  /** The wallet's Testnet USDC in 7-decimal units (0n without a trustline or account); throws when unknown. */
  usdcUnits(publicKey: string): Promise<bigint>;
  /** Sends that balance to the treasury; true only once the network confirmed it. */
  sweepToTreasury(secret: string, units: bigint): Promise<boolean>;
  /** True while a sign-up grant to this account is being paid: it would land after the key is gone. */
  grantInFlight(userId: string): Promise<boolean>;
  /** True while money of a cause Salapi stopped is being paid back to this wallet: it would land after the key is gone. */
  returnInFlight(publicKey: string): Promise<boolean>;
  /** What Didit holds about this account's identity checks. Throws when unreadable: their ids go with the account. */
  identityChecks(userId: string): Promise<DiditKycRow[]>;
  /** Asks Didit to erase them, once the account is gone. Never fails the deletion: what is left goes to the team. */
  eraseIdentityChecks(checks: DiditKycRow[]): void;
  /** True while an Add money or Withdraw order is on its way in or out: its USDC, or its return, needs the key. */
  orderInFlight(userId: string): Promise<boolean>;
  /** Best effort: files kept under the account's own storage folder. */
  removeFiles(userId: string): Promise<void>;
  /** Deletes the Auth user; every row keyed to it cascades, including the encrypted wallet key. */
  deleteUser(userId: string): Promise<boolean>;
};

// "prepared" too: its launch may already be on the network while the row waits for the receipt.
const LAUNCHED = ["prepared", "submitted", "published"];
/** PostgREST and Postgres for "this table does not exist": the Cause v5 migrations may not be applied yet. */
export const NO_TABLE = new Set(["PGRST205", "42P01"]);

/**
 * Launched causes, plus any Cause v5 cause wallet, even of a draft whose launch failed: that wallet's row blocks the
 * account's deletion in the database (on delete restrict), so it has to answer "organizer" before any money moves.
 * Throws when a count cannot be read. The wallet lookup selects a row on purpose: a head count of a missing table comes
 * back with neither a count nor an error code.
 */
export async function launchedCauseCount(admin: SupabaseClient, userId: string): Promise<number> {
  let total = 0;
  for (const table of ["cause_campaign_v1_drafts", "cause_campaign_v2_drafts"]) {
    const { count, error } = await admin.from(table).select("draft_id", { count: "exact", head: true })
      .eq("owner_id", userId).in("status", LAUNCHED);
    if (error || count == null) throw new Error("Cause lookup failed");
    total += count;
  }
  const wallets = await admin.from("cause_wallets").select("draft_id").eq("owner_id", userId).limit(1);
  if (wallets.error ? !NO_TABLE.has(wallets.error.code) : !Array.isArray(wallets.data)) throw new Error("Cause wallet lookup failed");
  return total + (wallets.data?.length ?? 0);
}

export async function deleteAccount(userId: string, deps: AccountDeletionDeps): Promise<AccountDeletionResult> {
  if (await deps.launchedCauseCount(userId) > 0) return { ok: false, code: "organizer" };
  // Read first: a failure here stops before any money moves, and afterwards nobody could name them to Didit.
  const checks = await deps.identityChecks(userId);
  const wallet = await deps.wallet(userId);
  if (wallet === "invalid") return { ok: false, code: "unavailable" };
  if (wallet === "passkey") return { ok: false, code: "passkey" };
  // USDC in the wallet or on its way to it (a sign-up grant, a part of a stopped cause, a Send) would be stranded once the
  // key is gone.
  const unsettled = async () => {
    if (!wallet) return false;
    try { return await deps.grantInFlight(userId) || await deps.returnInFlight(wallet.publicKey) || await deps.orderInFlight(userId)
      || await deps.usdcUnits(wallet.publicKey) > 0n; }
    catch { return true; }
  };
  if (wallet) {
    // Asked before the sweep too: it would race a withdrawal's payment for the same USDC.
    try { if (await deps.orderInFlight(userId)) return { ok: false, code: "sweep_failed" }; } catch { return { ok: false, code: "sweep_failed" }; }
    let units: bigint;
    try { units = await deps.usdcUnits(wallet.publicKey); } catch { return { ok: false, code: "sweep_failed" }; }
    // Never erase a key while its USDC is still in the wallet: a failed or unconfirmed sweep stops here, and a retry
    // reads the balance again, so a sweep that did land is never sent twice.
    if (units > 0n && !await deps.sweepToTreasury(wallet.secret, units)) return { ok: false, code: "sweep_failed" };
  }
  if (await unsettled()) return { ok: false, code: "sweep_failed" };
  await deps.removeFiles(userId);
  // Removing files takes a while, so the wallet is read once more right before its key goes. Not "sweep_failed", which
  // tells the user nothing was deleted.
  if (await unsettled()) return { ok: false, code: "unavailable" };
  if (!await deps.deleteUser(userId)) return { ok: false, code: "unavailable" };
  if (checks.length) deps.eraseIdentityChecks(checks);
  return { ok: true };
}
