import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { isVaultKey, type VaultKey } from "@/lib/vault-key";
import { CONTRACTS, disasterV4Id } from "@/lib/server/stellar";
import { usdcForUser, usdcListedPublicly, usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";

/*
 * The Disaster Vault v4 registry (DESIGN.md §1.2), server-only, the vault counterpart of causeDeployments.ts.
 *
 * - `legacy-v4`: CB76… (XLM). It still honors DISASTER_V4_CONTRACT exactly as disasterV4Id() did, so CI keeps
 *   disabling it with `not-a-contract`.
 * - `usdc-v4`: the USDC vault CCYTNW…, a pinned constant only (no environment value), pinned by PR-06. PR-10 makes it
 *   the current vault for the viewers usdcForUser() picks (none while SALAPI_USDC_ROLLOUT is off); for them CB76 is the
 *   archive at `/vault/legacy-v4`, which keeps its guardian, partner and history paths.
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
  /** K14: the split-claims cause deployment (route prefix v4) that pays this vault too; its releases and gifts are read
   *  beside `causeKey`'s and link to `/cause/v4-<id>`. */
  splitCauseKey?: "v4";
  /** The tip router that paid this vault 1% of every tip until 25 Dec 2026 (its activity scan reads that contract's tips). */
  tipRouter?: string;
}>;

function vaultDeploymentEntries(): readonly VaultDeployment[] {
  return [
    { key: "legacy-v4", contractId: disasterV4Id(), asset: "XLM", tokenSac: CONTRACTS.tokenXlmSac, causeKey: "v2" },
    { key: "usdc-v4", contractId: CONTRACTS.disasterV4Usdc, asset: "USDC", tokenSac: CONTRACTS.tokenUsdcSac, causeKey: "v3", splitCauseKey: "v4", tipRouter: CONTRACTS.tipRouterUsdcV1 },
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

/**
 * The vault this user's `/vault` shows and contributes to: `usdc-v4` only when usdcForUser(userId) and it is pinned,
 * otherwise `legacy-v4` (CB76), exactly as before PR-10. `phase` is the switch unless the dev/CI E2E harness passes
 * one [C21]. Per user: never call it from app/api/public/** [C8].
 */
export function currentVaultKey(userId: string | null, phase: UsdcRolloutPhase = usdcRolloutPhase()): VaultKey {
  return usdcForUser(userId, phase) && vaultDeployment("usdc-v4") ? "usdc-v4" : "legacy-v4";
}

/**
 * [C8] The vault a public, edge-cached answer shows (Home's Disaster Vault tile): phase only, never per user, so one
 * CDN copy serves everyone. CB76 until the USDC catalog is listed (`default`); in `preview` an owner's Home tile still
 * shows CB76 while their `/vault`, a dynamic page, shows the USDC vault.
 */
export function publicVaultKey(phase: UsdcRolloutPhase = usdcRolloutPhase()): VaultKey {
  return usdcListedPublicly(phase) && vaultDeployment("usdc-v4") ? "usdc-v4" : "legacy-v4";
}
