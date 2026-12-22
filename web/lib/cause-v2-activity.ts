/**
 * A Cause v2 page's confirmed Salapi donations (Activity tab) and the organizer's updates (Proof tab), from the
 * prototype's `ActivityTimeline`. Pure and network free, so the rules are tested on their own:
 * - a donation is listed only from a confirmed `donate` operation whose receipt names this cause, with the gross
 *   stroops verified when it was confirmed on Stellar;
 * - a donor reads "Anonymous" (`donor: null`) unless that donation has an opt-in row from the same owner AND that
 *   owner's cached @username belongs to the wallet that donated (owner decision, 2 Dec 2026);
 * - an update is listed only while it is published by the cause's on-chain creator, with media from the public store.
 */

export type CauseV2ActivityDonation = {
  id: string; donor: string | null; grossStroops: string; amountUsd: string | null; confirmedAt: string; transactionHash: string;
  /** The public profile photo of a donor shown by @username (lib/public-account-photo.ts); never for Anonymous. */
  donorPhotoUrl?: string;
};
export type CauseV2ActivityMedia = { url: string; type: "image" | "video" };
export type CauseV2ActivityUpdate = { id: string; title: string; body: string; media: CauseV2ActivityMedia[]; createdAt: string };
/** A payout the organizer made in the app: the stage's release, or its organizer fee claim (K14). */
export type CauseV2Payout = { action: "release" | "claim_fee"; stageIndex: number; transactionHash: string };
export type CauseV2Activity = {
  donations: CauseV2ActivityDonation[]; donationsAvailable: boolean;
  updates: CauseV2ActivityUpdate[]; updatesAvailable: boolean;
  /** Confirmed payouts with their Stellar transaction; left out when none was read. */
  payouts?: CauseV2Payout[];
};

export const CAUSE_V2_ACTIVITY_DONATIONS = 50;
export const CAUSE_V2_ACTIVITY_UPDATES = 20;
export const CAUSE_V2_ACTIVITY_EMPTY: CauseV2Activity = { donations: [], donationsAvailable: false, updates: [], updatesAvailable: false };

const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET = /^G[A-Z2-7]{55}$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const STROOPS = /^[1-9]\d{0,38}$/;
const USD = /^\d{1,9}(?:\.\d{1,2})?$/;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isoTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

/**
 * Donations newest first, each named only when its donor opted in. Rows that do not check out are dropped.
 * `registeredUsername`, when given, is the username registry's current answer for a wallet: a name is then shown only
 * when the registry still gives that wallet the same @username (Home's LIVE strip passes it; a missing answer reads
 * Anonymous).
 */
export function causeV2DonationRows(campaignId: string, operations: unknown, displays: unknown, wallets: unknown,
  registeredUsername?: (wallet: string) => string | null | undefined): CauseV2ActivityDonation[] {
  if (!Array.isArray(operations)) return [];
  const optedIn = new Map<string, string>();
  for (const row of Array.isArray(displays) ? displays : []) {
    if (record(row) && row.show_username === true && typeof row.transaction_hash === "string" && typeof row.owner_id === "string")
      optedIn.set(row.transaction_hash, row.owner_id);
  }
  const names = new Map<string, { wallet: string; username: string }>();
  for (const row of Array.isArray(wallets) ? wallets : []) {
    if (record(row) && typeof row.user_id === "string" && typeof row.public_key === "string" && WALLET.test(row.public_key)
      && typeof row.username === "string" && USERNAME.test(row.username))
      names.set(row.user_id, { wallet: row.public_key, username: row.username });
  }
  const seen = new Set<string>();
  const rows: CauseV2ActivityDonation[] = [];
  for (const row of operations) {
    if (!record(row) || row.action !== "donate" || row.status !== "confirmed" || row.campaign_id !== campaignId) continue;
    const hash = row.transaction_hash;
    const receipt = row.receipt;
    const confirmedAt = isoTime(row.confirmed_at);
    if (typeof hash !== "string" || !HASH.test(hash) || seen.has(hash) || !record(receipt) || receipt.action !== "donate"
      || receipt.campaignId !== campaignId || typeof receipt.grossStroops !== "string" || !STROOPS.test(receipt.grossStroops)
      || !confirmedAt) continue;
    seen.add(hash);
    const owner = typeof row.owner_id === "string" ? row.owner_id : "";
    const name = optedIn.get(hash) === owner ? names.get(owner) : undefined;
    rows.push({
      id: hash, transactionHash: hash, grossStroops: receipt.grossStroops, confirmedAt,
      amountUsd: typeof receipt.amountUsd === "string" && USD.test(receipt.amountUsd) ? receipt.amountUsd : null,
      donor: name && name.wallet === row.wallet_address
        && (!registeredUsername || registeredUsername(name.wallet) === name.username) ? `@${name.username}` : null,
    });
  }
  return rows.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
}

/** The transaction behind each released stage and claimed fee, from confirmed operations whose receipt names this cause. */
export function causeV2PayoutRows(campaignId: string, operations: unknown): CauseV2Payout[] {
  if (!Array.isArray(operations)) return [];
  return operations.flatMap((row): CauseV2Payout[] => {
    if (!record(row) || row.status !== "confirmed" || row.campaign_id !== campaignId || (row.action !== "release" && row.action !== "claim_fee")
      || typeof row.transaction_hash !== "string" || !HASH.test(row.transaction_hash) || !record(row.receipt) || row.receipt.action !== row.action
      || row.receipt.campaignId !== campaignId) return [];
    const stageIndex = row.receipt.stageIndex;
    return typeof stageIndex === "number" && Number.isInteger(stageIndex) && stageIndex >= 0
      ? [{ action: row.action, stageIndex, transactionHash: row.transaction_hash }] : [];
  });
}

/** A media item is kept only when it is a public object in this deployment's own storage. */
export function causeV2UpdateMedia(value: unknown, storageOrigin: string): CauseV2ActivityMedia[] {
  if (!Array.isArray(value) || !storageOrigin) return [];
  const prefix = `${storageOrigin.replace(/\/+$/, "")}/storage/v1/object/public/`;
  return value.flatMap((item): CauseV2ActivityMedia[] => record(item) && typeof item.url === "string" && item.url.startsWith(prefix)
    && !item.url.includes("..") && (item.type === "image" || item.type === "video") ? [{ url: item.url, type: item.type }] : []).slice(0, 4);
}

/** Published updates by the cause's creator, newest first. */
export function causeV2UpdateRows(campaignId: string, creator: string, rows: unknown, storageOrigin: string): CauseV2ActivityUpdate[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (!record(row) || row.status !== "published" || row.campaign_id !== campaignId || row.author_wallet !== creator
      || typeof row.update_id !== "string" || !UUID.test(row.update_id) || typeof row.title !== "string" || typeof row.body !== "string") return [];
    const title = row.title.trim();
    const body = row.body.trim();
    const createdAt = isoTime(row.created_at);
    if (!title || title.length > 120 || !body || body.length > 2000 || !createdAt) return [];
    return [{ id: row.update_id, title, body, createdAt, media: causeV2UpdateMedia(row.media, storageOrigin) }];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Rows grouped under the day the viewer reads them in (`dayOf` formats in the viewer's own zone). */
export function causeV2ActivityDays<T extends { confirmedAt: string }>(rows: T[], dayOf: (iso: string) => string) {
  const days: Array<{ day: string; rows: T[] }> = [];
  for (const row of rows) {
    const day = dayOf(row.confirmedAt);
    const last = days[days.length - 1];
    if (last && last.day === day) last.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  return days;
}
