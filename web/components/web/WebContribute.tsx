"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RiCloseLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown } from "@/components/WebView";
import { refreshMoneyReads } from "@/lib/ui/private-cache";
import { VAULT_GIFT_EVENT } from "@/lib/vault-confirmed-contributions";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { webCopy } from "@/lib/i18n/web-version";
import { forwardFrameEscape, frameSending } from "@/lib/web-view";
import WebFrameSkeleton from "./WebFrameSkeleton";
import { useClosesOnPageChange, useFrameReady, useOwnClicks } from "./useFrameReady";
import styles from "./WebContribute.module.css";

const CONTRIBUTE_PATH = "/vault/contribute";
/** How often the popup reads where its Contribute frame is (same origin), as Quick donate does. */
const FOLLOW_MS = 250;
/** The Vault card asks the host (WebContributeHost) to open Contribute, with the popup's title as the detail. */
const OPEN_EVENT = "salapi:web-contribute";

/** The Vault card's Contribute: on a computer in the web version it opens Contribute over the Vault (owner, 16 Dec 2026);
 *  elsewhere it runs `onContribute`, which opens the route. Without `onContribute` (no contribution offered) it is disabled. */
export function ContributeButton({ className, label, onContribute }: { className: string; label: string; onContribute?: () => void }) {
  const web = useWebLayoutShown();
  const openOver = () => window.dispatchEvent(new CustomEvent<string>(OPEN_EVENT, { detail: label }));
  return <button type="button" className={className} disabled={!onContribute} onClick={web ? openOver : onContribute}>{label}</button>;
}

/** Mounted once by the web version (components/WebView.tsx), above every screen, so a Vault card that redraws while
 *  Contribute is on Review (a refresh, a live read) never drops the frame in the middle of a contribution. */
export function WebContributeHost() {
  const [title, setTitle] = useState<string | null>(null);
  useEffect(() => {
    const open = (event: Event) => setTitle((event as CustomEvent<string>).detail);
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);
  return title ? <WebContribute title={title} onClose={() => setTitle(null)} /> : null;
}

/**
 * Contribute on the web version's Vault (owner, 16 Dec 2026: the Vault's Contribute opened a phone column in an empty
 * window). The app's own Contribute flow, Amount → Review → Thank you, runs in a frame of the same origin over the Vault,
 * so every contribution goes through exactly the Prepare → Confirm → Reconcile path the phone uses. The popup only follows
 * it: X, Esc or a click outside close it except while a contribution is on its way, Back or Done close it, and any other page the flow opens (Sign in, Add money, Enable
 * USDC) opens in the window itself.
 */
export default function WebContribute({ title, onClose }: { title: string; onClose: () => void }) {
  const { locale } = useT();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // Contribute's shape until the frame shows the form itself, then a crossfade (owner, 17 Dec 2026).
  const ready = useFrameReady(frame);
  const ownClicks = useOwnClicks();
  // Locked only while a contribution is on its way (lib/web-view.ts frameSending); Review itself closes.
  const [sending, setSending] = useState(false);
  const locked = () => frameSending(frame.current);
  // Set when the flow itself left the popup: then the close always goes through.
  const leaving = useRef(false);
  const gave = useRef(false);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  const onClosed = () => {
    // Chrome may close a modal on a second Esc without a cancel event: while a gift is on its way it opens again at once.
    if (locked() && !leaving.current) { dialog.current?.showModal(); return; }
    closeRef.current();
  };
  // Gone at once, not on the dialog's `close` event, which a page transition can swallow (WebQuickDonate's shut).
  const shut = () => { dialog.current?.close(); onClosed(); };
  // X, Esc and a click outside: closed unless a contribution is on its way.
  const shutIfIdle = () => { if (!locked()) shut(); };
  // The page behind changed (Back, a link): the popup goes with it, as Quick donate's does.
  useClosesOnPageChange(() => { leaving.current = true; shut(); }, locked);

  useEffect(() => {
    const timer = window.setInterval(() => {
      let at: Location | undefined;
      let doc: Document | null | undefined;
      try { at = frame.current?.contentWindow?.location; doc = frame.current?.contentDocument; } catch { return; }
      const path = at?.pathname ?? "";
      if (!path || path === "blank") return;
      if (path === CONTRIBUTE_PATH) {
        // Amount, Review and Thank you share the URL; Review's Confirm is busy while the contribution is sent.
        setSending(frameSending(frame.current));
        // Thank you: the page behind reads its balance, pool, gifts and month total again (owner's QA, 16 Dec 2026: the
        // pool moved but Latest gifts and "collected in December" waited for a reload).
        if (!gave.current && doc?.querySelector('[data-testid="vault-contribute-done"]')) {
          gave.current = true;
          refreshMoneyReads();
          window.dispatchEvent(new Event(VAULT_GIFT_EVENT));
        }
        return;
      }
      window.clearInterval(timer);
      leaving.current = true;
      shut();
      if (path !== "/vault") router.push(`${path}${at?.search ?? ""}`);
    }, FOLLOW_MS);
    return () => window.clearInterval(timer);
  }, [router]);

  return <dialog ref={dialog} className={styles.sheet} aria-label={title} data-testid="web-contribute"
    onCancel={event => { if (locked()) event.preventDefault(); }} onClose={onClosed}
    {...ownClicks} onClick={event => { if (event.target === dialog.current && !locked()) shut(); }}>
    {/* The frame draws Contribute's own header (Back and the title); Close sits on its empty right end. */}
    <button type="button" className={styles.close} aria-label={homeCopy(locale, "Close")} onClick={shutIfIdle} disabled={sending}>
      <RiCloseLine size={20} aria-hidden="true" />
    </button>
    <div className={styles.frameBox} data-ready={ready || undefined}>
      <WebFrameSkeleton kind="contribute" label={webCopy(locale, "Loading contribution…")} ready={ready} />
      {/* data-web-popup: the flow inside keeps Close's corner clear on Thank you (ResponsiveFrameTheme, VaultParts.module.css). */}
      <iframe ref={frame} src={CONTRIBUTE_PATH} className={styles.frame} title={title} data-web-popup="contribute" onLoad={() => forwardFrameEscape(frame.current, shutIfIdle)} />
    </div>
  </dialog>;
}
