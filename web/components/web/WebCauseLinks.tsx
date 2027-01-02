"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import WebQuickDonate from "@/components/web/WebQuickDonate";
import { catalogFreshQuery } from "@/lib/catalog-fresh";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { causeV2DonatePath } from "@/lib/cause-v2-route";
import { openHomeCauses, readPublicHomeCauses, type HomeCause } from "@/lib/home-campaigns";
import { READY_EVENT } from "@/lib/ready-path";
import { hasAuthCookie } from "@/lib/supabase/client";
import { aheadInFrame, startReadyFrame } from "@/lib/ui/ready-frame";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";
import { readWebCauseV5 } from "@/lib/web-cause-v5";
import { quickDonateCauseId } from "@/lib/web-view";

/** A computer, as the web version's CSS asks (app/globals.css). */
const COMPUTER = "(min-width:1024px) and (pointer:fine)";
/** How long the pointer stands still on a cause before its donation is fetched. A list that scrolls under it, or a pointer on its
 *  way over a card, asks for nothing: each fetch is a whole page the server reads. */
const REST_MS = 80;
/** Between two donations fetched for the causes on screen, so they are not all asked of the server at once. Longer where a scroll
 *  ends: someone on their way down the page then asks for no more than they did. */
const NEXT_MS = 300, NEXT_SCROLLED_MS = 700;

/** How long the open causes are kept: as long as a catalog's warm copies (lib/catalog-fresh.ts). */
const KEPT_MS = 120_000;
let kept: { fresh: string; at: number; causes: Promise<HomeCause[]> } | null = null;
/** The open causes, read again after a gift anywhere (the screens note it: `noteLiveGift`), after two minutes and after a
 *  failed or short read. A cause that closed since then still opens Quick donate, whose own flow then says it no longer
 *  takes gifts. */
function readOpenCauses(): Promise<HomeCause[]> {
  const fresh = catalogFreshQuery();
  if (kept && (!fresh || kept.fresh === fresh) && Date.now() - kept.at < KEPT_MS) return kept.causes;
  const before = kept?.causes;
  const read = { fresh, at: Date.now(), causes: readPublicHomeCauses(new AbortController().signal).then(catalog => {
    if (catalog.partial && kept === read) kept = null; // A short list is not kept.
    return openHomeCauses(catalog);
  }).catch(() => { if (kept === read) kept = null; return before ?? []; }) };
  kept = read;
  return read.causes;
}

const held = new Set<readonly HomeCause[]>();
/** One list on screen, until the returned call. Home and the Donate under it each hold theirs: Donate's, still empty while it
 *  loads, must not let go of Home's. */
export function holdCauses(causes: readonly HomeCause[]) { held.add(causes); return () => { held.delete(causes); }; }
/** The causes Home or Donate is showing: their cards and links open Quick donate at once, with the very figures on the card. */
export function useHeldCauses(causes: readonly HomeCause[]) { useEffect(() => holdCauses(causes), [causes]); }

/** The open cause behind a link, or null. A Cause v5 the list lacks (one hidden from the lists, or a list that could not be
 *  read) is asked for by its id. */
export async function readOpenCause(id: string): Promise<HomeCause | null> {
  const has = (cause: HomeCause) => cause.id === id;
  return [...held].flat().reverse().find(has) ?? (await readOpenCauses()).find(has) ?? (causeV5RouteId(id) ? readWebCauseV5(id) : null);
}

/** The one Quick donate over the page, whichever door it was opened by: a cause's link (below) or Home's own buttons. */
type Quick = { cause: HomeCause; /** On the full story. */ story?: boolean; /** The photo it opens on. */ photo?: number };
let quick: Quick | null = null;
/** Counts each open and close, and each click on a link: a read answered after a later one opens nothing. */
let turn = 0;
const quickListeners = new Set<() => void>();
const watchQuick = (listener: () => void) => { quickListeners.add(listener); return () => { quickListeners.delete(listener); }; };
function setQuick(next: Quick | null) {
  turn += 1;
  quick = next;
  quickListeners.forEach(listener => listener());
}
export const openQuickDonate = (cause: HomeCause) => setQuick({ cause });
/** Whether Quick donate is open over the page: the stories behind it hold still meanwhile (web Causes, Galeri v2.6). */
export function useQuickDonateOpen(): boolean {
  return useSyncExternalStore(watchQuick, () => quick !== null, () => false);
}

/**
 * Quick donate everywhere in the web version (owner, 16 Dec 2026: a cause opens in a popup, not on its page, for people
 * who just want to give). On a computer, a plain click on a link to a cause's page (Home's and Causes' cards, profiles,
 * Activity) opens Quick donate over the screen instead, and so does a cause page's own Donate (marked
 * `data-quick-donate`; owner, 16 Dec 2026: as from Causes and Home). Read story on a Causes card (marked `data-quick-story`)
 * opens it on the full story (Galeri v2.6), and a card's photo (`data-story-open`, WebCauseStory) on that photo. Links marked `data-full-story`, the popup's own links, a click with a
 * modifier key and a cause no longer open still go to the page.
 */
export default function WebCauseLinks() {
  const router = useRouter();
  const pathname = usePathname();
  const look = useRef(() => {});
  const open = useSyncExternalStore(watchQuick, () => quick, () => null);

  useEffect(() => {
    const computer = window.matchMedia(COMPUTER);
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !computer.matches) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.closest("[data-full-story], [data-testid=\"web-quick-donate\"]")) return;
      const id = quickDonateCauseId(link.href, window.location.href, link.hasAttribute("data-quick-donate"));
      if (!id) return;
      const story = link.hasAttribute("data-quick-story"), photo = Number(link.dataset.storyOpen) || 0;
      // Before Next's Link (a capture listener on the document runs first): the page does not open.
      event.preventDefault();
      event.stopPropagation();
      // A photo's link is hidden from a keyboard: closing the popup comes back to the card's title instead.
      if (link.dataset.storyOpen !== undefined) link.closest("article, [data-hero-slide]")?.querySelector<HTMLElement>(":is(h2, h3) a")?.focus({ preventScroll: true });
      const asked = turn += 1, from = window.location.pathname;
      void readOpenCause(id).then(cause => {
        if (turn !== asked || window.location.pathname !== from) return;
        if (cause) setQuick({ cause, story, photo });
        else router.push(new URL(link.href).pathname);
      });
    };
    // The causes are read ahead, so a click opens Quick donate at once (owner, 17 Dec 2026: the popup came about 1 s after
    // the click, the read only starting then): once the screen has settled, or as soon as the pointer rests on a cause.
    // A plain read of public JSON, never a prefetch of a page, so no tap ever waits on it (#385). One that rests there is about to
    // click: the waiting frame (lib/ui/ready-frame.ts, signed in only) fetches that cause's donation, in a router of its own.
    const idOf = (on: HTMLElement) => on.closest("[data-full-story]") ? null
      // Home's own Donate is a button that names its cause.
      : on instanceof HTMLAnchorElement ? quickDonateCauseId(on.href, window.location.href, on.hasAttribute("data-quick-donate")) : on.dataset.quickCause ?? null;
    const ahead = async (id: string) => await readOpenCause(id) !== null && aheadInFrame(causeV2DonatePath(id));
    let rest = 0, near: (() => void) | null = null;
    const onHover = (event: PointerEvent) => {
      window.clearTimeout(rest);
      near = null;
      const on = event.target instanceof Element ? event.target.closest<HTMLElement>("a[href], [data-quick-cause]") : null;
      const id = on && idOf(on);
      if (!id) return;
      void readOpenCause(id);
      near = () => { near = null; void ahead(id); };
    };
    const onMove = () => { if (near) { window.clearTimeout(rest); rest = window.setTimeout(near, REST_MS); } };
    // The causes on screen have theirs fetched before a pointer comes near: once the frame waits, on each new screen, wherever a
    // scroll ends, and when the tab is come back to. The click then finds the form there (Production, 30 Dec 2026: 0.1 s,
    // against 0.7 when the server is asked at the click). One the frame holds already takes no turn. The one nearest the middle
    // goes first: in the order of the page, the cause looked at waited for those above and beside it, and its first popup for 0.5 s.
    let step = 0, round = 0, waits = false;
    const onScreen = (event?: Event) => {
      waits ||= event?.type === READY_EVENT;
      window.clearTimeout(step);
      const mine = round += 1;
      if (!waits || document.hidden) return;
      const far = new Map<string, number>();
      for (const on of document.querySelectorAll<HTMLElement>('a[href*="/cause/"], [data-quick-cause]')) {
        const id = idOf(on), at = id ? on.getBoundingClientRect() : null;
        if (id && at?.height && at.bottom > 0 && at.right > 0 && at.top < window.innerHeight && at.left < window.innerWidth)
          far.set(id, Math.min(far.get(id) ?? Infinity, Math.hypot(at.left + at.right - window.innerWidth, at.top + at.bottom - window.innerHeight)));
      }
      const ids = [...far.keys()].sort((a, b) => far.get(a)! - far.get(b)!);
      const next = async () => {
        for (let id = ids.shift(); id; id = ids.shift()) {
          const asked = await ahead(id);
          if (mine !== round) return;
          if (asked) { step = window.setTimeout(next, event?.type === "scrollend" ? NEXT_SCROLLED_MS : NEXT_MS); return; }
        }
      };
      void next();
    };
    look.current = onScreen;
    const stopWarm = computer.matches ? whenScreenSettled(() => { void readOpenCauses(); }) : () => {};
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerover", onHover, { passive: true });
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("scrollend", onScreen, true);
    document.addEventListener("visibilitychange", onScreen);
    window.addEventListener(READY_EVENT, onScreen);
    return () => {
      stopWarm();
      window.clearTimeout(rest);
      window.clearTimeout(step);
      round += 1;
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerover", onHover);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("scrollend", onScreen, true);
      document.removeEventListener("visibilitychange", onScreen);
      window.removeEventListener(READY_EVENT, onScreen);
    };
  }, [router]);

  // A new screen shows other causes without a scroll.
  useEffect(() => window.matchMedia(COMPUTER).matches ? whenScreenSettled(() => look.current()) : undefined, [pathname]);

  // The popup's frame waits ready from here on (lib/ui/ready-frame.ts), also after a popup that took its own away.
  const closed = !open;
  useEffect(() => closed && hasAuthCookie() && window.matchMedia(COMPUTER).matches && connectionAllowsExtras() ? whenScreenSettled(startReadyFrame) : undefined, [closed]);

  return open ? <WebQuickDonate key={open.cause.id} {...open} onClose={() => setQuick(null)} /> : null;
}
