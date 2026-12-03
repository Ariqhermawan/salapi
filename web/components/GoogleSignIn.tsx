"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useT } from "@/components/I18nProvider";
import { entryCopy } from "@/lib/i18n/home-entry";
import { markSignInPending } from "@/lib/entry-toast";
import { isAdminHost } from "@/lib/admin-host";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser, type SupabaseBrowserConfig } from "@/lib/supabase/client";
import { completeGoogleSignIn } from "@/app/google-signin-actions";
import { GIS_SCRIPT_SRC, createGoogleButton, gisLocale, googleSignInPath, googleWebClientId, loadGoogleIdentity } from "@/lib/auth/google-identity";
import styles from "./GoogleSignIn.module.css";

export type GoogleSignInConfig = { clientId: string; supabase?: SupabaseBrowserConfig };

/** Sign in with Google on this page, or null: then the screen keeps today's redirect button exactly. */
export function googleSignInConfig(): GoogleSignInConfig | null {
  const clientId = googleWebClientId();
  return clientId && !isLocalPreview && supabaseConfigured() ? { clientId } : null;
}

type Path = "pending" | "admin" | ReturnType<typeof googleSignInPath>;
const noSubscription = () => () => {};
// The admin host keeps the redirect flow: it always asks which account (prompt=select_account), and its origin
// need not be listed on the Google client.
const browserPath = (): Path => isAdminHost(window.location.hostname) ? "admin" : googleSignInPath(navigator.userAgent, navigator.maxTouchPoints);
const serverPath = (): Path => "pending";

type Props = {
  config: GoogleSignInConfig;
  /** The requested destination. The server action applies the callback's open-redirect guard to it. */
  next: string;
  variant: "signin" | "home";
  /** Today's control, shown where this path cannot run (iOS/WebKit, in-app browsers, GIS blocked or too slow). */
  fallback: ReactNode;
  /** The redirect flow, offered under the button for blocked popups and other trouble. */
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
 */
export default function GoogleSignIn({ config, next, variant, fallback, onRedirect, onError, onBusyChange, disabled = false, invitedBy = null, className }: Props) {
  const { t, locale } = useT();
  const e = (phrase: Parameters<typeof entryCopy>[1]) => entryCopy(locale, phrase);
  const path = useSyncExternalStore(noSubscription, browserPath, serverPath);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [busy, setBusy] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  // The latest props for a callback GIS holds across renders.
  const latest = useRef({ next, invitedBy, onError, onBusyChange, failed: t("signin.oauthError") });
  useEffect(() => { latest.current = { next, invitedBy, onError, onBusyChange, failed: t("signin.oauthError") }; });

  const { clientId, supabase } = config;
  useEffect(() => {
    const container = slot.current;
    if (path !== "identity" || !container) return;
    let alive = true;
    let button: ReturnType<typeof createGoogleButton> | null = null;
    // `hl` sets the language of Google's own sheet and popup; renderButton's locale sets the button's.
    loadGoogleIdentity(window, `${GIS_SCRIPT_SRC}?hl=${gisLocale(locale)}`).then((api) => {
      if (!alive) return;
      button = createGoogleButton(api, container, {
        clientId, locale: gisLocale(locale), width: variant === "signin" ? container.clientWidth : undefined,
      }, {
        async exchange(token, rawNonce) {
          const auth = createSupabaseBrowser(supabase).auth;
          const { error } = await auth.signInWithIdToken({ provider: "google", token, nonce: rawNonce });
          if (error) throw new Error("Google sign-in was not accepted");
          const result = await completeGoogleSignIn(latest.current.next);
          if (!result.ok) throw new Error("Sign-in could not be completed");
          markSignInPending(latest.current.invitedBy);
          // A full navigation makes server-rendered wallet and role data use the new session cookies. Replaced,
          // not pushed: Back from the destination returns to where Sign in was opened from. The public root embeds
          // the app in its phone frame, so "/" replaces the top window (as the redirect flow's return does).
          const top = window.top && window.top !== window.self && result.destination === "/" ? window.top : window;
          top.location.replace(result.destination);
        },
        onBusy(value) { if (alive) setBusy(value); latest.current.onBusyChange?.(value); },
        // Friendly and localized; provider codes and the token never reach the screen or a log.
        onError() { latest.current.onError(latest.current.failed); },
      });
      return button.render().then((drawn) => { if (alive && drawn) setStatus("ready"); });
    }).catch(() => { if (alive) setStatus("unavailable"); });
    return () => { alive = false; button?.dispose(); };
  }, [path, clientId, supabase, locale, variant]);

  if (path === "admin" || path === "redirect" || status === "unavailable") return <>{fallback}</>;
  // Google refuses sign-in inside app browsers and WebViews. Sign in says so; Home's link leads there.
  if (path === "in-app") return variant === "signin" ? <>
    <p className={styles.hint} role="note">{e("Google sign-in doesn't work in this app's browser. Open Salapi in Chrome or Safari.")}</p>
    {fallback}
  </> : <>{fallback}</>;

  const locked = busy || disabled;
  return <div className={`${styles.root}${className ? ` ${className}` : ""}`} data-variant={variant} data-google-signin={busy ? "busy" : status}>
    <div className={styles.slot}>
      {/* GIS draws its button (an iframe, keyboard-focusable) in here; React never renders children into it. */}
      <div ref={slot} className={styles.button} inert={locked || status !== "ready" || undefined} aria-hidden={status !== "ready" || undefined} />
      {busy ? <span className={styles.cover} role="status" aria-live="polite"><span className={styles.spinner} aria-hidden="true" />{e("Signing you in…")}</span>
        : status !== "ready" ? <span className={styles.cover} role="status" aria-label={e("Loading Google sign-in…")}><span className={styles.spinner} aria-hidden="true" />{t("signin.google")}</span>
          : null}
    </div>
    {onRedirect ? <button type="button" className={styles.other} onClick={onRedirect} disabled={locked}>{e("Other way to sign in with Google")}</button> : null}
  </div>;
}
