"use client";

import { usePathname } from "next/navigation";
import { startTransition, useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { useClientReady } from "./CauseParts";

/** A cause's page has slid in by then (globals.css .sl-route, 420 ms). */
const ENTERED_MS = 450;

/**
 * How much of the donor activity a cause's page draws. Its fifty rows were most of the page, and the tap waited for all of
 * them though they begin under the first window. A tap opens the page with "none" of them when `place` (the tabs over them) is
 * below the window, or with what a "window" can hold when it is in view (measured before the first paint, so nobody sees them
 * come); "all" are drawn once the page is in, before anyone can scroll to them. All at once on the server's own page, for a
 * link to a tab (`all`), and on Back, when the reader's place needs the height: the address is then the page's own before it
 * is drawn, and a tap's is not (isReturnNavigation learns of a Back only after that). `beside`: the web version, where the
 * activity stands in view beside the story.
 */
export function useLowOnPage(place: RefObject<HTMLElement | null>, { all = false, beside = false }: { all?: boolean; beside?: boolean } = {}) {
  const opened = useClientReady(), path = usePathname();
  const [drawn, setDrawn] = useState<"none" | "window" | "all">(() => !opened || all || window.location.pathname === path ? "all" : beside ? "window" : "none");
  useLayoutEffect(() => {
    const page = drawn === "none" && place.current?.closest("main");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- measured, then drawn before the first paint
    if (page && place.current!.getBoundingClientRect().top - page.getBoundingClientRect().top < window.innerHeight) setDrawn("window");
  }, [drawn, place]);
  useEffect(() => {
    if (drawn === "all") return;
    const timer = window.setTimeout(() => startTransition(() => setDrawn("all")), ENTERED_MS);
    return () => window.clearTimeout(timer);
  }, [drawn]);
  return drawn;
}
