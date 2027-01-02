import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { cookies, headers } from "next/headers";
import "@fontsource-variable/outfit";
import "./globals.css";
// ₱, ₫ and ≈ from a font the app ships, never the phone's (fonts/money-signs.css).
import "./fonts/money-signs.css";
import BottomNav from "@/components/BottomNav";
import PwaRegister from "@/components/PwaRegister";
import ErrorReporter from "@/components/ErrorReporter";
import { INSTALL_BOOT_SCRIPT } from "@/lib/install-boot";
import InboxBell from "@/components/InboxBell";
import LiveBalance from "@/components/LiveBalance";
import { I18nProvider } from "@/components/I18nProvider";
import { ViewerTimeZone } from "@/components/ViewerTimeZone";
import { CURRENCY_COOKIE, LOCALE_COOKIE, preferencesFromCookies } from "@/lib/i18n/config";
import InstallBanner from "@/components/InstallBanner";
import MarketingAside from "@/components/MarketingAside";
import PrototypePreviewAside from "@/components/PrototypePreviewAside";
import { StatusBarIcons, StatusBarTime } from "@/components/PrototypeStatusBar";
import VisitCounters from "@/components/VisitCounters";
import { isLocalPreview } from "@/lib/local-preview";
import { Suspense } from "react";
import AppScrollReset from "@/components/AppScrollReset";
import RouteMotion from "@/components/RouteMotion";
import SuccessFeedback from "@/components/SuccessFeedback";
import { MarketPricesProvider } from "@/components/MarketPricesProvider";
import EntryToast from "@/components/EntryToast";
import PrototypeRoomFill from "@/components/PrototypeRoomFill";
import ResponsiveFrameTheme from "@/components/ResponsiveFrameTheme";
import ThemeController from "@/components/ThemeController";
import { THEME_BOOT_SCRIPT, THEME_COLOR, THEME_KEY, serverTheme } from "@/lib/ui/theme";
import { VIEWPORT_BOOT_SCRIPT } from "@/lib/ui/viewport-size";
import { WAVES_BOOT_SCRIPT } from "@/lib/ui/waves";
import { TAB_BOOT_SCRIPT } from "@/lib/ui/app-tabs";
import { COLD_START_BOOT_SCRIPT, COLD_START_PICTURE } from "@/lib/ui/cold-start";
import { OfflineOverlay, SkipLink, TopFade, UpdateStrip } from "@/components/AppShell";
import { WhatsNewOnHome } from "@/components/WhatsNewSheet";
import UsernameOnHome from "@/components/UsernameOnHome";
import { appBuild } from "@/lib/app-version";
import { APP_VERSION } from "@/lib/whats-new";
import { GOOGLE_RETURN_BOOT_SCRIPT } from "@/lib/auth/google-own-domain";
import { UsdcSignInOfferProvider } from "@/components/UsdcSignInOffer";
import { SessionCookieHint } from "@/components/SessionCookieHint";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { hostHeaderName } from "@/lib/admin-host";
import { isPasskeyWalletHost } from "@/lib/passkey-wallet";
import { HOME_LIVE_BOOT_SCRIPT } from "@/lib/home-public-copy";
import { guestUsdcGrantOffer } from "@/lib/server/homeUsdcBalance";
import { XlmDisplayProvider } from "@/components/XlmDisplayProvider";
import { xlmDisplayFlags } from "@/lib/server/xlmDisplay";
import { ADDRESS_ZONE_HEADER, requestTimeZone, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import ThirdPartyAnalytics from "@/components/ThirdPartyAnalytics";
import { ANALYTICS } from "@/lib/analytics";
import { WebViewProvider } from "@/components/WebView";
import { isWebView, WEB_VIEW_COOKIE, WEB_ENTER_BOOT_SCRIPT } from "@/lib/web-view";
import { WelcomeProvider } from "@/components/welcome/WelcomeProvider";
import { WELCOME_COOKIE, welcomeDue } from "@/lib/welcome";
import { harnessWelcome } from "@/lib/server/e2eHarness";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app"),
  title: "Salapi, crypto-invisible fintech for the Philippines and Indonesia",
  description: "Community giving, traced on-chain. Fund local causes with proof on Stellar and send USDC by @username.",
  appleWebApp: { capable: true, title: "Salapi", statusBarStyle: "default" },
  // No title or description here: Next fills both from each page's own, so a shared link names the page it opens.
  openGraph: { type: "website", siteName: "Salapi" },
  twitter: { card: "summary_large_image" },
};

// The look is the person's choice (You › Appearance, lib/ui/theme.ts), kept in a cookie so the first response already
// carries it: the browser bar takes the page colour and form controls the colour scheme. Device lets the browser pick
// by the phone's setting, so it gets both colours.
export async function generateViewport(): Promise<Viewport> {
  const { choice, theme } = serverTheme((await cookies()).get(THEME_KEY)?.value);
  const device = choice === "device";
  return {
    themeColor: device
      ? [{ media: "(prefers-color-scheme: light)", color: THEME_COLOR.light }, { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark }]
      : THEME_COLOR[theme],
    colorScheme: device ? "light dark" : theme,
    width: "device-width",
    initialScale: 1,
    // viewport-fit=cover is required for env(safe-area-inset-bottom) to
    // return non-zero on devices with system bars (iPhone home indicator,
    // Android 3-button nav). Without it, the bottom nav labels get clipped
    // by the system bar on Android.
    viewportFit: "cover",
    // Owner decision (8 Dec 2026): the app must not pinch- or double-tap-zoom, like a native app.
    // Known cost: Lighthouse a11y flags it, and iOS Safari ignores both and zooms anyway.
    maximumScale: 1,
    userScalable: false,
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Force every route to render dynamically so the per-request CSP nonce from
  // proxy.ts is stamped into Next's inline <script> tags. A statically
  // prerendered page would ship those scripts with no nonce, and the CSP would
  // block them (blank screen). See proxy.ts.
  await connection();
  // The theme from the cookie, so the server's HTML is already in it; the boot script below settles Device (and a
  // choice kept only in localStorage) before the first paint. It runs under the request's CSP nonce (proxy.ts).
  const jar = await cookies();
  const { choice: themeChoice, theme } = serverTheme(jar.get(THEME_KEY)?.value);
  // No Supabase session cookie in this request: a guest, whose Home and You cards are drawn as a guest's in this HTML
  // (components/SessionCookieHint.tsx), so a page load does not move when the browser finds the same.
  // The viewer's language and currency from their cookies (components/I18nProvider.tsx), so this HTML is already in them.
  const i18nPreferences = preferencesFromCookies(jar.get(LOCALE_COOKIE)?.value, jar.get(CURRENCY_COOKIE)?.value);
  // wallet.salapi.app (lib/passkey-wallet.ts): its two pages alone, without the app around them, in the language and look
  // of the Salapi screen that opened them (proxy.ts puts both in these cookies).
  if (isPasskeyWalletHost(hostHeaderName((await headers()).get("host"))))
    return <html lang={i18nPreferences.split(":")[0]} data-theme={theme}><body className="min-h-dvh antialiased">{children}</body></html>;
  const signedIn = hasAuthCookie(jar.getAll().map(({ name, value }) => `${name}=${value}`).join("; "));
  const noSessionCookie = supabaseConfigured() && !signedIn;
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  // The guest welcome (Ariq, 18 Dec 2026; lib/welcome.ts): a guest who has not seen it. Decided here from the cookies,
  // so the first paint already shows it or not. A build without sign-in shows it only when a harness spec asks
  // (lib/server/e2eHarness.ts harnessWelcome).
  const welcome = welcomeDue({ seen: jar.get(WELCOME_COOKIE)?.value, signedIn, enabled: supabaseConfigured() || await harnessWelcome() });
  // The web version (lib/web-view.ts): drawn across a computer's window instead of the phone picture (globals.css).
  const webView = isWebView(jar.get(WEB_VIEW_COOKIE)?.value);
  // [C25] Home's guest card offers the 100 Testnet USDC only while USDC rolls out and the grant is on. Settings and the
  // dev/CI harness cookies only, no request; decided here so the first render already has it (USDC migration PR-12).
  const usdcSignInOffer = await guestUsdcGrantOffer();
  // Owner decision (7 Dec 2026): once a viewer's money is USDC, no screen shows an XLM amount except the network fee.
  // Phase only in `off` and `default`; the session is read only in `preview` (lib/server/xlmDisplay.ts).
  const xlmDisplay = await xlmDisplayFlags();
  // Vercel serves these same-origin endpoints only after observability is
  // enabled for the project. Keep them explicitly opt-in so local builds and
  // deployments made before dashboard setup do not request a missing
  // `/_vercel/*` route that Next/Vercel answers with an HTML 404 document.
  const observabilityEnabled =
    process.env.VERCEL === "1" &&
    process.env.VERCEL_OBSERVABILITY_ENABLED === "1";
  return (
    <html
      lang={i18nPreferences.split(":")[0]}
      data-theme={theme}
      data-local-preview={isLocalPreview ? "true" : undefined}
      data-view={webView ? "web" : undefined}
      className="h-full antialiased"
      // The boot script may change data-theme before React hydrates (Device on a dark phone).
      suppressHydrationWarning
    >
      <head>
        {/* The app's one typeface (globals.css), asked for with the page as the landing does, so a returning visit lays its
            first paint out in it: no line swaps fonts, and nothing centred moves, after that paint. */}
        <link rel="preload" href="/landing/assets/outfit-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        {/* The window's size as numbers for the phone frame's scale from 640 px wide (lib/ui/viewport-size). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: VIEWPORT_BOOT_SCRIPT }} />
        {/* The waves behind every screen come after the page's code and photos on a first visit (lib/ui/waves.ts). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: WAVES_BOOT_SCRIPT }} />
        {/* A tab tapped before the app's code has arrived lights while the browser opens it (lib/ui/app-tabs.ts). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: TAB_BOOT_SCRIPT }} />
        {/* On /auth/google/callback only: the ID token leaves the address bar and history before the router,
            analytics or any app code can read the URL (lib/auth/google-own-domain). Elsewhere it does nothing. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: GOOGLE_RETURN_BOOT_SCRIPT }} />
        {/* Keeps Chrome's one-time install event for You › Install Salapi (lib/ui/install.ts). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: INSTALL_BOOT_SCRIPT }} />
        {/* The app opened from the phone's icon: whether the waiting picture lies over this page (lib/ui/cold-start.ts). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: COLD_START_BOOT_SCRIPT }} />
        {/* The web version's Home, opened from the landing page, settles into place once (lib/web-view.ts). */}
        {webView && <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: WEB_ENTER_BOOT_SCRIPT }} />}
        {/* On Home only: holds the LIVE strip's row before the first paint when this device's copy draws it at hydration
            (lib/home-public-copy.ts), so the picks below it never move. A first-ever open holds nothing. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: HOME_LIVE_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        {/* The waiting picture itself, out of the page (display:none) for every other visit. Home is under it for a screen reader. */}
        <div className="sl-boot" aria-hidden="true" dangerouslySetInnerHTML={{ __html: COLD_START_PICTURE }} />
        <ThemeController choice={themeChoice}>
        <PwaRegister />
        <ErrorReporter build={appBuild()} />
        <InboxBell />
        <LiveBalance />
        <I18nProvider serverPreferences={i18nPreferences}>
          <SkipLink />
        <ViewerTimeZone zone={requestTimeZone(jar.get(TIME_ZONE_COOKIE)?.value, requestHeaders.get(ADDRESS_ZONE_HEADER))}>
          <SessionCookieHint none={noSessionCookie}>
          <UsdcSignInOfferProvider offer={usdcSignInOffer}>
          <XlmDisplayProvider viewer={xlmDisplay.viewer} catalog={xlmDisplay.catalog}>
          <MarketPricesProvider>
          <WebViewProvider web={webView}>
          <WelcomeProvider due={welcome} signedIn={signedIn}>
          <Suspense fallback={null}><EntryToast /></Suspense>
          <div className="sl-shell sl-shell-preview flex min-h-dvh w-full flex-col lg:flex-row lg:items-center lg:justify-center lg:gap-12 xl:gap-20">
            <div className="sl-preview-device-slot">
              <div className="sl-preview-device">
                <div className="sl-app-frame sl-app-frame-preview relative mx-auto flex h-svh w-full max-w-[390px] flex-col overflow-hidden">
                  <ResponsiveFrameTheme />
                  <div className="sl-prototype-statusbar" aria-hidden="true"><StatusBarTime /><StatusBarIcons /></div>
                  <div className="sl-preview-status-spacer" />
                  {!isLocalPreview && <InstallBanner />}
                  <TopFade />
                  <main id="app-content" tabIndex={-1} className="sl-main flex-1 overflow-y-auto">
                    <RouteMotion>{children}</RouteMotion>
                    <PrototypeRoomFill />
                  </main>
                  <SuccessFeedback />
                  <BottomNav />
                  <Suspense fallback={null}><UpdateStrip stamp={{ version: APP_VERSION, build: appBuild() }} /></Suspense>
                  <WhatsNewOnHome />
                  <UsernameOnHome />
                  <OfflineOverlay />
                  <div id="phone-layer" className="pointer-events-none absolute inset-0 z-[100]" />
                  <div className="sl-preview-home-indicator" aria-hidden="true" />
                </div>
                <span className="sl-preview-island" aria-hidden="true" />
                <span className="sl-preview-device-button sl-preview-device-button-action" aria-hidden="true" />
                <span className="sl-preview-device-button sl-preview-device-button-up" aria-hidden="true" />
                <span className="sl-preview-device-button sl-preview-device-button-down" aria-hidden="true" />
                <span className="sl-preview-device-button sl-preview-device-button-power" aria-hidden="true" />
              </div>
            </div>
            {isLocalPreview ? <PrototypePreviewAside /> : <MarketingAside />}
          </div>
          {/* After the screens: Next scrolls a new one into view as it is put in, and the reader's own place has the last word. */}
          <Suspense fallback={null}><AppScrollReset /></Suspense>
          </WelcomeProvider>
          </WebViewProvider>
          </MarketPricesProvider>
          </XlmDisplayProvider>
          </UsdcSignInOfferProvider>
          </SessionCookieHint>
        </ViewerTimeZone>
        </I18nProvider>
        </ThemeController>
        {/* Vercel Web Analytics (traffic) + Speed Insights (Core Web Vitals).
            Same-origin (/_vercel/insights/*), so the nonce CSP + strict-dynamic
            in proxy.ts cover them with no policy change. Data appears once
            Analytics/Speed Insights are enabled in the Vercel project. */}
        {observabilityEnabled && <VisitCounters />}
        {/* GA4 + Meta Pixel, only when their ids are set (lib/analytics): loaded in idle time after the page's load. */}
        {ANALYTICS && <ThirdPartyAnalytics />}
      </body>
    </html>
  );
}
