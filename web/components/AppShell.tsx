"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RiArrowDownSLine, RiSparkling2Fill } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { ReleaseNoteList } from "@/components/WhatsNewSheet";
import { appUpdate, useAppUpdate, type BuildStamp } from "@/lib/app-update";
import { showToast } from "@/lib/entry-toast";
import { shellCopy } from "@/lib/i18n/app-shell";
import { isLocalPreview } from "@/lib/local-preview";
import { hasAuthCookie } from "@/lib/supabase/client";
import { reloadAfterRouteChange, watchAutoUpdate } from "@/lib/ui/auto-update";
import { whenScreenSettled } from "@/lib/ui/screen-settled";
import { useBackCloses } from "@/lib/ui/useBackCloses";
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

const OFFLINE_ART = "/illustrations/empty-offline.webp";
/** The Dark file of the same drawing (source `EMPTY_ART.offline.dark`); globals.css swaps it in under Dark. */
const OFFLINE_ART_DARK = "/illustrations/empty-offline-dark.webp";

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
  // service worker also keeps it). Once per page load, after the screen's own reads and photos.
  useEffect(() => whenScreenSettled(() => {
    // Both files: the look can change while offline.
    for (const src of [OFFLINE_ART, OFFLINE_ART_DARK]) { const art = new Image(); art.src = src; }
  }), []);
  return online ? null : <OfflineScreen />;
}

/** A `<dialog>` opened with showModal, laid on the phone: it lies above every z-index, a payment sheet's too, and nothing
 *  under it can be tapped, focused or read out. What is open below stays as it is until the connection is back, and gets
 *  the focus again. The status bar and the home indicator drawn on a computer stay in view, as Figma 17 draws them. */
function OfflineScreen() {
  const node = useRef<HTMLDialogElement>(null);
  // ponytail: looked at once, as the connection goes. A sheet whose answer arrives in that same moment opens above it; Send
  // also checks the connection itself (SendScreen doSend).
  const [over] = useState(() => document.querySelector("dialog[open]") !== null);
  // The phone's Back leaves the sheet under this screen alone.
  useBackCloses(over, () => {}, true);
  useLayoutEffect(() => {
    const dialog = node.current;
    if (!dialog) return;
    // With no such sheet Android's Back is not taken: it goes where it went before.
    if (!over) dialog.setAttribute("closedby", "none");
    // No key is for the sheets below, which listen on the document and the window. What it does by itself (Tab, Enter on
    // "Try again") stays.
    const keep = (event: KeyboardEvent) => event.stopImmediatePropagation();
    window.addEventListener("keydown", keep, true);
    // A Back that Chrome gives to every dialog at once (two in a row) must not take the sheet: it takes none for now.
    const under = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")];
    for (const sheet of under) sheet.setAttribute("closedby", "none");
    const frame = dialog.closest(".sl-app-frame"), bar = frame?.querySelector<HTMLElement>(".sl-prototype-statusbar");
    const align = () => {
      const box = frame?.getBoundingClientRect();
      if (box) for (const side of ["left", "top", "width", "height"] as const) dialog.style[side] = `${box[side]}px`;
      dialog.style.clipPath = !over && bar?.offsetHeight ? `inset(${bar.getBoundingClientRect().height}px 0 0)` : "";
    };
    align();
    window.addEventListener("resize", align);
    dialog.showModal();
    return () => {
      window.removeEventListener("resize", align);
      window.removeEventListener("keydown", keep, true);
      for (const sheet of under) sheet.removeAttribute("closedby");
      dialog.close();
    };
  }, [over]);
  return <dialog ref={node} className={styles.offline} role="alertdialog" aria-modal="true" aria-labelledby="sl-offline-title" aria-describedby="sl-offline-body" data-testid="offline-overlay"
    onCancel={event => event.preventDefault()}
    // Chrome closes a dialog on the second Back in a row, whatever `cancel` says.
    onClose={event => { if (!navigator.onLine && event.currentTarget.isConnected) event.currentTarget.showModal(); }}>
    <OfflineContent />
    <div className="sl-preview-home-indicator" aria-hidden="true" />
  </dialog>;
}

/** The `/offline` page (kept for links to it): the same screen. With the connection back, "Try again" goes Home. */
export function OfflinePage() {
  const router = useRouter();
  return <section className={styles.offlinePage} aria-labelledby="sl-offline-title">
    <OfflineContent onBack={() => router.replace("/app")} />
  </section>;
}

const NO_NOTES: ReturnType<typeof appUpdate.notes> = [];

/** "Update notification" (source `UpdateStrip`, review of 2026-11-16, comment 16), drawn as Catatu's update card
 *  (owner, 17 Dec 2026): on Home only, just above the tab bar, when a newer build is out. It floats over Home and never
 *  changes Home's layout. It shows the installed build and the one the update brings, and "What's new" opens the
 *  notes the newer build sent (folded at first, as Catatu; Esc folds them again). Notes opened here count as read,
 *  so Home's What's new never repeats them, however the newer build is loaded. It also starts the checks. */
export function UpdateStrip({ stamp }: { stamp: BuildStamp }) {
  const { locale } = useT();
  const pathname = usePathname();
  const params = useSearchParams();
  const online = useOnline();
  const state = useAppUpdate();
  const [previewDone, setPreviewDone] = useState(false);
  // Read as a store of its own: a build newer than the one on the card keeps the state "ready", but brings new notes.
  const served = useSyncExternalStore(appUpdate.subscribe, appUpdate.notes, () => NO_NOTES);
  /** The notes unfolded in the card; those of an even newer build start folded again. */
  const [openedNotes, setOpenedNotes] = useState<typeof served | null>(null);
  const notesId = useId();
  const titleId = useId();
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
  const notes = preview ? NO_NOTES : served;
  const notesOpen = openedNotes === notes;
  const update = () => {
    if (!preview) return appUpdate.apply();
    setPreviewDone(true);
    showToast(shellCopy(locale, "Updated to {version}", { version: stamp.version }));
  };
  const toggleNotes = (open: boolean) => { if (open) markRead(localStore(), notes); setOpenedNotes(open ? notes : null); };
  return <section className={styles.strip} aria-labelledby={titleId} data-testid="update-strip"
    onKeyDown={event => {
      if (event.key !== "Escape" || !notesOpen) return;
      event.preventDefault();
      toggleNotes(false);
      more.current?.focus();
    }}>
    <div className={styles.cardHead}>
      <span className={styles.cardMark} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- the local 28 px mark, as the other app marks draw it. */}
        <img src="/salapi-mark-prototype.svg" alt="" width={34} height={34} />
        <RiSparkling2Fill className={styles.cardSpark} size={20} />
      </span>
      <div>
        <p className={styles.cardEyebrow} role="status">{shellCopy(locale, "Update ready")}</p>
        <h2 id={titleId} className={styles.cardTitle}>{shellCopy(locale, notes.length ? "What's new in Salapi" : "A new version of Salapi")}</h2>
      </div>
    </div>
    <div className={styles.cardBody}>
      <p className={styles.cardVersions}>{shellCopy(locale, "Installed {version}", { version: stamp.version })}
        {appUpdate.next() !== stamp.version ? <> → <strong>{appUpdate.next()}</strong></> : null}</p>
      {notes.length ? <>
        <button ref={more} type="button" className={styles.cardMore} aria-expanded={notesOpen} aria-controls={notesId} onClick={() => toggleNotes(!notesOpen)}>
          <span>{shellCopy(locale, notesOpen ? "Hide details" : "What's new")}</span>
          <RiArrowDownSLine size={20} aria-hidden="true" />
        </button>
        <div id={notesId} className={styles.cardNotes} hidden={!notesOpen} data-testid="update-notes">
          <ReleaseNoteList notes={notes} />
          <p className={styles.cardHint}>{shellCopy(locale, "You can read this again in Profile > What's new.")}</p>
        </div>
      </> : <p className={styles.cardNone}>{shellCopy(locale, "Small improvements behind the scenes.")}</p>}
    </div>
    <div className={styles.cardFoot}>
      <p className={styles.cardSafe}>{shellCopy(locale, "Your money stays safe on-chain.")}</p>
      <div className={styles.cardActions}>
        <button type="button" className={styles.cardLater} onClick={preview ? () => setPreviewDone(true) : appUpdate.dismiss}>{shellCopy(locale, "Later")}</button>
        <button type="button" className={styles.cardGo} onClick={update}>{shellCopy(locale, "Update")}</button>
      </div>
    </div>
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
