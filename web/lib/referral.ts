import { safeAppFallback } from "./ui/app-navigation.ts";

/** Inviting friends is hidden for now (owner decision, 22 Dec 2026). `false` opens it again: the Settings rows, /you/invite,
 *  the invite link on a shared transfer, the inviter's name and code field at sign-up, and new reward claims. Until then
 *  old /r/<code> links still open Salapi, and every saved code, attribution and paid reward stays. */
export const REFERRAL_HIDDEN: boolean = true;

export const SIGNUP_SOURCE_CHOICES = ["direct", "referral", "community"] as const;
export type SignupSourceChoice = typeof SIGNUP_SOURCE_CHOICES[number];
export type SignupSource = SignupSourceChoice | "invite_link" | "unanswered";

export function isSignupSourceChoice(value: unknown): value is SignupSourceChoice {
  return SIGNUP_SOURCE_CHOICES.some(choice => choice === value);
}

export function referralCode(raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-F0-9]{8}$/.test(code) ? code : null;
}

export function referralCodeFromNext(path: string): string | null {
  const match = /^\/r\/([A-Fa-f0-9]{8})$/.exec(path);
  return match ? referralCode(match[1]) : null;
}

export function signupReturnPath(raw: string): string {
  const url = raw === "/" ? "/" : safeAppFallback(raw);
  return /^\/(?:you\/heard|signin|r|wallet\/setup)(?:[/?#]|$)/.test(url) ? "/app" : url;
}

/** Only accept attribution near account creation and its initial sign-in. */
export function referralSignupEligible(createdAt: string, lastSignInAt?: string, now = Date.now()): boolean {
  const created = Date.parse(createdAt);
  const signedIn = Date.parse(lastSignInAt ?? "");
  return created <= signedIn && signedIn <= now
    && now - created <= 5 * 60_000 && signedIn - created <= 2 * 60_000;
}
