"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { Btn, Wordmark, PoweredByStellar } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { isAdminHost } from "@/lib/admin-host";
import { isLocalPreview } from "@/lib/local-preview";
import { initializeWallet } from "@/app/wallet-setup-actions";
import { applySignInReferral } from "@/app/referral-actions";
import { signupReturnPath } from "@/lib/referral";
import styles from "./SignInPreview.module.css";

function GoogleMonochromeMark() {
  return <span aria-hidden style={{ color: "#5f6368", fontFamily: "Arial, sans-serif", fontSize: 16, fontWeight: 700, lineHeight: "18px" }}>G</span>;
}

export default function SignInScreen() {
  const router = useRouter();
  const { t, locale } = useT();
  const m = moneyCopy(locale);
  const searchParams = useSearchParams();
  const requestedNext = searchParams?.get("next") ?? null;
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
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

  const enter = () => start(() => void router.push(next));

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
        target.location.assign(data.url);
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
      let destination = next;
      if (!isAdminHost(window.location.hostname)) {
        destination = await applySignInReferral(next).catch(() => null) ?? signupReturnPath(next);
        const wallet = await initializeWallet().catch(() => null);
        if (!wallet?.ok) destination = `/wallet/setup?next=${encodeURIComponent(destination)}`;
      }
      // A full navigation makes server-rendered wallet/role data use the new
      // session cookies, rather than reusing an anonymous router cache entry.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(destination);
    } catch {
      setSubmitError(t("signin.passwordError"));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const working = pending || busy;

  return (
    <div className={styles.screen}>
      <header className={styles.brand}><Wordmark size={20} /></header>

      <main className={styles.middle}>
        <Image className={styles.doodle} src="/prototype-causes/doodle-people.png" alt="" width={230} height={230} priority unoptimized />
        <h1>{t("signin.signIn")}</h1>
        <p>{t("signin.whyGoogleBody")}</p>
        {authError ? <div className={styles.alert} role="alert">{moneyMessage(locale, authError)}</div> : null}

        <div className={styles.actions}>
          <Btn
            kind={configured && !isLocalPreview ? "secondary" : "primary"}
            disabled={working}
            loading={working}
            leading={configured && !working ? <GoogleMonochromeMark /> : undefined}
            onClick={google}
            style={configured && !isLocalPreview ? { background: "#fff", color: "#292b30", boxShadow: "inset 0 0 0 1px #e6e7eb", fontWeight: 500, letterSpacing: "-0.011em" } : { fontWeight: 500, letterSpacing: "-0.011em" }}
          >
            {isLocalPreview ? m("Enter local preview") : !configured ? m("Explore demo") : busy && !emailMode ? t("signin.redirecting") : t("signin.google")}
          </Btn>
          <Btn
            kind="quiet"
            disabled={working}
            onClick={isLocalPreview ? () => router.replace(isAdminHost(window.location.hostname) ? "/" : "/app") : enter}
            style={{ background: "#e9eafa", color: "#3155dc", boxShadow: "none", fontWeight: 500, letterSpacing: "-0.011em" }}
          >
            {m("Cancel")}
          </Btn>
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
      </main>

      <footer className={styles.footer}>
        <p className={styles.smallPrint}>
          {m("Explore Salapi on Stellar. Read the")} <a href="/terms">{m("Testnet terms")}</a> {m("and")} <a href="/privacy">{m("privacy information")}</a> {m("before using an account.")}
        </p>
        {!configured && !isLocalPreview ? <p className={styles.sandboxNote}>{t("signin.footerSandbox")}</p> : null}
        <PoweredByStellar />
      </footer>
    </div>
  );
}
