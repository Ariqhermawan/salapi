import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import type { VaultDeployment } from "@/lib/server/vaultDeployments";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import { vaultUsdcLineRefusal, type VaultUsdcLineRefusal } from "@/lib/vault-usdc";

/*
 * USDC trustline pre-checks for the USDC Disaster Vault (DESIGN.md PR-10, [C19], §1.5 R3). A pair payout transfers to
 * two `G…` partner wallets; one without an authorized Circle USDC trustline traps the whole release with SAC #13 (#11
 * when frozen), and inside the vault those numbers collide with its own errors. So each partner is read on Horizon
 * before a guardian signs, and a missing line gets its own sentence: nothing traps. The XLM vault pays native XLM, which
 * needs no trustline, so it is never checked and its actions are exactly as before.
 */

export type UsdcLineState = "ok" | "no_account" | "no_trustline" | "unauthorized";

/** One account's Circle USDC line: a Horizon 404 is `no_account` (it never existed on chain, [C26]). Throws when unreadable. */
export async function usdcLineState(address: string): Promise<UsdcLineState> {
  const account = await readTestnetAccount(address);
  if (!account) return "no_account";
  const line = testnetUsdcBalance(account);
  return !line.trustline ? "no_trustline" : line.authorized ? "ok" : "unauthorized";
}

/**
 * The first partner wallet that cannot receive this vault's USDC, as a typed refusal; null when every one can, or for
 * the XLM vault (nothing to check, no read). Unreadable lines refuse ("could not be checked"): a guardian action on the
 * USDC vault never goes ahead on a guess.
 */
export async function vaultPartnerLineRefusal(vault: Pick<VaultDeployment, "asset">, wallets: readonly string[]): Promise<VaultUsdcLineRefusal | null> {
  if (vault.asset !== "USDC") return null;
  if (!wallets.length || !wallets.every(wallet => StrKey.isValidEd25519PublicKey(wallet))) return vaultUsdcLineRefusal("partner", "unavailable", null);
  let states: UsdcLineState[];
  try { states = await Promise.all(wallets.map(usdcLineState)); }
  catch { return vaultUsdcLineRefusal("partner", "unavailable", null); }
  const index = states.findIndex(state => state !== "ok");
  if (index < 0) return null;
  return vaultUsdcLineRefusal("partner", states[index] === "unauthorized" ? "unauthorized" : "no_trustline", wallets[index]);
}

/** The accepting partner's own line on the USDC vault (null for the XLM vault, or when it can receive USDC). */
export async function vaultOwnLineRefusal(vault: Pick<VaultDeployment, "asset">, wallet: string): Promise<VaultUsdcLineRefusal | null> {
  if (vault.asset !== "USDC") return null;
  let state: UsdcLineState;
  try { state = await usdcLineState(wallet); }
  catch { return vaultUsdcLineRefusal("partner", "unavailable", null); }
  return state === "ok" ? null : vaultUsdcLineRefusal("self", state === "unauthorized" ? "unauthorized" : "no_trustline", wallet);
}
