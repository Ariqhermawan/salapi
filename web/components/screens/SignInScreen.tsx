"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { RiGoogleFill, RiUserAddLine } from "@remixicon/react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { useT } from "@/components/I18nProvider";
import { entryCopy } from "@/lib/i18n/home-entry";
import { markSignInPending } from "@/lib/entry-toast";
import { useGoBack } from "@/lib/ui/useGoBack";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { isAdminHost } from "@/lib/admin-host";
import { isLocalPreview } from "@/lib/local-preview";
import { initializeWallet } from "@/app/wallet-setup-actions";
import { applySignInReferral } from "@/app/referral-actions";
import { signupReturnPath } from "@/lib/referral";
import GoogleSignIn, { googleSignInConfig, type GoogleSignInConfig } from "@/components/GoogleSignIn";
import { useWebLayoutShown } from "@/components/WebView";
import WebSignInStage from "@/components/web/WebSignInStage";
import styles from "./SignInPreview.module.css";

/** Figma v4.0 · 01 Sign in (source `Arrive.tsx`, `SignIn01`). Google signs in and continues to `next`;
 *  Cancel goes back to the screen the person was on (source `backOut`), never on to `next`. A referral
 *  link shows who invited the person (01b). The email path is kept for accounts that use it.
 *  With NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID set, Google signs in on this page (GoogleSignIn) and the redirect
 *  flow below stays the fallback; unset, this screen is exactly the redirect flow. */
export default function SignInScreen({ invitedBy = null, googleHarness = null }: { invitedBy?: string | null; googleHarness?: GoogleSignInConfig | null }) {
  const router = useRouter();
  const { t, locale } = useT();
  const web = useWebLayoutShown();
  const m = moneyCopy(locale);
  const e = (phrase: Parameters<typeof entryCopy>[1], vars?: Record<string, string>) => entryCopy(locale, phrase, vars);
  const cancel = useGoBack("/app");
  const searchParams = useSearchParams();
  const requestedNext = searchParams?.get("next") ?? null;
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [emailMode, setEmailMode] = useState(false);
  const submitting = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const configured = !isLocalPreview && supabaseConfigured();
  const rawNext = authRedirectPath(requestedNext);
  const adminHost = typeof window !== "undefined" && isAdminHost(window.location.hostname);
  // The public root is a marketing page with the live app embedded in its
  // phone frame. Preserve an explicit root destination for OAuth instead of
  // rewriting it to the standalone /app route.
  const next = adminHost ? rawNext : requestedNext === "/" ? "/" : safeAppFallback(rawNext);

  // If auth/callback bounced us here with ?error=oauth, surface that so the
  // user knows why they're back on this screen
  // instead of being silently dropped. Derived during render, no setState
  // inside useEffect (React 19 react-hooks/set-state-in-effect).
  const urlError =
    searchParams?.get("error") === "oauth" ? t("signin.oauthError") : null;
  const authError = submitError ?? urlError;

  // Sign-in hands over to the screen it was for: replace, so Back from there never reopens Sign in.
  const enter = () => start(() => void router.replace(next));

  async function google() {
    if (submitting.current) return;
    if (!configured) return enter();
    submitting.current = true;
    setBusy(true);
    setSubmitError(null);
    try {
      const embeddedInLanding = window.self !== window.top;
      const oauthNext = embeddedInLanding && !requestedNext && !adminHost ? "/" : next;
      // Keep the requested in-app destination in a short-lived first-party
      // cookie. The callback URL stays exact (and therefore remains on the
      // Supabase allow-list) while the path survives the external OAuth hop.
      // User-click OAuth handoff cookie; not a render-time global mutation.
      // eslint-disable-next-line react-hooks/immutability
      document.cookie = `salapi_auth_next=${encodeURIComponent(oauthNext)}; Path=/; Max-Age=600; SameSite=Lax`;
      // The app says "Signed in" (or whose link it joined with) once Google sends the person back with a session.
      if (!adminHost) markSignInPending(invitedBy);
      const supabase = createSupabaseBrowser();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // The public landing page hosts the app in a same-origin phone
          // frame. Return the provider URL and navigate the top window so the
          // OAuth flow is not trapped by the landing page's frame-src policy.
          skipBrowserRedirect: true,
          // The admin host always asks which Google account to use, so a
          // browser's default account never lands silently on "not an admin".
          ...(isAdminHost(window.location.hostname) ? { queryParams: { prompt: "select_account" } } : {}),
        },
      });
      if (error) {
        submitting.current = false;
        setBusy(false);
        setSubmitError(error.message || m("Couldn't start Google sign-in."));
      } else if (data.url) {
        const target = window.top ?? window;
        // Replace Sign in with the provider hop, so Back after returning signed in does not reopen it.
        target.location.replace(data.url);
      } else {
        submitting.current = false;
        setBusy(false);
        setSubmitError(m("Couldn't start Google sign-in."));
      }
      // success → browser is redirecting to Google
    } catch (e) {
      submitting.current = false;
      setBusy(false);
      setSubmitError(
        e instanceof Error ? e.message : m("Couldn't start Google sign-in.")
      );
    }
  }

  async function emailSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setSubmitError(null);
    const form = event.currentTarget;
    const fields = new FormData(form);
    try {
      const { data, error } = await createSupabaseBrowser().auth.signInWithPassword({
        email: String(fields.get("email") ?? "").trim(),
        password: String(fields.get("password") ?? ""),
      });
      if (error || !data.session) {
        setSubmitError(t("signin.passwordError"));
        return;
      }
      form.reset();
      if (!isAdminHost(window.location.hostname)) markSignInPending(invitedBy);
      let destination = next;
      if (!isAdminHost(window.location.hostname)) {
        destination = await applySignInReferral(next).catch(() => null) ?? signupReturnPath(next);
        const wallet = await initializeWallet().catch(() => null);
        if (!wallet?.ok) destination = `/wallet/setup?next=${encodeURIComponent(destination)}`;
      }
      // A full navigation makes server-rendered wallet/role data use the new
      // session cookies, rather than reusing an anonymous router cache entry.
      // Replaced, not pushed: Back from the destination returns to where Sign in was opened from.
      window.location.replace(destination);
    } catch {
      setSubmitError(t("signin.passwordError"));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const working = pending || busy || googleBusy;
  // On-page Google sign-in (GIS), or null for the redirect button alone. The harness is local/CI only.
  const gis = googleHarness ?? googleSignInConfig();
  const redirectButton = (
    <button type="button" className={`${styles.btn} ${configured ? styles.google : styles.primary}`} disabled={working} aria-busy={working || undefined} onClick={google}>
      {working && !emailMode ? <span className={styles.spinner} aria-hidden="true" /> : configured ? <RiGoogleFill size={18} aria-hidden="true" /> : null}
      {isLocalPreview ? m("Enter local preview") : !configured ? m("Explore demo") : busy && !emailMode ? t("signin.redirecting") : t("signin.google")}
    </button>
  );

  const screen = (
    // One page (data-one-page, app/globals.css); the email form, once opened, may scroll.
    <div className={styles.screen} data-one-page={emailMode ? undefined : ""}>
      <header className={styles.brand}>
        <Image src="/salapi-mark-prototype.svg" alt="" width={28} height={28} priority />
        <span className={styles.wordmark}>Salapi<span>.</span></span>
      </header>

      <main className={styles.middle}>
        {/* The drawing is part of the centred block, so no band is left above or under the sign-in. */}
        <Image className={styles.doodle} src="/prototype-causes/doodle-people.png" alt="" width={240} height={240} priority unoptimized data-give="" />
        <div className={styles.copy}>
          {invitedBy ? <p className={styles.invited} data-testid="signin-invited"><RiUserAddLine size={16} aria-hidden="true" />{e("@{name} invited you", { name: invitedBy })}</p> : null}
          <h1>{t("signin.signIn")}</h1>
          <p>{t("signin.whyGoogleBody")}</p>
        </div>
        {authError ? <div className={styles.alert} role="alert">{moneyMessage(locale, authError)}</div> : null}

        <div className={styles.actions}>
          {gis ? <GoogleSignIn config={gis} next={next} fallback={redirectButton} invitedBy={invitedBy}
            onRedirect={configured ? google : undefined} disabled={pending || busy}
            onBusyChange={(value) => { setGoogleBusy(value); if (value) setSubmitError(null); }} onError={setSubmitError} /> : redirectButton}
          <button type="button" className={`${styles.btn} ${styles.tint}`} disabled={working} onClick={adminHost ? () => router.replace("/") : cancel}>{e("Cancel")}</button>
        </div>

        {!isLocalPreview && <>
          <button
            type="button"
            className={styles.emailToggle}
            aria-expanded={emailMode}
            disabled={working || !configured}
            onClick={() => setEmailMode(!emailMode)}
          >
            {t("signin.email")}
          </button>
          {emailMode && configured && (
            <form className={styles.emailForm} onSubmit={emailSignIn}>
              <div className={styles.emailHelp}>{t("signin.emailHelp")}</div>
              <label>{t("signin.emailLabel")}
                <input name="email" type="email" autoComplete="username" required disabled={working} />
              </label>
              <label>{t("signin.passwordLabel")}
                <input name="password" type="password" autoComplete="current-password" required disabled={working} />
              </label>
              <button type="submit" disabled={working}>{t("signin.signIn")}</button>
            </form>
          )}
        </>}

        <p className={styles.smallPrint}>
          {e("Explore Salapi on Stellar. Read the")} <a href="/terms">{e("terms")}</a> {e("and")} <a href="/privacy">{e("privacy")}</a> {e("information before using an account.")}
        </p>
        {!configured && !isLocalPreview ? <p className={styles.sandboxNote}>{t("signin.footerSandbox")}</p> : null}
      </main>

      <footer className={styles.footer}>
        <p className={styles.poweredBy}>Powered by <span className={styles.stellar} role="img" aria-label="Stellar" /></p>
      </footer>
    </div>
  );
  // The web version on a computer: the same Sign in as a card on the welcome's stage (components/web/WebSignInStage).
  return web ? <div className={styles.web} data-web-wide="" data-one-page="" data-testid="signin-web">
    <WebSignInStage />
    <div className={styles.webCard}>{screen}</div>
  </div> : screen;
}
