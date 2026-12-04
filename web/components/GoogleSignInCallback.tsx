"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import Image from "next/image";
import { useT } from "@/components/I18nProvider";
import { entryCopy } from "@/lib/i18n/home-entry";
import { markSignInPending } from "@/lib/entry-toast";
import { createSupabaseBrowser, type SupabaseBrowserConfig } from "@/lib/supabase/client";
import { completeGoogleSignIn } from "@/app/google-signin-actions";
import {
  announceGoogleResult, claimGoogleResult, finishGoogleReturn, googlePendingStorage, googleSignal, saveGoogleResult, takeGoogleReturnFragment,
  type GoogleOutcome, type GooglePending,
} from "@/lib/auth/google-own-domain";
import styles from "./GoogleSignInCallback.module.css";

type View = "working" | "signed-in" | "cancelled" | "failed" | "unknown" | "handed-over";

/**
 * /auth/google/callback: Google's answer to Salapi's own button (Option B). It signs in only for the attempt this
 * browser started (matching state, at most 15 minutes old), handing the ID token to signInWithIdToken on the cookie
 * client and nowhere else. In a popup it stores the outcome for the Sign in page and tells it (never the token), then
 * closes; full page, it runs the post-login steps and replaces itself with the destination, so Back never shows Sign
 * in or this URL.
 */
export default function GoogleSignInCallback({ ownOrigin, supabase }: { ownOrigin: string; supabase?: SupabaseBrowserConfig }) {
  const { t, locale } = useT();
  const e = (phrase: Parameters<typeof entryCopy>[1]) => entryCopy(locale, phrase);
  const [view, setView] = useState<View>("working");
  const [popup, setPopup] = useState(false);
  const [back, setBack] = useState("/signin");
  const attempt = useRef<GooglePending | null>(null);
  const ran = useRef(false);

  // Full page: the post-login steps the Sign in page would run, then the destination replaces this page.
  const continueHere = useCallback(async (pending: GooglePending) => {
    setView("working");
    const result = await completeGoogleSignIn(pending.next).catch(() => ({ ok: false as const }));
    if (!result.ok) { setView("failed"); return; }
    markSignInPending(pending.by);
    window.location.replace(result.destination);
  }, []);

  useEffect(() => {
    // Once per page: the fragment can be read once, and the record is one-time.
    if (ran.current) return;
    ran.current = true;
    const fragment = takeGoogleReturnFragment(window);
    void (async () => {
      let outcome: GoogleOutcome = { kind: "unknown" };
      try {
        // Only the origin Google returns to; anywhere else no attempt of ours can be waiting.
        if (window.location.origin === ownOrigin) outcome = await finishGoogleReturn({
          fragment,
          storage: googlePendingStorage(window),
          async signIn(token, rawNonce) {
            const { error } = await createSupabaseBrowser(supabase).auth.signInWithIdToken({ provider: "google", token, nonce: rawNonce });
            return !error;
          },
        });
      } catch { outcome = { kind: "unknown" }; }
      if (outcome.kind === "unknown") { setView("unknown"); return; }
      const pending = outcome.pending;
      attempt.current = pending;
      const signin = `/signin?next=${encodeURIComponent(pending?.next ?? "/app")}`;
      setBack(signin);
      if (pending?.mode === "popup") {
        // The Sign in page finishes; this window only reports and closes. The stored result (no token) lets a Sign in
        // tab that missed the signal, or was reloaded meanwhile, finish on return; whoever claims it finishes, once.
        setPopup(true);
        saveGoogleResult(googlePendingStorage(window), { state: pending.state, outcome: outcome.kind, next: pending.next, by: pending.by, ts: Date.now() });
        announceGoogleResult(window, ownOrigin, googleSignal(outcome.kind === "signed-in" ? "done" : outcome.kind, pending.state));
        setView(outcome.kind);
        try { window.close(); } catch { /* Shown with a way back instead. */ }
        return;
      }
      if (outcome.kind === "signed-in") {
        await continueHere(outcome.pending);
        return;
      }
      if (outcome.kind === "cancelled") {
        // Not an error: back to Sign in, quietly.
        setView("cancelled");
        window.location.replace(signin);
        return;
      }
      setView("failed");
    })();
  }, [ownOrigin, supabase, continueHere]);

  // A popup that could not close itself: close on the press. If it still cannot, carry on in this window only when no
  // Sign in tab claimed the stored result (it was closed or never heard); otherwise that tab has it in hand.
  function leavePopup() {
    try { window.close(); } catch { /* Carry on below. */ }
    window.setTimeout(() => {
      if (window.closed) return;
      const pending = attempt.current;
      const unclaimed = pending ? claimGoogleResult(googlePendingStorage(window), pending.state) : null;
      if (!unclaimed) { setView("handed-over"); return; }
      if (unclaimed.outcome === "signed-in" && pending) void continueHere(pending);
      else window.location.replace(back);
    }, 300);
  }

  // Full page: replace this entry, so Back from Sign in never reopens the callback.
  function backToSignIn(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    window.location.replace(back);
  }

  return (
    <div className={styles.screen} data-google-callback={view}>
      <header className={styles.brand}>
        <Image src="/salapi-mark-prototype.svg" alt="" width={28} height={28} priority />
        <span className={styles.wordmark}>Salapi<span>.</span></span>
      </header>
      <section className={styles.middle}>
        {view === "working" ? <p className={styles.status} role="status" aria-live="polite"><span className={styles.spinner} aria-hidden="true" />{e("Signing you in…")}</p> : null}
        {view === "signed-in" ? <>
          <h1 className={styles.title} role="status">{e("Signed in — return to Salapi")}</h1>
          <button type="button" className={styles.action} onClick={leavePopup}>{e("Return to Salapi")}</button>
        </> : null}
        {view === "cancelled" ? <>
          <h1 className={styles.title} role="status">{e("Sign-in cancelled")}</h1>
          {popup ? <button type="button" className={styles.action} onClick={leavePopup}>{e("Return to Salapi")}</button> : null}
        </> : null}
        {view === "failed" || view === "unknown" ? <>
          <p className={styles.alert} role="alert">{view === "failed" ? t("signin.oauthError") : e("This sign-in request wasn't recognized. Start again from Salapi.")}</p>
          {popup ? <button type="button" className={styles.action} onClick={leavePopup}>{e("Back to sign in")}</button>
            : <a className={styles.action} href={back} onClick={backToSignIn}>{e("Back to sign in")}</a>}
        </> : null}
        {view === "handed-over" ? <h1 className={styles.title} role="status">{e("You can close this tab and return to Salapi.")}</h1> : null}
      </section>
    </div>
  );
}
