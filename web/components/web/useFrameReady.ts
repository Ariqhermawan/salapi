"use client";

import { useEffect, useState, type RefObject } from "react";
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
