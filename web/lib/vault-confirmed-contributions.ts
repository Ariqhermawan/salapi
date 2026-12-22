import type { VaultContributor } from "./vault-contributors.ts";
import type { VaultMonth } from "./vault-ledger.ts";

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

type Months = { ok: true; months: VaultMonth[]; partial: boolean };

const higher = (a: string, b: string) => BigInt(a) > BigInt(b) ? a : b;

/** One month from two reads of it. Every figure only grows (money that arrived, money paid out), so the higher one is
 *  the true one, each on its own; what was collected stays the sum of its parts. */
function steadyMonth(kept: VaultMonth, read: VaultMonth): VaultMonth {
  const giftUnits = higher(kept.giftUnits, read.giftUnits), causeFeeUnits = higher(kept.causeFeeUnits, read.causeFeeUnits);
  const tipFeeUnits = higher(kept.tipFeeUnits, read.tipFeeUnits), openingUnits = higher(kept.openingUnits, read.openingUnits);
  return { month: read.month, giftUnits, causeFeeUnits, tipFeeUnits, openingUnits, gifts: Math.max(kept.gifts, read.gifts),
    collectedUnits: (BigInt(giftUnits) + BigInt(causeFeeUnits) + BigInt(tipFeeUnits) + BigInt(openingUnits)).toString(),
    paidOutUnits: higher(kept.paidOutUnits, read.paidOutUnits) };
}

/**
 * The months answer to show after `next` arrives. A partial answer (the stored history or the live window could not be
 * read, lib/server/vaultLedger.ts) may be low or lack whole months, so it never lowers or drops a month this tab already
 * showed: on 16 Dec 2026 one read without the live window turned "$853.95 collected in December" into $835.95, the
 * stored rows alone, and one without the stored history knows only the last 7 days.
 */
export function steadyVaultMonths<F extends Months>(shown: F | null | undefined, next: F): F {
  if (!next.partial || !shown) return next;
  const months = new Map(shown.months.map(month => [month.month, month]));
  for (const read of next.months) {
    const kept = months.get(read.month);
    months.set(read.month, kept ? steadyMonth(kept, read) : read);
  }
  return { ...next, months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)) };
}

// ponytail: Horizon's ledger time against this browser's clock. A clock further ahead than this finds nothing and the
// retry stays locked (safe); widen only with care, as an older contribution could then be taken for the lost one.
export const RECONCILE_SKEW_MS = 10_000;
type OwnMovement = { hash: string; createdAt: string; direction: string; context?: { type: string; contractId?: string } };

/** The newest confirmed contribution in the wallet's own Activity (newest first) from it to `vaultId` since `since`
 *  (ms): the proof a Contribute whose answer was lost is reconciled with (useUnresolvedSubmission reconcile). */
export function ownVaultContributionSince(items: readonly OwnMovement[], vaultId: string, since: number): string | null {
  const hit = items.find(item => item.direction === "sent" && item.context?.type === "disaster-contribution"
    && item.context.contractId === vaultId && Date.parse(item.createdAt) >= since - RECONCILE_SKEW_MS);
  return hit ? hit.hash : null;
}
