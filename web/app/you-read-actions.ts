"use server";

import { walletState } from "./actions";
import { settingsHandle } from "./account-actions";
import { readAccountSavedCauses } from "./cause-saved-actions";
import { causeV1ReadOwnedCauses } from "./cause-v1-actions";
import { causeV2ReadOwnedCauses } from "./cause-v2-actions";
import { currentUserId } from "@/lib/server/userWallet";
import { readYouCauses } from "@/lib/server/youCauses";
import { readYouProfile } from "@/lib/server/youProfile";
import { timeYouRead, youStep } from "@/lib/server/youTiming";
import { YOU_TAB_CAUSES, supportedCauses, youCauseRoutes, type YouTabsResult } from "@/lib/you-causes";
import type { YouProfile } from "@/lib/you-profile";

type HandleResult = Awaited<ReturnType<typeof settingsHandle>>;
type WalletResult = Awaited<ReturnType<typeof walletState>>;
/** The counts beside You's "Your causes" and "Saved causes", for the account the server verified (`ownerId`). */
export type YouCounts = { ownerId: string | null; causes: number | null; saved: number | null };

const WALLET_UNAVAILABLE = { ok: false as const, error: "Your wallet balance is unavailable." };

/** Saved causes from the account's own list (the list /saved shows); causes only when every deployment's owner history
 *  fits one page. Anything partial or failed is null, never a wrong number. */
async function accountCounts(savedList: Promise<SavedList>): Promise<YouCounts> {
  const owned = Promise.all([causeV1ReadOwnedCauses("0"), causeV2ReadOwnedCauses("0"), causeV2ReadOwnedCauses("0", "v3")])
    .then(([v1, v2, v3]) => v1.ok && v2.ok && v3.ok && !v1.nextBefore && !v2.nextBefore && !v3.nextBefore
      ? v1.causes.length + v2.causes.length + v3.causes.length : null, () => null);
  void owned.then(() => youStep("owned"));
  const { ownerId, ids } = await savedList;
  return { ownerId, causes: ownerId ? await owned : null, saved: ids ? ids.length : null };
}

type SavedList = { ownerId: string | null; ids: string[] | null };
async function readSavedList(): Promise<SavedList> {
  const ownerId = await currentUserId().catch(() => null);
  youStep("saved-user");
  const ids = ownerId ? await readAccountSavedCauses(ownerId).then(result => result.ok ? result.causeIds : null, () => null) : null;
  return { ownerId, ids };
}

/** You's News, Supported and Saved tabs (board Y1v3): the newest supported and saved causes and their News. */
async function youTabs(profile: Promise<YouProfile | null>, savedList: Promise<SavedList>): Promise<YouTabsResult> {
  const [read, { ids }] = await Promise.all([profile, savedList]);
  youStep("tabs-start");
  if (!read?.gifts) return { ok: false };
  const routes = youCauseRoutes({
    supported: supportedCauses(read.gifts).slice(0, YOU_TAB_CAUSES).map(cause => cause.route),
    saved: (ids ?? []).slice(0, YOU_TAB_CAUSES),
  });
  if (!routes) return { ok: false };
  youStep("n-supported", routes.supported.length); youStep("n-saved", routes.saved.length);
  const result = await readYouCauses(routes.supported, routes.saved);
  return result.ok ? { ...result, saved: ids } : result;
}

/**
 * Everything You reads on open, in ONE Server Action: Server Actions run one at a time on the client, so You's six
 * separate reads (@username, wallet, saved causes, three cause histories) waited for each other, one after another.
 * Here they all start at once on the server. Each part is its own promise, streamed back as soon as it is ready, so
 * the @username never waits for the cause counts; none of them rejects. Never cached.
 */
export async function youOverview(options?: unknown): Promise<{ handle: Promise<HandleResult>; wallet: Promise<WalletResult>; counts: Promise<YouCounts>;
  profile: Promise<YouProfile | null>; tabs: Promise<YouTabsResult | null> }> {
  // The tabs read up to 24 causes on Stellar, so only You's profile view asks for them (`{ tabs: true }`).
  const wantTabs = !!options && typeof options === "object" && (options as { tabs?: unknown }).tabs === true;
  // You as a profile (board Y1v2): socials, follow counts, gifts and tips.
  return timeYouRead(() => {
    const profile = readYouProfile().catch(() => null);
    const savedList = readSavedList().catch((): SavedList => ({ ownerId: null, ids: null }));
    void savedList.then(() => youStep("saved"));
    return {
      handle: settingsHandle().catch((): HandleResult => ({ ok: false })),
      wallet: walletState().catch((): WalletResult => WALLET_UNAVAILABLE),
      counts: accountCounts(savedList).catch((): YouCounts => ({ ownerId: null, causes: null, saved: null })),
      profile,
      tabs: wantTabs ? youTabs(profile, savedList).catch((): YouTabsResult => ({ ok: false })) : Promise.resolve(null),
    };
  });
}
