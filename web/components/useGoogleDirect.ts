"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { completeGoogleSignIn } from "@/app/google-signin-actions";
import { googleWebClientId } from "@/lib/auth/google-identity";
import {
  GOOGLE_OWN_ORIGIN, createGoogleOwnDomain, googlePendingStorage, googleSignInPlan, isStandaloneDisplay, type GooglePhase,
} from "@/lib/auth/google-own-domain";
import { createGoogleSheet, googleSheetSupported } from "@/lib/auth/google-sheet";
import { markSignInPending } from "@/lib/entry-toast";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";

const noSubscription = () => () => {};
/** Wherever Sign in itself runs Option B (lib/auth/google-own-domain): the canonical origin with a Google client and
 *  Supabase, in a computer's browser, Chrome on Android, Safari on iPhone and iPad, or the home-screen app. An in-app
 *  browser (Instagram, TikTok, WhatsApp), where Google refuses to sign in, and any other origin get Sign in from the
 *  caller, with its Open in browser help. */
const browserDirect = () => Boolean(googleWebClientId()) && !isLocalPreview && supabaseConfigured() && googleSignInPlan({
  userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, origin: window.location.origin, standalone: isStandaloneDisplay(window),
}, GOOGLE_OWN_ORIGIN).own !== null;
const serverDirect = () => false;
const browserSheet = () => googleSheetSupported(window);
const serverSheet = () => false;

/**
 * Continue with Google straight from the welcome, the Quick donate gate and Home's guest card, with no Sign in page
 * between: on a computer since 19 Dec 2026 (Farrel: "yang di web version login with google gausah pindah halaman
 * lagi"), on a phone too since Welcome A (Ariq, 20 Dec 2026: one tap, as on a laptop). Chrome's own account list over
 * this page where Chrome has it (lib/auth/google-sheet: a computer and Android), else Google full page in this tab, back
 * through /auth/google/callback (Option B "redirect": iPhone Safari), never a popup window. Once signed in, the same
 * post-login steps as Sign in run and the destination replaces the page. `start` returns false where it cannot run (an
 * in-app browser, another origin, nothing ready yet): the caller then opens Sign in, where email also is. A failure
 * after Google answered opens Sign in with its error.
 */
export function useGoogleDirect(): { start(next: string): boolean; phase: GooglePhase } {
  const router = useRouter();
  const direct = useSyncExternalStore(noSubscription, browserDirect, serverDirect);
  const sheetOn = useSyncExternalStore(noSubscription, browserSheet, serverSheet) && direct;
  const ownControl = useRef<ReturnType<typeof createGoogleOwnDomain> | null>(null);
  const sheetControl = useRef<ReturnType<typeof createGoogleSheet> | null>(null);
  const asked = useRef("/");
  const [phase, setPhase] = useState<GooglePhase>("idle");

  // As Sign in leaves: the callback's post-login steps on the server, then the destination replaces this page.
  const leave = useCallback(async (next: string, by: string | null) => {
    const result = await completeGoogleSignIn(next);
    if (!result.ok) throw new Error("Sign-in could not be completed");
    markSignInPending(by);
    window.location.replace(result.destination);
  }, []);
  const failed = useCallback(() => router.push(`/signin?error=oauth&next=${encodeURIComponent(asked.current)}`), [router]);

  // Google full page in this tab: the attempt (state and nonce) is ready before the button can be pressed.
  useEffect(() => {
    if (!direct) return;
    let alive = true;
    const own = createGoogleOwnDomain({ clientId: googleWebClientId(), mode: "redirect", ownOrigin: GOOGLE_OWN_ORIGIN }, { win: window, storage: googlePendingStorage(window) }, {
      async hasSession() {
        const { data } = await createSupabaseBrowser().auth.getSession();
        return !!data.session && data.session.user.is_anonymous !== true;
      },
      complete: leave,
      onPhase(value) { if (alive) setPhase(value); },
      onError() { if (alive) failed(); },
    });
    ownControl.current = own;
    void own.prepare();
    return () => { alive = false; own.dispose(); if (ownControl.current === own) ownControl.current = null; };
  }, [direct, leave, failed]);

  // Chrome's account list: its nonce is ready before the button can be pressed; leaving the page closes it.
  useEffect(() => {
    if (!sheetOn) return;
    let alive = true;
    const sheet = createGoogleSheet({ clientId: googleWebClientId(), origin: window.location.origin }, { credentials: navigator.credentials }, {
      async exchange(token, rawNonce) {
        const { error } = await createSupabaseBrowser().auth.signInWithIdToken({ provider: "google", token, nonce: rawNonce });
        if (error) throw Object.assign(new Error("Google sign-in was not accepted"), { name: `Supabase_${error.code ?? error.name}` });
        await leave(asked.current, null).catch(() => { throw Object.assign(new Error("Sign-in could not be completed"), { name: "Complete" }); });
      },
      onPhase(value) { if (alive) setPhase(value); },
      // window.reportError reaches the page error log (components/ErrorReporter) like any uncaught error.
      log(reason) { try { window.reportError(new Error(reason)); } catch { /* Never an error of its own. */ } },
    });
    sheetControl.current = sheet;
    void sheet.prepare();
    return () => { alive = false; sheet.dispose(); if (sheetControl.current === sheet) sheetControl.current = null; };
  }, [sheetOn, leave]);

  const own = useCallback((next: string) => {
    const result = ownControl.current?.start(next, null);
    return result === "redirect" || result === "popup";
  }, []);
  // Inside the click, with no await before the account list: it needs the user's activation. A list Chrome refuses at
  // once goes on to Google's page; a closed list leaves the button as it was, and the next tap asks again or goes to
  // Google's page (lib/auth/google-sheet).
  const start = useCallback((next: string) => {
    asked.current = next;
    const sheet = sheetControl.current;
    if (!sheet?.ready()) return own(next);
    void sheet.run().then((outcome) => { if (outcome === "page-now" && !own(next)) failed(); });
    return true;
  }, [own, failed]);
  return { start, phase };
}
