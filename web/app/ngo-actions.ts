"use server";

import { StrKey } from "@stellar/stellar-sdk";
import { disasterV4Proposals } from "@/app/disaster-v4-actions";
import { pinnedVaultDeployments, type VaultDeployment } from "@/lib/server/vaultDeployments";
import { currentWalletPublicKey } from "@/lib/server/userWallet";
import { vaultShown } from "@/lib/server/vaultShown";
import { usdcLineState, type UsdcLineState } from "@/lib/server/vaultUsdcLines";
import { viewerGuardsVault, viewerRolloutPhase, viewerVaultKey } from "@/lib/server/vaultViewer";
import type { VaultKey } from "@/lib/vault-key";
import { VAULT_CLOSED } from "@/lib/vault-usdc";

/*
 * Every payout a Disaster Vault sent to one partner wallet, read from each vault contract's own proposal storage
 * (`proposals`), which keeps executed releases for good. The event feed only covers the RPC's retention window, so an
 * older payout would otherwise never appear on the NGO page. [C3] CB76 (XLM) is always read; the USDC vault is read
 * where it is visible to this viewer: under the rollout, when it is the viewer's current vault, or the viewer is that
 * wallet or one of the vault's guardians. While SALAPI_USDC_ROLLOUT is off it is never read, so the page is CB76's
 * exactly as before. Each vault is read on its own and every payout carries its vault and asset, so one vault's
 * failure never hides the other's payouts.
 */
const PAGES = 10;
const PAGE_SIZE = 20;

export type NgoVaultPayout = {
  proposalId: string; releaseId: string; amount: string;
  first: string; firstAmount: string; second: string; secondAmount: string;
  /** The vault that paid it, and that vault's token. */
  vaultKey: VaultKey; asset: "XLM" | "USDC";
};

/** One vault's read: whether it answered in full, so the page can say which history is complete. */
export type NgoVaultRead = { vaultKey: VaultKey; asset: "XLM" | "USDC"; ok: boolean; complete: boolean };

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

/** The vaults this viewer's NGO page reads: CB76 always, the USDC vault only where it is visible to them. */
async function visibleVaults(address: string, viewer: string | null): Promise<VaultDeployment[]> {
  const pinned = pinnedVaultDeployments();
  const phase = await viewerRolloutPhase();
  if (phase === "off") return pinned.filter(vault => vault.key === "legacy-v4");
  const usdcVisible = await viewerVaultKey(phase) === "usdc-v4" || viewer === address || await viewerGuardsVault("usdc-v4", viewer);
  return pinned.filter(vault => vault.key === "legacy-v4" || usdcVisible);
}

export async function ngoVaultPayouts(addressValue: unknown) {
  const none = { usdcLine: null as UsdcLineState | "unavailable" | null, viewerIsWallet: false, vaults: [] as NgoVaultRead[] };
  if (typeof addressValue !== "string" || !StrKey.isValidEd25519PublicKey(addressValue))
    return { ok: false as const, error: "Invalid wallet.", payouts: [] as NgoVaultPayout[], complete: false, ...none };
  if (!await vaultShown()) return { ok: false as const, error: VAULT_CLOSED, payouts: [] as NgoVaultPayout[], complete: false, ...none };
  const address = addressValue;
  const viewer = await currentWalletPublicKey().catch(() => null);
  const vaults = await visibleVaults(address, viewer);
  // CB76 first, as it always was; each vault on its own.
  const results = await Promise.all(vaults.map(vault => vaultPayouts(address, vault.key, vault.asset)));
  const payouts = results.flatMap(result => result.payouts);
  const reads: NgoVaultRead[] = results.map((result, index) => ({ vaultKey: vaults[index].key, asset: vaults[index].asset,
    ok: result.ok, complete: result.ok && result.complete }));
  // [C19] A wallet the USDC vault assigned as a partner, but which cannot receive USDC yet, says so; its own owner is
  // offered Enable USDC. Read only for such a wallet: nothing is read until a USDC vault assignment names it.
  const usdcAssigned = results.some((result, index) => vaults[index].asset === "USDC" && result.assigned);
  const usdcLine = usdcAssigned ? await usdcLineState(address).catch(() => "unavailable" as const) : null;
  const line = { usdcLine, viewerIsWallet: viewer === address, vaults: reads };
  if (!vaults.length) return { ok: false as const, error: "Disaster Vault v4 is awaiting deployment configuration", payouts, complete: false, ...line };
  const failed = results.find(result => !result.ok);
  if (failed && !failed.ok) return { ok: false as const, error: failed.error, payouts, complete: false, ...line };
  return { ok: true as const, payouts, complete: results.every(result => result.complete), ...line };
}
