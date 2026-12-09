"use client";

// The prototype's account primitives (ScreenHeader, NavRow, ListRow/Rows, BottomSheet, toast,
// EmptyState, Chip; salapi-prototype src/components), ported for the Activity, You, Learn and
// legal screens. Router, store and portal host are the only adaptations: overlays render into
// the app frame's #phone-layer, as the prototype renders them into its phone.

import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./AccountKit.module.css";

export { styles as accountKitStyles };

/** True once the app's scroller has moved, so the floating bar gets its backdrop. */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const scroller = document.getElementById("app-content");
    if (!scroller) return;
    const track = () => setScrolled(scroller.scrollTop > 2);
    track();
    scroller.addEventListener("scroll", track, { passive: true });
    return () => scroller.removeEventListener("scroll", track);
  }, []);
  return scrolled;
}

/** The top bar of a pushed screen: round glass back button, then a one-line 24/32 title. */
export function ScreenHeader({ title, onBack, backLabel, sub, right }: {
  title: string; onBack: () => void; backLabel: string; sub?: string; right?: ReactNode;
}) {
  const scrolled = useScrolled();
  return <header className={styles.header} data-top-bar="" data-scrolled={scrolled}>
    <button type="button" className={styles.back} aria-label={backLabel} onClick={onBack}>
      <RiArrowLeftSLine size={20} aria-hidden="true" />
    </button>
    <div className={styles.headerCopy}>
      <h1 title={title}>{title}</h1>
      {sub ? <p>{sub}</p> : null}
    </div>
    {right}
  </header>;
}

type NavRowProps = {
  icon: ReactNode; title: ReactNode; sub?: ReactNode; value?: ReactNode;
  onClick?: () => void; href?: string; disabled?: boolean; ariaLabel?: string; className?: string;
};

/** A settings row: icon, title, one line under it, a value; a button or link ends in a chevron. */
export function NavRow({ icon, title, sub, value, onClick, href, disabled, ariaLabel, className }: NavRowProps) {
  const body = <>
    <span className={styles.badge} aria-hidden="true">{icon}</span>
    <span className={styles.navCopy}>
      <span className={styles.navTitle}>{title}</span>
      {sub ? <span className={styles.navSub}>{sub}</span> : null}
    </span>
    {value}
    {onClick || href ? <RiArrowRightSLine size={20} className={styles.navChev} aria-hidden="true" /> : null}
  </>;
  const classes = [styles.navRow, className].filter(Boolean).join(" ");
  if (href) return <Link href={href} className={classes} aria-label={ariaLabel}>{body}</Link>;
  if (onClick) return <button type="button" className={classes} onClick={onClick} disabled={disabled} aria-label={ariaLabel}>{body}</button>;
  return <div className={classes}>{body}</div>;
}

export const RowAction = ({ children }: { children: ReactNode }) => <span className={styles.action}>{children}</span>;
export const RowQuiet = ({ children }: { children: ReactNode }) => <span className={styles.quiet}>{children}</span>;

/** A bordered group of label / value rows. */
export function Rows({ title, children, label }: { title?: string; children: ReactNode; label?: string }) {
  return <section className={styles.rows} aria-label={label}>
    {title ? <h2 className={styles.rowsTitle}>{title}</h2> : null}
    {children}
  </section>;
}

export function ListRow({ label, value, total = false }: { label: ReactNode; value: ReactNode; total?: boolean }) {
  return <div className={styles.row}>
    <span className={total ? styles.rowValue : styles.rowLabel} style={total ? { fontSize: 16, lineHeight: "24px" } : undefined}>{label}</span>
    <span className={styles.rowValue} style={total ? { fontSize: 16, lineHeight: "24px" } : undefined}>{value}</span>
  </div>;
}

export type ChipTone = "info" | "success" | "warning" | "faded";
export function Chip({ tone = "info", children }: { tone?: ChipTone; children: ReactNode }) {
  return <span className={styles.chip} data-tone={tone}>{children}</span>;
}

type EmptyArt = "activity" | "bell" | "missing" | "search" | "wallet";
const EMPTY_ART: Record<EmptyArt, string> = {
  activity: "/illustrations/empty-activity.png",
  bell: "/illustrations/empty-bell.png",
  missing: "/illustrations/empty-missing.png",
  search: "/illustrations/empty-search.png",
  wallet: "/illustrations/empty-wallet.png",
};

/** A page-level empty state: the gray drawing, one title, one line and at most one way out. */
export function EmptyState({ art, title, line, children, headingLevel = 2, page = true }: {
  art?: EmptyArt; title: string; line?: string; children?: ReactNode; headingLevel?: 1 | 2;
  /** A page-level state sits in the middle of the room the page has left; one under a list does not. */
  page?: boolean;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return <section className={page ? `${styles.empty} ${styles.emptyPage}` : styles.empty}>
    {/* A static, already-sized line drawing; next/image adds nothing for a 96 px PNG here. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {art ? <img className={styles.emptyArt} src={EMPTY_ART[art]} alt="" width={96} height={96} /> : null}
    <Heading>{title}</Heading>
    {line ? <p>{line}</p> : null}
    {children ? <div className={styles.emptyActions}>{children}</div> : null}
  </section>;
}

function usePhoneLayer() {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setLayer(document.getElementById("phone-layer")));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return layer;
}

const EXIT_MS = 200;
const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])";

/** Slides up inside the phone frame. It stays mounted while it slides out, closes on the overlay
 *  and on Escape, keeps Tab inside, and hands focus back to the control that opened it. */
export function BottomSheet({ open, onClose, title, closeLabel, children }: {
  open: boolean; onClose: () => void; title: string; closeLabel: string; children: ReactNode;
}) {
  const layer = usePhoneLayer();
  const [mounted, setMounted] = useState(open);
  // While it slides out it keeps showing what it last held, as the prototype's sheet does.
  const [shown, setShown] = useState({ title, children });
  const sheet = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  if (open && !mounted) setMounted(true);
  if (open && (shown.title !== title || shown.children !== children)) setShown({ title, children });
  const content = open ? { title, children } : shown;

  // The latest onClose, so a parent re-render never re-runs the open/close focus handling below.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) {
      const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
      return () => window.clearTimeout(timer);
    }
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) close.current(); };
    window.addEventListener("keydown", onKey);
    const frame = window.requestAnimationFrame(() => sheet.current?.focus({ preventScroll: true }));
    return () => {
      window.removeEventListener("keydown", onKey);
      window.cancelAnimationFrame(frame);
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, [open]);

  const trap = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const box = sheet.current;
    if (event.key !== "Tab" || !box) return;
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(element => element.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === box)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }, []);

  if (!mounted || !layer) return null;
  return createPortal(<div className={styles.sheetLayer} data-open={open}>
    <button type="button" className={styles.sheetOverlay} aria-label={closeLabel} tabIndex={open ? 0 : -1} onClick={() => close.current()} />
    <div ref={sheet} className={styles.sheet} role="dialog" aria-modal="true" aria-label={content.title} aria-hidden={!open} tabIndex={-1} onKeyDown={trap}>
      <div className={styles.sheetHandle} aria-hidden="true" />
      <h2 className={styles.sheetTitle}>{content.title}</h2>
      {content.children}
    </div>
  </div>, layer);
}

/** One short message over the phone that leaves by itself. */
export function useToast(duration = 2400) {
  const layer = usePhoneLayer();
  const [message, setMessage] = useState<{ text: string; key: number; open: boolean } | null>(null);
  // It leaves by fading down (source `.toast[data-open='false']`, 150 ms): closed, not removed.
  useEffect(() => {
    if (!message?.open) return;
    const timer = window.setTimeout(() => setMessage(current => current && { ...current, open: false }), duration);
    return () => window.clearTimeout(timer);
  }, [message, duration]);
  const show = useCallback((text: string) => setMessage({ text, key: Date.now(), open: true }), []);
  const node = layer && message ? createPortal(<p key={message.key} className={styles.toast} role="status" data-open={message.open}>{message.text}</p>, layer) : null;
  return [node, show] as const;
}
