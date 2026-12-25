"use client";

// Small v4.2 source parts shared by Create cause and the organizer's Manage screens: the toast
// (state/toast.tsx), the bottom sheet, the badge chip (Chip.tsx), a payout stage row (StageRow.tsx),
// the success mark (Bits.tsx) and the poster share sheet (PosterSheet.tsx). Ported markup with
// CSS-module classes; each stays inside the phone frame's layer like the source's portals.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine, RiDownloadLine, RiFileCopyLine, RiShareLine } from "@remixicon/react";
import { Ico, IconButton } from "@/components/ui/kit";
import { copyCauseText, downloadCausePoster, drawCausePoster, shareCausePoster, type CausePoster } from "@/lib/cause-poster";
import { useExitDelay } from "@/lib/ui/useExitDelay";
import { useScrolled } from "./AccountKit";
import styles from "./CauseOrganizerParts.module.css";
import { longTitle } from "@/lib/ui/web-title";
import { useBackCloses } from "@/lib/ui/useBackCloses";

export type ChipTone = "info" | "success" | "warning" | "faded" | "solid-info";

export function CauseChip({ tone = "info", children }: { tone?: ChipTone; children: ReactNode }) {
  return <span className={styles.badge} data-tone={tone}>{children}</span>;
}

function useLayer() {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  useEffect(() => setLayer(document.getElementById("phone-layer") ?? document.body), []);
  return layer;
}

/** One short confirmation at a time, inside the phone frame; a second call restarts its 2.2 s. */
export function useCauseToast() {
  const layer = useLayer();
  const [toast, setToast] = useState<{ text: string; open: boolean; count: number } | null>(null);
  const show = useCallback((text: string) => setToast(current => ({ text, open: true, count: (current?.count ?? 0) + 1 })), []);
  useEffect(() => {
    if (!toast?.open) return;
    const timer = window.setTimeout(() => setToast(current => current && { ...current, open: false }), 2200);
    return () => window.clearTimeout(timer);
  }, [toast?.open, toast?.count]);
  const node = toast && layer ? createPortal(<div className={styles.toast} role="status" data-open={toast.open}>{toast.text}</div>, layer) : null;
  return [node, show] as const;
}

/** The source BottomSheet: a handle, a title, the content; the backdrop, Escape and the phone's Back close it. It stays mounted while it
 *  slides out, showing what it last held. */
export function CauseSheet({ open, onClose, title, children, closeLabel }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; closeLabel: string;
}) {
  const layer = useLayer();
  const mounted = useExitDelay(open);
  const [shown, setShown] = useState({ title, children });
  if (open && (shown.title !== title || shown.children !== children)) setShown({ title, children });
  const content = open ? { title, children } : shown;
  const titleId = useId();
  const sheet = useRef<HTMLElement>(null);
  useBackCloses(open, onClose);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", escape);
    sheet.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("keydown", escape);
  }, [open, onClose]);
  if (!mounted || !layer) return null;
  return createPortal(<div className={styles.backdrop} role="presentation" data-open={open} onClick={event => { if (open && event.target === event.currentTarget) onClose(); }}>
    <section ref={sheet} tabIndex={-1} className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-hidden={!open}>
      <span className={styles.handle} aria-hidden="true" />
      <header className={styles.sheetHead}>
        <h2 id={titleId}>{content.title}</h2>
        <button type="button" className={styles.sheetClose} aria-label={closeLabel} tabIndex={open ? undefined : -1} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
      </header>
      {content.children}
    </section>
  </div>, layer);
}

/** Source StageRow: a numbered payout stage, its chip or amount at the right, its lines under the title. */
export function CauseStageRow({ title, sub, note, right, current }: { title: string; sub: string; note?: string; right: ReactNode; current?: boolean }) {
  return <li className={styles.stageRow} data-current={current || undefined}>
    <span>
      <span className={styles.stageRowCopy}>
        <span className={styles.stageRowTop}><span className={styles.stageRowTitle}>{title}</span>{right}</span>
        <span className={styles.stageRowSub}>{sub}</span>
        {note && <span className={styles.stageRowSub}>{note}</span>}
      </span>
    </span>
  </li>;
}

export function CauseStageList({ children, label }: { children: ReactNode; label?: string }) {
  return <ol className={styles.steps} aria-label={label}>{children}</ol>;
}

/** Source SuccessMark: a check that draws itself. */
export function CauseSuccessMark() {
  return <div className={styles.checkCircle} aria-hidden="true">
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path className={styles.checkDraw} pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  </div>;
}

export type PosterSheetCopy = {
  title: string; close: string; making: string; alt: string; download: string; share: string; copyLink: string;
  saved: string; savedShare: string; copied: string; copyFailed: string;
};

/** Source PosterSheet: the picture first, then Download and Share, and the link to copy under them. */
export function CausePosterSheet({ open, onClose, poster, fileName, text, copy, toast }: {
  open: boolean; onClose: () => void; poster: CausePoster; fileName: string; text: string;
  copy: PosterSheetCopy; toast: (text: string) => void;
}) {
  const blob = useRef<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    let made: string | null = null;
    void drawCausePoster(poster).then(result => {
      if (!live || !result) return;
      blob.current = result;
      made = URL.createObjectURL(result);
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
    // The poster is drawn once per opening; its words do not change while the sheet is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const download = () => {
    if (!blob.current) return;
    downloadCausePoster(blob.current, fileName);
    toast(copy.saved);
  };
  const share = async () => {
    if (!blob.current) return;
    if (await shareCausePoster(blob.current, fileName, text)) return;
    downloadCausePoster(blob.current, fileName);
    toast(copy.savedShare);
  };
  const copyLink = async () => toast((await copyCauseText(text)) === "copied" ? copy.copied : copy.copyFailed);

  return <CauseSheet open={open} onClose={onClose} title={copy.title} closeLabel={copy.close}>
    <div className={styles.posterFrame}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={copy.alt} /> : <span>{copy.making}</span>}
    </div>
    <div className={styles.posterActions}>
      <button type="button" className={styles.secondaryButton} disabled={!url} onClick={download}><RiDownloadLine size={18} aria-hidden="true" />{copy.download}</button>
      <button type="button" className={styles.primaryButton} disabled={!url} onClick={() => void share()}><RiShareLine size={18} aria-hidden="true" />{copy.share}</button>
    </div>
    <button type="button" className={`${styles.secondaryButton} ${styles.copyLink}`} onClick={() => void copyLink()}><RiFileCopyLine size={18} aria-hidden="true" />{copy.copyLink}</button>
  </CauseSheet>;
}

/** A date a person reads: "14 Nov", with the year when it is not this one (source `stageDay`). */
export function causeDay(date: Date, tag: string) {
  return date.toLocaleDateString(tag, { day: "numeric", month: "short", ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

export function causeDateTag(locale: string) {
  return locale === "tl" ? "fil-PH" : locale === "id" ? "id-ID" : locale === "vi" ? "vi-VN" : "en-GB";
}

/** Source ScreenHeader: the glass back button and the screen's title (t-h5), sticky under the status bar. No fill of its own
 *  (owner, 22 Dec 2026): once scrolled, the shell's TopFade blurs the page behind it, as on AccountKit's ScreenHeader. */
export function CauseScreenHeader({ title, onBack, backLabel }: { title: string; onBack: () => void; backLabel: string }) {
  const scrolled = useScrolled();
  return <header className={styles.screenHeader} data-top-bar="veil" data-scrolled={scrolled}>
    <IconButton ariaLabel={backLabel} onClick={onBack}>{Ico.back({})}</IconButton>
    <h1 data-long={longTitle(title)}>{title}</h1>
  </header>;
}
