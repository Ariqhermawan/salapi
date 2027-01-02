import "server-only";

import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { prepareAuthenticatedWallet } from "@/lib/server/userWallet";
import { prepareSignupSource } from "@/lib/server/referrals";
import { scheduleUsdcGrant } from "@/lib/server/usdcGrantSchedule";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { dropSharedAccountPhoto } from "@/lib/server/sharedAccountPhoto";
import { ownerWithoutUsername } from "@/lib/server/usernameOnboarding";
import { referralSignupEligible, signupReturnPath } from "@/lib/referral";
import { signInClaimPath } from "@/lib/username-onboarding";

/**
 * What happens right after a Google sign-in, for both ways in: the OAuth redirect (/auth/callback, after
 * exchangeCodeForSession) and the ID-token path (signInWithIdToken in the browser, then completeGoogleSignIn).
 * Both run these steps for the session already in the request's cookies, so they land in the same place.
 */
export type PostLoginTarget = { next: string; landingRoot: boolean; adminHost: boolean };

/** The Auth server's own record of the account that just signed in: its id and its two sign-up timestamps. */
export type SignedInAccount = { id?: unknown; created_at?: unknown; last_sign_in_at?: unknown } | null | undefined;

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

/** The account's first sign-in, moments after Auth created it (the window the sign-up source question uses).
 *  Its wallet is made in this sign-in, so it cannot hold a username yet: no registry read is needed. */
export function isNewAccount(account: SignedInAccount, now = Date.now()): boolean {
  return typeof account?.created_at === "string"
    && referralSignupEligible(account.created_at, typeof account.last_sign_in_at === "string" ? account.last_sign_in_at : undefined, now);
}

/**
 * Referral attribution and the "How did you hear" question, then the person's own Testnet wallet (and, once it is
 * ready and only while USDC_GRANT_MODE=signup, the 100 Testnet USDC grant, scheduled for after the response). Never throws:
 * the session is valid even if wallet setup is briefly unavailable, so that case goes to /wallet/setup with the
 * original destination, never to demo keys.
 *
 * An account without a username is offered Claim username last (after "How did you hear", as its `claim` flag), so a
 * donation is not shown as "Anonymous" only for want of a name; Back there goes on to the destination. A new
 * account is known to have none; any other account is asked of the registry, alongside the wallet step, and only a
 * proven "no name" offers it. The landing root (the public page's phone frame) is left as it was. The chain stays
 * two addresses deep, which /wallet/setup's guard keeps.
 */
export async function finishSignIn(target: PostLoginTarget, account?: SignedInAccount): Promise<string> {
  // Auth just took over the name and photo Google has for this person today.
  if (typeof account?.id === "string") dropSharedAccountPhoto(account.id);
  // The admin host needs only the session. Wallet setup, and its /wallet/setup recovery page, belong to the app
  // host (that page is a 404 on admin.*).
  if (target.adminHost) return target.next;
  // A new account is a new sign-up on the landing's figures.
  if (isNewAccount(account)) refreshLandingStatsAfter();
  const final = target.landingRoot ? "/" : signupReturnPath(target.next);
  const heard = await prepareSignupSource(target.next).catch(() => null);
  const claimPath = target.landingRoot ? null : signInClaimPath(final);
  const fresh = claimPath !== null && isNewAccount(account);
  const unnamed = claimPath !== null && !fresh && typeof account?.id === "string"
    ? ownerWithoutUsername(account.id).catch(() => false) : Promise.resolve(false);
  const route = (claim: boolean) => heard ? (claim ? `${heard}&claim=1` : heard) : claim && claimPath ? claimPath : final;
  try {
    await prepareAuthenticatedWallet();
  } catch {
    return `/wallet/setup?next=${encodeURIComponent(route(fresh || await unnamed))}`;
  }
  // The 100 Testnet USDC grant runs after the response, only while USDC_GRANT_MODE=signup; it never changes the redirect.
  scheduleUsdcGrant(account?.id);
  return route(fresh || await unnamed);
}
