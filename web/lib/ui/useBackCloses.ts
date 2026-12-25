"use client";

import { useEffect, useRef } from "react";
import { openBackLayer } from "./app-navigation";

type Watcher = { onclose: (() => void) | null; destroy(): void };

/**
 * On a phone or tablet, Back closes the open sheet, photo or menu first and leaves what was typed under it, instead of
 * leaving the screen. Chrome on Android says so itself (CloseWatcher); elsewhere (iPhone) the sheet stands on a history
 * entry of its own (`openLayer` in app-navigation.ts). A sheet that does not close when asked (its transaction is being
 * sent) keeps Back until it does, and so does every sheet while the offline screen lies over it (AppShell.tsx): it is there
 * unchanged once the connection is back. A computer, and the web version's popups (documents in a frame), are left as they are.
 * @param dialog the sheet is a `<dialog>` opened with showModal, which Chrome's Back already closes through `cancel`.
 */
export function useBackCloses(open: boolean, onClose: () => void, dialog = false) {
  const close = useRef(onClose);
  useEffect(() => { close.current = () => { if (navigator.onLine !== false) onClose(); }; });
  useEffect(() => {
    if (!open || window.parent !== window || !window.matchMedia?.("(pointer: coarse)").matches) return;
    const CloseWatcher = (window as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!CloseWatcher) return openBackLayer(() => close.current());
    if (dialog) return;
    let watcher: Watcher, again = 0;
    const watch = () => { watcher = new CloseWatcher(); watcher.onclose = () => { close.current(); again = window.setTimeout(watch, 0); }; };
    watch();
    return () => { window.clearTimeout(again); watcher.destroy(); };
  }, [open, dialog]);
}
