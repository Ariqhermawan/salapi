"use client";

import dynamic from "next/dynamic";
import { startTransition, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWebLayoutShown } from "@/components/WebView";
import { getNavigationEntrySnapshot, returnPlace, subscribeNavigationViewState } from "@/lib/ui/app-navigation";
import { orReload } from "@/lib/ui/or-reload";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";

const Donate = dynamic(() => orReload(import("@/components/screens/CauseV1CausesScreen")));
/** Its code, before it is drawn: when that cannot be fetched Home ends as it always did, and is not loaded again for it. */
const load = () => Promise.all([import("@/components/screens/CauseV1CausesScreen"), import("@/components/web/WebCauses")]);

/** Donate under Home's last part, in the same scroll (owner, 30 Dec 2026: "seolah-olah seperti nyambung"). A computer only:
 *  the phone's Home is one screen. Nothing of it is drawn or read while Home still loads: it comes once Home has settled, or
 *  as the reader scrolls within a window of Home's end. It comes whole, as the last thing on the page (WebCauses `under`),
 *  so nothing on screen moves, and until then Home ends as it always did. The address stays /app. */
export default function WebHomeDonate({ ready }: {
  /** Home's own causes are in. When they could not be read Home says so, with the one Retry. */
  ready: boolean }) {
  const shown = useWebLayoutShown();
  const [drawn, setDrawn] = useState(false);
  // Back, or a reload, to a place past Home's own end: drawn at once, as AppScrollReset waits for that height to scroll there.
  const entry = useSyncExternalStore(subscribeNavigationViewState, getNavigationEntrySnapshot, () => "");
  useLayoutEffect(() => {
    // The page is measured on a return only: on a first open that costs Home a layout of its own.
    const main = document.getElementById("app-content"), place = returnPlace("/app");
    if (shown && main && place && place > main.scrollHeight - main.clientHeight) setDrawn(true);
  }, [shown, entry]);
  const scrolled = useRef(false);
  useEffect(() => {
    const main = document.getElementById("app-content");
    if (!shown || drawn || !main) return;
    let live = true, asked = false;
    const draw = () => {
      if (asked) return;
      asked = true;
      load().then(() => { if (live) startTransition(() => setDrawn(true)); }, () => { asked = false; });
    };
    const near = () => { scrolled.current = true; if (ready && main.scrollHeight - main.scrollTop < 2 * main.clientHeight) draw(); };
    if (scrolled.current) near(); // while Home still loaded
    main.addEventListener("scroll", near, { passive: true });
    const cancel = ready && connectionAllowsExtras() ? whenScreenSettled(draw) : undefined;
    return () => { live = false; main.removeEventListener("scroll", near); cancel?.(); };
  }, [shown, ready, drawn]);
  // Once drawn it stays in a window made narrow (hidden there, app/globals.css), so its search and category do.
  return drawn ? <Donate under /> : null;
}
