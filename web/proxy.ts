// Next 16: Middleware is now "Proxy" (proxy.ts at project root). This proxy has
// two jobs on each request, after routing the admin subdomain (see
// lib/admin-host.ts: admin.* "/" is rewritten to the /admin route, and /admin
// is a 404 everywhere else):
//
//   1. Refresh the Supabase auth session (rotate tokens via cookies). No-op when
//      Supabase env is absent, so the app keeps working on the shared demo signer
//      until auth is configured.
//   2. Apply a per-request nonce Content-Security-Policy to app document routes,
//      replacing 'unsafe-inline' in script-src. Next.js reads the nonce from the
//      request's CSP header and stamps it onto its own <script> tags during SSR;
//      app/layout.tsx forces dynamic rendering (connection()) so the nonce is
//      always present.
//
// With NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID set, the pages that render the Google
// Identity Services button (Sign in, and Home's guest card) also allow exactly the
// GIS origins Google lists (script, frame, connect, style under
// accounts.google.com/gsi) and send Cross-Origin-Opener-Policy:
// same-origin-allow-popups so its popup can report back. Chrome's account sheet
// behind Salapi's own button (lib/auth/google-sheet) fetches Google's config under
// accounts.google.com/gsi/ too, through that connect-src entry. Every other page, the
// admin host, and every page when the variable is unset, keep today's policy.
// /auth/google/callback (Salapi's own Google button returns there, holding the ID
// token for a moment) sends the same COOP: arriving from accounts.google.com puts it
// in its own browsing context group, and it reports back over BroadcastChannel.
//
// The public account photo routes (/api/public/account-photo/<key>, /api/public/account-photos) skip both jobs.
//
// CSP is applied conditionally (shouldSetCsp): NOT to /landing (a static file in
// public/ whose two inline scripts cannot be nonced — it keeps the 'unsafe-inline'
// CSP from next.config.ts), NOT to /api (no HTML), and NOT to static assets.
// style-src deliberately keeps 'unsafe-inline' because the app uses inline style
// attributes, which a nonce cannot cover; this change only tightens script-src.

import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_URL, SUPABASE_ANON, isLocalSupabase, supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { adminHostRoute, hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { passkeyWalletHostRoute, passkeyWalletLook, passkeyWalletOrigins } from "@/lib/passkey-wallet";
import { googleWebClientId } from "@/lib/auth/google-identity";
import { isLocale, LOCALE_COOKIE, localeFromAcceptLanguage } from "@/lib/i18n/config";
import { hasAuthCookie } from "@/lib/supabase/client";
import { hiddenVaultRoute, VAULT_HIDDEN, VAULT_HIDDEN_HOME } from "@/lib/vault-key";
import { isWebView, WEB_VIEW_COOKIE, WEB_VIEW_MAX_AGE } from "@/lib/web-view";

// Every app page on the app host gets the GIS sources once on-page Google sign-in is configured. Next.js moves between
// pages without reloading the document, and the browser keeps the CSP of the document it first loaded: opening Sign in
// from You (or any page) must still let Google's FedCM, script, button frame and styles through.
// The development and CI E2E servers have no client id; the Google sign-in harness (`salapi_e2e_google=1`,
// lib/server/e2eHarness) gets production's headers instead, so the E2E specs run under the real COOP and CSP. Never
// in production: neither variable is set there, and the cookie alone does nothing.
function googleSignInPage(_pathname: string, adminHost: boolean, harnessCookie = false): boolean {
  return !adminHost && (googleWebClientId() !== "" || harnessCookie && harnessServer());
}
const harnessServer = () => process.env.NODE_ENV === "development" || process.env.SALAPI_E2E_HARNESS === "1";

// GA4 and the Meta Pixel (lib/analytics, components/ThirdPartyAnalytics): their hosts only when their ids are set.
// Besides their own hosts, gtag posts to www.google.com/g/collect and fires www.googletagmanager.com/td and /a pixels,
// and fbevents reports its errors as a connect.facebook.net//log/error image (all seen blocked on salapi.app, Dec 2026).
// The X Pixel (uwt.js) sends t.co and analytics.twitter.com images and fetches t.co/1/i/adsctp (seen Dec 2026); X's
// help page also lists ads-twitter.com and ads-api.twitter.com for img-src and connect-src.
function analyticsSources(directive: "script" | "connect" | "img"): string {
  const ga = /^G-[A-Z0-9]{4,20}$/.test((process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "").trim());
  const meta = /^\d{6,20}$/.test((process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "").trim());
  const x = /^[a-z0-9]{4,12}$/.test((process.env.NEXT_PUBLIC_X_PIXEL_ID ?? "").trim());
  const xHosts = "https://t.co https://analytics.twitter.com https://ads-twitter.com https://ads-api.twitter.com";
  const sources = {
    script: [ga && "https://www.googletagmanager.com", meta && "https://connect.facebook.net", x && "https://static.ads-twitter.com"],
    connect: [ga && "https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.google.com", meta && "https://www.facebook.com", x && xHosts],
    img: [ga && "https://www.google-analytics.com https://www.googletagmanager.com", meta && "https://www.facebook.com https://connect.facebook.net", x && xHosts],
  }[directive].filter(Boolean);
  return sources.length ? " " + sources.join(" ") : "";
}

function buildCsp(nonce: string, googleSignIn = false, webView = false): string {
  const isDev = process.env.NODE_ENV === "development";
  const gis = (source: string) => googleSignIn ? ` https://accounts.google.com/gsi/${source}` : "";
  // Permit only the configured storage origin, not every Supabase tenant.
  // URL parsing keeps credentials/paths/query text out of the CSP source list.
  let storageOrigin = "";
  let localApiOrigin = "";
  try {
    const storageUrl = new URL(SUPABASE_URL);
    const isLocalApi = isLocalSupabase(storageUrl);
    if ((storageUrl.protocol === "https:" || isLocalApi) && !storageUrl.username && !storageUrl.password) {
      storageOrigin = storageUrl.origin;
      if (isLocalApi) localApiOrigin = `${storageUrl.origin} ws://${storageUrl.host}`; // ws: the live figures
    }
  } catch { /* An absent provider should not block local/demo pages. */ }
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    // Allow the live app handset on our same-origin landing page only.
    "frame-ancestors 'self'",
    // The web version (cookie salapi_view=web, lib/web-view.ts) shows the app's own donation flow in a same-origin frame
    // (Quick donate); everyone else keeps today's policy.
    `frame-src ${[webView && "'self'", googleSignIn && "https://accounts.google.com/gsi/"].filter(Boolean).join(" ") || "'none'"}`,
    "form-action 'self'",
    // 'strict-dynamic' lets the nonce'd Next bootstrap load the app bundles;
    // 'self' is the fallback for browsers without strict-dynamic. 'unsafe-eval'
    // is dev-only (React's error overlay uses eval); production never gets it,
    // matching the previous policy.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${gis("client")}${analyticsSources("script")}${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com${gis("style")}`,
    `img-src 'self' data: blob: https://googleusercontent.com https://*.googleusercontent.com${storageOrigin ? " " + storageOrigin : ""}${analyticsSources("img")}`,
    // Cause and proof videos play from Supabase Storage, and Create previews a chosen video from a blob: URL.
    `media-src 'self' blob:${storageOrigin ? " " + storageOrigin : ""}`,
    "font-src 'self' https://fonts.gstatic.com",
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.stellar.org https://stellar.expert${gis("")}${localApiOrigin ? " " + localApiOrigin : ""}${analyticsSources("connect")}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

// wallet.salapi.app's two pages (lib/passkey-wallet.ts): Turnkey's API, salapi.app's /api/passkey-wallet and nothing else;
// only set up, which makes the passkey with Turnkey's kit, also reaches its Auth Proxy. No frame may hold them (a passkey
// prompt must never sit under someone else's page).
function buildWalletCsp(nonce: string, setup: boolean): string {
  const isDev = process.env.NODE_ENV === "development";
  const { app } = passkeyWalletOrigins();
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    `frame-src ${setup ? "https://challenges.cloudflare.com" : "'none'"}`,
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${app} https://api.turnkey.com${setup ? " https://authproxy.turnkey.com https://challenges.cloudflare.com" : ""}`,
    "worker-src 'self' blob:",
  ].join("; ");
}

// The nonce CSP belongs only on HTML documents Next renders. Skip /landing (a
// static file that keeps its own CSP), /api (no HTML), and any static asset
// (path with a file extension). Everything else is an app document route.
function shouldSetCsp(pathname: string): boolean {
  if (pathname === "/landing" || pathname.startsWith("/landing/")) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  if (/\.[^/]+$/.test(pathname)) return false;
  return true;
}

/** Paths that read no Supabase session: the public guest APIs and static files (a file extension outside /api). */
function skipsSessionRefresh(pathname: string): boolean {
  if (pathname.startsWith("/api/public/")) return true;
  return !pathname.startsWith("/api/") && /\.[^/]+$/.test(pathname);
}

export async function proxy(request: NextRequest) {
  // Passkey wallets: wallet.salapi.app serves only its set-up and approve pages (and a few files); those pages are 404
  // everywhere else. No Supabase session lives on that host: its pages call salapi.app's /api/passkey-wallet.
  const walletRoute = passkeyWalletHostRoute(hostHeaderName(request.headers.get("host")), request.nextUrl.pathname);
  if (walletRoute === "not-found")
    return new NextResponse("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (walletRoute === "setup" || walletRoute === "sign") {
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const csp = buildWalletCsp(nonce, walletRoute === "setup");
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
    // The only cookies these pages read: the language and the look the opening link asks for (app/layout.tsx).
    requestHeaders.set("cookie", passkeyWalletLook(request.nextUrl.searchParams, request.headers.get("accept-language")));
    const page = request.nextUrl.clone();
    page.pathname = walletRoute === "sign" ? "/passkey-wallet/sign" : "/passkey-wallet";
    const res = NextResponse.rewrite(page, { request: { headers: requestHeaders } });
    res.headers.set("Content-Security-Policy", csp);
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)");
    return res;
  }
  // Admin panel: only on the admin.* host ("/" there), never on the app host.
  const adminRoute = adminHostRoute(hostHeaderName(request.headers.get("host")), request.nextUrl.pathname);
  if (adminRoute === "not-found")
    return new NextResponse("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  // Static landing documents keep the CSP configured in next.config.ts and do
  // not need an auth refresh. Production serves the landing at "/" on the app
  // host, while the admin host keeps its own root route.
  const isProductionLandingRoot = process.env.VERCEL_ENV === "production"
    && request.nextUrl.pathname === "/"
    && adminRoute !== "admin";
  if (/^\/landing(?:\/|$)/.test(request.nextUrl.pathname) || isProductionLandingRoot) return NextResponse.next();
  // Public account photos (the image and the batch lookup) read no cookie and render no HTML: no session refresh (an
  // Auth round trip in front of every avatar, even one the edge has cached) and no CSP.
  if (/^\/api\/public\/account-photo(?:s$|\/)/.test(request.nextUrl.pathname)) return NextResponse.next();
  // The old /profiles directory alias goes straight on from here, before the session refresh and without rendering
  // the app shell (perf round 4). Same targets as app/profiles/page.tsx, which stays as the fallback; temporary (307).
  if (request.nextUrl.pathname === "/profiles" && adminRoute !== "admin") {
    const target = request.nextUrl.clone();
    const ngo = !VAULT_HIDDEN && request.nextUrl.searchParams.get("type") === "ngo";
    target.pathname = ngo ? "/vault" : "/causes";
    target.search = ngo ? "?cat=all" : "";
    return NextResponse.redirect(target, 307);
  }
  // The Disaster Vault is hidden (lib/vault-key.ts): an old link opens Donate, with no Vault frame first. A signed-in
  // viewer, or a link that names a vault or a partner's reference, goes on to the page, which knows the guardians and
  // partners (lib/server/vaultViewer.ts). GET only: a Server Action posted from an open page still gets its own answer.
  if (VAULT_HIDDEN && request.method === "GET" && hiddenVaultRoute(request.nextUrl.pathname) && adminRoute !== "admin" && !isLocalPreview
    && !request.nextUrl.searchParams.has("vault") && !request.nextUrl.searchParams.has("partner")
    && !hasAuthCookie(request.headers.get("cookie") ?? "")
    && !(harnessServer() && request.cookies.get("salapi_e2e_vault")?.value === "1")) {
    const target = request.nextUrl.clone();
    target.pathname = VAULT_HIDDEN_HOME;
    target.search = "";
    return NextResponse.redirect(target, 307);
  }

  const wantsCsp = shouldSetCsp(request.nextUrl.pathname);
  const adminHost = isAdminHost(hostHeaderName(request.headers.get("host")));
  // Two pages people reach by a link, without ever opening /web: Sign in on the admin host and the settlement page the
  // Sprint 2 record links to (Ariq, 26 Dec 2026). The browser says which look they get: the web version on a computer, the
  // phone's screen on a phone. The admin host's CSP below stays as it is. From the settlement page people go on into the
  // app, so there the browser keeps it, as /web does (withCsp).
  const webPage = request.nextUrl.pathname === (adminHost ? "/signin" : "/sprint-2/settlement")
    && !isWebView(request.cookies?.get(WEB_VIEW_COOKIE)?.value) && !/Android|Mobi/.test(request.headers.get("user-agent") ?? "");
  if (webPage) request.cookies.set(WEB_VIEW_COOKIE, "web");
  // A page opened by someone who never chose a language (a shared cause link) comes in their phone's language: set on the
  // request before its headers are copied below, so the first HTML is in it, and on the response (withCsp) for the browser,
  // readable by I18nProvider. A choice, the cookie or the one in localStorage, always wins. Not on the admin host.
  const phoneLocale = wantsCsp && !adminHost && !isLocale(request.cookies?.get(LOCALE_COOKIE)?.value)
    ? localeFromAcceptLanguage(request.headers.get("accept-language")) : null;
  if (phoneLocale) request.cookies.set(LOCALE_COOKIE, phoneLocale);
  const googleSignIn = wantsCsp && googleSignInPage(request.nextUrl.pathname, adminHost,
    request.cookies?.get("salapi_e2e_google")?.value === "1");
  const nonce = wantsCsp
    ? Buffer.from(crypto.randomUUID()).toString("base64")
    : "";
  const csp = wantsCsp ? buildCsp(nonce, googleSignIn, !adminHost && isWebView(request.cookies?.get(WEB_VIEW_COOKIE)?.value)) : "";

  // Headers forwarded to the renderer. Carry the nonce + CSP so Next can stamp
  // the nonce onto its <script> tags during SSR.
  const requestHeaders = new Headers(request.headers);
  if (wantsCsp) {
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
  }

  const withCsp = (res: NextResponse) => {
    if (phoneLocale) res.cookies.set(LOCALE_COOKIE, phoneLocale, { path: "/", maxAge: 31536000, sameSite: "lax" });
    if (webPage && !adminHost) res.cookies.set(WEB_VIEW_COOKIE, "web", { path: "/", maxAge: WEB_VIEW_MAX_AGE, sameSite: "lax", secure: request.nextUrl.protocol === "https:" });
    if (wantsCsp) {
      res.headers.set("Content-Security-Policy", csp);
      // A Cause v5 organizer may scan their exchange's QR here, and only here (components/cause-v5/WithdrawSheet.tsx). The
      // identity check opens no camera on Salapi: Didit runs it on its own page (lib/server/diditKyc.ts).
      res.headers.set("Permissions-Policy", /^\/manage\/v5-\d+\/withdraw$/.test(request.nextUrl.pathname)
        ? "camera=(self), microphone=(), geolocation=()" : "camera=(), microphone=(), geolocation=()");
    }
    // A picture or font Sign in may use on the admin host (lib/admin-host.ts) that public/ does not have is answered by the
    // app's own "not found" page. It must never run there: no scripts, no origin. A real file does not notice this header.
    else if (adminHost && /\.(?:png|jpg|webp|svg|woff2)$/.test(request.nextUrl.pathname))
      res.headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
    // The GIS popup (browsers without FedCM) must be able to reach this page; never "same-origin" here. The callback
    // of Salapi's own Google popup keeps it too: it holds a reusable ID token for a moment, so it must not share a
    // browsing context group with whoever opened Google. That cuts the popup off from Sign in, which hears it over
    // BroadcastChannel and the stored result instead (lib/auth/google-own-domain).
    if (googleSignIn) res.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    return res;
  };
  const forward = () => {
    if (adminRoute !== "admin") return NextResponse.next({ request: { headers: requestHeaders } });
    const panel = request.nextUrl.clone();
    panel.pathname = "/admin";
    return NextResponse.rewrite(panel, { request: { headers: requestHeaders } });
  };

  // No Supabase configured: attach the CSP (if any) and continue. The app runs
  // on the shared demo signer in this mode.
  if (isLocalPreview || !supabaseConfigured()) {
    return withCsp(forward());
  }

  let response = withCsp(
    forward()
  );

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, cacheHeaders) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        // Re-sync the forwarded request's Cookie header from the (now rotated)
        // cookie jar so an in-request server read sees the fresh session, then
        // rebuild the response carrying the nonce + the Set-Cookie for the browser.
        requestHeaders.set(
          "cookie",
          request.cookies
            .getAll()
            .map((c) => `${c.name}=${c.value}`)
            .join("; ")
        );
        response = withCsp(
          forward()
        );
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
        // @supabase/ssr hands these over with every session cookie it writes (Cache-Control: private, no-store, …): a
        // response carrying one person's tokens must never be kept by a shared cache.
        Object.entries(cacheHeaders ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // The callback exchanges the OAuth code itself. Avoid an extra session
  // lookup before that exchange, which can race the redirect or mask a
  // transient Supabase network failure. Public APIs (/api/public/*: guest
  // data only, no session read, some cached at the edge) and static files from
  // public/ need no session either, so they skip the Auth round trip too. Their
  // CSP handling above is unchanged.
  // getClaims, not getUser: it refreshes an expired session exactly as getUser did (through the cookie session), but
  // verifies a current access token against the project's cached signing keys instead of an Auth server round trip in
  // front of every page, prefetch and Server Action. With a symmetric (HS256) key it falls back to getUser itself.
  // Nothing here authorizes: every server read and write still checks its own owner with getUser.
  if (!request.nextUrl.pathname.startsWith("/auth/") && !skipsSessionRefresh(request.nextUrl.pathname)) {
    await supabase.auth.getClaims();
  }
  return response;
}

export const config = {
  matcher: [
    // Run on every route EXCEPT Next internals and a few static assets the app
    // serves from public/. The static /landing page is matched so the admin
    // host can 404 it, then returns early (its own CSP, no session refresh).
    // The file/asset tokens are anchored ($) so a similarly named future
    // route is NOT wrongly excluded — the classic Next prefix-lookahead footgun. The /offline
    // app page is intentionally NOT excluded: it is a normal dynamic route (the
    // service worker serves its own inline offline HTML, never the /offline
    // route), so it gets the nonce CSP like every other page. CSP is further
    // narrowed per-request by shouldSetCsp(); session refresh runs on the rest.
    "/((?!_next/static|_next/image|favicon\\.ico$|manifest\\.webmanifest$|sw\\.js$|icon\\.svg$|icon-maskable\\.svg$|version\\.json$).*)",
  ],
};
