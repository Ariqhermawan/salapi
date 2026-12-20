"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RiMenuLine, RiUser3Line } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import SettingsPanel from "@/components/SettingsPanel";
import { usePhoneLayer } from "@/components/cause/CauseParts";
import { useT } from "@/components/I18nProvider";
import { useWelcome } from "@/components/welcome/WelcomeProvider";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { isLocalPreview } from "@/lib/local-preview";
import { hasAuthCookie } from "@/lib/supabase/client";
import { readGuards } from "@/lib/ui/auto-update";
import { localStore, startSeen, unreadNotes } from "@/lib/whats-new";
import styles from "./HomeAccountButton.module.css";

/** Seen once per device: the tip that the photo opens profile and settings. */
export const MENU_TIP_KEY = "salapi.menu-tip.v1";
const TIP_CHECK_MS = 1500;
const TIP_CHECKS = 20;
/** The bubble keeps 16 px from the phone edge (HomeAccountButton.module.css `.bubble`). */
const BUBBLE_INSET = 16;

/** Nothing else on Home asks for attention: What's new is read, no sheet is open and the tab is in front. A one-time tip
 *  (this one, components/HomeTour.tsx) shows only then, so it is the only thing on screen. */
export function homeIsQuiet(): boolean {
  return !unreadNotes(startSeen(localStore(), hasAuthCookie())).length
    && !readGuards(document, window.sessionStorage, false).sheetOpen && document.visibilityState === "visible";
}

/** Home's account button (owner pick H-D, 14 Dec 2026; not in source v4.2): the account photo with a small menu badge,
 *  a person mark for a guest. It opens the settings panel. Once per device, a signed-in account is shown what it does. */
export default function HomeAccountButton({ guest, handle, photoUrl, photoLoading }: {
  guest: boolean; handle: string | null; photoUrl: string | null; photoLoading: boolean;
}) {
  const { locale } = useT();
  const copy = (phrase: string) => homeCopy(locale, phrase);
  const [open, setOpen] = useState(false);
  // The welcome over Home (a guest's Sign in from the panel, web version) takes the panel away.
  const welcomeOpen = useWelcome().open;
  if (welcomeOpen && open) setOpen(false);
  const [tip, setTip] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (guest || (isLocalPreview && !new URLSearchParams(window.location.search).has("menu-tip"))) return;
    let checks = 0;
    // Waits for What's new and any open sheet: the tip is the only thing on screen when it shows.
    const timer = window.setInterval(() => {
      checks += 1;
      try {
        if (window.localStorage.getItem(MENU_TIP_KEY) === "1") return window.clearInterval(timer);
        if (homeIsQuiet()) { window.clearInterval(timer); setTip(true); }
      } catch { window.clearInterval(timer); }
      if (checks >= TIP_CHECKS) window.clearInterval(timer);
    }, TIP_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [guest]);

  const seen = () => {
    setTip(false);
    try { window.localStorage.setItem(MENU_TIP_KEY, "1"); } catch { /* Shown again next time: nothing else depends on it. */ }
  };
  const openPanel = () => { if (tip) seen(); setOpen(true); };
  const label = copy("Profile and settings");
  // Same 30 px circle in every state, so nothing moves when the photo arrives.
  const face = guest ? <span className={styles.guest} aria-hidden="true"><RiUser3Line size={18} /></span>
    : <AccountAvatar name={handle ?? "Salapi"} photoUrl={photoUrl} size={30} alt="" loading={photoLoading} />;

  return <>
    <button ref={button} type="button" className={styles.button} aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      onClick={openPanel} data-testid="home-account-button">
      <span className={styles.ring}>{face}</span>
      <span className={styles.badge} aria-hidden="true"><RiMenuLine size={10} /></span>
    </button>
    {tip ? <MenuTip target={button} title={copy("Your profile and settings")} body={copy("Tap your photo for your profile, wallet, language and more.")}
      done={copy("Got it")} onDone={seen} onOpen={openPanel} openLabel={label} /> : null}
    <SettingsPanel open={open} onClose={() => setOpen(false)} title={copy("Settings")} closeLabel={copy("Close")} />
  </>;
}

/** The one-time tip: the screen dims, only the photo stays lit, and Got it closes it for good. */
function MenuTip({ target, title, body, done, onDone, onOpen, openLabel }: {
  target: React.RefObject<HTMLButtonElement | null>; title: string; body: string; done: string; onDone: () => void; onOpen: () => void; openLabel: string;
}) {
  const layer = usePhoneLayer();
  const [spot, setSpot] = useState<{ x: number; y: number; size: number; width: number } | null>(null);
  const gotIt = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const place = () => {
      const box = target.current?.getBoundingClientRect();
      const host = layer?.getBoundingClientRect();
      if (!box || !host || !layer || !layer.offsetWidth) return;
      // The drawn phone is scaled on a computer: layer pixels, not screen pixels.
      const scale = host.width / layer.offsetWidth;
      setSpot({ x: (box.left - host.left + box.width / 2) / scale, y: (box.top - host.top + box.height / 2) / scale, size: box.width / scale, width: layer.offsetWidth });
    };
    place();
    window.addEventListener("resize", place);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onDone(); };
    window.addEventListener("keydown", onKey);
    const frame = window.requestAnimationFrame(() => gotIt.current?.focus({ preventScroll: true }));
    return () => { window.removeEventListener("resize", place); window.removeEventListener("keydown", onKey); window.cancelAnimationFrame(frame); };
  }, [layer, target, onDone]);
  if (!layer || !spot) return null;
  return createPortal(<div className={styles.tipLayer} role="dialog" aria-modal="true" aria-label={title} data-testid="menu-tip">
    <button type="button" className={styles.spot} aria-label={openLabel} onClick={onOpen}
      style={{ left: spot.x - spot.size / 2, top: spot.y - spot.size / 2, width: spot.size, height: spot.size }} />
    <div className={styles.bubble} style={{ top: spot.y + spot.size / 2 + 12 }}>
      <span className={styles.arrow} style={{ right: spot.width - BUBBLE_INSET - spot.x - 6 }} aria-hidden="true" />
      <strong>{title}</strong>
      <p>{body}</p>
      <button ref={gotIt} type="button" onClick={onDone}>{done}</button>
    </div>
  </div>, layer);
}
