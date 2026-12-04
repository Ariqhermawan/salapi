"use server";

import { readReferralInviter } from "@/lib/server/referrals";

/** Read only: who owns this referral code, for the hint under the field (source 02b). Saving checks it again. */
export async function lookupReferralCode(code: unknown) {
  return readReferralInviter(code);
}
