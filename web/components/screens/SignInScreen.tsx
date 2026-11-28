"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { T, Ico, Btn, Wordmark, TestnetPill, PoweredByStellar } from "@/components/ui/kit";
import { SalapiMark } from "@/components/ui/brand";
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

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <circle cx="9" cy="9" r="9" fill="#fff" />
      <path d="M14.7 9.2c0-.5-.05-1-.13-1.4H9v2.7h3.2c-.14.7-.55 1.3-1.18 1.7v1.4h1.9c1.1-1 1.78-2.5 1.78-4.4z" fill="#4285F4" />
      <path d="M9 15c1.6 0 2.9-.5 3.9-1.4l-1.9-1.4c-.5.4-1.2.6-2 .6-1.5 0-2.8-1-3.3-2.4H3.7v1.5C4.7 13.7 6.7 15 9 15z" fill="#34A853" />
      <path d="M5.7 10.4c-.1-.3-.2-.7-.2-1s.1-.7.2-1V6.8H3.7C3.2 7.7 3 8.8 3 10s.3 2.3.7 3.2l2-1.5z" fill="#FBBC05" />
      <path d="M9 5.6c.9 0 1.6.3 2.2.9l1.6-1.6C11.9 4 10.6 3.5 9 3.5 6.7 3.5 4.7 4.8 3.7 6.8l2 1.5C6.2 6.6 7.5 5.6 9 5.6z" fill="#EA4335" />
    </svg>
  );
}

function GoogleMonochromeMark() {
  return <span aria-hidden style={{ color: "#5f6368", fontFamily: "Arial, sans-serif", fontSize: 16, fontWeight: 700, lineHeight: "18px" }}>G</span>;
}

export default function SignInScreen() {
  const router = useRouter();
  const { t, locale } = useT();
  const m = moneyCopy(locale);
  const searchParams = useSearchParams();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
  const [emailMode, setEmailMode] = useState(false);
  const submitting = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const configured = !isLocalPreview && supabaseConfigured();
  const rawNext = authRedirectPath(searchParams?.get("next") ?? null);
  const adminHost = typeof window !== "undefined" && isAdminHost(window.location.hostname);
  const next = adminHost ? rawNext : safeAppFallback(rawNext);

  // If auth/callback bounced us here with ?error=oauth (exchangeCodeForSession
  // failed) surface that, so the user knows why they're back on this screen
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
      // Keep the requested in-app destination in a short-lived first-party
      // cookie. The callback URL stays exact (and therefore remains on the
      // Supabase allow-list) while the path survives the external OAuth hop.
      // User-click OAuth handoff cookie; not a render-time global mutation.
      // eslint-disable-next-line react-hooks/immutability
      document.cookie = `salapi_auth_next=${encodeURIComponent(next)}; Path=/; Max-Age=600; SameSite=Lax`;
      const supabase = createSupabaseBrowser();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // The admin host always asks which Google account to use, so a
          // browser's default account never lands silently on "not an admin".
          ...(isAdminHost(window.location.hostname) ? { queryParams: { prompt: "select_account" } } : {}),
        },
      });
      if (error) {
        submitting.current = false;
        setBusy(false);
        setSubmitError(error.message || m("Couldn't start Google sign-in."));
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

  if (isLocalPreview) return <div className={styles.screen}>
    <header className={styles.brand}><Wordmark size={20} /></header>
    <main className={styles.middle}>
      <Image className={styles.doodle} src="/prototype-causes/doodle-people.png" alt="" width={230} height={230} priority unoptimized />
      <h1>Sign in</h1>
      <p>You do not need to write down a seed phrase. Your wallet is created automatically and stays linked to your Google account.</p>
      {authError ? <div role="alert" style={{ marginTop:12, color:"#b42318", fontSize:12, textAlign:"center" }}>{moneyMessage(locale, authError)}</div> : null}
      <div className={styles.actions}>
        <Btn kind="primary" disabled={working} loading={working} onClick={google} style={{ fontWeight: 500, letterSpacing: "-0.011em" }}>{m("Enter local preview")}</Btn>
        <Btn kind="quiet" disabled={working} onClick={() => router.replace(isAdminHost(window.location.hostname) ? "/" : "/app")} style={{ fontWeight: 500, letterSpacing: "-0.011em" }}>Cancel</Btn>
      </div>
      <p className={styles.smallPrint}>Explore Salapi on Stellar. Read the <a href="/terms">terms</a> and <a href="/privacy">privacy</a> information before using an account.</p>
    </main>
    <footer className={styles.footer}><PoweredByStellar /></footer>
  </div>;

  return (
    <div style={{ fontFamily: T.fontSans, color: T.ink, minHeight: "100%", display: "flex", flexDirection: "column", paddingBottom: 110 }}>
      <div style={{ padding: "12px 16px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Wordmark size={20} />
        <TestnetPill />
      </div>

      <div style={{ padding: "28px 24px 0", display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ width: 54, height: 54, borderRadius: 16, background: "linear-gradient(160deg,#2563EB,#0B1220)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14, boxShadow: "0 14px 30px -10px rgba(37,99,235,.5)" }}>
          <SalapiMark size={33} c="#fff" />
        </div>
        <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: "-0.04em", textAlign: "center", lineHeight: 1.12 }}>{t("signin.welcome")}</div>
        <div style={{ marginTop: 4, fontSize: 13, color: T.slate, textAlign: "center" }}>{t("signin.subtitle")}</div>
      </div>

      {/* Reassurance: addresses the top first-signup blocker, "do I have to
          manage a crypto wallet?". Honest, the wallet is a managed custody
          layer created on first login. */}
      <div style={{ padding: "18px 16px 0" }}>
        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            padding: "12px 14px",
            borderRadius: 12,
            background: "#F2EFE7",
          }}
        >
          <div style={{ marginTop: 1 }}>{Ico.shield({ size: 16, c: T.action })}</div>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: T.action }}>
              {t("signin.whyGoogleTitle")}
            </div>
            <div style={{ marginTop: 3, fontSize: 12, color: T.slate, lineHeight: 1.5 }}>
              {t("signin.whyGoogleBody")}
            </div>
          </div>
        </div>
      </div>

      <div style={{ padding: "16px 16px 0", display: "flex", flexDirection: "column", gap: 8 }}>
        {authError && (
          <div role="alert" style={{ background: "#FEF2F2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: 12, padding: "10px 12px", fontSize: 13, lineHeight: 1.4, textAlign: "center" }}>
            {moneyMessage(locale, authError)}
          </div>
        )}
        <Btn kind="primary" disabled={working} loading={working} leading={configured && !working && <GoogleMark />} onClick={google}>
          {isLocalPreview ? m("Enter local preview") : !configured ? m("Explore demo") : busy && !emailMode ? t("signin.redirecting") : t("signin.google")}
        </Btn>
        <Btn kind="secondary" disabled onClick={enter}>{m("Phone sign-in · coming soon")}</Btn>
        {configured && <Btn kind="quiet" disabled={working} onClick={enter}>{m("Explore as guest")}</Btn>}
        <Btn kind="ghost" disabled={working || !configured} onClick={() => setEmailMode(!emailMode)}>{t("signin.email")}</Btn>
        {emailMode && configured && (
          <form onSubmit={emailSignIn} style={{ display: "grid", gap: 10, marginTop: 4 }}>
            <div style={{ fontSize: 12, color: T.slate }}>{t("signin.emailHelp")}</div>
            <label style={{ display: "grid", gap: 5, fontSize: 13 }}>
              {t("signin.emailLabel")}
              <input name="email" type="email" autoComplete="username" required disabled={working} style={{ padding: 12, border: `1px solid ${T.hairline}`, borderRadius: 10, fontSize: 16, width: "100%", boxSizing: "border-box" }} />
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 13 }}>
              {t("signin.passwordLabel")}
              <input name="password" type="password" autoComplete="current-password" required disabled={working} style={{ padding: 12, border: `1px solid ${T.hairline}`, borderRadius: 10, fontSize: 16, width: "100%", boxSizing: "border-box" }} />
            </label>
            <button type="submit" disabled={working} style={{ padding: 13, border: 0, borderRadius: 12, background: T.action, color: "white", fontSize: 14, fontWeight: 700, cursor: working ? "wait" : "pointer" }}>
              {t("signin.signIn")}
            </button>
          </form>
        )}
      </div>

      <div style={{ marginTop: "auto", padding: "16px 20px 0", textAlign: "center" }}>
        <div style={{ fontSize: 11, color: T.slate, lineHeight: 1.5, marginBottom: 6 }}>
          {configured ? t("signin.footerConfigured") : t("signin.footerSandbox")}
        </div>
        <div style={{ fontSize: 11, color: T.slate, lineHeight: 1.5, marginBottom: 10 }}>
          {m("Explore Salapi on Stellar Testnet. Read the")} <a href="/terms" style={{ color: T.action }}>{m("Testnet terms")}</a> {m("and")} <a href="/privacy" style={{ color: T.action }}>{m("privacy information")}</a> {m("before using an account.")}
        </div>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <PoweredByStellar />
        </div>
      </div>
    </div>
  );
}
