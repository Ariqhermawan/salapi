"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * Owner (13 Dec 2026): Vault, Disasters and Progress are one screen each, on every phone and in both computer handsets.
 * The stylesheet tightens them on shorter screens; on a screen shorter still the panel is drawn a little smaller (never
 * under 80%) until nothing scrolls, as a receipt is (TransferActivityDetail). What 80% cannot fit keeps its full size and
 * scrolls rather than shrink for nothing. The page and its loading frame (VaultLoading) fit the same way, so the
 * frame's size is the page's from the first paint.
 */
export function useOnePageFit(ref: RefObject<HTMLElement | null>, on: boolean, key?: string) {
  useLayoutEffect(() => {
    const scroller = document.getElementById("app-content");
    const panel = ref.current;
    if (!on || !scroller || !panel) return;
    const fit = () => {
      panel.style.removeProperty("zoom");
      const over = scroller.scrollHeight - scroller.clientHeight;
      const height = panel.offsetHeight;
      const zoom = height > 0 ? Math.floor((height - over - 1) / height * 1000) / 1000 : 1;
      if (over <= 0) return;
      const top = scroller.scrollTop;
      panel.style.zoom = String(Math.max(zoom, 0.8));
      // Drawn smaller, its lines are longer and fewer of them wrap: at 80% the page itself says whether it fits, not the sum.
      if (zoom >= 0.8 || scroller.scrollHeight <= scroller.clientHeight) return;
      panel.style.removeProperty("zoom");
      scroller.scrollTop = top; // the shorter page moved it up
    };
    fit();
    // The scroller for a new window size, the panel for a section that fills in after its read.
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    observer.observe(panel);
    void document.fonts?.ready.then(fit);
    return () => { observer.disconnect(); panel.style.removeProperty("zoom"); };
  }, [ref, on, key]);
}
