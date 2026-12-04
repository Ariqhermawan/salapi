import "server-only";

import { after } from "next/server";
import { provisionUsdcGrant, usdcGrantMode } from "@/lib/server/usdcGrants";
import { currentUserId } from "@/lib/server/userWallet";

/*
 * Where the 100 USDC grant (lib/server/usdcGrants.ts) is started: only from sign-in (finishSignIn, after the wallet
 * is ready), from the wallet-setup POST action, from the Top up retry action and from the cron sweep. Never from a
 * GET render (wallet-setup-flow.test.mts). The work runs in after(), once the response is sent, so a slow or failed
 * grant never changes where sign-in goes.
 *
 * Dark by default: unless USDC_GRANT_MODE=signup nothing is scheduled at all, and no auth read is made for it.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Schedule the grant for this signed-in user after the response. True when scheduled. Never throws. */
export function scheduleUsdcGrant(userId: unknown): boolean {
  try {
    if (usdcGrantMode() !== "signup" || typeof userId !== "string" || !UUID.test(userId)) return false;
    after(async () => { await provisionUsdcGrant(userId, "signup"); });
    return true;
  } catch { return false; }
}

/** The same for the session's own user (the wallet-setup action, which has no account record in hand). */
export async function scheduleUsdcGrantForCurrentUser(): Promise<boolean> {
  try {
    if (usdcGrantMode() !== "signup") return false;
    return scheduleUsdcGrant(await currentUserId());
  } catch { return false; }
}
