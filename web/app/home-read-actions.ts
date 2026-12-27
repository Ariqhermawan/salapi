"use server";

import { myHandle, walletState } from "./actions";
import { homeListsOwnCauses } from "@/lib/server/causeV5Launch";
import { verifiedOwnerOrNull } from "@/lib/server/userWallet";

const WALLET_UNAVAILABLE = { ok: false as const, error: "Your wallet balance is unavailable." };

/** Home's wallet balance and @username in one request. Server Actions run one at a time on the client, so two calls
 *  waited for each other; here both reads overlap on the server and each keeps its own failure. The balance is never
 *  cached here; the @username may come from the server's one-minute copy unless `fresh` (sent once after a write).
 *  Home shows a USDC wallet's network-fee balance, so it asks walletState for it (Settings does not). `ownerId` is the
 *  account the server verified, so the browser keeps this answer for that account only (lib/ui/private-cache.ts): null
 *  when the request has no session, absent when Auth could not answer (never read as a sign-out). `organizer`: Home also
 *  lists this account's own Cause v5 causes; only there for someone who has one, never while SALAPI_CAUSE_V5 is off. */
export async function homeWalletOverview(fresh?: boolean): Promise<{ wallet: Awaited<ReturnType<typeof walletState>>; handle: string | null; ownerId?: string | null; organizer?: true }> {
  const owner = verifiedOwnerOrNull();
  const [wallet, handle, ownerId, organizer] = await Promise.allSettled([walletState({ networkFee: true }), myHandle(fresh === true), owner, owner.then(homeListsOwnCauses)]);
  return {
    wallet: wallet.status === "fulfilled" ? wallet.value : WALLET_UNAVAILABLE,
    handle: handle.status === "fulfilled" ? handle.value : null,
    ...(ownerId.status === "fulfilled" ? { ownerId: ownerId.value } : {}),
    ...(organizer.status === "fulfilled" && organizer.value ? { organizer: true as const } : {}),
  };
}
