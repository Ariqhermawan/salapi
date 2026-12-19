"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { completeGoogleSignIn } from "@/app/google-signin-actions";
import { googleWebClientId } from "@/lib/auth/google-identity";
import {
  GOOGLE_OWN_ORIGIN, createGoogleOwnDomain, googlePendingStorage, googleSignInPlan, isStandaloneDisplay, type GooglePhase,
} from "@/lib/auth/google-own-domain";
import { markSignInPending } from "@/lib/entry-toast";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";

const noSubscription = () => () => {};
/** Google's popup from this page: only where Sign in itself would open it (a computer on the canonical origin, Option B
 *  "popup" in lib/auth/google-own-domain), with a Google client and Supabase. Anywhere else the caller opens Sign in. */
const browserPopup = () => Boolean(googleWebClientId()) && !isLocalPreview && supabaseConfigured() && googleSignInPlan({
  userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, origin: window.location.origin, standalone: isStandaloneDisplay(window),
}, GOOGLE_OWN_ORIGIN).own === "popup";
const serverPopup = () => false;

/**
 * Continue with Google straight from the welcome and the Quick donate gate on a computer (Farrel, 19 Dec 2026: "yang di
 * web version login with google gausah pindah halaman lagi"): Google opens in its popup over this page, as on Sign in
 * (components/GoogleSignIn, Option B), and once signed in the same post-login steps run and the destination replaces
 * the page. `start` returns false where it cannot run (a phone, another origin, the attempt not ready yet): the caller
 * then opens Sign in as before. A failure after Google opens Sign in with its error, so the person can try again there.
 */
export function useGoogleDirect(): { start(next: string): boolean; phase: GooglePhase } {
  const router = useRouter();
  const popup = useSyncExternalStore(noSubscription, browserPopup, serverPopup);
  const control = useRef<ReturnType<typeof createGoogleOwnDomain> | null>(null);
  const asked = useRef("/");
  const [phase, setPhase] = useState<GooglePhase>("idle");

  useEffect(() => {
    if (!popup) return;
    let alive = true;
    const own = createGoogleOwnDomain({ clientId: googleWebClientId(), mode: "popup", ownOrigin: GOOGLE_OWN_ORIGIN }, { win: window, storage: googlePendingStorage(window) }, {
      async hasSession() {
        const { data } = await createSupabaseBrowser().auth.getSession();
        return !!data.session && data.session.user.is_anonymous !== true;
      },
      // As Sign in leaves: the callback's post-login steps on the server, then the destination replaces this page.
      async complete(next, by) {
        const result = await completeGoogleSignIn(next);
        if (!result.ok) throw new Error("Sign-in could not be completed");
        markSignInPending(by);
        window.location.replace(result.destination);
      },
      onPhase(value) { if (alive) setPhase(value); },
      onError() { if (alive) router.push(`/signin?error=oauth&next=${encodeURIComponent(asked.current)}`); },
    });
    control.current = own;
    void own.prepare();
    return () => { alive = false; own.dispose(); if (control.current === own) control.current = null; };
  }, [popup, router]);

  // Inside the click, with no await before window.open: the popup needs the user's activation.
  const start = useCallback((next: string) => {
    asked.current = next;
    const result = control.current?.start(next, null);
    return result === "popup" || result === "redirect";
  }, []);
  return { start, phase };
}
