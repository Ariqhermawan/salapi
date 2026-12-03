/** Where a Vault contribution's Done returns: the entry it was opened from.
 * Only in-app Vault, NGO wallet and Home paths are accepted, so a crafted
 * link cannot send the receipt's Done button anywhere else. */
export function vaultFlowOrigin(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 120) return undefined;
  return /^\/(?:vault(?:\?tab=activity(?:&filter=(?:in|out))?)?|ngo\/G[A-Z2-7]{55}|app)?$/.test(value) ? value : undefined;
}
