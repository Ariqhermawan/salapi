import { causeV2DonationRows } from "./cause-v2-activity.ts";
import { causeHasRoom, causeRouteId, type CauseRouteKey } from "./cause-deployment.ts";
import { publicAccountPhotoPath } from "./public-account-photo.ts";

/**
 * Home's LIVE strip (prototype `LiveTicker`): the most recent confirmed Salapi donations to the open Cause v2 causes
 * Home shows. Public and read-only, so it carries nothing but what the strip prints:
 * - only confirmed `donate` operations whose receipt names the cause, at their verified gross stroops
 *   (the Activity rule, `causeV2DonationRows`);
 * - every donor reads Anonymous unless that donation has an opt-in row from the same owner ("Show my @username") AND
 *   the username registry still gives the donating wallet that @username (owner decision, 2 Dec 2026);
 * - no wallet address, owner id or transaction hash leaves the server: a donation's `id` is its place in its cause's
 *   list ("1", "2"), and its time is the confirmed time in Unix seconds, never later than the ledger clock. Only the web
 *   popup, which asks for more rows of one cause, gets each row under its transaction hash, an Anonymous donor's too: its
 *   donor's comment is found by it (lib/cause-donor-comments.ts). The cause page's own data already holds that hash, but
 *   Activity shows it only for a donor shown by @username (CauseActivityFeed.tsx), and the popup shows it for nobody;
 * - at most two donations per cause, at most eight causes, in the order the caller gave (Home's order);
 * - a donor shown by @username also carries their public profile photo, addressed by @username (never by wallet);
 *   an Anonymous donor never gets a photo (lib/public-account-photo.ts).
 * Network free: the reads are passed in, so the rules are tested on their own (scripts/cause-v2-recent-donations.test.mts).
 */

export const HOME_TICKER_CAUSES = 8;
export const HOME_TICKER_PER_CAUSE = 2;
/** Rows read per cause: a few more than are shown, so a row that does not check out does not empty a cause. */
export const HOME_TICKER_ROWS_READ = 6;

export type CauseV2TickerDisplay = { kind: "anonymous" } | { kind: "public_handle"; handle: string; photoUrl?: string };
export type CauseV2TickerDonation = { id: string; amountStroops: string; createdAt: string; display: CauseV2TickerDisplay };
export type CauseV2TickerCause = { id: string; recentDonors: CauseV2TickerDonation[] };
export type CauseV2TickerPage = { now: string; causes: CauseV2TickerCause[] };

/** What the open check reads of a campaign on Stellar. */
export type CauseV2TickerCampaign = {
  id: string; state: string; paused: boolean; unlisted: boolean; createdAt: string; goal: string; netTotal: string;
  config: { fundingDeadline: string };
};

/** The reads behind the projection: Stellar for the open check and the registry, Supabase for the rows. */
export type CauseV2TickerReads = {
  /** The ledger clock and each requested cause's campaign (null when it cannot be read). */
  campaigns(ids: readonly string[]): Promise<{ now: bigint; campaigns: Array<CauseV2TickerCampaign | null> }>;
  /** Confirmed donate operations of one cause, newest first, at most `limit`. A failed read throws. */
  operations(campaignId: string, limit: number): Promise<unknown[]>;
  /** Opt-in rows (show_username true) for these transaction hashes. */
  displays(hashes: string[]): Promise<unknown[]>;
  /** Each owner's wallet and cached @username. */
  wallets(ownerIds: string[]): Promise<unknown[]>;
  /** The username registry's current username for a wallet. */
  usernameOf(wallet: string): Promise<unknown>;
  /** The `v` of each wallet's public profile photo (wallet → v), for the wallets that have one. Asked only about the
   *  wallets of donors who opted in, beside the registry reads; a `v` is used only for a donor the registry names. */
  photos?(wallets: readonly string[]): Promise<ReadonlyMap<string, string>>;
};

const CAMPAIGN_ID = /^[1-9]\d{0,19}$/;
const U64_MAX = (1n << 64n) - 1n;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const WALLET = /^G[A-Z2-7]{55}$/;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** `?ids=29,26,…`: one to eight distinct Cause v2 ids, in Home's order. Anything else is refused (null). */
export function parseTickerCauseIds(value: string | null): string[] | null {
  if (value === null || value.length > 8 * 21) return null;
  const ids = value.split(",");
  if (ids.length < 1 || ids.length > HOME_TICKER_CAUSES || new Set(ids).size !== ids.length
    || ids.some(id => !CAMPAIGN_ID.test(id) || BigInt(id) > U64_MAX)) return null;
  return ids;
}

/** Open as Home counts it (`openHomeCauses`): listed, funding, not paused, live, before its deadline, with room for gifts. */
export function causeV2TickerOpen(campaign: CauseV2TickerCampaign | null, id: string, now: bigint, key: CauseRouteKey = "v2"): boolean {
  if (!campaign || campaign.id !== id || campaign.unlisted || campaign.state !== "Funding" || campaign.paused) return false;
  try {
    return BigInt(campaign.createdAt) <= now && BigInt(campaign.config.fundingDeadline) > now
      && causeHasRoom(causeRouteId(key, id), campaign.netTotal, campaign.goal);
  } catch { return false; }
}

/** The public rows for the causes given, from rows already read. Pure. */
export function causeV2TickerCauses(ids: readonly string[], operations: ReadonlyMap<string, unknown[]>, displays: unknown,
  wallets: unknown, registered: ReadonlyMap<string, string | null>, now: bigint, perCause = HOME_TICKER_PER_CAUSE): CauseV2TickerCause[] {
  const causes: CauseV2TickerCause[] = [];
  for (const id of ids.slice(0, HOME_TICKER_CAUSES)) {
    const rows = causeV2DonationRows(id, operations.get(id) ?? [], displays, wallets, wallet => registered.get(wallet) ?? null)
      .slice(0, perCause);
    if (!rows.length) continue;
    causes.push({ id, recentDonors: rows.map((row, index): CauseV2TickerDonation => {
      const seconds = BigInt(Math.floor(Date.parse(row.confirmedAt) / 1000));
      return {
        id: perCause > HOME_TICKER_PER_CAUSE ? row.transactionHash : String(index + 1), amountStroops: row.grossStroops, createdAt: (seconds < now ? seconds : now).toString(),
        display: row.donor ? { kind: "public_handle", handle: row.donor.slice(1) } : { kind: "anonymous" },
      };
    }) });
  }
  return causes;
}

/** Owners whose opt-in row matches their own donation and whose cached wallet is the one that gave. */
function namedCandidates(rows: unknown[], displays: unknown[], wallets: unknown[]) {
  const optedIn = new Map<string, string>();
  for (const row of displays) {
    if (record(row) && row.show_username === true && typeof row.transaction_hash === "string" && typeof row.owner_id === "string")
      optedIn.set(row.transaction_hash, row.owner_id);
  }
  const walletOf = new Map<string, string>();
  for (const row of wallets) {
    if (record(row) && typeof row.user_id === "string" && typeof row.public_key === "string" && WALLET.test(row.public_key)
      && typeof row.username === "string" && USERNAME.test(row.username)) walletOf.set(row.user_id, row.public_key);
  }
  const candidates = new Set<string>();
  for (const row of rows) {
    if (!record(row) || typeof row.transaction_hash !== "string" || typeof row.owner_id !== "string") continue;
    const wallet = walletOf.get(row.owner_id);
    if (optedIn.get(row.transaction_hash) === row.owner_id && wallet && wallet === row.wallet_address) candidates.add(wallet);
  }
  return [...candidates];
}

/**
 * The strip's page for the requested causes. Causes that are not open are left out. A failed Stellar or donation read
 * throws (the route answers 503 and Home leaves the strip out); a failed opt-in, wallet or registry read only leaves
 * those donors Anonymous, the safe default. `key`: the namespace the causes are in. `perCause`: more rows, for one
 * cause's popup.
 */
export async function readCauseV2TickerPage(ids: readonly string[], reads: CauseV2TickerReads, key: CauseRouteKey = "v2",
  perCause = HOME_TICKER_PER_CAUSE): Promise<CauseV2TickerPage> {
  const wanted = ids.slice(0, HOME_TICKER_CAUSES);
  const { now, campaigns } = await reads.campaigns(wanted);
  if (typeof now !== "bigint" || now <= 0n) throw new Error("Cause v2 clock is unavailable.");
  const open = wanted.filter((id, index) => causeV2TickerOpen(campaigns[index] ?? null, id, now, key));
  const lists = await Promise.all(open.map(id => reads.operations(id, HOME_TICKER_ROWS_READ - HOME_TICKER_PER_CAUSE + perCause)));
  const operations = new Map(open.map((id, index) => [id, Array.isArray(lists[index]) ? lists[index] : []]));
  const rows = [...operations.values()].flat();
  const hashes = [...new Set(rows.flatMap(row => record(row) && typeof row.transaction_hash === "string" ? [row.transaction_hash] : []))];

  let displays: unknown[] = [];
  let wallets: unknown[] = [];
  const registered = new Map<string, string | null>();
  let versions: Promise<ReadonlyMap<string, string>> = Promise.resolve(new Map());
  if (hashes.length) {
    displays = await reads.displays(hashes).then(value => Array.isArray(value) ? value : [], () => []);
    const owners = [...new Set(displays.flatMap(row => record(row) && row.show_username === true && typeof row.owner_id === "string"
      ? [row.owner_id] : []))];
    if (owners.length) wallets = await reads.wallets(owners).then(value => Array.isArray(value) ? value : [], () => []);
    const candidates = namedCandidates(rows, displays, wallets);
    // The photo lookup needs only these wallets, so it runs beside the registry reads instead of after them.
    if (candidates.length && reads.photos) versions = reads.photos(candidates).catch(() => new Map<string, string>());
    // The registry is asked only about wallets whose donor opted in, one read per wallet.
    await Promise.all(candidates.map(async wallet => {
      const username = await reads.usernameOf(wallet).catch(() => null);
      registered.set(wallet, typeof username === "string" && USERNAME.test(username) ? username : null);
    }));
  }
  const causes = causeV2TickerCauses(open, operations, displays, wallets, registered, now, perCause);
  // Photos only for donors shown by @username: each handle maps back to the wallet the registry verified above, and the
  // URL names the @username, never the wallet.
  const photos = await versions;
  const walletOf = new Map([...registered].flatMap(([wallet, handle]) => handle ? [[handle, wallet] as const] : []));
  for (const cause of causes) for (const donation of cause.recentDonors) {
    if (donation.display.kind !== "public_handle") continue;
    const wallet = walletOf.get(donation.display.handle);
    const version = wallet ? photos.get(wallet) : undefined;
    if (!version) continue;
    try { donation.display = { ...donation.display, photoUrl: publicAccountPhotoPath(donation.display.handle, version) }; }
    catch { /* Initials. */ }
  }
  return { now: now.toString(), causes };
}
