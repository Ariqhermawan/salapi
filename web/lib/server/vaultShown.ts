import "server-only";

import { isLocalPreview } from "@/lib/local-preview";
import { harnessOpensVault } from "@/lib/server/e2eHarness";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import { VAULT_CLOSED } from "@/lib/vault-usdc";

/** Whether the Disaster Vault is open, the same for every viewer: always in the local preview, else once VAULT_HIDDEN is off. */
export async function vaultShown(): Promise<boolean> {
  return !VAULT_HIDDEN || isLocalPreview || await harnessOpensVault();
}

/** Throws VAULT_CLOSED while it is not: what every Vault server action runs before it reads or signs anything on chain. */
export async function requireVaultShown(): Promise<void> {
  if (!await vaultShown()) throw new Error(VAULT_CLOSED);
}
