"use client";

import { useEffect, useState } from "react";

export type LandingFigures = { donors: number | null; organizers: number | null };

const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/**
 * The landing's Donors and Registered organizers figures (/api/public/landing-stats), for web Causes' numbers panel
 * (Galeri v2.6): read once, and again when a gift lands (`giftAt` from useLiveGiftAt, sent as `at=` so it misses the
 * edge copy). No polling. Null until the first read answers; a failed read keeps what is shown (ponytail: display only,
 * the panel leaves out a figure it never got).
 */
export function useLandingFigures(giftAt: string): LandingFigures | null {
  const [figures, setFigures] = useState<LandingFigures | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/public/landing-stats${giftAt ? `?at=${encodeURIComponent(giftAt)}` : ""}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then((body: { stats?: { donors?: unknown; organizers?: unknown } } | null) => {
        if (body?.stats) setFigures({ donors: count(body.stats.donors), organizers: count(body.stats.organizers) });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [giftAt]);
  return figures;
}
