import type { Metadata } from "next";
import GoogleSignInCallback from "@/components/GoogleSignInCallback";
import { GOOGLE_OWN_ORIGIN } from "@/lib/auth/google-own-domain";
import { googleSignInHarness } from "@/lib/server/e2eHarness";

// Where Google sends Salapi's own sign-in back (Option B): https://salapi.app/auth/google/callback, an Authorized
// redirect URI of the Web client. The ID token arrives in the fragment, which never reaches this server; the root
// layout's boot script takes it out of the address bar before any app code runs. Never indexed, never a referrer.
export const metadata: Metadata = {
  title: "Sign in · Salapi",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function GoogleSignInCallbackPage() {
  // Development and CI E2E only (null in production): mocked Google and Auth on this local origin.
  const harness = await googleSignInHarness();
  return <GoogleSignInCallback ownOrigin={harness?.ownOrigin ?? GOOGLE_OWN_ORIGIN} supabase={harness?.supabase} />;
}
