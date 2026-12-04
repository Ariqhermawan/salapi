import "server-only";

import { isVaultKey, type VaultKey } from "@/lib/vault-key";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { currentUserId, currentWalletPublicKey } from "@/lib/server/userWallet";
import { currentVaultKey, vaultDeployment } from "@/lib/server/vaultDeployments";
import { disasterV4Deployment } from "@/lib/server/disasterV4Pool";

/*
 * Which Disaster Vault a signed-in viewer is on (DESIGN.md PR-10), for the dynamic vault pages and the vault server
 * actions only. Per user, so nothing under app/api/public/** may import it [C8]; public answers use publicVaultKey().
 */

/** The rollout phase for this request: the switch, or the dev/CI harness cookie's `default` ([C21], never production). */
export async function viewerRolloutPhase(): Promise<UsdcRolloutPhase> {
  return (await harnessRolloutPhase()) ?? usdcRolloutPhase();
}

/**
 * This viewer's current vault. While the phase is `off` it is CB76 for everyone, and in `default` the USDC vault for
 * everyone, so the session is read only in `preview`, where the owners list decides.
 */
export async function viewerVaultKey(phase?: UsdcRolloutPhase): Promise<VaultKey> {
  const resolved = phase ?? await viewerRolloutPhase();
  if (resolved === "off") return currentVaultKey(null, resolved);
  return currentVaultKey(resolved === "preview" ? await currentUserId() : null, resolved);
}

/**
 * [C30] Whether the signed-in viewer's wallet is one of this vault's three configured guardians, read from the vault's
 * own config. False for a guest, an unpinned vault, or any failed read, so the explicit `?vault=` key never opens a
 * vault to anyone else.
 */
export async function viewerGuardsVault(key: unknown): Promise<boolean> {
  if (!isVaultKey(key)) return false;
  try {
    const wallet = await currentWalletPublicKey();
    if (!wallet) return false;
    const { cfg } = await disasterV4Deployment(vaultDeployment(key));
    return cfg.signers.includes(wallet);
  } catch { return false; }
}
