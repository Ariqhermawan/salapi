"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";

type Rating = NonNullable<PublicCauseOrganizer["rating"]>;
const WALLET = /^G[A-Z2-7]{55}$/;

/** The rating an organizer summary carries, checked; anything else reads as no rating. */
export function organizerSummaryRating(value: unknown): Rating | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rating = (value as { rating?: unknown }).rating;
  if (!rating || typeof rating !== "object" || Array.isArray(rating)) return null;
  const { figure, count } = rating as { figure?: unknown; count?: unknown };
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
    && (figure === null || typeof figure === "string" && /^[1-5]\.\d$/.test(figure)) ? { figure, count } as Rating : null;
}

/** Which organizer to read next: the one whose cause is in view, else the first still waiting (Home's order). */
export function nextOrganizer(waiting: readonly string[], active: string | null | undefined): string | undefined {
  return active && waiting.includes(active) ? active : waiting[0];
}

/**
 * Each organizer's rating as their profile computes it: the server's aggregate over every published cause, finished
 * ones included (`/api/public/cause-organizers/<wallet>?scope=peek`, the summary the cause page's organizer row reads,
 * from the peek's smaller share of the server's bounded reads). Home's own catalog lists only open causes, which never
 * carry ratings. Read when this mounts (the peek opening), never on Home's first load: one organizer at a time, the
 * one whose cause is in view first, then the rest, so a peek never fills the server's slots.
 *
 * Three answers, never mixed up (Ariq, 22 Dec 2026: cards said "No ratings yet" and then "4.7 (3)"): a wallet missing from
 * the map is still being read; null could not be read; a rating with no figure is an organizer nobody has rated yet. Only
 * the last says "No ratings yet" (OrganizerRatingSlot, components/ui/OrganizerRating.tsx).
 */
export function usePublicOrganizerRatings(wallets: ReadonlyArray<string | null | undefined>, active?: string | null): ReadonlyMap<string, Rating | null> {
  const key = useMemo(() => [...new Set(wallets.filter((wallet): wallet is string => typeof wallet === "string" && WALLET.test(wallet)))].join(","), [wallets]);
  const [ratings, setRatings] = useState<{ key: string; values: Map<string, Rating | null> }>({ key: "", values: new Map() });
  const inView = useRef(active);
  useEffect(() => { inView.current = active; }, [active]);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const waiting = key.split(",");
    const found = new Map<string, Rating | null>();
    void (async () => {
      while (waiting.length && !controller.signal.aborted) {
        const wallet = nextOrganizer(waiting, inView.current)!;
        waiting.splice(waiting.indexOf(wallet), 1);
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
          const response = await fetch(`/api/public/cause-organizers/${wallet}?scope=peek`, { signal, headers: { Accept: "application/json" } });
          found.set(wallet, response.ok ? organizerSummaryRating(await response.json()) : null);
        } catch { found.set(wallet, null); }
        if (!controller.signal.aborted) setRatings({ key, values: new Map(found) });
      }
    })();
    return () => controller.abort();
  }, [key]);
  return ratings.key === key ? ratings.values : EMPTY;
}

const EMPTY: ReadonlyMap<string, Rating | null> = new Map();
