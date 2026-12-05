"use server";

import { myHandle, walletState } from "./actions";
import { viewerUsdcPhase } from "@/lib/server/homeUsdcBalance";

const WALLET_UNAVAILABLE = { ok: false as const, error: "Your wallet balance is unavailable." };

/** Home's wallet balance and @username in one request. Server Actions run one at a time on the client, so two calls
 *  waited for each other; here both reads overlap on the server and each keeps its own failure. Never cached.
 *  `usdcSignInGrant` is set only while the rollout phase is not `off`: a guest's card then offers the 100 Testnet USDC
 *  that signing in brings ([C25]). It reads the server's switch, no request, and Home shows it to a guest only. */
export async function homeWalletOverview(): Promise<{ wallet: Awaited<ReturnType<typeof walletState>>; handle: string | null; usdcSignInGrant?: true }> {
  const [wallet, handle] = await Promise.allSettled([walletState(), myHandle()]);
  const grant = await viewerUsdcPhase().then(phase => phase !== "off", () => false);
  return {
    wallet: wallet.status === "fulfilled" ? wallet.value : WALLET_UNAVAILABLE,
    handle: handle.status === "fulfilled" ? handle.value : null,
    ...(grant ? { usdcSignInGrant: true as const } : {}),
  };
}
