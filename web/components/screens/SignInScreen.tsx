"use client";

import { useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { RiGoogleFill, RiUserAddLine } from "@remixicon/react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { useT } from "@/components/I18nProvider";
import { entryCopy } from "@/lib/i18n/home-entry";
import { markSignInPending } from "@/lib/entry-toast";
import { useGoBack } from "@/lib/ui/useGoBack";
import { orReload } from "@/lib/ui/or-reload";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { initializeWallet } from "@/app/wallet-setup-actions";
import { applySignInReferral } from "@/app/referral-actions";
import { signupReturnPath } from "@/lib/referral";
import type { HomeCauseCatalog } from "@/lib/home-campaigns";
import GoogleSignIn, { googleSignInConfig, type GoogleButton, type GoogleSignInConfig } from "@/components/GoogleSignIn";
import { useWebLayoutShown } from "@/components/WebView";
import MediaImg from "@/components/ui/MediaImg";
import styles from "./SignInPreview.module.css";

/** A computer's layouts, each loaded only where it shows: a phone never fetches the welcome or the stage for Sign in. */
const WebSignIn = dynamic(() => orReload(import("@/components/web/WebSignIn")));
const WebSignInStage = dynamic(() => orReload(import("@/components/web/WebSignInStage")));

/** Fewer open causes than this and the wall would repeat itself in every row: the source's drawing is shown instead. */
const WALL_MIN = 3;
const WALL_ROWS = [0, 1, 2];
const subscribeNothing = () => () => {};

/** The open causes' own photos in three slow rows (Ariq, 23 Dec 2026: Opsi 2, "dinding foto"). Each row holds its three
 *  photos three times, so it has no end on a tablet either. Decoration only: nothing in it is read out or tapped. */
function PhotoWall({ photos }: { photos: readonly string[] }) {
  return <div className={styles.wall} data-give="" data-testid="signin-wall" aria-hidden="true">
    {WALL_ROWS.map(row => <div key={row}>
      {Array.from({ length: 9 }, (_, i) => <MediaImg key={i} src={photos[(row * 3 + i % 3) % photos.length]} alt="" sizes="240px" minWidth={256} maxWidth={640} decoding="async" />)}
    </div>)}
  </div>;
}

/** Sign in: the cause photos, one sentence and Google (Ariq, 23 Dec 2026, docs/product/plan-v42.md; before it Figma v4.0
 *  · 01 Sign in, source `Arrive.tsx`). Google signs in and continues to `next`; Not now goes back to the screen the person
 *  was on (source `backOut`), never on to `next`. A referral link shows who invited the person (01b). Email and password
 *  (team and test accounts) are at `/signin?email=1`, left off the public screen to keep it short: that hides the form, it
 *  protects nothing. `photos` are the open causes' covers the server read; with too few the source's drawing stands in.
 *  In the web version on a computer this page is the guest welcome (Ariq, 23 Dec 2026: Welcome A v2, WebSignIn), told
 *  from `catalog`, the same causes; the email form and a build without sign-in keep the card.
 *  The admin host looks the same (Ariq, 26 Dec 2026): `appUrl`, set only there, is the app's own address, where its links go.
 *  With NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID set, Google signs in on this page (GoogleSignIn) and the redirect
 *  flow below stays the fallback; unset, this screen is exactly the redirect flow. */
export default function SignInScreen({ invitedBy = null, googleHarness = null, googleButton = "own", photos = [], catalog = null, appUrl = "" }: {
  invitedBy?: string | null; googleHarness?: GoogleSignInConfig | null; googleButton?: GoogleButton; photos?: readonly string[]; catalog?: HomeCauseCatalog | null; appUrl?: string;
}) {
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
  const emailMode = searchParams?.get("email") === "1" && !isLocalPreview;
  // The form waits for the app's code: sent as plain HTML, before anything stops the browser's own submit, the password
  // would land in the address.
  const ready = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const wall = !web && !emailMode && photos.length >= WALL_MIN;
  const submitting = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const configured = !isLocalPreview && supabaseConfigured();
  const rawNext = authRedirectPath(requestedNext);
  const adminHost = appUrl !== "";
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
  const enter = (to: string) => start(() => void router.replace(to));

  // Said on the page, never in the provider's own words. A gift's sign-in keeps that gift as where to go on to.
  function stopped(to: string, message: string) {
    submitting.current = false;
    setBusy(false);
    setSubmitError(message);
    if (to !== next) router.replace(`/signin?next=${encodeURIComponent(to)}`);
  }

  async function google(to: string = next) {
    if (submitting.current) return;
    if (!configured) return enter(to);
    submitting.current = true;
    setBusy(true);
    setSubmitError(null);
    try {
      const embeddedInLanding = window.self !== window.top;
      const oauthNext = embeddedInLanding && !requestedNext && !adminHost ? "/" : to;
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
          ...(adminHost ? { queryParams: { prompt: "select_account" } } : {}),
        },
      });
      if (!error && data.url) {
        const target = window.top ?? window;
        // Replace Sign in with the provider hop, so Back after returning signed in does not reopen it.
        target.location.replace(data.url);
      } else stopped(to, m("Couldn't start Google sign-in."));
      // success → browser is redirecting to Google
    } catch {
      stopped(to, m("Couldn't start Google sign-in."));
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
      if (!adminHost) markSignInPending(invitedBy);
      let destination = next;
      if (!adminHost) {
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
    <button type="button" className={`${styles.btn} ${configured ? styles.google : styles.primary}`} disabled={working} aria-busy={working || undefined} onClick={() => void google()}>
      {working && !emailMode ? <span className={styles.spinner} aria-hidden="true" /> : configured ? <RiGoogleFill size={18} aria-hidden="true" /> : null}
      {isLocalPreview ? m("Enter local preview") : !configured ? m("Explore demo") : busy && !emailMode ? t("signin.redirecting") : t("signin.google")}
    </button>
  );

  const screen = (
    // One page (data-one-page, app/globals.css); with the email form it may scroll.
    <div className={styles.screen} data-one-page={emailMode ? undefined : ""}>
      <header className={styles.brand}>
        <Image src="/salapi-mark-prototype.svg" alt="" width={28} height={28} priority />
        <span className={styles.wordmark}>Salapi<span>.</span></span>
        <button type="button" className={styles.notNow} disabled={working} onClick={adminHost ? () => window.location.replace("/") : cancel}>{e("Not now")}</button>
      </header>

      <main className={styles.middle}>
        {/* The photos or the drawing are part of the centred block, so no band is left above or under the sign-in. */}
        {wall ? <PhotoWall photos={photos} />
          : <Image className={styles.doodle} src="/prototype-causes/doodle-people.png" alt="" width={240} height={240} priority unoptimized data-give="" />}
        <div className={styles.copy}>
          {invitedBy ? <p className={styles.invited} data-testid="signin-invited"><RiUserAddLine size={16} aria-hidden="true" />{e("@{name} invited you", { name: invitedBy })}</p> : null}
          <h1>{e("Sign in to Salapi")}</h1>
          <p>{emailMode ? t("signin.emailHelp") : e(wall ? "Help causes like these, with a receipt for every donation." : "Help a cause, with a receipt for every donation.")}</p>
        </div>
        {authError ? <div className={styles.alert} role="alert">{moneyMessage(locale, authError)}</div> : null}

        <div className={styles.actions}>
          {gis ? <GoogleSignIn config={gis} next={next} fallback={redirectButton} firstButton={googleButton} invitedBy={invitedBy}
            onRedirect={configured || googleHarness ? () => void google() : undefined} disabled={pending || busy}
            onBusyChange={(value) => { setGoogleBusy(value); if (value) setSubmitError(null); }} onError={setSubmitError} /> : redirectButton}
        </div>

        {emailMode && ready ? <form className={styles.emailForm} method="post" onSubmit={emailSignIn}>
          <label>{t("signin.emailLabel")}
            <input name="email" type="email" autoComplete="username" required disabled={working || !configured} />
          </label>
          <label>{t("signin.passwordLabel")}
            <input name="password" type="password" autoComplete="current-password" required disabled={working || !configured} />
          </label>
          <button type="submit" disabled={working || !configured}>{t("signin.signIn")}</button>
        </form> : null}

        <p className={styles.legal}>
          <a href={`${appUrl}/terms`}>{e("Terms")}</a><span aria-hidden="true">·</span><a href={`${appUrl}/privacy`}>{e("Privacy")}</a>
        </p>
        {!configured && !isLocalPreview ? <p className={styles.sandboxNote}>{t("signin.footerSandbox")}</p> : null}
      </main>

      <footer className={styles.footer}>
        <p className={styles.poweredBy}>Powered by <span className={styles.stellar} role="img" aria-label="Stellar" /></p>
      </footer>
    </div>
  );
  // The web version on a computer: the guest welcome, which goes on to this page's `next`. Google's failures come back
  // here instead of opening /signin again, so the page never leads to itself.
  if (web && !emailMode && (configured || googleHarness)) return <WebSignIn first={catalog} atSignIn={{
    next, invitedBy, harness: googleHarness, busy: pending || busy, error: authError && moneyMessage(locale, authError), appUrl,
    onGuest: adminHost ? () => window.location.replace(`${appUrl}/app`) : cancel,
    redirect: to => void google(to), failed: to => stopped(to, t("signin.oauthError")),
  }} />;
  // There, the email form (and a build without sign-in) is a card on the welcome's stage (components/web/WebSignInStage).
  return web ? <div className={styles.web} data-web-wide="" data-one-page="" data-testid="signin-web">
    <WebSignInStage />
    <div className={styles.webCard}>{screen}</div>
  </div> : screen;
}
