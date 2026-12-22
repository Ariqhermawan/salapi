"use client";

import { useEffect, useState, type ComponentType } from "react";
import { usePathname } from "next/navigation";
import { appUpdate } from "@/lib/app-update";
import { isLocalPreview } from "@/lib/local-preview";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { readGuards } from "@/lib/ui/auto-update";
import { homeIsQuiet } from "@/lib/ui/home-quiet";
import { HOME_TOUR_KEY } from "@/lib/ui/home-tour";
import { knownOwner, PRIVATE_KEYS, readCached } from "@/lib/ui/private-cache";
import { noteUsernameAsked, usernameAskedToday } from "@/lib/ui/username-ask";
import { usernameOnboardingReader } from "@/lib/username-onboarding-client";

/** Longer than the MenuTip's and the tour's own checks (1.5 s): two quiet looks in a row mean neither is about to show. */
const CHECK_MS = 2000;
export type UsernameHomeSheetProps = { open: boolean; owner: string; onClose: () => void };
type Popup = { owner: string; Sheet: ComponentType<UsernameHomeSheetProps> };

/** Everything else Home shows by itself is over: the tour, the update card, What's new and any sheet; no money action is
 *  waiting for its answer and nobody is typing. */
function myTurn(): boolean {
  return (isLocalPreview || window.localStorage.getItem(HOME_TOUR_KEY) === "1") && appUpdate.state() !== "ready" && homeIsQuiet()
    && !readGuards(document, window.sessionStorage, false).pendingAction
    && !document.activeElement?.matches("input, textarea, select, iframe");
}

/** The popup for `owner`, only when the username registry itself says this account has no name; any other answer, or
 *  none, is null. The sheet's code loads here, for the few accounts that see it. */
async function popupFor(owner: string): Promise<Popup | null> {
  if (!isLocalPreview) {
    usernameOnboardingReader.setOwner(owner);
    if ((await usernameOnboardingReader.read(owner)).status !== "required") return null;
  }
  return { owner, Sheet: (await import("@/components/UsernameHomeSheet")).default };
}

/** "Choose a username" over Home (Ariq, 23 Dec 2026; not in source v4.2), for a signed-in account that still has none:
 *  the step at the end of a sign-in is missed by a sign-in that was going to a page with a query, and by anyone who
 *  skipped it. Home's own read of the name decides first, so an account with one costs no request. It can be closed, and
 *  asks at most once in 24 hours on a device (lib/ui/username-ask.ts). */
export default function UsernameOnHome() {
  const pathname = usePathname();
  const home = pathname === "/app" || pathname === "/";
  const [popup, setPopup] = useState<Popup | null>(null);
  const [open, setOpen] = useState(false);
  if (open && !home) setOpen(false);

  useEffect(() => {
    if (!home) return;
    // The design preview shows it only when asked (`/app?username-popup`), so screenshots stay the source's.
    if (isLocalPreview ? !new URLSearchParams(window.location.search).has("username-popup") : !supabaseConfigured() || !hasAuthCookie()) return;
    let alive = true;
    let asking = false;
    let quiet = 0;
    let found: Popup | null = null;
    const look = () => {
      if (usernameAskedToday()) return stop();
      const owner = isLocalPreview ? "preview" : knownOwner();
      // Home's last answer for this account (app/page.tsx): a name, null for none, undefined while it has not read it.
      const name = isLocalPreview ? null : readCached<{ handle: string | null }>(owner, PRIVATE_KEYS.homeHandle)?.value.handle;
      if (name) return stop();
      quiet = owner && name === null && myTurn() ? quiet + 1 : 0;
      if (!owner || !quiet || asking) return;
      if (found?.owner !== owner) {
        asking = true;
        void popupFor(owner).catch(() => null).then(answer => { asking = false; found = answer; if (!answer) stop(); });
      } else if (quiet > 1 && alive) {
        stop();
        noteUsernameAsked();
        setPopup(found);
        setOpen(true);
      }
    };
    const timer = window.setInterval(() => { try { look(); } catch { stop(); /* No storage: nothing says whose turn it is. */ } }, CHECK_MS);
    const stop = () => window.clearInterval(timer);
    return () => { alive = false; stop(); };
  }, [home]);

  return popup && <popup.Sheet open={open} owner={popup.owner} onClose={() => setOpen(false)} />;
}
