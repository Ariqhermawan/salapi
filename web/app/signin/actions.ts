"use server";

import { readJoinedReferralInviter } from "@/lib/server/referrals";

/** The inviter whose link this signed-in account joined with, read back after sign-in. Null when it did not count. */
export async function joinedReferralInviter() {
  return readJoinedReferralInviter();
}
