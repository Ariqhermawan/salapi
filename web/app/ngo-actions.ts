"use server";

import { StrKey } from "@stellar/stellar-sdk";
import { disasterV4Proposals } from "@/app/disaster-v4-actions";
import { pinnedVaultDeployments } from "@/lib/server/vaultDeployments";
import { currentWalletPublicKey } from "@/lib/server/userWallet";
import { usdcLineState, type UsdcLineState } from "@/lib/server/vaultUsdcLines";
import type { VaultKey } from "@/lib/vault-key";

/*
 * Every payout a Disaster Vault sent to one partner wallet, read from each vault contract's own proposal storage
 * (`proposals`), which keeps executed releases for good. The event feed only covers the RPC's retention window, so an
 * older payout would otherwise never appear on the NGO page. [C3] Both pinned vaults are read (CB76 in XLM, the USDC
 * vault), each on its own, and every payout carries its vault and asset, so XLM payouts stay listed after the flip.
 */
const PAGES = 10;
const PAGE_SIZE = 20;

export type NgoVaultPayout = {
  proposalId: string; releaseId: string; amount: string;
  first: string; firstAmount: string; second: string; secondAmount: string;
  /** The vault that paid it, and that vault's token. */
  vaultKey: VaultKey; asset: "XLM" | "USDC";
};

/** One vault's executed pair payouts to `address`, and whether it assigned that wallet as a partner. */
async function vaultPayouts(address: string, vaultKey: VaultKey, asset: NgoVaultPayout["asset"]) {
  const payouts: NgoVaultPayout[] = [];
  let assigned = false;
  let before = "0";
  for (let page = 0; page < PAGES; page += 1) {
    const result = await disasterV4Proposals(before, vaultKey);
    if (!result.ok) return { ok: false as const, error: result.error, payouts, assigned, complete: false };
    for (const proposal of result.proposals) {
      if (proposal.kind === "AssignPartners" && (proposal.first === address || proposal.second === address)) assigned = true;
      if (proposal.kind !== "Release" || !proposal.executed || !proposal.releaseId || !proposal.first || !proposal.second
        || !proposal.firstAmount || !proposal.secondAmount) continue;
      if (proposal.first !== address && proposal.second !== address) continue;
      payouts.push({ proposalId: proposal.id, releaseId: proposal.releaseId,
        amount: proposal.first === address ? proposal.firstAmount : proposal.secondAmount,
        first: proposal.first, firstAmount: proposal.firstAmount, second: proposal.second, secondAmount: proposal.secondAmount,
        vaultKey, asset });
    }
    const last = result.proposals.at(-1)?.id;
    if (result.proposals.length < PAGE_SIZE || !last || last === "1") return { ok: true as const, payouts, assigned, complete: true };
    before = last;
  }
  return { ok: true as const, payouts, assigned, complete: false };
}

export async function ngoVaultPayouts(addressValue: unknown) {
  if (typeof addressValue !== "string" || !StrKey.isValidEd25519PublicKey(addressValue))
    return { ok: false as const, error: "Invalid wallet.", payouts: [] as NgoVaultPayout[], complete: false, usdcLine: null, viewerIsWallet: false };
  const address = addressValue;
  const vaults = pinnedVaultDeployments();
  // CB76 first, as it always was; one vault's failure never hides the other's payouts.
  const results = await Promise.all(vaults.map(vault => vaultPayouts(address, vault.key, vault.asset)));
  const payouts = results.flatMap(result => result.payouts);
  const failed = results.find(result => !result.ok);
  // [C19] A wallet the USDC vault assigned as a partner, but which cannot receive USDC yet, says so; its own owner is
  // offered Enable USDC. Read only for such a wallet: nothing is read until a USDC vault assignment names it.
  const usdcAssigned = results.some((result, index) => vaults[index].asset === "USDC" && result.assigned);
  const [usdcLine, viewer] = usdcAssigned ? await Promise.all([
    usdcLineState(address).catch(() => "unavailable" as const), currentWalletPublicKey().catch(() => null)]) : [null, null];
  const line = { usdcLine: usdcLine as UsdcLineState | "unavailable" | null, viewerIsWallet: viewer === address };
  if (!vaults.length) return { ok: false as const, error: "Disaster Vault v4 is awaiting deployment configuration", payouts, complete: false, ...line };
  if (failed && !failed.ok) return { ok: false as const, error: failed.error, payouts, complete: false, ...line };
  return { ok: true as const, payouts, complete: results.every(result => result.complete), ...line };
}
