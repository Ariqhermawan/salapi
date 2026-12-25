"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useT } from "@/components/I18nProvider";
import { entryCopy } from "@/lib/i18n/home-entry";
import { markSignInPending } from "@/lib/entry-toast";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser, type SupabaseBrowserConfig } from "@/lib/supabase/client";
import { completeGoogleSignIn } from "@/app/google-signin-actions";
import { GIS_SCRIPT_SRC, createGoogleButton, gisLocale, googleWebClientId, loadGoogleIdentity } from "@/lib/auth/google-identity";
import { GOOGLE_OWN_ORIGIN, createGoogleOwnDomain, googlePendingStorage, googleSignInPlan, isStandaloneDisplay, type GooglePhase } from "@/lib/auth/google-own-domain";
import { GOOGLE_SHEET_SLOW_MS, createGoogleSheet, googleSheetSupported } from "@/lib/auth/google-sheet";
import styles from "./GoogleSignIn.module.css";

export type GoogleSignInConfig = {
  clientId: string;
  supabase?: SupabaseBrowserConfig;
  /** Where Option B runs (Salapi's own button, Google back to /auth/google/callback). Production: the canonical
   *  origin only. The local/CI harness sets its own origin. */
  ownOrigin?: string;
};

/** Sign in with Google on this page, or null: then the screen keeps today's redirect button exactly. */
export function googleSignInConfig(): GoogleSignInConfig | null {
  const clientId = googleWebClientId();
  return clientId && !isLocalPreview && supabaseConfigured() ? { clientId } : null;
}

export type GoogleButton = ReturnType<typeof googleSignInPlan>["button"];
type Own = "none" | NonNullable<ReturnType<typeof googleSignInPlan>["own"]>;
const noSubscription = () => () => {};
// The admin host keeps the redirect flow: it always asks which account (prompt=select_account), and its origin
// need not be listed on the Google client. Option B runs only on the canonical origin (googleSignInPlan).
const browserPlan = (ownOrigin: string) => googleSignInPlan({
  userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, origin: window.location.origin, standalone: isStandaloneDisplay(window),
}, ownOrigin);
const serverOwn = (): Own => "none";
const browserSheet = () => googleSheetSupported(window);
const serverSheet = () => false;
// Google's button follows the app's look: "outline" (white) in Light, "filled_black" in Dark, as Google's branding
// allows, so the personalised "Continue as …" box never sits as a white slab on the dark Sign in screen.
type GisTheme = "outline" | "filled_black";
const gisTheme = (): GisTheme => document.documentElement.getAttribute("data-theme") === "dark" ? "filled_black" : "outline";
const serverGisTheme = (): GisTheme => "outline";
function watchTheme(onChange: () => void) {
  if (typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

type Props = {
  config: GoogleSignInConfig;
  /** The button this browser gets as the server read it from the request (app/signin/page.tsx), so the first paint already
   *  has the one button that stays and nothing on the page moves once the app's code runs. */
  firstButton: GoogleButton;
  /** The requested destination. The server action applies the callback's open-redirect guard to it. */
  next: string;
  /** Today's control, shown where neither GIS nor Option B can run (iOS off the canonical origin, in-app browsers, the
   *  admin host, GIS blocked or too slow there). */
  fallback: ReactNode;
  /** The Supabase redirect flow: "Other way to sign in with Google" off the canonical origin, where Option B is off.
   *  On it, that link is Option B too. */
  onRedirect?: () => void;
  onError(message: string): void;
  onBusyChange?(busy: boolean): void;
  disabled?: boolean;
  invitedBy?: string | null;
  className?: string;
};

/**
 * The official Google button (renderButton: outline, pill, "Continue with Google", the app's language). The ID token
 * goes only to signInWithIdToken on the cookie client; then the same post-login steps as /auth/callback run on the
 * server and the page is replaced by the destination, so Back never reopens Sign in.
 *
 * On Sign in at the canonical origin, Salapi's own button leads (owner, 11 Dec 2026; guide section 8b, as Catatu does).
 * In Chrome on desktop and Android a tap opens Chrome's own account sheet over this page (lib/auth/google-sheet).
 * Where there is no sheet, after the sheet is closed twice or after it fails, the tap runs Option B
 * (lib/auth/google-own-domain), as does "Other way to sign in with Google", shown once the sheet was closed, failed or is
 * slow to come up (owner, 23 Dec 2026: one button until it is needed): Google's screen names salapi.app. On iPhone
 * and iPad (every iOS browser and the home-screen app) and other phones, Google opens full page in this tab and
 * /auth/google/callback signs in, finishes and replaces itself with the destination. On desktop the page stays while
 * Google opens in a popup window; the callback tells this page "done" and this page finishes as below.
 */
export default function GoogleSignIn({ config, firstButton, next, fallback, onRedirect, onError, onBusyChange, disabled = false, invitedBy = null, className }: Props) {
  const { t, locale } = useT();
  const e = (phrase: Parameters<typeof entryCopy>[1]) => entryCopy(locale, phrase);
  const { clientId, supabase, ownOrigin = GOOGLE_OWN_ORIGIN } = config;
  const button = useSyncExternalStore(noSubscription, () => browserPlan(ownOrigin).button, () => firstButton);
  const own = useSyncExternalStore(noSubscription, (): Own => browserPlan(ownOrigin).own ?? "none", serverOwn);
  const theme = useSyncExternalStore(watchTheme, gisTheme, serverGisTheme);
  // Option B and Google's button belong to Sign in only. Home's guest card is Salapi's own "Sign in with Google" link to
  // here (owner, Dec 2026): GIS draws a personalised "Continue as <name> · <email>" button for a returning browser,
  // which looked broken on the blue card and showed the last account on a shared device.
  const ownMode = own !== "none" ? own : null;
  // Chrome's account sheet, only in front of Option B (never without it).
  const sheetOn = useSyncExternalStore(noSubscription, browserSheet, serverSheet) && !!ownMode;
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<GooglePhase>("idle");
  const [ownReady, setOwnReady] = useState(false);
  // What a closed or failed sheet leaves to say: offer it once more, or say the next tap opens Google's page.
  const [sheetNote, setSheetNote] = useState<"again" | "page" | null>(null);
  // "Other way to sign in with Google": "slow" while Chrome was asked and has not answered, "shown" from then on.
  const [otherWay, setOtherWay] = useState<"slow" | "shown" | null>(null);
  const ownControl = useRef<ReturnType<typeof createGoogleOwnDomain> | null>(null);
  const sheetControl = useRef<ReturnType<typeof createGoogleSheet> | null>(null);
  // Sign in loads Google's script (~100 KB) at once: it is the page's purpose.
  const slot = useRef<HTMLDivElement>(null);
  // The latest props for a callback GIS holds across renders.
  const latest = useRef({ next, invitedBy, onError, onBusyChange, failed: t("signin.oauthError") });
  useEffect(() => { latest.current = { next, invitedBy, onError, onBusyChange, failed: t("signin.oauthError") }; });

  // Both ways in end alike once the session is in this browser's cookies: the callback's post-login steps on the
  // server, then a full navigation so server-rendered wallet and role data use the new session. Replaced, not pushed:
  // Back from the destination returns to where Sign in was opened from. The public root embeds the app in its phone
  // frame, so "/" replaces the top window (as the redirect flow's return does).
  const leave = useCallback(async (next: string, by: string | null) => {
    const result = await completeGoogleSignIn(next);
    if (!result.ok) throw new Error("Sign-in could not be completed");
    markSignInPending(by);
    const top = window.top && window.top !== window.self && result.destination === "/" ? window.top : window;
    top.location.replace(result.destination);
  }, []);

  // An ID token from Google (its button or Chrome's sheet) to the cookie session, then on as above. Failures carry a
  // name for the page error log: Supabase's error code, never its message or the token.
  const exchange = useCallback(async (token: string, rawNonce: string) => {
    const { error } = await createSupabaseBrowser(supabase).auth.signInWithIdToken({ provider: "google", token, nonce: rawNonce });
    if (error) throw Object.assign(new Error("Google sign-in was not accepted"), { name: `Supabase_${error.code ?? error.name}` });
    await leave(latest.current.next, latest.current.invitedBy).catch(() => { throw Object.assign(new Error("Sign-in could not be completed"), { name: "Complete" }); });
  }, [supabase, leave]);
  const phaseChanged = useCallback((value: GooglePhase) => {
    setPhase(value);
    setBusy(value !== "idle");
    latest.current.onBusyChange?.(value !== "idle");
  }, []);

  // Chrome's sheet: its nonce is ready before the button can be pressed; leaving Sign in closes it.
  useEffect(() => {
    if (!sheetOn) return;
    let alive = true;
    const sheet = createGoogleSheet({ clientId, origin: window.location.origin }, { credentials: navigator.credentials }, {
      exchange,
      onPhase(value) { if (alive) phaseChanged(value); },
      // window.reportError reaches the page error log (components/ErrorReporter) like any uncaught error.
      log(reason) { try { window.reportError(new Error(reason)); } catch { /* Never an error of its own. */ } },
    });
    sheetControl.current = sheet;
    void sheet.prepare();
    return () => { alive = false; sheet.dispose(); if (sheetControl.current === sheet) sheetControl.current = null; };
  }, [sheetOn, clientId, exchange, phaseChanged]);

  // Option B: the next attempt (state and nonce) is ready before the button can be pressed.
  useEffect(() => {
    if (!ownMode) return;
    let alive = true;
    const control = createGoogleOwnDomain({ clientId, mode: ownMode, ownOrigin }, { win: window, storage: googlePendingStorage(window) }, {
      async hasSession() {
        const { data } = await createSupabaseBrowser(supabase).auth.getSession();
        return !!data.session && data.session.user.is_anonymous !== true;
      },
      complete: leave,
      onPhase(value) { if (alive) { setPhase(value); setBusy(value !== "idle"); } latest.current.onBusyChange?.(value !== "idle"); },
      onError() { latest.current.onError(latest.current.failed); },
    });
    ownControl.current = control;
    // A Sign in tab reloaded while Google's popup was in front: the popup's stored result still finishes here.
    control.resume();
    void control.prepare().then((ready) => { if (alive && ready) setOwnReady(true); });
    return () => { alive = false; control.dispose(); if (ownControl.current === control) ownControl.current = null; };
  }, [ownMode, clientId, ownOrigin, supabase, leave]);

  // Inside the click: no await before the popup opens (desktop) or Google replaces this page (iOS, phones).
  const startOwn = () => {
    setSheetNote(null);
    sheetControl.current?.skip(); // A sheet still on its way gives up its place; nothing to do otherwise.
    const result = ownControl.current?.start(latest.current.next, latest.current.invitedBy);
    // Storage blocked: the state cannot be checked on return, so the Supabase redirect is the last resort.
    if (result === "unavailable") onRedirect?.();
  };
  // Chrome's sheet while it is ready, else Option B in the same tap. Inside the click, with no await before either:
  // both need the user's activation. Leaving for the destination after the sheet happens only once it signed in.
  // A sheet refused at once goes on to Option B in this tap: the activation is still live, and a blocked popup goes
  // full page anyway.
  const tapOwn = () => {
    const sheet = sheetControl.current;
    if (!sheet?.ready()) { startOwn(); return; }
    setSheetNote(null);
    const slow = setTimeout(() => setOtherWay("slow"), GOOGLE_SHEET_SLOW_MS);
    void sheet.run().then((outcome) => {
      clearTimeout(slow);
      setOtherWay((shown) => shown || outcome === "again" || outcome === "page" ? "shown" : null);
      if (outcome === "page-now") startOwn();
      else if (outcome === "again" || outcome === "page") setSheetNote(outcome);
    });
  };

  useEffect(() => {
    const container = slot.current;
    if (button !== "identity" || !container) return;
    let alive = true;
    let gisButton: ReturnType<typeof createGoogleButton> | null = null;
    // `hl` sets the language of Google's own sheet and popup; renderButton's locale sets the button's.
    loadGoogleIdentity(window, `${GIS_SCRIPT_SRC}?hl=${gisLocale(locale)}`).then((api) => {
      if (!alive) return;
      gisButton = createGoogleButton(api, container, {
        clientId, locale: gisLocale(locale), theme, width: container.clientWidth,
      }, {
        exchange,
        onBusy(value) { if (alive) setBusy(value); latest.current.onBusyChange?.(value); },
        // Friendly and localized; provider codes and the token never reach the screen or a log.
        onError() { latest.current.onError(latest.current.failed); },
      });
      return gisButton.render().then((drawn) => { if (alive && drawn) setStatus("ready"); });
    }).catch(() => { if (alive) setStatus("unavailable"); });
    return () => { alive = false; gisButton?.dispose(); };
  }, [button, clientId, locale, theme, exchange]);

  const locked = busy || disabled;
  // Salapi's own button, as Sign in's Google button in the v4.2 source (52px pill, the screen's surface, line and type)
  // with Google's standard four-colour G on a white field (guide section 11), never a one-colour G.
  const ownRoot = button === "own" ? <div className={`${styles.root}${className ? ` ${className}` : ""}`} data-google-signin={busy ? "busy" : sheetOn ? "sheet" : "own"}>
    <button type="button" className={styles.own} onClick={tapOwn} disabled={locked || !ownReady} aria-busy={busy || !ownReady || undefined}>
      <span className={styles.gField} aria-hidden="true">{busy || !ownReady ? <span className={styles.ownSpinner} /> : <GoogleG />}</span>
      <span className={styles.ownLabel}>{phase === "signing" ? e("Signing you in…") : phase === "opening" ? e("Opening Google…") : t("signin.google")}</span>
    </button>
    {sheetNote ? <p className={styles.note} role="status">{sheetNote === "again"
      ? e("Google's account list closed. Tap Continue with Google to choose an account again.")
      : e("Google's account list closed or didn't finish. Tap Continue with Google again to continue on Google's page.")}</p> : null}
    {sheetOn && (otherWay === "shown" || otherWay === "slow" && phase === "opening") ? <button type="button" className={styles.other} onClick={startOwn} disabled={disabled || !ownReady || busy && otherWay !== "slow"}>{e("Other way to sign in with Google")}</button> : null}
  </div> : null;

  if (button === "own") return ownRoot ?? <>{fallback}</>;
  if (button === "fallback") return <>{fallback}</>;
  // Google refuses sign-in inside app browsers and WebViews: Sign in says so.
  if (button === "in-app") return <>
    <p className={styles.hint} role="note">{e("Google sign-in doesn't work in this app's browser. Open Salapi in Chrome or Safari.")}</p>
    {fallback}
  </>;
  // GIS blocked or too slow: today's control.
  if (status === "unavailable") return <>{fallback}</>;

  return <div className={`${styles.root}${className ? ` ${className}` : ""}`} data-google-signin={busy ? "busy" : status}>
    <div className={styles.slot}>
      {/* GIS draws its button (an iframe, keyboard-focusable) in here; React never renders children into it. */}
      <div ref={slot} className={styles.button} inert={locked || status !== "ready" || undefined} aria-hidden={status !== "ready" || undefined} />
      {busy ? <span className={styles.cover} role="status" aria-live="polite"><span className={styles.spinner} aria-hidden="true" />{phase === "opening" ? e("Opening Google…") : e("Signing you in…")}</span>
        : status !== "ready" ? <span className={styles.cover} role="status" aria-label={e("Loading Google sign-in…")}><span className={styles.spinner} aria-hidden="true" />{t("signin.google")}</span>
          : null}
    </div>
    {/* Its room is kept while Google's button loads, but it is only seen with it: one button until then. */}
    {onRedirect ? <button type="button" className={styles.other} onClick={onRedirect} disabled={locked}>{e("Other way to sign in with Google")}</button> : null}
  </div>;
}

/** Google's standard "G" (four colours, unaltered), as the branding guidelines require on a custom button. */
function GoogleG() {
  return <svg width="18" height="18" viewBox="0 0 48 48" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>;
}
