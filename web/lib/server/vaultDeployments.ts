import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { isVaultKey, type VaultKey } from "@/lib/vault-key";
import { CONTRACTS, disasterV4Id } from "@/lib/server/stellar";
import { usdcForUser } from "@/lib/server/usdcRollout";

/*
 * The Disaster Vault v4 registry (DESIGN.md §1.2), server-only, the vault counterpart of causeDeployments.ts.
 *
 * - `legacy-v4`: CB76… (XLM). It still honors DISASTER_V4_CONTRACT exactly as disasterV4Id() did, so CI keeps
 *   disabling it with `not-a-contract`.
 * - `usdc-v4`: the USDC vault CCYTNW…, a pinned constant only (no environment value), pinned by PR-06. Screens keep
 *   reading `legacy-v4` until PR-10; a contribution to `usdc-v4` is refused until then.
 *
 * [C3] Every vault action takes a VaultKey and resolves it here; a client never supplies a contract id.
 */

export type VaultDeployment = Readonly<{
  key: VaultKey;
  /** null = not pinned yet (unreachable). */
  contractId: string | null;
  asset: "XLM" | "USDC";
  /** The token its config() must name. */
  tokenSac: string;
  /** The cause deployment whose 1% fee funds this vault (its activity scan reads that contract's releases). */
  causeKey: "v2" | "v3";
}>;

function vaultDeploymentEntries(): readonly VaultDeployment[] {
  return [
    { key: "legacy-v4", contractId: disasterV4Id(), asset: "XLM", tokenSac: CONTRACTS.tokenXlmSac, causeKey: "v2" },
    { key: "usdc-v4", contractId: CONTRACTS.disasterV4Usdc, asset: "USDC", tokenSac: CONTRACTS.tokenUsdcSac, causeKey: "v3" },
  ];
}

/** The pinned vaults only: a valid contract id that the other entry does not use. */
export function pinnedVaultDeployments(): VaultDeployment[] {
  const entries = vaultDeploymentEntries();
  return entries.filter(entry => typeof entry.contractId === "string" && StrKey.isValidContract(entry.contractId)
    && entries.every(other => other === entry || other.contractId !== entry.contractId));
}

/** A pinned vault by key, or null (unknown key, or not pinned yet). */
export function vaultDeployment(key: unknown): VaultDeployment | null {
  return isVaultKey(key) ? pinnedVaultDeployments().find(entry => entry.key === key) ?? null : null;
}

/** A pinned vault by contract id, or null. */
export function vaultDeploymentByContract(contractId: unknown): VaultDeployment | null {
  if (typeof contractId !== "string" || !contractId) return null;
  return pinnedVaultDeployments().find(entry => entry.contractId === contractId) ?? null;
}

/**
 * The vault a vault action names [C3]. A missing or unknown key is refused; a known key whose vault is not pinned
 * (or is disabled, as CI does) reads as awaiting configuration, as the single-vault reader did.
 */
export function vaultDeploymentForAction(key: unknown): VaultDeployment {
  if (!isVaultKey(key)) throw new Error("Choose which Disaster Vault to use, then try again.");
  const entry = vaultDeployment(key);
  if (!entry) throw new Error("Disaster Vault v4 is awaiting deployment configuration");
  return entry;
}

/** The vault this user contributes to: `usdc-v4` only when usdcForUser(userId) and it is pinned. */
export function currentVaultKey(userId: string | null): VaultKey {
  return usdcForUser(userId) && vaultDeployment("usdc-v4") ? "usdc-v4" : "legacy-v4";
}
