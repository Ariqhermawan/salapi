"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { completeGoogleSignIn } from "@/app/google-signin-actions";
import { googleWebClientId } from "@/lib/auth/google-identity";
import {
  GOOGLE_OWN_ORIGIN, createGoogleOwnDomain, googlePendingStorage, googleSignInPlan, isStandaloneDisplay, type GooglePhase,
} from "@/lib/auth/google-own-domain";
import { GOOGLE_SHEET_SLOW_MS, createGoogleSheet, googleSheetSupported } from "@/lib/auth/google-sheet";
import { markSignInPending } from "@/lib/entry-toast";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import type { GoogleSignInConfig } from "@/components/GoogleSignIn";

const noSubscription = () => () => {};
/** Wherever Sign in itself runs Option B (lib/auth/google-own-domain): the canonical origin with a Google client and
 *  Supabase, in a computer's browser, Chrome on Android, Safari on iPhone and iPad, or the home-screen app. An in-app
 *  browser (Instagram, TikTok, WhatsApp), where Google refuses to sign in, and any other origin get Sign in from the
 *  caller, with its Open in browser help. */
const ownPlan = (ownOrigin: string) => googleSignInPlan({
  userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, origin: window.location.origin, standalone: isStandaloneDisplay(window),
}, ownOrigin).own !== null;
const browserDirect = () => Boolean(googleWebClientId()) && !isLocalPreview && supabaseConfigured() && ownPlan(GOOGLE_OWN_ORIGIN);
const serverDirect = () => false;
const browserSheet = () => googleSheetSupported(window);
const serverSheet = () => false;

/** Sign in itself, whose computer layout is the welcome (components/screens/SignInScreen, 23 Dec 2026). There is no Sign in
 *  page to go on to from there, so what cannot run or fails is handed back to it instead of opening /signin again. */
export type GoogleAtSignIn = {
  /** Who invited the person, for the "Signed in" toast. */
  invitedBy: string | null;
  /** The development and CI harness's Google (lib/server/e2eHarness.ts); null in production. */
  harness: GoogleSignInConfig | null;
  /** Sign in's Supabase redirect: where Google cannot open from here. */
  redirect(next: string): void;
  /** Google answered and the sign-in did not finish. */
  failed(next: string): void;
};

/**
 * Continue with Google straight from the welcome, the Quick donate gate and Home's guest card, with no Sign in page
 * between: on a computer since 19 Dec 2026 (Farrel: "yang di web version login with google gausah pindah halaman
 * lagi"), on a phone too since Welcome A (Ariq, 20 Dec 2026: one tap, as on a laptop). Chrome's own account list over
 * this page where Chrome has it (lib/auth/google-sheet: a computer and Android), else Google full page in this tab, back
 * through /auth/google/callback (Option B "redirect": iPhone Safari), never a popup window. Once signed in, the same
 * post-login steps as Sign in run and the destination replaces the page. `start` returns false where it cannot run (an
 * in-app browser, another origin, nothing ready yet): the caller then opens Sign in. A failure
 * after Google answered opens Sign in with its error. On Sign in itself (`at`) neither opens anything: both go to `at`,
 * and `start` is always true. `left` is what Chrome's list left to say there, as Sign in's own button says it
 * (GoogleSignIn): closed once ("again"), closed twice or failed ("page"), or asked 5 s ago with no answer ("slow");
 * `other` is then the way past it, Google's page.
 */
export function useGoogleDirect(at?: GoogleAtSignIn): {
  start(next: string): boolean; phase: GooglePhase; left: "slow" | "again" | "page" | null; other(): void;
} {
  const router = useRouter();
  const harness = at?.harness ?? null;
  const clientId = harness?.clientId ?? googleWebClientId();
  const ownOrigin = harness?.ownOrigin ?? GOOGLE_OWN_ORIGIN;
  const supabase = harness?.supabase;
  const direct = useSyncExternalStore(noSubscription, harness ? () => ownPlan(ownOrigin) : browserDirect, serverDirect);
  const sheetOn = useSyncExternalStore(noSubscription, browserSheet, serverSheet) && direct;
  const ownControl = useRef<ReturnType<typeof createGoogleOwnDomain> | null>(null);
  const sheetControl = useRef<ReturnType<typeof createGoogleSheet> | null>(null);
  const asked = useRef("/");
  const [phase, setPhase] = useState<GooglePhase>("idle");
  const [left, setLeft] = useState<"slow" | "again" | "page" | null>(null);
  // The latest `at` for callbacks held across renders.
  const atNow = useRef(at);
  useEffect(() => { atNow.current = at; });

  // As Sign in leaves: the callback's post-login steps on the server, then the destination replaces this page.
  const leave = useCallback(async (next: string, by: string | null) => {
    const result = await completeGoogleSignIn(next);
    if (!result.ok) throw new Error("Sign-in could not be completed");
    markSignInPending(by);
    window.location.replace(result.destination);
  }, []);
  const failed = useCallback(() => {
    if (atNow.current) atNow.current.failed(asked.current);
    else router.push(`/signin?error=oauth&next=${encodeURIComponent(asked.current)}`);
  }, [router]);

  // Google full page in this tab: the attempt (state and nonce) is ready before the button can be pressed.
  useEffect(() => {
    if (!direct) return;
    let alive = true;
    const own = createGoogleOwnDomain({ clientId, mode: "redirect", ownOrigin }, { win: window, storage: googlePendingStorage(window) }, {
      async hasSession() {
        const { data } = await createSupabaseBrowser(supabase).auth.getSession();
        return !!data.session && data.session.user.is_anonymous !== true;
      },
      complete: leave,
      onPhase(value) { if (alive) setPhase(value); },
      onError() { if (alive) failed(); },
    });
    ownControl.current = own;
    void own.prepare();
    return () => { alive = false; own.dispose(); if (ownControl.current === own) ownControl.current = null; };
  }, [direct, clientId, ownOrigin, supabase, leave, failed]);

  // Chrome's account list: its nonce is ready before the button can be pressed; leaving the page closes it.
  useEffect(() => {
    if (!sheetOn) return;
    let alive = true;
    const sheet = createGoogleSheet({ clientId, origin: window.location.origin }, { credentials: navigator.credentials }, {
      async exchange(token, rawNonce) {
        const { error } = await createSupabaseBrowser(supabase).auth.signInWithIdToken({ provider: "google", token, nonce: rawNonce });
        if (error) throw Object.assign(new Error("Google sign-in was not accepted"), { name: `Supabase_${error.code ?? error.name}` });
        await leave(asked.current, atNow.current?.invitedBy ?? null).catch(() => { throw Object.assign(new Error("Sign-in could not be completed"), { name: "Complete" }); });
      },
      onPhase(value) { if (alive) setPhase(value); },
      // window.reportError reaches the page error log (components/ErrorReporter) like any uncaught error.
      log(reason) { try { window.reportError(new Error(reason)); } catch { /* Never an error of its own. */ } },
    });
    sheetControl.current = sheet;
    void sheet.prepare();
    return () => { alive = false; sheet.dispose(); if (sheetControl.current === sheet) sheetControl.current = null; };
  }, [sheetOn, clientId, supabase, leave]);

  const own = useCallback((next: string) => {
    setLeft(null); // Past Chrome's list: what fails from here on is said instead of what the list left.
    const result = ownControl.current?.start(next, atNow.current?.invitedBy ?? null);
    if (result === "redirect" || result === "popup") return true;
    atNow.current?.redirect(next);
    return !!atNow.current;
  }, []);
  // Inside the click, with no await before the account list: it needs the user's activation. A list Chrome refuses at
  // once goes on to Google's page; a closed list leaves the button as it was, and the next tap asks again or goes to
  // Google's page (lib/auth/google-sheet).
  const start = useCallback((next: string) => {
    asked.current = next;
    const sheet = sheetControl.current;
    if (!sheet?.ready()) return own(next);
    const slow = setTimeout(() => setLeft("slow"), GOOGLE_SHEET_SLOW_MS);
    void sheet.run().then((outcome) => {
      clearTimeout(slow);
      setLeft(outcome === "again" || outcome === "page" ? outcome : null);
      if (outcome === "page-now" && !own(next)) failed();
    });
    return true;
  }, [own, failed]);
  // A list still on its way gives up its place; the page it was asked for goes with it.
  const other = useCallback(() => {
    sheetControl.current?.skip();
    own(asked.current);
  }, [own]);
  return { start, phase, left, other };
}
