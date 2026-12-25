"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { FRAME_READY_LIMIT_MS, frameShowsForm } from "@/lib/web-view";

/** How often a popup looks for its frame's form while it loads. */
const LOOK_MS = 50;

/** Whether a popup's frame shows its form yet (lib/web-view.ts frameShowsForm), for WebFrameSkeleton. Past
 *  FRAME_READY_LIMIT_MS from the open the frame shows whatever it has. */
export function useFrameReady(frame: RefObject<HTMLIFrameElement | null>): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const opened = Date.now();
    const look = window.setInterval(() => {
      if (frameShowsForm(frame.current) || Date.now() - opened >= FRAME_READY_LIMIT_MS) setReady(true);
    }, LOOK_MS);
    return () => window.clearInterval(look);
  }, [frame, ready]);
  return ready;
}

/** For a web popup's dialog: the rest of the double click that opened it lands on whatever the popup drew under the pointer
 *  (its backdrop, Close, a link to a page), and presses none of it (25 Dec 2026). From the person's own first click on the
 *  popup every click counts, a double click too. `callOff` ends a press that was taken on pointer down already. */
export function useOwnClicks(callOff?: () => void) {
  const own = useRef(false);
  const opening = (event: MouseEvent) => event.detail > 1 && !own.current;
  return {
    onMouseDownCapture: (event: MouseEvent) => { if (opening(event)) callOff?.(); },
    onClickCapture: (event: MouseEvent) => {
      if (opening(event)) { event.preventDefault(); event.stopPropagation(); } else own.current = true;
    },
  };
}

/** A web popup (Quick donate, Contribute) closes once the page behind it changes, whatever changed it: a link in the
 *  popup, the browser's Back, the flow in its frame (owner's QA, 17 Dec 2026: View profile opened the organizer's
 *  profile under a Quick donate that stayed open). Their hosts stay mounted across pages (components/WebView.tsx), so
 *  nothing else closes them. Not while a gift is on its way (`busy`): closing then would drop the frame mid-send.
 *  ponytail: a page change during a send leaves the popup up until its own Close; queue the close if that shows up. */
export function useClosesOnPageChange(close: () => void, busy: () => boolean): void {
  const pathname = usePathname();
  const opened = useRef(pathname);
  const latest = useRef({ close, busy });
  useEffect(() => { latest.current = { close, busy }; });
  useEffect(() => {
    if (pathname !== opened.current && !latest.current.busy()) latest.current.close();
  }, [pathname]);
}
