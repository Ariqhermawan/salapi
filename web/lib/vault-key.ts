/**
 * Which Disaster Vault v4 deployment a vault action targets (client-safe; DESIGN.md §1.2, [C3]). A client only ever
 * names one of these keys; the server resolves the key to a pinned contract in lib/server/vaultDeployments.ts and never
 * accepts a contract id from the client.
 *
 * - `legacy-v4`: the XLM vault (CB76…). Today's Disaster Vault while SALAPI_USDC_ROLLOUT is off; the archive once a
 *   viewer's current vault is the USDC one (`/vault/legacy-v4`).
 * - `usdc-v4`: the USDC vault, pinned by PR-06 and current only for the viewers the USDC rollout switch picks (PR-10).
 *
 * This module imports nothing, so registry tests can load it on its own.
 */

/**
 * The Disaster Vault is hidden for now (owner decision, 24 Dec 2026, docs/product/plan-v42.md). `false` opens it again: its
 * pages, new contributions, and every link and guide that leads there. Until then an old Vault link goes to Donate, except
 * for a guardian or an assigned partner (lib/server/vaultViewer.ts), who still settle what the pool holds. Contribution
 * receipts, history, reports, the ledger reads and the contracts' upkeep never stop.
 */
export const VAULT_HIDDEN: boolean = true;

/** Where a hidden Vault link goes: the causes, the other way to help. */
export const VAULT_HIDDEN_HOME = "/causes";

/** The Vault's pages, its old aliases and an NGO's Vault profile. A receipt (/vault/success/…), an aid group's page (Donate
 *  shows them too) and Arisan's /vaults are not listed. */
const HIDDEN_ROUTE = /^\/(?:vault(?:\/(?:contribute|legacy-v4|legacy-d3))?|transparency|ngo\/[^/]+)\/?$/;

export function hiddenVaultRoute(path: string, hidden = VAULT_HIDDEN): boolean {
  return hidden && HIDDEN_ROUTE.test(path.split(/[?#]/)[0]);
}

export const VAULT_KEYS = ["legacy-v4", "usdc-v4"] as const;
export type VaultKey = (typeof VAULT_KEYS)[number];

/** The XLM vault: what every screen read before PR-10, and what everyone outside the USDC rollout still reads. */
export const LEGACY_VAULT_KEY: VaultKey = "legacy-v4";

/**
 * [C3] The contribution receipt only: match the receipt's own contract against every pinned vault, so an old XLM
 * receipt link keeps working after the flip and a USDC pool is never shown under an XLM receipt. No other action
 * accepts it.
 */
export const ANY_PINNED_VAULT = "any-pinned" as const;

export function isVaultKey(value: unknown): value is VaultKey {
  return typeof value === "string" && (VAULT_KEYS as readonly string[]).includes(value);
}

/**
 * What a screen formats from, per vault: its token, and the cause deployment whose 1% fee funds it (the route prefix
 * of the causes in its activity and its featured disaster, [C19]). The client-safe twin of the registry's `asset` and
 * `causeKey` (lib/server/vaultDeployments.ts); scripts/usdc-vault.test.mts keeps the two equal.
 */
export const VAULT_FACTS: Readonly<Record<VaultKey, Readonly<{ asset: "XLM" | "USDC"; causeKey: "v2" | "v3" }>>> = {
  "legacy-v4": { asset: "XLM", causeKey: "v2" },
  "usdc-v4": { asset: "USDC", causeKey: "v3" },
};

/**
 * Where a partner opens their acceptance for a reference on this vault. While the rollout is off the XLM vault keeps
 * `/vault?partner=`, exactly as before. Once it is on (`preview` or `default`) CB76's links name its archive route
 * `/vault/legacy-v4?partner=`, so a partner whose current vault is the USDC one (a preview owner) still reaches CB76's
 * assignment; that page sends anyone for whom CB76 is still current back to `/vault` with the same query. The USDC
 * vault's links name it ([C30]); `/vault` opens it only for a signed-in partner that vault assigned.
 */
export function vaultPartnerPath(vaultKey: VaultKey, rollout: boolean): string {
  return vaultKey === "usdc-v4" ? "/vault?vault=usdc-v4&partner=" : rollout ? "/vault/legacy-v4?partner=" : "/vault?partner=";
}

/**
 * A partner wallet's page. While the Vault is hidden it opens for an assigned partner only by the reference they came with
 * (lib/server/vaultViewer.ts vaultAccess), so a link on a screen a partner reads carries it.
 */
export function partnerWalletPath(wallet: string, reference?: string | null): string {
  return `/ngo/${wallet}${reference ? `?partner=${encodeURIComponent(reference)}` : ""}`;
}
