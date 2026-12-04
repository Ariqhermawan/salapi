import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import type { VaultDeployment } from "@/lib/server/vaultDeployments";
import { readTestnetAccount, testnetUsdcBalance, usdcLineHeadroomUnits } from "@/lib/server/usdcWallet";
import { vaultUsdcLineRefusal, type VaultUsdcLineRefusal } from "@/lib/vault-usdc";

/*
 * USDC trustline pre-checks for the USDC Disaster Vault (DESIGN.md PR-10, [C19], §1.5 R3). A pair payout transfers to
 * two `G…` partner wallets; one without an authorized Circle USDC trustline traps the whole release with SAC #13 (#11
 * when frozen), and inside the vault those numbers collide with its own errors. So each partner is read on Horizon
 * before a guardian signs, and a missing line gets its own sentence: nothing traps. The XLM vault pays native XLM, which
 * needs no trustline, so it is never checked and its actions are exactly as before.
 */

export type UsdcLineState = "ok" | "no_account" | "no_trustline" | "unauthorized";

type LineRead = { state: UsdcLineState; headroomUnits: bigint | null };

async function readLine(address: string): Promise<LineRead> {
  const account = await readTestnetAccount(address);
  if (!account) return { state: "no_account", headroomUnits: null };
  const line = testnetUsdcBalance(account);
  const state: UsdcLineState = !line.trustline ? "no_trustline" : line.authorized ? "ok" : "unauthorized";
  return { state, headroomUnits: line.trustline ? usdcLineHeadroomUnits(line) : null };
}

/** One account's Circle USDC line: a Horizon 404 is `no_account` (it never existed on chain, [C26]). Throws when unreadable. */
export async function usdcLineState(address: string): Promise<UsdcLineState> {
  return (await readLine(address)).state;
}

/**
 * The first partner wallet that cannot receive this vault's USDC, as a typed refusal; null when every one can, or for
 * the XLM vault (nothing to check, no read). `amounts` (a pair payout's two shares, in units) also checks that each
 * line's limit has room for its share (`line_full`); a limit Horizon does not report is not refused on a guess.
 * Unreadable lines refuse ("could not be checked"): a guardian action on the USDC vault never goes ahead on a guess.
 */
export async function vaultPartnerLineRefusal(vault: Pick<VaultDeployment, "asset">, wallets: readonly string[],
  amounts?: readonly bigint[]): Promise<VaultUsdcLineRefusal | null> {
  if (vault.asset !== "USDC") return null;
  if (!wallets.length || !wallets.every(wallet => StrKey.isValidEd25519PublicKey(wallet))) return vaultUsdcLineRefusal("partner", "unavailable", null);
  let lines: LineRead[];
  try { lines = await Promise.all(wallets.map(readLine)); }
  catch { return vaultUsdcLineRefusal("partner", "unavailable", null); }
  for (const [index, line] of lines.entries()) {
    if (line.state === "unauthorized") return vaultUsdcLineRefusal("partner", "unauthorized", wallets[index]);
    if (line.state !== "ok") return vaultUsdcLineRefusal("partner", "no_trustline", wallets[index]);
    const share = amounts?.[index];
    if (share !== undefined && line.headroomUnits !== null && line.headroomUnits < share)
      return vaultUsdcLineRefusal("partner", "line_full", wallets[index]);
  }
  return null;
}

/** The accepting partner's own line on the USDC vault (null for the XLM vault, or when it can receive USDC). */
export async function vaultOwnLineRefusal(vault: Pick<VaultDeployment, "asset">, wallet: string): Promise<VaultUsdcLineRefusal | null> {
  if (vault.asset !== "USDC") return null;
  let state: UsdcLineState;
  try { state = await usdcLineState(wallet); }
  catch { return vaultUsdcLineRefusal("partner", "unavailable", null); }
  return state === "ok" ? null : vaultUsdcLineRefusal("self", state === "unauthorized" ? "unauthorized" : "no_trustline", wallet);
}
