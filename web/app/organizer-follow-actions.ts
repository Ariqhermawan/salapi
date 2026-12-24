"use server";

import { cookies } from "next/headers";
import { readOrganizerFollowState, readOwnFollowList, setOrganizerFollow } from "@/lib/server/organizerFollows";
import { TIME_ZONE_COOKIE, viewerTimeZone } from "@/lib/time-zone";

/** The organizer's follower count and the signed-in viewer's own follow state (never who else follows). */
export async function readOrganizerFollow(organizerWallet: unknown) {
  return readOrganizerFollowState(organizerWallet);
}

/** Who follows the signed-in account ("followers") or whom it follows ("following"): its own lists only. */
export async function readOwnFollows(kind: unknown) {
  return readOwnFollowList(kind, viewerTimeZone((await cookies()).get(TIME_ZONE_COOKIE)?.value));
}

/** Follow or unfollow an organizer as the signed-in, non-anonymous account (rate-limited in the database). */
export async function setOrganizerFollowing(organizerWallet: unknown, follow: unknown) {
  return setOrganizerFollow(organizerWallet, follow);
}
