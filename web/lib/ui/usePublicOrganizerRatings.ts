"use client";
import { useEffect, useMemo, useState } from "react";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";

type Rating = NonNullable<PublicCauseOrganizer["rating"]>;
const WALLET = /^G[A-Z2-7]{55}$/;
/** Two organizers at a time: the server bounds concurrent organizer reads per instance (MAX_PENDING = 4) and answers
 *  "unavailable" past it, so a peek of many organizers must not use every slot at once. */
const PARALLEL = 2;

/** The rating an organizer summary carries, checked; anything else reads as no rating. */
export function organizerSummaryRating(value: unknown): Rating | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rating = (value as { rating?: unknown }).rating;
  if (!rating || typeof rating !== "object" || Array.isArray(rating)) return null;
  const { figure, count } = rating as { figure?: unknown; count?: unknown };
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
    && (figure === null || typeof figure === "string" && /^[1-5]\.\d$/.test(figure)) ? { figure, count } as Rating : null;
}

/**
 * Each organizer's rating as their profile computes it: the server's aggregate over every published cause, finished
 * ones included (`/api/public/cause-organizers/<wallet>`, summary scope, the read the cause page's organizer row
 * makes). Home's own catalog lists only open causes, which never carry ratings. Read once per distinct wallet, when
 * this mounts (the peek opening), never on Home's first load.
 */
export function usePublicOrganizerRatings(wallets: ReadonlyArray<string | null | undefined>): ReadonlyMap<string, Rating | null> {
  const key = useMemo(() => [...new Set(wallets.filter((wallet): wallet is string => typeof wallet === "string" && WALLET.test(wallet)))].sort().join(","), [wallets]);
  const [ratings, setRatings] = useState<{ key: string; values: Map<string, Rating | null> }>({ key: "", values: new Map() });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    const queue = key.split(",");
    const found = new Map<string, Rating | null>();
    const next = async (): Promise<void> => {
      const wallet = queue.shift();
      if (!wallet || signal.aborted) return;
      try {
        const response = await fetch(`/api/public/cause-organizers/${wallet}`, { signal, headers: { Accept: "application/json" } });
        found.set(wallet, response.ok ? organizerSummaryRating(await response.json()) : null);
      } catch { found.set(wallet, null); }
      if (!controller.signal.aborted) setRatings({ key, values: new Map(found) });
      return next();
    };
    void Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, next));
    return () => controller.abort();
  }, [key]);
  return ratings.key === key ? ratings.values : EMPTY;
}

const EMPTY: ReadonlyMap<string, Rating | null> = new Map();
