"use client";

/**
 * Shared pieces of the v4.2 cause page and donate flow, ported from the prototype (`BottomSheet`, `Gallery`,
 * `LastDayClock`, the toast) with thin adapters for the Next shell: sheets and the gallery portal into
 * `#phone-layer`, so they lie over the pinned bar inside the handset frame.
 */

import { RiArrowLeftSLine, RiArrowRightSLine, RiCloseLine } from "@remixicon/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "@/lib/i18n/config";
import { formatCauseDate } from "@/lib/cause-date";
import { useExitDelay } from "@/lib/ui/useExitDelay";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import MediaImg from "@/components/ui/MediaImg";
import { useViewerTimeZone } from "@/components/ViewerTimeZone";
import styles from "./CauseSource.module.css";

const subscribeNothing = () => () => {};
/** False while the server markup hydrates, true after: a date or a clock that depends on the viewer is written then. */
export function useClientReady() {
  return useSyncExternalStore(subscribeNothing, () => true, () => false);
}

/** The portal host for overlays: the handset's own layer, or the page when there is none. */
export function usePhoneLayer() {
  const ready = useClientReady();
  return ready ? document.getElementById("phone-layer") ?? document.body : null;
}

/** The pinned bar's host: the app frame, so it sits where the tab bar sits. */
export function useAppFrame() {
  const ready = useClientReady();
  return ready ? document.querySelector<HTMLElement>(".sl-app-frame") ?? document.body : null;
}

/**
 * A ledger time in the viewer's own time zone and language ("1 Dec 2026"), there from the server's HTML on: it stood empty in
 * its sentence until the app woke (30 Dec 2026, the Proof tab). Where the request names no zone its place is kept and the day
 * is not shown: a cause created early in the morning in Manila or Jakarta would read a day early. That hidden day is UTC's on
 * both sides: written in the browser's zone while hydrating, React would keep the server's text and then show it.
 */
export function LocalDate({ seconds, locale, withYear = true, withTime = false }: { seconds: string | number; locale: Locale; withYear?: boolean; withTime?: boolean }) {
  const timeZone = useViewerTimeZone();
  const date = formatCauseDate(seconds, locale, { withYear, withTime, timeZone: timeZone ?? "UTC" });
  // The server's and the browser's spellings of one day may differ ("Sep", "Sept"): the page is not drawn again for that.
  return date && <time suppressHydrationWarning dateTime={new Date(Number(seconds) * 1000).toISOString()} style={timeZone ? undefined : { visibility: "hidden" }}>{date}</time>;
}

/** Where a sentence's date goes, for `DatedText`. */
export const DATE_HERE = "\u0000";

/** A sentence with a ledger date in it (`DATE_HERE` marks where), written in the viewer's zone. */
export function DatedText({ text, ...date }: { text: string } & Parameters<typeof LocalDate>[0]) {
  const [before, after] = text.split(DATE_HERE);
  return after === undefined ? text : <>{before}<LocalDate {...date} />{after}</>;
}

/** Under a day left, the time left ticks like a clock (prototype `LastDayClock`). The first frame uses the server's
 *  seconds so the markup matches; the clock runs from the browser's own time after that. */
export function LastDayClock({ seconds, label }: { seconds: number; label: (hours: number, minutes: number, clock: string) => { text: string; aria: string } }) {
  const [end] = useState(() => Date.now() + seconds * 1000);
  const ready = useClientReady();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = ready ? Math.max(0, Math.round((end - now) / 1000)) : Math.max(0, seconds);
  const two = (value: number) => String(value).padStart(2, "0");
  const words = label(Math.floor(left / 3600), Math.floor(left / 60) % 60,
    `${two(Math.floor(left / 3600))}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`);
  return <span className={styles.lastDay} role="timer" aria-label={words.aria}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="8" cy="8" r="6.5" /><path d="M8 8h2.6" /><path className={styles.lastDayHand} d="M8 8V4.2" />
    </svg>
    {words.text}
  </span>;
}

/** Slides up inside the phone frame (prototype `BottomSheet`). Closes on the overlay, on Escape and on the phone's Back. It stays mounted
 *  while it slides out, showing what it last held, as the prototype's sheet does. */
export function CauseSheet({ open, onClose, title, bare = false, children, closeLabel = "Close" }: {
  open: boolean; onClose: () => void; title: string; bare?: boolean; children: ReactNode; closeLabel?: string;
}) {
  const layer = usePhoneLayer();
  const mounted = useExitDelay(open);
  const [shown, setShown] = useState({ title, children });
  if (open && (shown.title !== title || shown.children !== children)) setShown({ title, children });
  const content = open ? { title, children } : shown;
  const sheet = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  // The latest onClose, read when Escape is pressed. The open effect depends on `open` only: a caller's inline
  // onClose is a new function on every render, and re-running the effect moved focus to the sheet on each one
  // (a username being typed lost its field and the phone keyboard).
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useBackCloses(open, onClose);
  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Focus goes to the field the sheet names with data-autofocus (the comment sheet's text), or else the sheet itself.
    const frame = window.requestAnimationFrame(() => (sheet.current?.querySelector<HTMLElement>("[data-autofocus]") ?? sheet.current)?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.key !== "Escape" && event.key !== "Tab")) return;
      const sheets = document.querySelectorAll("[data-cause-sheet]");
      const box = sheet.current;
      if (!box || !sheets[sheets.length - 1]?.contains(box)) return;
      if (event.key === "Escape") { event.preventDefault(); close.current(); return; }
      // Tab stays inside the top sheet, so nothing behind it (such as Confirm donation) can be reached.
      const items = [...box.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")]
        .filter(item => item.getClientRects().length > 0);
      const active = document.activeElement;
      if (!items.length) { event.preventDefault(); box.focus({ preventScroll: true }); return; }
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey ? active === first || !items.some(item => item === active) : active === last || !box.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      // Back to the control that opened the sheet while it is still on the page (a Claim link is gone after a claim).
      if (returnTo.current?.isConnected) returnTo.current.focus({ preventScroll: true });
    };
  }, [open]);
  if (!mounted || !layer) return null;
  return createPortal(<div className={styles.sheetLayer} data-cause-sheet={open ? "" : undefined} data-open={open}>
    <button type="button" className={styles.sheetOverlay} aria-label={closeLabel} tabIndex={open ? 0 : -1} onClick={onClose} />
    <div ref={sheet} className={styles.sheet} role="dialog" aria-modal="true" aria-label={content.title} aria-hidden={!open} tabIndex={-1}>
      <div className={styles.sheetHandle} aria-hidden="true" />
      {/* The web popup's close button (shown only on the web version, as the web Donate popup has). */}
      <button type="button" className={styles.sheetClose} aria-label={closeLabel} tabIndex={open ? 0 : -1} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
      <h2 className={bare ? styles.srOnly : styles.sheetTitle}>{content.title}</h2>
      {content.children}
    </div>
  </div>, layer);
}

/** The cause's photos, one per swipe, over the whole phone (prototype `Gallery`), and the cause's one video from Create
 * step 3 as the last slide (owner decision 9 Dec 2026: the source drops that video, the app shows it). */
export function CauseGallery({ photos, video, at, onClose, labels }: {
  photos: string[]; video?: string; at: number | null; onClose: () => void;
  labels: { dialog: string; close: string; previous: string; next: string; count: (current: number, total: number) => string; photo: (current: number, total: number) => string; video?: string };
}) {
  const layer = usePhoneLayer();
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [current, setCurrent] = useState(at ?? 0);
  const total = photos.length + (video ? 1 : 0);
  const open = at !== null && total > 0;
  useBackCloses(open, onClose);
  const go = useCallback((index: number, smooth = true) => {
    const element = strip.current;
    if (!element) return;
    const next = Math.max(0, Math.min(total - 1, index));
    element.scrollTo({ left: next * element.clientWidth, behavior: smooth ? "smooth" : "instant" });
  }, [total]);
  // A video swiped past would keep playing, sound and all, behind the photo now on screen.
  useEffect(() => { if (current !== photos.length) player.current?.pause(); }, [current, photos.length]);
  useEffect(() => {
    if (at === null) return;
    const frame = window.requestAnimationFrame(() => {
      setCurrent(at);
      go(at, false);
      // Focus leaves the button now hidden behind the gallery: for the player on the video, which has to be operated, and
      // for the close button on a photo.
      (at === photos.length ? player.current : box.current?.querySelector("button"))?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [at, go, photos.length]);
  // Closing hands focus back to whatever opened the gallery.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => opener?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (!navigator.onLine) return; // under the offline screen, whose own key this is
      // The gallery is the top layer: a sheet under it stays open.
      if (event.key === "Escape") { event.preventDefault(); onClose(); }
      if (event.key === "Tab" && box.current) {
        // Tab stays in here, and the sheet below does not hear of it: it would take the focus back.
        event.stopImmediatePropagation();
        const items = [...box.current.querySelectorAll<HTMLElement>("button, video")], first = items[0], last = items[items.length - 1];
        const active = document.activeElement, out = !box.current.contains(active);
        if (out || active === (event.shiftKey ? first : last)) { event.preventDefault(); (event.shiftKey ? last : first).focus({ preventScroll: true }); }
      }
      // With the video focused, its own controls take the arrows (seek), so they do not also change the slide.
      if ((event.target as Element | null)?.tagName === "VIDEO") return;
      if (event.key === "ArrowRight") go(current + 1);
      if (event.key === "ArrowLeft") go(current - 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, current, onClose, go]);
  if (!open || !layer) return null;
  return createPortal(<div ref={box} className={styles.gallery} role="dialog" aria-modal="true" aria-label={labels.dialog}>
    <div className={styles.galleryBar}>
      <button type="button" className={styles.iconBtn} aria-label={labels.close} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
      <p aria-live="polite">{labels.count(current + 1, total)}</p>
      <span style={{ width: 40, height: 40 }} aria-hidden="true" />
    </div>
    <div ref={strip} className={styles.galleryStrip} tabIndex={-1}
      onScroll={event => { const width = event.currentTarget.clientWidth; if (width) setCurrent(Math.round(event.currentTarget.scrollLeft / width)); }}>
      {photos.map((src, index) => <div key={`${src}-${index}`}>
        <MediaImg src={src} alt={labels.photo(index + 1, photos.length)} sizes="100vw" minWidth={640} />
      </div>)}
      {video && <div><video ref={player} src={video} controls playsInline preload="metadata" aria-label={labels.video} /></div>}
    </div>
    {current > 0 && <button type="button" className={`${styles.iconBtn} ${styles.galleryNav}`} data-side="prev" aria-label={labels.previous}
      onClick={() => go(current - 1)}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>}
    {current < total - 1 && <button type="button" className={`${styles.iconBtn} ${styles.galleryNav}`} data-side="next" aria-label={labels.next}
      onClick={() => go(current + 1)}><RiArrowRightSLine size={20} aria-hidden="true" /></button>}
    {total > 1 && <div className={styles.galleryDots} aria-hidden="true">
      {Array.from({ length: total }, (_, index) => <span key={index} data-on={index === current} />)}
    </div>}
  </div>, layer);
}

/** A short line at the bottom of the phone that leaves by itself (prototype `useToast`). */
export function useCauseToast() {
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setMessage(text);
    setOpen(true);
    timer.current = window.setTimeout(() => setOpen(false), 2400);
  }, []);
  return { message, open, show };
}

/** The toast leaves by fading down (source `.toast[data-open='false']`, 150 ms): closed, it keeps its last line. */
export function CauseToast({ message, open = true }: { message: string | null; open?: boolean }) {
  const layer = usePhoneLayer();
  if (!message || !layer) return null;
  return createPortal(<p className={styles.toast} role="status" aria-live="polite" data-open={open}>{message}</p>, layer);
}
