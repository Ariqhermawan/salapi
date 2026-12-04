/** Where a Vault contribution's Done returns: the entry it was opened from.
 * Only in-app Vault, NGO wallet and Home paths are accepted, so a crafted
 * link cannot send the receipt's Done button anywhere else. */
export function vaultFlowOrigin(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 120) return undefined;
  return /^\/(?:vault(?:\?tab=activity(?:&filter=(?:in|out))?)?|ngo\/G[A-Z2-7]{55}|app)?$/.test(value) ? value : undefined;
}

type Params = { get(name: string): string | null; has(name: string): boolean };
/** Which Disaster Vault tab a link opens. Source (2 Dec): a link with no tab
 * opens Activity; `?tab=vault`, a category, an NGO or a partner link open the
 * Vault tab. */
export function vaultTabFromParams(params: Params): "vault" | "activity" {
  const tab = params.get("tab");
  if (tab === "activity") return "activity";
  return tab === "vault" || params.has("cat") || params.has("ngo") || params.has("partner") ? "vault" : "activity";
}
