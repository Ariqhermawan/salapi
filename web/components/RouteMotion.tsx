"use client";
import { useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { routeEnter } from "@/lib/ui/app-tabs";

type Motion = { last: string; key: string; enter?: "forward" | "back" | "fade" };

// The one path an in-place address change is about to show (see replaceInPlace).
let inPlacePath: string | null = null;

/** Moves the address to `url` without a new screen: the mounted screen stays and shows the next step itself (Donate's
 *  Thank you after Confirm). Next keeps usePathname in step with history.replaceState, and RouteMotion keeps its key. */
export function replaceInPlace(url: string) {
  inPlacePath = new URL(url, window.location.href).pathname;
  // null, as Next documents: its own state (__NA) would skip the sync. Next copies its internal state over.
  window.history.replaceState(null, "", url);
}

/** A new path gets a new screen and its direction, unless replaceInPlace announced it. */
function follow(motion: Motion, pathname: string) {
  if (motion.last === pathname) return;
  if (inPlacePath !== pathname) { motion.enter = routeEnter(motion.last, pathname); motion.key = pathname; }
  inPlacePath = null;
  motion.last = pathname;
}

/** The screen change (source `App.tsx`): a deeper screen slides in from the right, Back slides in from the left and
 *  a tab switch only fades. Empty on first load: a screen that is just there does not animate. */
export default function RouteMotion({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const motion = useRef<Motion>({ last: pathname, key: pathname });
  // Read during render, like the source, so the new screen mounts with its direction already set.
  // eslint-disable-next-line react-hooks/refs
  follow(motion.current, pathname);
  // eslint-disable-next-line react-hooks/refs
  return <div key={motion.current.key} className="sl-state-enter sl-route" data-enter={motion.current.enter}>{children}</div>;
}
