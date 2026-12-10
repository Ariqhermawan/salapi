"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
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

/** Marks what a screen that is entering already shows: each `.sl-enter-rise` rises in, and the first six children of a
 *  `.sl-stagger` list follow one another (globals.css [data-rise]). Anything drawn later (data that arrives) stays still.
 *  A box not laid out, or one with its own animation (a shimmer), is left alone; the mark goes once the rise ends, so a
 *  box hidden and shown again later does not rise a second time. */
export function markEntering(root: HTMLElement) {
  const rise = (box: HTMLElement, place: number) => {
    if (!box.getClientRects().length || getComputedStyle(box).animationName !== "none") return;
    box.style.setProperty("--rise", String(place));
    box.setAttribute("data-rise", "");
    const done = (event: AnimationEvent) => {
      if (event.target !== box || event.animationName !== "sl-rise-in") return;
      box.removeAttribute("data-rise");
      box.removeEventListener("animationend", done);
    };
    box.addEventListener("animationend", done);
  };
  for (const box of root.querySelectorAll<HTMLElement>(".sl-enter-rise")) rise(box, 0);
  for (const list of root.querySelectorAll<HTMLElement>(".sl-stagger"))
    [...list.children].slice(0, 6).forEach((row, place) => rise(row as HTMLElement, place));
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
  const screen = useRef<HTMLDivElement>(null);
  // Read during render, like the source, so the new screen mounts with its direction already set.
  // eslint-disable-next-line react-hooks/refs
  follow(motion.current, pathname);
  // Once per entering screen, before its first paint, so its cards and rows start where they rise from (an in-place
  // address change keeps the screen, and what it shows stays still).
  const marked = useRef<string | null>(null);
  useLayoutEffect(() => {
    const { key, enter } = motion.current;
    if (!enter || marked.current === key || !screen.current) return;
    marked.current = key;
    markEntering(screen.current);
  });
  // eslint-disable-next-line react-hooks/refs
  return <div key={motion.current.key} ref={screen} className="sl-state-enter sl-route" data-enter={motion.current.enter}>{children}</div>;
}
