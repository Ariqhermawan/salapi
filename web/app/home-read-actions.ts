"use server";

import { myHandle, walletState } from "./actions";

const WALLET_UNAVAILABLE = { ok: false as const, error: "Your wallet balance is unavailable." };

/** Home's wallet balance and @username in one request. Server Actions run one at a time on the client, so two calls
 *  waited for each other; here both reads overlap on the server and each keeps its own failure. Never cached.
 *  Home shows a USDC wallet's network-fee balance, so it asks walletState for it (Settings does not). */
export async function homeWalletOverview(): Promise<{ wallet: Awaited<ReturnType<typeof walletState>>; handle: string | null }> {
  const [wallet, handle] = await Promise.allSettled([walletState({ networkFee: true }), myHandle()]);
  return {
    wallet: wallet.status === "fulfilled" ? wallet.value : WALLET_UNAVAILABLE,
    handle: handle.status === "fulfilled" ? handle.value : null,
  };
}
