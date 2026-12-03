"use client";
import { useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { routeEnter } from "@/lib/ui/app-tabs";

/** The screen change (source `App.tsx`): a deeper screen slides in from the right, Back slides in from the left and
 *  a tab switch only fades. Empty on first load: a screen that is just there does not animate. */
export default function RouteMotion({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const last = useRef(pathname);
  const enter = useRef<"forward" | "back" | "fade" | undefined>(undefined);
  // Read during render, like the source, so the new screen mounts with its direction already set.
  // eslint-disable-next-line react-hooks/refs
  if (last.current !== pathname) { enter.current = routeEnter(last.current, pathname); last.current = pathname; }
  // eslint-disable-next-line react-hooks/refs
  return <div key={pathname} className="sl-state-enter sl-route" data-enter={enter.current}>{children}</div>;
}
