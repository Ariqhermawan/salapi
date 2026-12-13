"use client";

import { useEffect, useState } from "react";
import { forYouSignals } from "@/app/for-you-actions";
import { sessionCookieOwner } from "@/lib/ui/session-owner";

export type ForYouSignalsState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; donated: { id: string; at: number }[]; followedWallets: string[] };

/** The last answer for the account signed in on this tab, in memory only (a reload reads again), so going back to
 *  Causes draws its For you tab at once while a fresh read runs behind. Keyed by account: another sign-in never sees it. */
let kept: { owner: string; at: number; donated: { id: string; at: number }[]; followedWallets: string[] } | null = null;
const KEPT_MS = 10 * 60_000;

function keptFor(owner: string | null) {
  return owner && kept && kept.owner === owner && Date.now() - kept.at < KEPT_MS ? kept : null;
}

function valid(value: unknown): value is { ok: true; donated: { id: string; at: number }[]; followedWallets: string[] } {
  const result = value as { ok?: unknown; donated?: unknown; followedWallets?: unknown } | null;
  return result?.ok === true && Array.isArray(result.donated) && Array.isArray(result.followedWallets)
    && result.donated.every(gift => typeof gift?.id === "string" && Number.isSafeInteger(gift?.at))
    && result.followedWallets.every(wallet => typeof wallet === "string");
}

/**
 * The signed-in viewer's own gifts and follows for the For you tab on Causes (owner decision 14 Dec 2026). A guest, or
 * `enabled` false: none, and no request. Loading until the first answer; a failed read: none (Causes keeps its general
 * picks).
 */
export function useForYouSignals(enabled: boolean): ForYouSignalsState {
  const [state, setState] = useState<ForYouSignalsState>(() => {
    const owner = enabled ? sessionCookieOwner() : null;
    if (!owner) return { status: "none" };
    const copy = keptFor(owner);
    return copy ? { status: "ready", donated: copy.donated, followedWallets: copy.followedWallets } : { status: "loading" };
  });
  const asking = state.status !== "none";
  useEffect(() => {
    if (!asking) return;
    const owner = sessionCookieOwner();
    let live = true;
    forYouSignals().then(result => {
      if (!live) return;
      if (!valid(result) || !owner) {
        const copy = keptFor(owner);
        setState(copy ? { status: "ready", donated: copy.donated, followedWallets: copy.followedWallets } : { status: "none" });
        return;
      }
      kept = { owner, at: Date.now(), donated: result.donated, followedWallets: result.followedWallets };
      setState({ status: "ready", donated: result.donated, followedWallets: result.followedWallets });
    }, () => { if (live) setState(current => current.status === "ready" ? current : { status: "none" }); });
    return () => { live = false; };
  }, [asking]);
  return state;
}
