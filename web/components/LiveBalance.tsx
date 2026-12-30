"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isLocalPreview } from "@/lib/local-preview";
import { READY_PATH } from "@/lib/ready-path";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { PRIVATE_KEYS, readCached, refreshMoneyReads, revalidateCached } from "@/lib/ui/private-cache";
import { privateCacheOwner, warmActivity } from "@/lib/ui/private-read";
import { whenScreenSettled } from "@/lib/ui/screen-settled";
import { watchWalletActivity } from "@/lib/ui/watchWalletActivity";

type OwnWallet = { ok: true; ownerId: string; address: string };
const ownWallet = (owner: string) => (value: unknown): value is OwnWallet => {
  const { ok, ownerId, address } = (value && typeof value === "object" ? value : {}) as Partial<OwnWallet>;
  return ok === true && ownerId === owner && typeof address === "string" && /^G[A-Z2-7]{55}$/.test(address);
};
const readOwnWallet = () => fetch("/api/account/wallet", { credentials: "same-origin", cache: "no-store", redirect: "error",
  signal: AbortSignal.timeout(12_000) }).then(response => response.ok ? response.json() as Promise<unknown> : null);
/** A screen that never settles still gets its live balance after this long. */
const LATEST_START_MS = 10_000;

/**
 * Money that reaches this account from anywhere (a Send from another phone, a grant, a refund) shows on every screen
 * within seconds, without a reload (owner, 16 Dec 2026). The wallet's public payment stream, the one Activity follows
 * (lib/ui/watchWalletActivity.ts), is only a signal: on any movement, on a return to the tab, and every 15 s while the
 * stream is down, every balance on screen reads again through the private cache (refreshMoneyReads), which keeps what
 * it shows until the new answer lands. It starts once the screen's own reads have settled, so it never races them; its
 * first open reads once to cover the gap. Activity's list is kept only so long, so an app left open and come back to reads
 * it ahead here too. Guests, local preview, and Quick donate's frame while it waits for a cause, follow nothing.
 */
export default function LiveBalance() {
  const waits = usePathname() === READY_PATH;
  useEffect(() => {
    if (waits || isLocalPreview || !supabaseConfigured()) return;
    let alive = true, started = false, runs = 0, watched: string | null = null;
    let stop = () => {};
    const follow = async () => {
      const run = ++runs;
      const owner = await privateCacheOwner().catch(() => null);
      let address: string | null = null;
      if (owner) {
        const valid = ownWallet(owner);
        const kept = readCached<unknown>(owner, PRIVATE_KEYS.wallet)?.value;
        const wallet = valid(kept) ? kept : await revalidateCached(owner, PRIVATE_KEYS.wallet, readOwnWallet, valid).catch(() => null);
        address = valid(wallet) ? wallet.address : null;
      }
      // Only the latest look counts: a sign-out or another account while this one read wins.
      if (!alive || run !== runs || address === watched) return;
      stop();
      watched = address;
      stop = address ? watchWalletActivity(address, async () => { refreshMoneyReads(); void warmActivity().catch(() => {}); }) : () => {};
    };
    const start = () => { if (!alive || started) return; started = true; void follow(); };
    // No wallet followed yet (its read failed, or the wallet came later): a return to the window looks again.
    const retry = () => { if (started && watched === null && document.visibilityState === "visible") void follow(); };
    window.addEventListener("focus", retry);
    document.addEventListener("visibilitychange", retry);
    const settled = whenScreenSettled(start);
    const late = setTimeout(start, LATEST_START_MS);
    let unsubscribe = () => {};
    try {
      // Never read inside the Auth SDK's lock: the next task looks again (a sign-in, a sign-out, another account).
      const { data } = createSupabaseBrowser().auth.onAuthStateChange(() => { if (started) setTimeout(() => { if (alive) void follow(); }, 0); });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch { /* No session to follow. */ }
    return () => {
      alive = false; settled(); clearTimeout(late); unsubscribe(); stop();
      window.removeEventListener("focus", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [waits]);
  return null;
}
