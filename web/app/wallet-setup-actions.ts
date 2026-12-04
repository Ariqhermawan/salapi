"use server";

import { isLocalPreview } from "@/lib/local-preview";
import { prepareAuthenticatedWallet } from "@/lib/server/userWallet";
import { scheduleUsdcGrantForCurrentUser } from "@/lib/server/usdcGrantSchedule";

/** Explicit authenticated retry. Never serialize custody secrets to the client. */
export async function initializeWallet() {
  if (isLocalPreview) return { ok: false as const };
  try {
    const wallet = await prepareAuthenticatedWallet();
    // The 100 Testnet USDC grant, after the response and only while USDC_GRANT_MODE=signup. Never fails setup.
    await scheduleUsdcGrantForCurrentUser();
    return { ok: true as const, address: wallet.publicKey };
  } catch {
    // Network/provider messages may contain sensitive internals. The screen
    // provides a localized, retryable status instead of returning raw errors.
    return { ok: false as const };
  }
}
