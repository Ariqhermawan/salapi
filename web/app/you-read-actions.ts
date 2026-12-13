"use server";

import { walletState } from "./actions";
import { settingsHandle } from "./account-actions";
import { readAccountSavedCauses } from "./cause-saved-actions";
import { causeV1ReadOwnedCauses } from "./cause-v1-actions";
import { causeV2ReadOwnedCauses } from "./cause-v2-actions";
import { currentUserId } from "@/lib/server/userWallet";
import { readYouProfile } from "@/lib/server/youProfile";
import type { YouProfile } from "@/lib/you-profile";

type HandleResult = Awaited<ReturnType<typeof settingsHandle>>;
type WalletResult = Awaited<ReturnType<typeof walletState>>;
/** The counts beside You's "Your causes" and "Saved causes", for the account the server verified (`ownerId`). */
export type YouCounts = { ownerId: string | null; causes: number | null; saved: number | null };

const WALLET_UNAVAILABLE = { ok: false as const, error: "Your wallet balance is unavailable." };

/** Saved causes from the account's own list (the list /saved shows); causes only when every deployment's owner history
 *  fits one page. Anything partial or failed is null, never a wrong number. */
async function accountCounts(): Promise<YouCounts> {
  const owned = Promise.all([causeV1ReadOwnedCauses("0"), causeV2ReadOwnedCauses("0"), causeV2ReadOwnedCauses("0", "v3")])
    .then(([v1, v2, v3]) => v1.ok && v2.ok && v3.ok && !v1.nextBefore && !v2.nextBefore && !v3.nextBefore
      ? v1.causes.length + v2.causes.length + v3.causes.length : null, () => null);
  const ownerId = await currentUserId().catch(() => null);
  const saved = ownerId ? await readAccountSavedCauses(ownerId).then(result => result.ok ? result.causeIds.length : null, () => null) : null;
  return { ownerId, causes: ownerId ? await owned : null, saved };
}

/**
 * Everything You reads on open, in ONE Server Action: Server Actions run one at a time on the client, so You's six
 * separate reads (@username, wallet, saved causes, three cause histories) waited for each other, one after another.
 * Here they all start at once on the server. Each part is its own promise, streamed back as soon as it is ready, so
 * the @username never waits for the cause counts; none of them rejects. Never cached.
 */
export async function youOverview(): Promise<{ handle: Promise<HandleResult>; wallet: Promise<WalletResult>; counts: Promise<YouCounts>;
  profile: Promise<YouProfile | null> }> {
  return {
    handle: settingsHandle().catch((): HandleResult => ({ ok: false })),
    wallet: walletState().catch((): WalletResult => WALLET_UNAVAILABLE),
    counts: accountCounts().catch((): YouCounts => ({ ownerId: null, causes: null, saved: null })),
    // You as a profile (board Y1v2): socials, follow counts, gifts and tips.
    profile: readYouProfile().catch(() => null),
  };
}
