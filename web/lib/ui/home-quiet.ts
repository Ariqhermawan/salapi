import { hasAuthCookie } from "@/lib/supabase/client";
import { readGuards } from "@/lib/ui/auto-update";
import { localStore, startSeen, unreadNotes } from "@/lib/whats-new";

/** Nothing else on Home asks for attention: What's new is read, no sheet is open and the tab is in front. Whatever shows
 *  by itself (the MenuTip, components/HomeTour.tsx, components/UsernameOnHome.tsx) waits for this, so it is the only
 *  thing on screen. */
export function homeIsQuiet(): boolean {
  return !unreadNotes(startSeen(localStore(), hasAuthCookie())).length
    && !readGuards(document, window.sessionStorage, false).sheetOpen && document.visibilityState === "visible";
}
