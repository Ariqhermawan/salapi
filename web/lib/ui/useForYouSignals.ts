"use client";

import { useEffect, useState } from "react";
import { keptForYou, privateCacheOwner, readForYou, type ForYouRead } from "@/lib/ui/private-read";
import { sessionCookieOwner } from "@/lib/ui/session-owner";

export type ForYouSignalsState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; donated: { id: string; at: number }[]; followedWallets: string[] };

const ready = (read: ForYouRead | null): ForYouSignalsState | null =>
  read && { status: "ready", donated: read.donated, followedWallets: read.followedWallets };

/**
 * The signed-in viewer's own gifts and follows for the For you tab on Causes (owner decision 14 Dec 2026). A guest, or
 * `enabled` false: none, and no request. What this device last read for the account (lib/ui/private-cache.ts: Home reads it
 * once it has settled, and it goes with a sign-out) is there from the first render, with a fresh read behind it. Loading
 * until the first answer otherwise; a failed read: none (Causes keeps its general picks).
 */
export function useForYouSignals(enabled: boolean): ForYouSignalsState {
  const [state, setState] = useState<ForYouSignalsState>(() => {
    const owner = enabled ? sessionCookieOwner() : null;
    return owner ? ready(keptForYou(owner)) ?? { status: "loading" } : { status: "none" };
  });
  const asking = state.status !== "none";
  useEffect(() => {
    if (!asking) return;
    let live = true;
    void (async () => {
      const owner = await privateCacheOwner().catch(() => null);
      const kept = ready(keptForYou(owner));
      if (live && kept) setState(current => current.status === "ready" ? current : kept);
      const read = owner ? ready(await readForYou(owner).catch(() => null)) : null;
      if (live) setState(current => read ?? (current.status === "ready" ? current : { status: "none" }));
    })();
    return () => { live = false; };
  }, [asking]);
  return state;
}
