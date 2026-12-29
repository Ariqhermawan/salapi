/// <reference types="react/canary" />
"use client";
import { useLayoutEffect, useRef, ViewTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useWebView } from "@/components/WebView";
import { routeEnter } from "@/lib/ui/app-tabs";

/** `change` is how the page changes; `enter` also brings its cards in (globals.css [data-enter]). */
type Enter = "forward" | "back" | "fade";
type Motion = { last: string; key: string; enter?: Enter; change?: Enter };

/** The pages this tab has shown since the app opened. */
const shown = new Set<string>();

// The one path an in-place address change is about to show (see replaceInPlace).
let inPlacePath: string | null = null;

/** Moves the address to `url` without a new screen: the mounted screen stays and shows the next step itself (Donate's
 *  Thank you after Confirm). Next keeps usePathname in step with history.replaceState, and RouteMotion keeps its key. */
export function replaceInPlace(url: string) {
  inPlacePath = new URL(url, window.location.href).pathname;
  // null, as Next documents: its own state (__NA) would skip the sync. Next copies its internal state over.
  window.history.replaceState(null, "", url);
}

/** Marks what a screen that is entering already shows: each `.sl-enter-rise` rises in, and the rows of a `.sl-stagger`
 *  list that are on screen follow one another (globals.css [data-rise]); from the sixth on they rise with the sixth, so
 *  none of them is left to pop in and the last starts by 250 ms. A heading kept for screen readers only takes no place,
 *  a row below the fold is not marked, and a list inside a list is left to its own rows (they rise, not it as a block). Anything drawn later (data that arrives) stays still. A box not laid out, or
 *  one with its own animation (a shimmer), is left alone; the mark goes once the rise ends, so a box hidden and shown
 *  again later does not rise a second time. Which boxes can rise is read for all of them first (`canRise`) and only then
 *  written: a mark between two reads made the browser work the whole screen's styles out again for every card, which held
 *  Back to Home up by a quarter of a second on a phone (owner's recording, 28 Dec 2026). */
function rise(marks: Map<HTMLElement, number>) {
  marks.forEach((place, box) => {
    box.style.setProperty("--rise", String(place));
    box.setAttribute("data-rise", "");
    const done = (event: AnimationEvent) => {
      // The web version's rise is sl-reveal (globals.css).
      if (event.target !== box || (event.animationName !== "sl-rise-in" && event.animationName !== "sl-reveal")) return;
      box.removeAttribute("data-rise");
      box.removeEventListener("animationend", done);
    };
    box.addEventListener("animationend", done);
  });
}
const canRise = (box: HTMLElement) => box.getClientRects().length > 0 && getComputedStyle(box).animationName === "none";

/** How long a card's rise lasts and how far apart two rows start (globals.css sl-rise-in), in ms. */
const RISE_MS = 480;
const RISE_STEP_MS = 50;

/** A loading frame that gives way to its page while the screen still enters: the page's cards join the rise where the
 *  frame's had got to (a negative delay, `elapsed` ms in) instead of popping in at the end. Owner, 13 Dec 2026, on the
 *  Disaster Vault: "layarnya masi ada gerak dikit lalu sempurna". */
export function joinEntering(root: HTMLElement, elapsed: number) {
  if (elapsed >= RISE_MS) return;
  rise(new Map([...root.querySelectorAll<HTMLElement>(".sl-enter-rise:not([data-rise])")].filter(canRise).map(box => [box, -elapsed / RISE_STEP_MS])));
}

export function markEntering(root: HTMLElement) {
  const marks = new Map([...root.querySelectorAll<HTMLElement>(".sl-enter-rise")].filter(canRise).map(box => [box, 0]));
  for (const list of root.querySelectorAll<HTMLElement>(".sl-stagger")) {
    let place = 0;
    for (const row of [...list.children] as HTMLElement[]) {
      const { top, width, height } = row.getBoundingClientRect();
      if (width > 1 && height > 1 && top < window.innerHeight && !row.classList.contains("sl-stagger") && !marks.has(row) && canRise(row)) marks.set(row, Math.min(place++, 5));
    }
  }
  rise(marks);
}

/** The code read ahead is the next page's too. Its tags carry no `async` attribute (Turbopack leaves it out), and React looks a page's
 *  code up by that attribute as it puts the page in: finding none, it added each file a second time (6 to 9 for Donate, up to 16 for
 *  Activity), and the phone prepared them all again before the page could be seen (30 Dec 2026). With it, React keeps the ones there. */
function keepLoadedCode() {
  for (const script of document.querySelectorAll<HTMLScriptElement>("script[src]:not([async])")) script.async = true;
}

/** A new path gets a new screen and its direction, unless replaceInPlace announced it. On a computer the cards come in only
 *  the first time a page is opened: come back to, it stands there as the page before it fades (Ariq, 29 Dec 2026: that page
 *  was gone after 160 ms and the cards took up to 1.1 s to come in, so every return showed an empty window). Without view
 *  transitions (off a computer too, components/WebView.tsx) the screen keeps its entry. */
function follow(motion: Motion, pathname: string, web: boolean) {
  if (motion.last === pathname) return;
  keepLoadedCode();
  if (inPlacePath !== pathname) {
    motion.change = routeEnter(motion.last, pathname);
    motion.enter = web && shown.has(pathname) && typeof document.startViewTransition === "function" ? undefined : motion.change;
    motion.key = pathname;
  }
  inPlacePath = null;
  motion.last = pathname;
}

/** The screen change (source `App.tsx`): a deeper screen slides in from the right, Back slides in from the left and
 *  a tab switch only fades. Empty on first load: a screen that is just there does not animate. */
export default function RouteMotion({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const motion = useRef<Motion>({ last: pathname, key: pathname });
  const screen = useRef<HTMLDivElement>(null);
  // The cookie decides, as on the server, so the tree below has one shape from the first render.
  const web = useWebView();
  // Read during render, like the source, so the new screen mounts with its direction already set.
  // eslint-disable-next-line react-hooks/refs
  follow(motion.current, pathname, web);
  useLayoutEffect(() => { shown.add(pathname); }, [pathname]);
  // Once per entering screen, before its first paint, so its cards and rows start where they rise from (an in-place
  // address change keeps the screen, and what it shows stays still).
  const marked = useRef<string | null>(null);
  useLayoutEffect(() => {
    const { key, enter } = motion.current;
    if (!enter || marked.current === key || !screen.current) return;
    marked.current = key;
    const root = screen.current;
    markEntering(root);
    // Before the next paint (a mutation's callback runs ahead of it), for as long as the rise lasts.
    const start = performance.now();
    const join = new MutationObserver(() => joinEntering(root, performance.now() - start));
    join.observe(root, { childList: true, subtree: true });
    setTimeout(() => join.disconnect(), RISE_MS);
  });
  // The web version (owner, 17 Dec 2026: "jeda yg terlihat seperti website murahan"): the screen that leaves fades out
  // while the next one fades in over it, as one view transition of the browser (React's <ViewTransition>, which Next
  // starts for each navigation), instead of the old screen vanishing and the new one fading in from nothing. The phone app
  // never mounts it (React starts a view transition for every mounted boundary, even one set to "none"). Off a computer,
  // and with reduced motion, CSS turns it off (app/globals.css).
  // eslint-disable-next-line react-hooks/refs
  const route = <div key={motion.current.key} ref={screen} className="sl-state-enter sl-route" data-enter={motion.current.enter}>{children}</div>;
  if (!web) return route;
  // eslint-disable-next-line react-hooks/refs
  return <ViewTransition key={motion.current.key} enter={`sl-page-${motion.current.change ?? "fade"}`} exit="sl-page-out" default="none">{route}</ViewTransition>;
}
