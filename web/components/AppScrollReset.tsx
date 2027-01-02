"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { commitAppNavigation, getNavigationEntrySnapshot, installAppNavigation, subscribeNavigationViewState } from "@/lib/ui/app-navigation";
import { isLocalPreview } from "@/lib/local-preview";

// The app scrolls inside its phone frame, not the document. Next's document
// scroll reset alone can leave a new screen halfway down the previous screen.
export default function AppScrollReset() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  // Plain state, not useSyncExternalStore: that one is drawn at once, and React first finishes all that the new screen starts after
  // its first picture (its reads, its measurements). Every screen waited for that (2 Jan 2027).
  const [entry, setEntry] = useState("");
  useEffect(() => subscribeNavigationViewState(() => setEntry(getNavigationEntrySnapshot())), []);
  const cancelRestore = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const stop = installAppNavigation();
    return () => { cancelRestore.current?.(); stop(); };
  }, []);
  // Before the first picture, so a new screen is never seen halfway down.
  useLayoutEffect(() => {
    const plan = commitAppNavigation(pathname, query);
    const main = document.getElementById("app-content");
    if (!plan || !main) return;
    cancelRestore.current?.();
    // A POP can render a loading state before the longer saved screen. Retry
    // only until its height permits restoration, and stop on user interaction.
    let frame = 0;
    let timeout = 0;
    let stopped = false;
    const input = new AbortController();
    let observer: ResizeObserver | undefined;
    let mutations: MutationObserver | undefined;
    const needsCampaignList = plan.restore && plan.top > 0 && !isLocalPreview && pathname === "/campaigns"
      && new URLSearchParams(query).get("mode") === "testnet";
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame); clearTimeout(timeout); observer?.disconnect(); mutations?.disconnect();
      input.abort();
    };
    const restore = () => {
      if (stopped) return;
      // The prior detail screen can be taller than the saved list position.
      // Wait for the Testnet list to finish restoring its saved pages first.
      if (needsCampaignList && !main.querySelector('[data-testnet-campaign-list-ready="true"]')) return;
      if (plan.restore && main.scrollHeight - main.clientHeight < plan.top) return;
      main.scrollTo({ top: plan.top, behavior: "instant" });
      stop();
    };
    cancelRestore.current = stop;
    if (plan.restore && plan.top > 0) {
      // Anywhere in the window: the menu stands outside the page, and a tap on it is the reader's own scroll.
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) window.addEventListener(type, stop, { capture: true, passive: true, signal: input.signal });
      if (typeof ResizeObserver !== "undefined" && main.firstElementChild) {
        observer = new ResizeObserver(restore); observer.observe(main.firstElementChild);
      }
      timeout = window.setTimeout(stop, 10000);
    }
    frame = requestAnimationFrame(restore);
    restore();
    if (plan.restore && !stopped) {
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(restore);
        observer.observe(main);
        if (main.firstElementChild) observer.observe(main.firstElementChild);
      }
      if (typeof MutationObserver !== "undefined") {
        mutations = new MutationObserver(restore);
        mutations.observe(main, { attributes: true, attributeFilter: ["data-testnet-campaign-list-ready"], childList: true, subtree: true });
      }
    }
    // The next screen's plan ends the wait, or the app closing (both above). This effect running again does not: on a load it
    // does so at once, as the tracker starts, and a reload's place further down was never reached.
  }, [pathname, query, entry]);
  return null;
}
