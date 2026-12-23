import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { isVaultKey, VAULT_HIDDEN, VAULT_KEYS, type VaultKey } from "@/lib/vault-key";
import { harnessOpensVault, harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { currentUserId, currentWalletPublicKey } from "@/lib/server/userWallet";
import { currentVaultKey, vaultDeployment } from "@/lib/server/vaultDeployments";
import { disasterV4Deployment } from "@/lib/server/disasterV4Pool";
import { readContract, sc } from "@/lib/server/stellar";
import { supabaseConfigured } from "@/lib/supabase/env";

/*
 * Which Disaster Vault a signed-in viewer is on (DESIGN.md PR-10), for the dynamic vault pages and the vault server
 * actions only. Per user, so nothing under app/api/public/** may import it [C8]; public answers use publicVaultKey().
 */

const REFERENCE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;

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
export async function viewerGuardsVault(key: unknown, wallet?: string | null): Promise<boolean> {
  if (!isVaultKey(key)) return false;
  try {
    const viewer = wallet === undefined ? await currentWalletPublicKey() : wallet;
    if (!viewer) return false;
    const { cfg } = await disasterV4Deployment(vaultDeployment(key));
    return cfg.signers.includes(viewer);
  } catch { return false; }
}

/**
 * Whether `wallet` is one of the two partners this vault assigned to `reference` (one `partner_assignment` read). False
 * for a malformed reference, no assignment (#19), an unpinned vault or any failed read.
 */
export async function walletAssignedPartner(key: VaultKey, reference: unknown, wallet: string): Promise<boolean> {
  const contractId = vaultDeployment(key)?.contractId;
  if (!contractId || typeof reference !== "string" || !REFERENCE.test(reference) || !StrKey.isValidEd25519PublicKey(wallet)) return false;
  try {
    const raw = await readContract(contractId, "partner_assignment", [sc.str(reference)]) as { first?: unknown; second?: unknown } | null;
    return !!raw && (raw.first === wallet || raw.second === wallet);
  } catch { return false; }
}

/** Whether the Disaster Vault is open to everyone: always in the local preview, else once VAULT_HIDDEN is off. */
export async function vaultShown(): Promise<boolean> {
  return !VAULT_HIDDEN || isLocalPreview || await harnessOpensVault();
}

/**
 * Who opens a Vault page while it is hidden (owner decision, 24 Dec 2026): the guardians of either pinned vault, and a
 * wallet a vault assigned to `?partner=`. The 1% of every v3 and v4 donation and of every tip still reaches the pool, and
 * these pages are the only place in the app to approve, execute or accept a payout. A guest whose link names a vault or a
 * partner's reference signs in first. A failed read counts as not one of them.
 */
export async function vaultAccess(query: { vault?: unknown; partner?: unknown } = {}): Promise<"open" | "sign-in" | "hidden"> {
  if (await vaultShown()) return "open";
  const wallet = await currentWalletPublicKey().catch(() => null);
  if (!wallet) return (query.vault || query.partner) && supabaseConfigured() && !(await currentUserId()) ? "sign-in" : "hidden";
  const allowed = await Promise.all(VAULT_KEYS.flatMap(key => [viewerGuardsVault(key, wallet), walletAssignedPartner(key, query.partner, wallet)]));
  return allowed.some(Boolean) ? "open" : "hidden";
}

export type VaultPageChoice =
  | { kind: "show"; vaultKey: VaultKey; current: VaultKey; phase: UsdcRolloutPhase }
  /** A guest asked for a vault that only a signed-in guardian or assigned partner may open: sign in first. */
  | { kind: "sign-in" }
  /** The Vault is hidden and this viewer is neither (vaultAccess). */
  | { kind: "hidden" };

/**
 * The vault `/vault` shows (DESIGN.md PR-10, [C30]). The viewer's current vault (CB76 for everyone while the rollout is
 * off); `?vault=usdc-v4` opens the USDC vault only for (a) a viewer for whom it is already current, (b) one of its own
 * guardians (so they can unpause it without joining the owners list), or (c) a signed-in wallet the USDC vault assigned
 * as a partner of `?partner=<reference>`. A guest who asks for it signs in first (only where sign-in exists); anyone
 * else is shown their current vault. The reference's format alone never opens it.
 */
export async function vaultPageChoice(query: { vault?: unknown; partner?: unknown }): Promise<VaultPageChoice> {
  const access = await vaultAccess(query);
  if (access !== "open") return { kind: access };
  const phase = await viewerRolloutPhase();
  const current = await viewerVaultKey(phase);
  const show = (vaultKey: VaultKey): VaultPageChoice => ({ kind: "show", vaultKey, current, phase });
  if (query.vault !== "usdc-v4" || current === "usdc-v4" || !vaultDeployment("usdc-v4")) return show(current);
  const wallet = await currentWalletPublicKey().catch(() => null);
  if (!wallet) return supabaseConfigured() && !(await currentUserId()) ? { kind: "sign-in" } : show(current);
  if (await viewerGuardsVault("usdc-v4", wallet)) return show("usdc-v4");
  return await walletAssignedPartner("usdc-v4", query.partner, wallet) ? show("usdc-v4") : show(current);
}
