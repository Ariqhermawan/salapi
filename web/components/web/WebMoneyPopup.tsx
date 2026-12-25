"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RiCloseLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { walletCopy } from "@/lib/i18n/wallet-parity";
import { webCopy } from "@/lib/i18n/web-version";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { refreshMoneyReads } from "@/lib/ui/private-cache";
import { forwardFrameEscape, frameMoneyMoved, frameSending, moneyPopupPath, moneyPopupStep } from "@/lib/web-view";
import WebFrameSkeleton from "./WebFrameSkeleton";
import { useClosesOnPageChange, useFrameReady } from "./useFrameReady";
import popup from "./WebContribute.module.css";
import styles from "./WebMoneyPopup.module.css";

/** A computer, as the web version's CSS asks (app/globals.css). */
const COMPUTER = "(min-width:1024px) and (pointer:fine)";
/** How often the popup reads where its frame is (same origin): short, so Home never shows in it after Back or Done. */
const FOLLOW_MS = 100;

/**
 * Send, Add money, Withdraw and Receive in the web version (owner, 25 Dec 2026: "the system should just be a popup, don't
 * move to a page"). On a computer, a plain click on a link to one of them opens it over the screen. A click with a modifier
 * key, a typed address, a guest and a link another flow comes back from (`next`) open the page, as before. Mounted once
 * (components/WebView.tsx), never inside a popup's own frame.
 */
export default function WebMoneyPopupHost() {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    if (window.parent !== window) return;
    const computer = window.matchMedia(COMPUTER);
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !computer.matches) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const to = moneyPopupPath(link.href, window.location.href);
      if (!to || supabaseConfigured() && !hasAuthCookie()) return;
      // Before Next's Link (a capture listener on the document runs first): the page does not open.
      event.preventDefault();
      event.stopPropagation();
      setPath(to);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return path ? <WebMoneyPopup path={path} onClose={() => setPath(null)} /> : null;
}

/**
 * The app's own flow, from the form to its receipt, in a frame of the same origin, as the Vault's Contribute runs
 * (WebContribute): every payment goes through exactly the Prepare, Confirm, Reconcile path the page uses. The popup only
 * follows it: Close, Esc or a click outside close it except while money is on its way, Back or Done close it, and any
 * other page the flow opens (sign in, Activity) opens in the window. A partner order that runs goes on when it closes: Add
 * money, Withdraw and Activity lead back to it.
 */
function WebMoneyPopup({ path, onClose }: { path: string; onClose: () => void }) {
  const { locale } = useT(), w = walletCopy(locale);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useFrameReady(frame);
  const [sending, setSending] = useState(false);
  const locked = () => frameSending(frame.current);
  // Set when the flow itself left the popup: then the close always goes through.
  const leaving = useRef(false);
  /** Closed for good: the dialog's own `close` event comes after shut(). */
  const gone = useRef(false);
  /** What moved last (lib/web-view.ts frameMoneyMoved). */
  const moved = useRef<string | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const title = path.startsWith("/topup") ? w("Add money") : homeCopy(locale, path.startsWith("/withdraw") ? "Withdraw" : path.startsWith("/receive") ? "Receive" : "Send");

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  /** The page behind reads its balance and movements again. */
  const readAgain = () => { refreshMoneyReads(); router.refresh(); };
  /** The steps a flow took in its frame are the window's too, and each would stay as a Back that does nothing. They are
   *  walked back while the frame is still there. A browser without the Navigation API keeps them. */
  const unwind = (then: () => void) => {
    const inside = frame.current?.contentWindow as (Window & { navigation?: { currentEntry?: { index: number } | null } }) | null | undefined;
    let steps = 0;
    try { steps = inside?.navigation?.currentEntry?.index ?? 0; } catch { /* Not this site's page any more. */ }
    if (!inside || steps < 1) { then(); return; }
    let done = false;
    const once = () => { if (!done) { done = true; then(); } };
    inside.addEventListener("popstate", once);
    window.setTimeout(once, 500);
    window.history.go(-steps);
  };
  const onClosed = (then?: () => void, elsewhere = false) => {
    if (gone.current) return;
    // Chrome may close a modal on a second Esc without a cancel event: while money is on its way it opens again at once.
    if (locked() && !leaving.current) { dialog.current?.showModal(); return; }
    gone.current = true;
    // Whatever was done in there (USDC turned on, an order started) may show on the page behind.
    readAgain();
    const close = () => { closeRef.current(); then?.(); };
    // The window went to another page: its own step is the last one now.
    if (elsewhere) close(); else unwind(close);
  };
  // Gone at once, not on the dialog's `close` event, which a page transition can swallow (WebQuickDonate's shut).
  const shut = (then?: () => void, elsewhere?: boolean) => { dialog.current?.close(); onClosed(then, elsewhere); };
  const shutIfIdle = () => { if (!locked()) shut(); };
  useClosesOnPageChange(() => { leaving.current = true; shut(undefined, true); }, locked);

  useEffect(() => {
    const timer = window.setInterval(() => {
      let at: Location | undefined;
      try { at = frame.current?.contentWindow?.location; } catch { return; }
      const now = at?.pathname ?? "";
      if (!now || now === "blank") return;
      const step = moneyPopupStep(now);
      if (step === "stay") {
        setSending(frameSending(frame.current));
        const what = frameMoneyMoved(frame.current);
        if (what && what !== moved.current) { moved.current = what; readAgain(); }
        return;
      }
      window.clearInterval(timer);
      leaving.current = true;
      const to = `${now}${at?.search ?? ""}`;
      shut(step === "leave" ? () => router.push(to) : undefined);
    }, FOLLOW_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows one frame from open to close; what it calls reads refs
  }, [router]);

  return <dialog ref={dialog} className={`${popup.sheet} ${styles.sheet}`} aria-label={title} data-testid="web-money"
    onCancel={event => { if (locked()) event.preventDefault(); }} onClose={() => onClosed()}
    // The second click of a double click on the link lands here or on Close: it opened the popup, so it does not close it.
    onClick={event => { if (event.target === dialog.current && event.detail < 2 && !locked()) shut(); }}>
    <button type="button" className={`${popup.close} ${styles.close}`} aria-label={homeCopy(locale, "Close")} onClick={event => { if (event.detail < 2) shutIfIdle(); }} disabled={sending}>
      <RiCloseLine size={20} aria-hidden="true" />
    </button>
    <div className={popup.frameBox} data-ready={ready || undefined}>
      {/* The two sides, until the frame draws them itself. */}
      <div className={styles.side} aria-hidden="true" />
      <div className={styles.form}><WebFrameSkeleton kind="contribute" label={webCopy(locale, "Loading…")} ready={ready} /></div>
      <iframe ref={frame} src={path} className={`${popup.frame} ${styles.frame}`} title={title} data-web-popup="money" onLoad={() => forwardFrameEscape(frame.current, shutIfIdle)} />
    </div>
  </dialog>;
}
