"use client";
import { useEffect, useState } from "react";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";

export function usePublicCauseOrganizer(wallet: string | null, scope: "summary" | "profile" = "summary", attempt = 0) {
  const [result, setResult] = useState<{ key: string; organizer: PublicCauseOrganizer } | null>(null);
  const key = `${wallet}:${scope}:${attempt}`;
  useEffect(() => {
    if (!wallet || !/^G[A-Z2-7]{55}$/.test(wallet)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    void fetch(`/api/public/cause-organizers/${wallet}${scope === "profile" ? "?scope=profile" : ""}`, { signal })
      .then(async response => {
        if (!response.ok) throw new Error("Organizer could not be loaded.");
        const organizer = await response.json() as PublicCauseOrganizer;
        if (!controller.signal.aborted) setResult({ key, organizer });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ key, organizer: { handle: null, rating: null, profile: null } });
      });
    return () => controller.abort();
  }, [wallet, scope, key]);
  return result?.key === key ? result.organizer : null;
}
