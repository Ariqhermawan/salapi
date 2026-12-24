"use server";

import { readOrganizerFollowState, readOwnFollowList, setOrganizerFollow } from "@/lib/server/organizerFollows";

/** The organizer's follower count and the signed-in viewer's own follow state (never who else follows). */
export async function readOrganizerFollow(organizerWallet: unknown) {
  return readOrganizerFollowState(organizerWallet);
}

/** Who follows the signed-in account ("followers") or whom it follows ("following"): its own lists only, and only while
 *  it is still the account the page shows (`ownerId`). The list is a promise of its own, streamed when it is ready:
 *  Server Actions run one at a time on the client, so a slow list would hold up every later action on Profile. */
export async function readOwnFollows(kind: unknown, ownerId: unknown) {
  return { list: readOwnFollowList(kind, ownerId) };
}

/** Follow or unfollow an organizer as the signed-in, non-anonymous account (rate-limited in the database). */
export async function setOrganizerFollowing(organizerWallet: unknown, follow: unknown) {
  return setOrganizerFollow(organizerWallet, follow);
}
