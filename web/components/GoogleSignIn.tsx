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
import { whenScreenSettled } from "@/lib/ui/screen-settled";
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

type Button = "pending" | ReturnType<typeof googleSignInPlan>["button"];
type Own = "none" | NonNullable<ReturnType<typeof googleSignInPlan>["own"]>;
const noSubscription = () => () => {};
// The admin host keeps the redirect flow: it always asks which account (prompt=select_account), and its origin
// need not be listed on the Google client. Option B runs only on the canonical origin (googleSignInPlan).
const browserPlan = (ownOrigin: string) => googleSignInPlan({
  userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, origin: window.location.origin, standalone: isStandaloneDisplay(window),
}, ownOrigin);
const serverButton = (): Button => "pending";
const serverOwn = (): Own => "none";

type Props = {
  config: GoogleSignInConfig;
  /** The requested destination. The server action applies the callback's open-redirect guard to it. */
  next: string;
  variant: "signin" | "home";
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
 * On Sign in at the canonical origin, Salapi's own button (Option B, lib/auth/google-own-domain) takes over where GIS
 * cannot run (iPhone and iPad, GIS blocked) and behind "Other way to sign in with Google": Google's screen names
 * salapi.app. On iPhone and iPad (every iOS browser and the home-screen app) and other phones, Google opens full page in
 * this tab and /auth/google/callback signs in, finishes and replaces itself with the destination. On desktop the page
 * stays while Google opens in a popup window; the callback tells this page "done" and this page finishes as below.
 */
export default function GoogleSignIn({ config, next, variant, fallback, onRedirect, onError, onBusyChange, disabled = false, invitedBy = null, className }: Props) {
  const { t, locale } = useT();
  const e = (phrase: Parameters<typeof entryCopy>[1]) => entryCopy(locale, phrase);
  const { clientId, supabase, ownOrigin = GOOGLE_OWN_ORIGIN } = config;
  const button = useSyncExternalStore(noSubscription, () => browserPlan(ownOrigin).button, serverButton);
  const own = useSyncExternalStore(noSubscription, (): Own => browserPlan(ownOrigin).own ?? "none", serverOwn);
  // Option B belongs to Sign in; Home's card leads there.
  const ownMode = variant === "signin" && own !== "none" ? own : null;
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<GooglePhase>("idle");
  const [ownReady, setOwnReady] = useState(false);
  const ownControl = useRef<ReturnType<typeof createGoogleOwnDomain> | null>(null);
  // Sign in loads Google's script (~100 KB) at once: it is the page's purpose. Anywhere else (Home's guest card) the
  // script waits until the screen's own data has settled, or until the person reaches for the button, so it never
  // competes with the screen's reads; until it has drawn its button, today's redirect link is the control.
  const deferred = variant !== "signin";
  const [armed, setArmed] = useState(!deferred);
  const arm = useCallback(() => setArmed(true), []);
  const slot = useRef<HTMLDivElement>(null);
  // The latest props for a callback GIS holds across renders.
  const latest = useRef({ next, invitedBy, onError, onBusyChange, failed: t("signin.oauthError") });
  useEffect(() => { latest.current = { next, invitedBy, onError, onBusyChange, failed: t("signin.oauthError") }; });

  useEffect(() => {
    if (!deferred || armed || button !== "identity") return;
    return whenScreenSettled(arm);
  }, [deferred, armed, button, arm]);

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
    const result = ownControl.current?.start(latest.current.next, latest.current.invitedBy);
    // Storage blocked: the state cannot be checked on return, so the Supabase redirect is the last resort.
    if (result === "unavailable") onRedirect?.();
  };

  useEffect(() => {
    const container = slot.current;
    if (button !== "identity" || !container || !armed) return;
    let alive = true;
    let gisButton: ReturnType<typeof createGoogleButton> | null = null;
    // `hl` sets the language of Google's own sheet and popup; renderButton's locale sets the button's.
    loadGoogleIdentity(window, `${GIS_SCRIPT_SRC}?hl=${gisLocale(locale)}`).then((api) => {
      if (!alive) return;
      gisButton = createGoogleButton(api, container, {
        clientId, locale: gisLocale(locale), width: variant === "signin" ? container.clientWidth : undefined,
      }, {
        async exchange(token, rawNonce) {
          const auth = createSupabaseBrowser(supabase).auth;
          const { error } = await auth.signInWithIdToken({ provider: "google", token, nonce: rawNonce });
          if (error) throw new Error("Google sign-in was not accepted");
          await leave(latest.current.next, latest.current.invitedBy);
        },
        onBusy(value) { if (alive) setBusy(value); latest.current.onBusyChange?.(value); },
        // Friendly and localized; provider codes and the token never reach the screen or a log.
        onError() { latest.current.onError(latest.current.failed); },
      });
      return gisButton.render().then((drawn) => { if (alive && drawn) setStatus("ready"); });
    }).catch(() => { if (alive) setStatus("unavailable"); });
    return () => { alive = false; gisButton?.dispose(); };
  }, [button, clientId, supabase, locale, variant, armed, leave]);

  const locked = busy || disabled;
  // Salapi's own button, drawn to Google's branding rules (guide section 11): the standard four-colour G on white,
  // white pill with a #747775 outline (#131314 and #8E918F in dark), "Continue with Google", 44px tall.
  const ownRoot = ownMode ? <div className={`${styles.root}${className ? ` ${className}` : ""}`} data-variant={variant} data-google-signin={busy ? "busy" : "own"}>
    <button type="button" className={styles.own} onClick={startOwn} disabled={locked || !ownReady} aria-busy={busy || !ownReady || undefined}>
      <span className={styles.gField} aria-hidden="true">{busy || !ownReady ? <span className={styles.ownSpinner} /> : <GoogleG />}</span>
      <span className={styles.ownLabel}>{phase === "signing" ? e("Signing you in…") : phase === "opening" ? e("Opening Google…") : t("signin.google")}</span>
    </button>
  </div> : null;

  if (button === "own") return ownRoot ?? <>{fallback}</>;
  if (button === "fallback") return <>{fallback}</>;
  // Google refuses sign-in inside app browsers and WebViews. Sign in says so; Home's link leads there.
  if (button === "in-app") return variant === "signin" ? <>
    <p className={styles.hint} role="note">{e("Google sign-in doesn't work in this app's browser. Open Salapi in Chrome or Safari.")}</p>
    {fallback}
  </> : <>{fallback}</>;
  // GIS blocked or too slow: Option B on the canonical origin, today's control elsewhere.
  if (status === "unavailable") return ownRoot ?? <>{fallback}</>;

  // Away from Sign in, the button is drawn off-stage until it is ready, in the element that then takes the link's place
  // (so it is never redrawn), and today's redirect link stays the visible control meanwhile.
  const offstage = deferred && status !== "ready";
  const root = <div className={`${styles.root}${className ? ` ${className}` : ""}`} data-variant={variant} data-google-signin={busy ? "busy" : status}
    data-offstage={offstage || undefined} aria-hidden={offstage || undefined}>
    <div className={styles.slot}>
      {/* GIS draws its button (an iframe, keyboard-focusable) in here; React never renders children into it. */}
      <div ref={slot} className={styles.button} inert={locked || status !== "ready" || undefined} aria-hidden={status !== "ready" || undefined} />
      {busy ? <span className={styles.cover} role="status" aria-live="polite"><span className={styles.spinner} aria-hidden="true" />{phase === "opening" ? e("Opening Google…") : e("Signing you in…")}</span>
        : status !== "ready" && !deferred ? <span className={styles.cover} role="status" aria-label={e("Loading Google sign-in…")}><span className={styles.spinner} aria-hidden="true" />{t("signin.google")}</span>
          : null}
    </div>
    {onRedirect || ownMode ? <button type="button" className={styles.other} onClick={ownMode ? startOwn : onRedirect} disabled={locked || (!!ownMode && !ownReady)}>
      {e("Other way to sign in with Google")}</button> : null}
  </div>;
  if (!deferred) return root;
  // Pointer or focus on the link starts the script at once (a tap still follows the link: the redirect flow).
  return <span className={styles.gate} onPointerOver={arm} onPointerDown={arm} onFocus={arm}>
    {offstage ? fallback : null}
    {armed ? root : null}
  </span>;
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
