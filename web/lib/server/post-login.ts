import "server-only";

import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { prepareAuthenticatedWallet } from "@/lib/server/userWallet";
import { prepareSignupSource } from "@/lib/server/referrals";
import { signupReturnPath } from "@/lib/referral";

/**
 * What happens right after a Google sign-in, for both ways in: the OAuth redirect (/auth/callback, after
 * exchangeCodeForSession) and the ID-token path (signInWithIdToken in the browser, then completeGoogleSignIn).
 * Both run these steps for the session already in the request's cookies, so they land in the same place.
 */
export type PostLoginTarget = { next: string; landingRoot: boolean; adminHost: boolean };

/** The destination Sign in stored for the OAuth hop (`salapi_auth_next`), or null when absent or malformed. */
export function storedAuthNext(cookieHeader: string | null): string | null {
  const raw = cookieHeader?.match(/(?:^|;\s*)salapi_auth_next=([^;]*)/)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/**
 * Open-redirect guard: only a same-origin relative path survives. Protocol-relative ("//evil.com") and backslash
 * ("/\evil.com") forms, private routes and malformed escapes fall back to /app. An explicit "/" on the app host is
 * the public landing (it embeds the app), kept as is. The admin host keeps any safe path; it has no /app.
 */
export function postLoginTarget(requested: string | null, adminHost: boolean): PostLoginTarget {
  const rawNext = authRedirectPath(requested);
  const landingRoot = !adminHost && requested === "/";
  const next = adminHost ? rawNext : landingRoot ? "/" : safeAppFallback(rawNext);
  return { next, landingRoot, adminHost };
}

/**
 * Referral attribution and the "How did you hear" question, then the person's own Testnet wallet. Never throws:
 * the session is valid even if wallet setup is briefly unavailable, so that case goes to /wallet/setup with the
 * original destination, never to demo keys.
 */
export async function finishSignIn(target: PostLoginTarget): Promise<string> {
  // The admin host needs only the session. Wallet setup, and its /wallet/setup recovery page, belong to the app
  // host (that page is a 404 on admin.*).
  if (target.adminHost) return target.next;
  const destination = await prepareSignupSource(target.next).catch(() => null)
    ?? (target.landingRoot ? "/" : signupReturnPath(target.next));
  try {
    await prepareAuthenticatedWallet();
  } catch {
    return `/wallet/setup?next=${encodeURIComponent(destination)}`;
  }
  return destination;
}
