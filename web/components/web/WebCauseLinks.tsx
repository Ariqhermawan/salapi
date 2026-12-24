"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import WebQuickDonate from "@/components/web/WebQuickDonate";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { openHomeCauses, readPublicHomeCauses, type HomeCause } from "@/lib/home-campaigns";
import { whenScreenSettled } from "@/lib/ui/screen-settled";
import { readWebCauseV5 } from "@/lib/web-cause-v5";
import { quickDonateCauseId } from "@/lib/web-view";

/** A computer, as the web version's CSS asks (app/globals.css). */
const COMPUTER = "(min-width:1024px) and (pointer:fine)";

let openCauses: Promise<HomeCause[]> | null = null;
/** The open causes, read once per page load and again after a failed read (ponytail: no refresh; a cause that closed
 *  since then still opens Quick donate, whose own flow then says it no longer takes gifts). */
function readOpenCauses(): Promise<HomeCause[]> {
  openCauses ??= readPublicHomeCauses(new AbortController().signal).then(catalog => {
    if (catalog.partial) openCauses = null; // A short list is not kept.
    return openHomeCauses(catalog);
  }).catch(() => { openCauses = null; return []; });
  return openCauses;
}

/** The open cause behind a link, or null. A Cause v5 is read by its id: no list has it while it is in preview. */
const readOpenCause = (id: string): Promise<HomeCause | null> => causeV5RouteId(id) ? readWebCauseV5(id)
  : readOpenCauses().then(causes => causes.find(item => item.id === id) ?? null);

let quickOpen = false;
const quickListeners = new Set<() => void>();
const watchQuick = (listener: () => void) => { quickListeners.add(listener); return () => { quickListeners.delete(listener); }; };
/** Whether Quick donate is open over the page: the stories behind it hold still meanwhile (web Causes, Galeri v2.6). */
export function useQuickDonateOpen(): boolean {
  return useSyncExternalStore(watchQuick, () => quickOpen, () => false);
}

/**
 * Quick donate everywhere in the web version (owner, 16 Dec 2026: a cause opens in a popup, not on its page, for people
 * who just want to give). On a computer, a plain click on a link to a cause's page (Causes cards, profiles,
 * Activity) opens Quick donate over the screen instead, and so does a cause page's own Donate (marked
 * `data-quick-donate`; owner, 16 Dec 2026: as from Causes and Home). Read story on a Causes card (marked `data-quick-story`)
 * opens it on the full story (Galeri v2.6). Links marked `data-full-story`, the popup's own links, a click with a
 * modifier key and a cause no longer open still go to the page.
 */
export default function WebCauseLinks() {
  const router = useRouter();
  const [open, setOpen] = useState<{ cause: HomeCause; story: boolean } | null>(null);

  useEffect(() => {
    const computer = window.matchMedia(COMPUTER);
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !computer.matches) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.closest("[data-full-story], [data-testid=\"web-quick-donate\"]")) return;
      const id = quickDonateCauseId(link.href, window.location.href, link.hasAttribute("data-quick-donate"));
      if (!id) return;
      const story = link.hasAttribute("data-quick-story");
      // Before Next's Link (a capture listener on the document runs first): the page does not open.
      event.preventDefault();
      event.stopPropagation();
      void readOpenCause(id).then(cause => {
        if (cause) setOpen({ cause, story });
        else router.push(new URL(link.href).pathname);
      });
    };
    // The causes are read ahead, so a click opens Quick donate at once (owner, 17 Dec 2026: the popup came about 1 s after
    // the click, the read only starting then): once the screen has settled, or as soon as the pointer rests on a cause.
    // A plain read of public JSON, never a prefetch of a page, so no tap ever waits on it (#385).
    const onHover = (event: PointerEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      const id = link && quickDonateCauseId(link.href, window.location.href, link.hasAttribute("data-quick-donate"));
      if (id) void readOpenCause(id);
    };
    const stopWarm = computer.matches ? whenScreenSettled(() => { void readOpenCauses(); }) : () => {};
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerover", onHover, { passive: true });
    return () => {
      stopWarm();
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerover", onHover);
    };
  }, [router]);

  useEffect(() => {
    quickOpen = open !== null;
    quickListeners.forEach(listener => listener());
  }, [open]);

  return open ? <WebQuickDonate key={open.cause.id} cause={open.cause} story={open.story} onClose={() => setOpen(null)} /> : null;
}
