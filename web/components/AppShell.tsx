"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RiArrowDownSLine, RiCloseLine, RiDownloadCloud2Line } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { ReleaseNoteList } from "@/components/WhatsNewSheet";
import { appUpdate, useAppUpdate, type BuildStamp } from "@/lib/app-update";
import { showToast } from "@/lib/entry-toast";
import { shellCopy } from "@/lib/i18n/app-shell";
import { isLocalPreview } from "@/lib/local-preview";
import { hasAuthCookie } from "@/lib/supabase/client";
import { reloadAfterRouteChange, watchAutoUpdate } from "@/lib/ui/auto-update";
import { localStore, markRead, startSeen } from "@/lib/whats-new";
import styles from "./AppShell.module.css";

/** Whether the browser has a connection (source `useOnline`). Server render and hydration read online. */
function subscribeOnline(run: () => void) {
  window.addEventListener("online", run);
  window.addEventListener("offline", run);
  return () => { window.removeEventListener("online", run); window.removeEventListener("offline", run); };
}
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

const OFFLINE_ART = "/illustrations/empty-offline.png";
/** The Dark file of the same drawing (source `EMPTY_ART.offline.dark`); globals.css swaps it in under Dark. */
const OFFLINE_ART_DARK = "/illustrations/empty-offline-dark.png";

/** Figma 17 (source `Offline17`): the doodle, "You're offline", one line and "Try again". "Try again" checks the
 *  connection and answers on the screen, since the screen covers every toast. */
function OfflineContent({ onBack }: { onBack?: () => void }) {
  const { locale } = useT();
  const [busy, setBusy] = useState(false);
  const [still, setStill] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const retry = () => {
    if (busy) return;
    setBusy(true);
    setStill(false);
    timer.current = window.setTimeout(() => {
      setBusy(false);
      const offline = !navigator.onLine;
      setStill(offline);
      if (!offline) onBack?.();
    }, 500);
  };
  return <div className={styles.offlineBody}>
    {/* eslint-disable-next-line @next/next/no-img-element -- a local line drawing the service worker keeps for offline use. */}
    <img className={styles.offlineArt} src={OFFLINE_ART} alt="" width={240} height={240} onError={event => { event.currentTarget.hidden = true; }} />
    <h2 id="sl-offline-title" className={styles.offlineTitle}>{shellCopy(locale, "You're offline")}</h2>
    <p id="sl-offline-body" className={styles.offlineText}>{shellCopy(locale, "Reconnect to use Salapi. Your money is safe on-chain.")}</p>
    <button type="button" className={styles.offlineRetry} onClick={retry} aria-busy={busy || undefined} disabled={busy}>
      {busy ? <span className={styles.spinner} aria-hidden="true" /> : null}
      <span>{shellCopy(locale, "Try again")}</span>
    </button>
    <p className={styles.offlineHint} role="status">{still ? shellCopy(locale, "Still offline. Check your connection.") : ""}</p>
  </div>;
}

/** With no connection the app is covered, tab bar included, until it is back: it leaves by itself on the browser's
 *  `online` event (source `App.tsx`: `{!online && <Offline17 />}`). */
export function OfflineOverlay() {
  const online = useOnline();
  // Warm the drawing while there is a connection, so it is in the page's image cache when the connection goes (the
  // service worker also keeps it). Idle, once per page load.
  useEffect(() => {
    // Both files: the look can change while offline.
    const warm = () => { for (const src of [OFFLINE_ART, OFFLINE_ART_DARK]) { const art = new Image(); art.src = src; } };
    if (typeof window.requestIdleCallback === "function") { const id = window.requestIdleCallback(warm, { timeout: 5000 }); return () => window.cancelIdleCallback(id); }
    const timer = setTimeout(warm, 3000);
    return () => clearTimeout(timer);
  }, []);
  if (online) return null;
  return <div className={styles.offline} role="alertdialog" aria-modal="true" aria-labelledby="sl-offline-title" aria-describedby="sl-offline-body" data-testid="offline-overlay">
    <OfflineContent />
  </div>;
}

/** The `/offline` page (kept for links to it): the same screen. With the connection back, "Try again" goes Home. */
export function OfflinePage() {
  const router = useRouter();
  return <section className={styles.offlinePage} aria-labelledby="sl-offline-title">
    <OfflineContent onBack={() => router.replace("/app")} />
  </section>;
}

/** "Update notification" (source `UpdateStrip`, review of 2026-11-16, comment 16): a strip on Home only, just above
 *  the tab bar, when a newer build is out. It is an overlay: it floats over Home and never changes Home's layout.
 *  It also starts the checks. When the newer build sent release notes, the strip opens into a card that shows them
 *  before Update (owner, 17 Dec 2026, after Catatu's update card): "What's new" folds the list away and back, Esc
 *  folds it. Notes shown here count as read once Update is tapped, so Home's What's new never repeats them. */
export function UpdateStrip({ stamp }: { stamp: BuildStamp }) {
  const { locale } = useT();
  const pathname = usePathname();
  const params = useSearchParams();
  const online = useOnline();
  const state = useAppUpdate();
  const [previewDone, setPreviewDone] = useState(false);
  const [notesOpen, setNotesOpen] = useState(true);
  const notesId = useId();
  const more = useRef<HTMLButtonElement>(null);
  const lastPath = useRef(pathname);
  appUpdate.init(stamp);
  // A newer build is also applied by itself at a safe moment (`lib/ui/auto-update.ts`): a link becomes a full page
  // load, and coming back after a long while reloads outside a task flow.
  useEffect(() => watchAutoUpdate(), []);
  // A move the link handler did not see (the router from a button, Back) loads the new screen again on the newer build.
  useEffect(() => {
    const from = lastPath.current;
    lastPath.current = pathname;
    if (!isLocalPreview && from !== pathname) reloadAfterRouteChange(from, pathname);
  }, [pathname]);
  useEffect(() => {
    appUpdate.watch();
    const version = appUpdate.justUpdated();
    // What's new (components/WhatsNewSheet.tsx) needs to know, once, whether this is someone who used Salapi before: the
    // start came from an update, or this browser is already signed in. Only the first start on a device sets the mark.
    // An update says nothing by itself (owner, 12 Dec 2026): one that changes the app people use (a bug fix, a UI/UX
    // revamp, a feature) brings a release note, and What's new on Home says what changed; one with no note (docs, the
    // build only) is quiet. The source's "Updated to version {version} · {build}" toast meant nothing to people.
    startSeen(localStore(), Boolean(version) || hasAuthCookie());
  }, []);
  const home = pathname === "/app" || pathname === "/";
  // The local design preview shows the strip on `/app?update=ready`, as the source's `/?update=ready` does.
  const preview = isLocalPreview && home && params.get("update") === "ready" && !previewDone;
  if (!home || !online && !preview || !preview && state !== "ready") return null;
  const notes = preview ? [] : appUpdate.notes();
  const update = () => {
    if (!preview) {
      // The card opens with the notes in view, so they were shown: after the reload they are read (never twice).
      if (notes.length) markRead(localStore(), notes);
      return appUpdate.apply();
    }
    setPreviewDone(true);
    showToast(shellCopy(locale, "Updated to version {version}", { version: stamp.version }));
  };
  return <section className={styles.strip} aria-label={shellCopy(locale, "Update ready")} data-testid="update-strip" data-notes={notes.length ? "" : undefined}
    onKeyDown={event => {
      if (event.key !== "Escape" || !notesOpen || !notes.length) return;
      event.preventDefault();
      setNotesOpen(false);
      more.current?.focus();
    }}>
    <div className={styles.stripRow}>
      <RiDownloadCloud2Line size={18} aria-hidden="true" />
      <span className={styles.stripText} role="status">{shellCopy(locale, "Update ready")}</span>
      <button type="button" className={styles.stripGo} onClick={update}>{shellCopy(locale, "Update")}</button>
      <button type="button" className={styles.stripX} aria-label={shellCopy(locale, "Dismiss")} onClick={preview ? () => setPreviewDone(true) : appUpdate.dismiss}>
        <RiCloseLine size={18} aria-hidden="true" />
      </button>
    </div>
    {notes.length ? <>
      <button ref={more} type="button" className={styles.stripMore} aria-expanded={notesOpen} aria-controls={notesId} onClick={() => setNotesOpen(!notesOpen)}>
        <span>{shellCopy(locale, "What's new")}</span>
        <RiArrowDownSLine size={20} aria-hidden="true" />
      </button>
      <div id={notesId} className={styles.stripNotes} hidden={!notesOpen} data-testid="update-notes"><ReleaseNoteList notes={notes} /></div>
    </> : <p className={styles.stripNone}>{shellCopy(locale, "No release notes for this update.")}</p>}
  </section>;
}

/** The floating backdrop behind a pushed screen's top bar (source `TopFade`): a progressive blur with no colour
 *  over it, very blurred at the top edge and less and less blurred, steadily, all the way down. It is empty at rest
 *  and grows down behind the bar once a top bar (`[data-top-bar]`) has scrolled. Eight stacked layers, each with a
 *  weaker blur and its own band of the mask; the bands are ported from LinearBlur in
 *  github.com/AndrewPrifer/progressive-blur (MIT), as in the source. */
const STEPS = 8;
const STRENGTH = 32;
const FALLOFF = 78;
const MAIN = 100 - FALLOFF;
const STEP = FALLOFF / STEPS;
const blur = (i: number) => `blur(${(STRENGTH * ((STEPS - i) / STEPS) ** 1.4).toFixed(2)}px)`;
function mask(i: number) {
  if (i === 0) return `linear-gradient(to bottom, #000 ${MAIN}%, transparent ${MAIN + STEP}%)`;
  if (i === 1) return `linear-gradient(to bottom, #000 ${MAIN}%, #000 ${MAIN + STEP}%, transparent ${MAIN + STEP * 2}%)`;
  const from = MAIN + (i - 2) * STEP;
  return `linear-gradient(to bottom, transparent ${from}%, #000 ${from + STEP}%, #000 ${from + STEP * 2}%, transparent ${from + STEP * 3}%)`;
}
const LAYERS: CSSProperties[] = Array.from({ length: STEPS }, (_, i) => ({
  zIndex: i + 1, maskImage: mask(i), WebkitMaskImage: mask(i), backdropFilter: blur(i), WebkitBackdropFilter: blur(i),
}));

export function TopFade() {
  return <div className={styles.fadeAnchor} aria-hidden="true">
    <div className={`${styles.fade} sl-top-fade`}>{LAYERS.map((style, i) => <div key={i} style={style} />)}</div>
  </div>;
}

/** The keyboard's first stop, in the reader's language. It sits inside I18nProvider; nothing before it can take focus. */
export function SkipLink() {
  const { locale } = useT();
  return <a className="sl-skip" href="#app-content">{shellCopy(locale, "Skip to content")}</a>;
}
