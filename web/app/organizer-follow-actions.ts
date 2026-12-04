"use server";

import { readOrganizerFollowState, setOrganizerFollow } from "@/lib/server/organizerFollows";

/** The organizer's follower count and the signed-in viewer's own follow state (never who follows whom). */
export async function readOrganizerFollow(organizerWallet: unknown) {
  return readOrganizerFollowState(organizerWallet);
}

/** Follow or unfollow an organizer as the signed-in, non-anonymous account (rate-limited in the database). */
export async function setOrganizerFollowing(organizerWallet: unknown, follow: unknown) {
  return setOrganizerFollow(organizerWallet, follow);
}
