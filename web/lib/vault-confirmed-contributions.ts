import type { VaultContributor } from "./vault-contributors.ts";

/*
 * Contributions this tab saw confirmed on chain, by vault. The vault feed is a public GET that Vercel's edge may answer
 * from a copy up to 30 s old, so a contribution someone just made would be missing from their own Activity until then.
 * Until the feed lists the same transaction, it is shown on top of the feed. Only a confirmed transaction the server
 * returned is kept, never a pending one, so the row is the real on-chain contribution, not a guess.
 */

export type ConfirmedVaultContribution = {
  hash: string; link: string; amount: string; wallet: string; contributor: VaultContributor | null; at: number;
};

// ponytail: the edge copy is at most 30 s old, so a row the feed has not listed after 2 minutes is dropped rather than
// shown twice forever if a hash ever differed. Raise it only if the feed's edge cache grows.
const KEEP_MS = 120_000;
const confirmed = new Map<string, ConfirmedVaultContribution[]>();
/** The web version's Contribute popup (components/web/WebContribute.tsx) reached Thank you: the Vault behind it, a page
 *  of its own, reads its pool, gifts and month total again (TransparencyScreen), as a Realtime gift would have it. */
export const VAULT_GIFT_EVENT = "salapi:vault-gift";

export function rememberVaultContribution(vaultKey: string, row: ConfirmedVaultContribution) {
  confirmed.set(vaultKey, [row, ...(confirmed.get(vaultKey) ?? []).filter(kept => kept.hash !== row.hash)]);
}

type Feed = { ok: true; events: readonly { hash: string }[]; counts: { contributions: number; payouts: number } };

/** The feed with this tab's confirmed contributions it does not list yet on top, each counted once. */
export function withConfirmedVaultContributions<F extends Feed>(vaultKey: string, feed: F, now = Date.now()): F {
  const missing = (confirmed.get(vaultKey) ?? [])
    .filter(row => now - row.at < KEEP_MS && !feed.events.some(event => event.hash === row.hash));
  if (!missing.length) return feed;
  const rows = missing.map(row => ({
    id: `confirmed:${row.hash}`, ledger: 0, hash: row.hash, link: row.link, action: "Contribution", kind: "contribution",
    counterparty: row.wallet, amount: row.amount, time: new Date(row.at).toISOString(),
    ...(row.contributor ? { contributor: row.contributor } : {}),
  }));
  return { ...feed, events: [...rows, ...feed.events] as F["events"],
    counts: { ...feed.counts, contributions: feed.counts.contributions + rows.length } };
}
