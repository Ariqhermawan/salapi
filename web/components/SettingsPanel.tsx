"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine } from "@remixicon/react";
import { usePhoneLayer } from "@/components/cause/CauseParts";
import SettingsScreen from "@/components/screens/SettingsScreen";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import styles from "./SettingsPanel.module.css";

const EXIT_MS = 200;
const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])";

/** Settings in a panel from the right, over the screen that opened it (owner, 14 Dec 2026, after Catatu's drawer; not
 *  in source v4.2). It holds You's own settings list, mounted only while open, and closes on its overlay, its X and
 *  Escape. A row that opens another page takes the whole screen away, the panel with it. */
export default function SettingsPanel({ open, onClose, title, closeLabel }: {
  open: boolean; onClose: () => void; title: string; closeLabel: string;
}) {
  const layer = usePhoneLayer();
  const [mounted, setMounted] = useState(open);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  if (open && !mounted) setMounted(true);

  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useBackCloses(open, onClose);
  useEffect(() => {
    if (!open) {
      const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
      return () => window.clearTimeout(timer);
    }
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A sheet the settings opened (sign out, photo) holds the focus, so Escape closes that sheet first, not the panel too.
    const onKey = (event: globalThis.KeyboardEvent) => {
      const focus = document.activeElement;
      const here = !focus || focus === document.body || !!panel.current?.contains(focus);
      if (event.key === "Escape" && !event.defaultPrevented && here) close.current();
    };
    window.addEventListener("keydown", onKey);
    const frame = window.requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
    return () => {
      window.removeEventListener("keydown", onKey);
      window.cancelAnimationFrame(frame);
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, [open]);

  const trap = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const box = panel.current;
    if (event.key !== "Tab" || !box) return;
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(element => element.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === box)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }, []);

  if (!mounted || !layer) return null;
  return createPortal(<div className={styles.layer} data-open={open}>
    <button type="button" className={styles.overlay} aria-label={closeLabel} tabIndex={open ? 0 : -1} onClick={() => close.current()} />
    <div ref={panel} className={styles.panel} role="dialog" aria-modal="true" aria-label={title} aria-hidden={!open} tabIndex={-1}
      onKeyDown={trap} data-testid="settings-panel">
      <div className={styles.head}>
        <h2>{title}</h2>
        <button type="button" className={styles.close} aria-label={closeLabel} onClick={() => close.current()}><RiCloseLine size={22} aria-hidden="true" /></button>
      </div>
      <div className={styles.body}><SettingsScreen inPanel /></div>
    </div>
  </div>, layer);
}
