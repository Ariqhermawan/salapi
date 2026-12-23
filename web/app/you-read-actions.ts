"use server";

import { walletState } from "./actions";
import { settingsHandle } from "./account-actions";
import { readAccountSavedCauses } from "./cause-saved-actions";
import { readOrganizedCauses } from "@/lib/server/causeOrganizer";
import { ownedCausesV5 } from "@/lib/server/causeV5Lists";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { readOwnedCauseCount } from "@/lib/server/ownedCauseCount";
import { currentUserId, storedWalletPublicKey } from "@/lib/server/userWallet";
import { readYouCauses } from "@/lib/server/youCauses";
import { readYouProfile } from "@/lib/server/youProfile";
import { YOU_TAB_CAUSES, organizedCauses, organizedCausesV5, supportedCauses, youCauseRoutes, type YouOrganizedCause, type YouTabsResult } from "@/lib/you-causes";
import type { YouProfile } from "@/lib/you-profile";

type HandleResult = Awaited<ReturnType<typeof settingsHandle>>;
/** The saved wallet address of a signed-in account; walletState for anyone without one. */
type WalletResult = { address: string } | Awaited<ReturnType<typeof walletState>>;
/** The counts beside You's "Your causes" and "Saved causes", for the account the server verified (`ownerId`). */
export type YouCounts = { ownerId: string | null; causes: number | null; saved: number | null };

const WALLET_UNAVAILABLE = { ok: false as const, error: "Your wallet balance is unavailable." };

/** Saved causes from the account's own list (the list /saved shows); causes from its launch rows (readOwnedCauseCount,
 *  no Stellar read). Anything unconfirmed or failed is null, never a wrong number. */
async function accountCounts(savedList: Promise<SavedList>, address: Promise<string | null>): Promise<YouCounts> {
  const [{ ownerId, ids }, wallet] = await Promise.all([savedList, address]);
  return { ownerId, causes: ownerId && wallet ? await readOwnedCauseCount(ownerId, wallet) : null, saved: ids ? ids.length : null };
}

type SavedList = { ownerId: string | null; ids: string[] | null };
async function readSavedList(owner: Promise<string | null>): Promise<SavedList> {
  const ownerId = await owner;
  const ids = ownerId ? await readAccountSavedCauses(ownerId).then(result => result.ok ? result.causeIds : null, () => null) : null;
  return { ownerId, ids };
}

/** The causes the account started (owner, 20 Dec 2026: an organizer's causes show on You), read only when its launch
 *  rows say it started any (or cannot tell): [] for none, null when unread. Cause v5 comes from the organizer's own list,
 *  not the public profile, which leaves out what the public may not see. */
async function organized(counts: Promise<YouCounts>, address: Promise<string | null>): Promise<YouOrganizedCause[] | null> {
  const [{ ownerId, causes }, wallet] = await Promise.all([counts, address]);
  if (!wallet || causes === 0) return [];
  const [read, v5] = await Promise.all([readOrganizedCauses(wallet), ownerId && causeV5Phase() !== "off" ? ownedCausesV5(ownerId, wallet) : []]);
  return read ? [...organizedCausesV5(v5, wallet, read.handle, read.causes), ...organizedCauses(read.causes.filter(cause => cause.version !== "v5"), wallet, read.handle)] : null;
}

/** You's Your causes, News, Supported and Saved tabs (board Y1v3): the causes it started, the newest supported and saved
 *  causes and their News. */
async function youTabs(profile: Promise<YouProfile | null>, savedList: Promise<SavedList>, started: Promise<YouOrganizedCause[] | null>): Promise<YouTabsResult> {
  const [read, { ids }, mine] = await Promise.all([profile, savedList, started.catch(() => null)]);
  const organizedPart = { organized: mine };
  if (!read?.gifts) return { ok: false, ...organizedPart };
  const routes = youCauseRoutes({
    supported: supportedCauses(read.gifts).slice(0, YOU_TAB_CAUSES).map(cause => cause.route),
    saved: (ids ?? []).slice(0, YOU_TAB_CAUSES),
  });
  if (!routes) return { ok: false, ...organizedPart };
  const result = await readYouCauses(routes.supported, routes.saved);
  return result.ok ? { ...result, saved: ids, ...organizedPart } : { ...result, ...organizedPart };
}

/**
 * Everything You reads on open, in ONE Server Action: Server Actions run one at a time on the client, so You's six
 * separate reads (@username, wallet, saved causes, three cause histories) waited for each other, one after another.
 * Here they all start at once on the server, and only the tabs read Stellar (and walletState, for a visitor without a
 * saved wallet). Each part is its own promise, streamed back as soon as it is ready, so the @username never waits for
 * the cause counts; none of them rejects. Never cached.
 */
export async function youOverview(options?: unknown): Promise<{ handle: Promise<HandleResult>; wallet: Promise<WalletResult>; counts: Promise<YouCounts>;
  profile: Promise<YouProfile | null>; tabs: Promise<YouTabsResult | null> }> {
  // The tabs read up to 24 causes on Stellar, so only You's profile view asks for them (`{ tabs: true }`).
  const wantTabs = !!options && typeof options === "object" && (options as { tabs?: unknown }).tabs === true;
  // You as a profile (board Y1v2): socials, follow counts, gifts and tips.
  const profile = readYouProfile().catch(() => null);
  const owner = currentUserId().catch(() => null);
  const savedList = readSavedList(owner).catch((): SavedList => ({ ownerId: null, ids: null }));
  // You shows the wallet's address (its copy button), never its balance: the saved address needs no Horizon read,
  // which took 0.3 to 1.1 s from sin1. Without a saved wallet (a guest, or a first sign-in still setting it up),
  // walletState as before.
  const address = owner.then(ownerId => ownerId ? storedWalletPublicKey(ownerId) : null);
  const counts = accountCounts(savedList, address).catch((): YouCounts => ({ ownerId: null, causes: null, saved: null }));
  return {
    handle: settingsHandle().catch((): HandleResult => ({ ok: false })),
    wallet: address.then((saved): WalletResult | Promise<WalletResult> => saved ? { address: saved } : walletState())
      .catch((): WalletResult => WALLET_UNAVAILABLE),
    counts,
    profile,
    tabs: wantTabs ? youTabs(profile, savedList, organized(counts, address)).catch((): YouTabsResult => ({ ok: false })) : Promise.resolve(null),
  };
}
