"use client";
import { useEffect, useState } from "react";
import { causeRaisedUnits } from "@/lib/cause-deployment";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";
import { publicAccountPhotoUrl } from "@/lib/public-account-photo";
import { parseOrganizerSocials } from "@/lib/organizer-socials";
import { isNew } from "@/lib/ui/useNewReads";

type Scope = "summary" | "profile";

/** The last answer per wallet and scope in this tab (a public read). The read below still runs and replaces it. */
const known = new Map<string, PublicCauseOrganizer>();
/** The last read of each. One on its way, or answered seconds ago, is shared: by the tap that began it, the page's loading
 *  frame and the page that takes the frame's place, each of which mounts on its own. */
const reads = new Map<string, { url: string; at: number; answer: Promise<PublicCauseOrganizer> }>();

function readOrganizer(wallet: string, scope: Scope, at = "", again = false): Promise<PublicCauseOrganizer> {
  const query = new URLSearchParams({ ...(scope === "profile" ? { scope } : {}), ...(/^\d{1,13}$/.test(at) ? { at } : {}) });
  const url = `/api/public/cause-organizers/${wallet}${query.size ? `?${query}` : ""}`;
  const key = `${wallet}:${scope}`, last = reads.get(key);
  if (!again && last?.url === url && isNew(last.at)) return last.answer;
  const answer = fetch(url, { signal: AbortSignal.timeout(20_000) }).then(async response => {
    if (!response.ok) throw new Error("Organizer could not be loaded.");
    const organizer = await response.json() as PublicCauseOrganizer;
    // An answer without what each cause raised is a failed read: no other figure stands in for it.
    organizer.profile?.causes.forEach(causeRaisedUnits);
    // Only the exact public photo URL for this organizer's wallet is ever shown, and only well-formed social usernames.
    const read = { ...organizer, photoUrl: publicAccountPhotoUrl(organizer.photoUrl, wallet),
      ...(organizer.socials === undefined ? {} : { socials: organizer.socials === null ? null : parseOrganizerSocials(organizer.socials) }) };
    known.set(key, read);
    return read;
  });
  reads.set(key, { url, at: Date.now(), answer });
  // A read that failed is not shared: the next screen asks again.
  answer.catch(() => { if (reads.get(key)?.answer === answer) reads.delete(key); });
  return answer;
}

/** What a row that opens an organizer's page shows of them. The page draws it in its first frame, before Stellar has named
 *  the wallet; only for the visit that follows the tap, then their own answer speaks. */
type OrganizerGlance = { wallet: string; photoUrl: string | null; place?: string; rating?: { figure: string | null; count: number } | null };
const glances = new Map<string, OrganizerGlance & { at: number }>();
export function keepOrganizer(handle: string, glance: OrganizerGlance) { glances.set(handle, { ...glance, at: Date.now() }); }
export function keptOrganizer(handle: string): OrganizerGlance | null {
  const glance = glances.get(handle);
  return glance && isNew(glance.at) ? glance : null;
}

/** Reads the page's own answer ahead of it: as a finger goes down on a row that opens it, or once its popup is stayed on. */
export function readOrganizerAhead(wallet: string) {
  if (!/^G[A-Z2-7]{55}$/.test(wallet)) return;
  readOrganizer(wallet, "profile").then(({ photoUrl }) => { if (photoUrl) new Image().src = photoUrl; }, () => {});
}

/** `at`: the latest confirmed gift (lib/ui/useLiveGiftAt.ts); a new one reads again past the edge copy, the figures shown
 *  meanwhile. A read that fails keeps the last answer this tab had, so a live refresh never drops a profile. */
export function usePublicCauseOrganizer(wallet: string | null, scope: Scope = "summary", attempt = 0, at = "") {
  const [result, setResult] = useState<{ key: string; organizer: PublicCauseOrganizer } | null>(null);
  const key = `${wallet}:${scope}:${attempt}:${at}`;
  useEffect(() => {
    if (!wallet || !/^G[A-Z2-7]{55}$/.test(wallet)) return;
    let left = false;
    readOrganizer(wallet, scope, at, attempt > 0).then(organizer => {
      if (!left) setResult({ key, organizer });
    }, () => {
      if (!left) setResult({ key, organizer: known.get(`${wallet}:${scope}`) ?? { handle: null, rating: null, profile: null } });
    });
    return () => { left = true; };
  }, [wallet, scope, at, attempt, key]);
  return result?.key === key ? result.organizer : known.get(`${wallet}:${scope}`) ?? null;
}
