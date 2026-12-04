/**
 * Which Disaster Vault v4 deployment a vault action targets (client-safe; DESIGN.md §1.2, [C3]). A client only ever
 * names one of these keys; the server resolves the key to a pinned contract in lib/server/vaultDeployments.ts and never
 * accepts a contract id from the client.
 *
 * - `legacy-v4`: the XLM vault (CB76…), today's Disaster Vault.
 * - `usdc-v4`: the USDC vault, pinned by PR-06 and made current by PR-10.
 */
export const VAULT_KEYS = ["legacy-v4", "usdc-v4"] as const;
export type VaultKey = (typeof VAULT_KEYS)[number];

/** The vault every screen reads while the USDC vault is not current (PR-10 passes the viewer's current key). */
export const LEGACY_VAULT_KEY: VaultKey = "legacy-v4";

export function isVaultKey(value: unknown): value is VaultKey {
  return typeof value === "string" && (VAULT_KEYS as readonly string[]).includes(value);
}
