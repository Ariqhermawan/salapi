import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { Suspense } from "react";
import SignInScreen from "@/components/screens/SignInScreen";
import { hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { googleSignInPlan } from "@/lib/auth/google-own-domain";
import { openHomeCauses } from "@/lib/home-campaigns";
import { referralCodeFromNext } from "@/lib/referral";
import { firstHomeCauses } from "@/lib/server/causePublicRoutes";
import { readReferralInviter } from "@/lib/server/referrals";
import { googleSignInHarness, harnessSignInPhotos } from "@/lib/server/e2eHarness";
import { WEB_VIEW_COOKIE, isWebView } from "@/lib/web-view";

// An invite link (`/r/CODE`) redirects here, so its share preview names Salapi, not the sign-in step.
export const metadata: Metadata = {
  title: "Sign in · Salapi",
  openGraph: { type: "website", siteName: "Salapi", title: "Salapi · Community giving, traced on-chain",
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Salapi logo and wordmark on a dark background" }] },
};
// Signing in finishes with the wallet (completeGoogleSignIn, initializeWallet), which may wait up to about 20 s
// for a new wallet's Testnet funding.
export const maxDuration = 60;

// SignInScreen uses useSearchParams() to read ?error=oauth from the
// auth/callback bounce. Next 16 requires a Suspense boundary around any
// client component that reads search params during prerender.
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  // A referral link (`/r/CODE`) opened Sign in: it says who invited the person (source 01b). Read only.
  const code = typeof next === "string" ? referralCodeFromNext(next) : null;
  // The open causes' photos, from the same warm copy Home and /causes draw from; it never waits longer than they do, and
  // without it the screen keeps its drawing.
  const [inviter, catalog] = await Promise.all([code ? readReferralInviter(code) : null, firstHomeCauses().catch(() => null)]);
  const photos = await harnessSignInPhotos() ?? (catalog ? openHomeCauses(catalog).flatMap(cause => cause.coverSrc ? [cause.coverSrc] : []).slice(0, 9) : []);
  const invitedBy = inviter?.status === "found" ? inviter.username : null;
  // Development and CI E2E only (null in production): on-page Google sign-in against mocked Google and Auth.
  const googleHarness = await googleSignInHarness();
  // Which Google button this browser gets, told from the request, so the first paint has the one that stays. The browser
  // checks it again: only an iPad asking for the desktop site off salapi.app can differ.
  const request = await headers();
  const googleButton = googleSignInPlan({ userAgent: request.get("user-agent") ?? "", maxTouchPoints: 0, standalone: false,
    origin: `${request.get("x-forwarded-proto") ?? "https"}://${request.get("host")}` }, googleHarness?.ownOrigin).button;
  // The admin host has only this page of the app, so what leads elsewhere from it opens the app's own address.
  const appUrl = isAdminHost(hostHeaderName(request.get("host"))) ? new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app").origin : "";
  // The web version tells the causes as the welcome does; a phone is sent only their photos.
  const web = isWebView((await cookies()).get(WEB_VIEW_COOKIE)?.value);
  return (
    <Suspense fallback={null}>
      <SignInScreen invitedBy={invitedBy} googleHarness={googleHarness} googleButton={googleButton} photos={photos} catalog={web ? catalog : null} appUrl={appUrl} />
    </Suspense>
  );
}
