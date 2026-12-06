import "server-only";

import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { readRegistryHandles } from "@/lib/server/walletActivityIdentity";
import { vaultContributorWallets, withVaultContributors } from "@/lib/vault-contributors";

const DEADLINE_MS = 4_000;

/**
 * The Vault feed's direct contributions with each contributor's @username and photo (lib/vault-contributors.ts).
 * One two-way registry batch for every contributing wallet, then photos only for the wallets it names. Best effort:
 * a registry or photo read that fails leaves the short address (or initials), never the feed.
 */
export async function withVaultContributorIdentities<T extends Parameters<typeof vaultContributorWallets>[0][number]>(events: readonly T[]) {
  const wallets = vaultContributorWallets(events);
  if (!wallets.length) return withVaultContributors(events, new Map(), new Map());
  let handles = new Map<string, string>();
  try { handles = await readRegistryHandles(wallets, Date.now() + DEADLINE_MS); } catch { /* Short addresses. */ }
  let photos = new Map<string, string>();
  const named = wallets.filter(wallet => handles.has(wallet));
  if (named.length) {
    try { photos = (await readPublicAccountPhotos(named)).photos; } catch { /* Initials. */ }
  }
  return withVaultContributors(events, handles, photos);
}
