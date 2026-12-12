/** Where a Vault contribution's Done returns: the entry it was opened from.
 * Only in-app Vault, NGO wallet and Home paths are accepted, so a crafted
 * link cannot send the receipt's Done button anywhere else. */
export function vaultFlowOrigin(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 120) return undefined;
  return /^\/(?:vault(?:\?tab=activity(?:&filter=(?:in|out))?)?|ngo\/G[A-Z2-7]{55}|app)?$/.test(value) ? value : undefined;
}

/** The Disaster Vault's tabs, in their order on screen (owner, row H, 12 Dec 2026). */
export const VAULT_TABS = ["vault", "disasters", "progress", "activity"] as const;
export type VaultTab = (typeof VAULT_TABS)[number];

type Params = { get(name: string): string | null; has(name: string): boolean };
/** Which Disaster Vault tab a link opens. Row H (12 Dec 2026): a link with no tab opens the Vault tab. A category, an
 * NGO or a partner link opens Progress, where the partner acceptance panel lives (the NGO directory left it on
 * 13 Dec 2026; old links still land there). An explicit tab wins. */
export function vaultTabFromParams(params: Params): VaultTab {
  const tab = params.get("tab");
  const directory = params.has("cat") || params.has("ngo") || params.has("partner");
  // Links shared before row H wrote tab=vault for the directory and the partner panel, which now sit in Progress.
  if (tab === "vault" && directory) return "progress";
  if ((VAULT_TABS as readonly (string | null)[]).includes(tab)) return tab as VaultTab;
  return directory ? "progress" : "vault";
}
