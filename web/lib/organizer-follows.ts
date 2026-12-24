/**
 * Following an organizer (table `organizer_follows`, 20261204170000): a signed-in account follows an organizer's
 * public wallet; the public profile shows only the total, and each account its own two lists on its Profile (owner,
 * 24 Dec 2026). Pure and network free, so the client and the server share it.
 *
 * Before follows belonged to the account, the profile kept a per-device flag in localStorage
 * (`salapi.organizer.follow.<handle>` = "1"). That flag is never turned into a follow by itself: a signed-in visitor
 * is asked once, and either answer removes it.
 */

export const LEGACY_ORGANIZER_FOLLOW_PREFIX = "salapi.organizer.follow.";
export const MAX_FOLLOWED_ORGANIZERS = 500;

export type OrganizerFollowViewer = "guest" | "account" | "self";
export type OrganizerFollowRead =
  | { ok: true; followers: number; viewer: OrganizerFollowViewer; following: boolean }
  | { ok: false; code: "invalid" | "unavailable"; error: string };
export type OrganizerFollowCode = "invalid" | "guest" | "self" | "rate_limited" | "limit" | "unavailable";
export type OrganizerFollowWrite =
  | { ok: true; following: boolean; followers: number }
  | { ok: false; code: OrganizerFollowCode; error: string };

export const ORGANIZER_FOLLOW_ERRORS: Record<OrganizerFollowCode, string> = {
  invalid: "This organizer could not be verified.",
  guest: "Sign in to follow organizers.",
  self: "You can't follow your own profile.",
  rate_limited: "Too many follow changes. Try again in a few minutes.",
  limit: `You can follow up to ${MAX_FOLLOWED_ORGANIZERS} organizers.`,
  unavailable: "Following is unavailable right now. Nothing was changed.",
};

/** An account's own two lists, opened from the counts on its Profile (lib/server/organizerFollows.ts readOwnFollowList). */
export type FollowListKind = "followers" | "following";
/** The newest accounts one list names. */
export const FOLLOW_LIST_ROWS = 50;
/** One account in a list and all of it that is sent: `username` null when it has none (then no photo either), `day` the
 *  calendar day of the follow in Jakarta ("2026-12-24"), never its time. Never a wallet, a user id or an email. */
export type FollowPerson = { username: string | null; photoUrl: string | null; day: string };
export type FollowListRead = { ok: true; total: number; people: FollowPerson[] } | { ok: false };

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function organizerFollowFailure(code: OrganizerFollowCode): Extract<OrganizerFollowWrite, { ok: false }> {
  return { ok: false, code, error: ORGANIZER_FOLLOW_ERRORS[code] };
}

/** The `set_organizer_follow` result, checked: anything unexpected reads as unavailable, never as a follow. */
export function organizerFollowResult(value: unknown): OrganizerFollowWrite {
  if (record(value) && value.ok === true && typeof value.following === "boolean" && count(value.followers))
    return { ok: true, following: value.following, followers: value.followers };
  const code = record(value) && value.ok === false ? value.code : null;
  return organizerFollowFailure(code === "self" || code === "rate_limited" || code === "limit" || code === "invalid" ? code : "unavailable");
}

/** The per-device key the old Follow toggle used, or null for a handle that is not a registry username. */
export function legacyOrganizerFollowKey(handle: string): string | null {
  return /^[a-z0-9_]{3,32}$/.test(handle) ? `${LEGACY_ORGANIZER_FOLLOW_PREFIX}${handle}` : null;
}

type ReadStorage = Pick<Storage, "getItem"> | null | undefined;
type WriteStorage = Pick<Storage, "removeItem"> | null | undefined;

/** Whether this browser followed `handle` with the old per-device toggle. Blocked storage reads as no. */
export function readLegacyOrganizerFollow(storage: ReadStorage, handle: string): boolean {
  const key = legacyOrganizerFollowKey(handle);
  try { return !!key && storage?.getItem(key) === "1"; } catch { return false; }
}

/** Remove the old per-device flag, once the visitor has answered (or it no longer means anything). */
export function clearLegacyOrganizerFollow(storage: WriteStorage, handle: string): void {
  const key = legacyOrganizerFollowKey(handle);
  try { if (key) storage?.removeItem(key); } catch { /* the offer simply comes back next visit */ }
}

/**
 * Whether to offer turning the old per-device flag into an account follow: only to a signed-in visitor who does not
 * follow this organizer yet and is not the organizer. A guest keeps the flag until they sign in.
 */
export function legacyFollowOffer(state: OrganizerFollowRead | null, legacy: boolean): "offer" | "clear" | "keep" {
  if (!legacy || !state?.ok) return "keep";
  if (state.viewer === "guest") return "keep";
  return state.viewer === "account" && !state.following ? "offer" : "clear";
}
