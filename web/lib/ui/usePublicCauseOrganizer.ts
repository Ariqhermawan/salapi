"use client";
import { useEffect, useState } from "react";
import { causeRaisedUnits } from "@/lib/cause-deployment";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";
import { publicAccountPhotoUrl } from "@/lib/public-account-photo";
import { parseOrganizerSocials } from "@/lib/organizer-socials";

/** The last answer per wallet and scope in this tab (a public read). The read below still runs and replaces it. */
const known = new Map<string, PublicCauseOrganizer>();

/** `at`: the latest confirmed gift (lib/ui/useLiveGiftAt.ts); a new one reads again past the edge copy, the figures shown
 *  meanwhile. A read that fails keeps the last answer this tab had, so a live refresh never drops a profile. */
export function usePublicCauseOrganizer(wallet: string | null, scope: "summary" | "profile" = "summary", attempt = 0, at = "") {
  const [result, setResult] = useState<{ key: string; organizer: PublicCauseOrganizer } | null>(null);
  const key = `${wallet}:${scope}:${attempt}:${at}`;
  useEffect(() => {
    if (!wallet || !/^G[A-Z2-7]{55}$/.test(wallet)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    const query = new URLSearchParams({ ...(scope === "profile" ? { scope } : {}), ...(/^\d{1,13}$/.test(at) ? { at } : {}) });
    void fetch(`/api/public/cause-organizers/${wallet}${query.size ? `?${query}` : ""}`, { signal })
      .then(async response => {
        if (!response.ok) throw new Error("Organizer could not be loaded.");
        const organizer = await response.json() as PublicCauseOrganizer;
        // An answer without what each cause raised is a failed read: no other figure stands in for it.
        organizer.profile?.causes.forEach(causeRaisedUnits);
        // Only the exact public photo URL for this organizer's wallet is ever shown, and only well-formed social usernames.
        const answer = { ...organizer, photoUrl: publicAccountPhotoUrl(organizer.photoUrl, wallet),
          ...(organizer.socials === undefined ? {} : { socials: organizer.socials === null ? null : parseOrganizerSocials(organizer.socials) }) };
        known.set(`${wallet}:${scope}`, answer);
        if (!controller.signal.aborted) setResult({ key, organizer: answer });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ key, organizer: known.get(`${wallet}:${scope}`) ?? { handle: null, rating: null, profile: null } });
      });
    return () => controller.abort();
  }, [wallet, scope, at, key]);
  return result?.key === key ? result.organizer : known.get(`${wallet}:${scope}`) ?? null;
}
