"use client";
import { useEffect, useState } from "react";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";
import { publicAccountPhotoUrl } from "@/lib/public-account-photo";

/** The last answer per wallet and scope in this tab (a public read). The read below still runs and replaces it. */
const known = new Map<string, PublicCauseOrganizer>();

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
        // Only the exact public photo URL for this organizer's wallet is ever shown.
        const answer = { ...organizer, photoUrl: publicAccountPhotoUrl(organizer.photoUrl, wallet) };
        known.set(`${wallet}:${scope}`, answer);
        if (!controller.signal.aborted) setResult({ key, organizer: answer });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ key, organizer: { handle: null, rating: null, profile: null } });
      });
    return () => controller.abort();
  }, [wallet, scope, key]);
  return result?.key === key ? result.organizer : known.get(`${wallet}:${scope}`) ?? null;
}
