"use server";

import { claimReferralReward, setupReferralUsdcTrustline } from "@/lib/server/referralPayouts";
import { prepareSignupSource, readOwnReferralCode, saveSignupSource } from "@/lib/server/referrals";
import { safeAppFallback } from "@/lib/ui/app-navigation";

export async function applySignInReferral(next: string) {
  return prepareSignupSource(safeAppFallback(next));
}

export async function submitSignupSource(choice: unknown, code: unknown) {
  return saveSignupSource(choice, code);
}

export async function setupReferralTrustlineAction() {
  return setupReferralUsdcTrustline();
}

export async function claimReferralRewardAction() {
  return claimReferralReward();
}

/** Read only: the caller's own invite code, or null, for the link a shared transfer poster carries. */
export async function ownInviteCode() {
  return readOwnReferralCode();
}
