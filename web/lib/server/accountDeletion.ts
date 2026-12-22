// Self-serve account deletion (Google Play's account-deletion rule; owner decisions 12 Dec 2026: the wallet's Testnet
// USDC goes back to the treasury first, organizers are deleted by request at hallo@salapi.app). No imports, so the
// order of the steps is tested on its own (scripts/account-deletion.test.mts); app/account-delete-actions.ts wires
// the real Supabase and Stellar calls in.

export type AccountDeletionCode = "signed_out" | "organizer" | "sweep_failed" | "unavailable";
export type AccountDeletionResult = { ok: true } | { ok: false; code: AccountDeletionCode };

export type AccountDeletionDeps = {
  /** Causes this account submitted or published. Their public metadata lives in rows that cascade with the account. */
  launchedCauseCount(userId: string): Promise<number>;
  /** The stored wallet: null when there is none, "invalid" when its key cannot be read. */
  wallet(userId: string): Promise<{ publicKey: string; secret: string } | null | "invalid">;
  /** The wallet's Testnet USDC in 7-decimal units (0n without a trustline or account); throws when unknown. */
  usdcUnits(publicKey: string): Promise<bigint>;
  /** Sends that balance to the treasury; true only once the network confirmed it. */
  sweepToTreasury(secret: string, units: bigint): Promise<boolean>;
  /** True while a sign-up grant to this account is being paid: it would land after the key is gone. */
  grantInFlight(userId: string): Promise<boolean>;
  /** Best effort: files kept under the account's own storage folder. */
  removeFiles(userId: string): Promise<void>;
  /** Deletes the Auth user; every row keyed to it cascades, including the encrypted wallet key. */
  deleteUser(userId: string): Promise<boolean>;
};

export async function deleteAccount(userId: string, deps: AccountDeletionDeps): Promise<AccountDeletionResult> {
  if (await deps.launchedCauseCount(userId) > 0) return { ok: false, code: "organizer" };
  const wallet = await deps.wallet(userId);
  if (wallet === "invalid") return { ok: false, code: "unavailable" };
  // USDC in the wallet or on its way to it (a sign-up grant, a Send) would be stranded once the key is gone.
  const unsettled = async () => {
    if (!wallet) return false;
    try { return await deps.grantInFlight(userId) || await deps.usdcUnits(wallet.publicKey) > 0n; } catch { return true; }
  };
  if (wallet) {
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
  return await deps.deleteUser(userId) ? { ok: true } : { ok: false, code: "unavailable" };
}
