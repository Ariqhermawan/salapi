export const USERNAME_PATTERN = /^[a-z0-9_]{3,32}$/;
export const OWNER_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type UsernameStatus =
  | { status: "ready"; ownerId: string; address: string; handle: string }
  | { status: "required"; ownerId: string; address: string }
  | { status: "wallet_missing"; ownerId: string }
  | { status: "guest" | "unavailable" | "account_changed" };
export type UsernameSaveResult =
  | { ok: true; ownerId: string; handle: string }
  | { ok: false; code: "invalid" | "taken" | "unavailable" | "account_changed" | "wallet_missing" | "failed" }
  | { ok: false; code: "pending"; hash?: string };

export function normalizedUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/^@/, "").toLowerCase();
  return USERNAME_PATTERN.test(name) ? name : null;
}

/** Only an in-app path may follow a claim (source `Username06`'s `nextPath`); anything else goes back. */
export function usernameNextPath(value: string | null | undefined): string | null {
  return typeof value === "string" && /^\/[a-z0-9/_-]*$/.test(value) && !value.startsWith("//") && value !== "/username" ? value : null;
}

/** Claim username (06) offered at the end of a sign-in, for an account that has no name yet (owner, 2026-12-04:
 *  unnamed donors showed as "Anonymous"). `next` is where the sign-in was going and `signin=1` lets Back skip on
 *  to it as well. Null when `destination` cannot follow a claim (a query, an unknown path): the sign-in then goes
 *  straight there and the name stays claimable from You. */
export function signInClaimPath(destination: string): string | null {
  const next = usernameNextPath(destination);
  return next ? `/username?next=${encodeURIComponent(next)}&signin=1` : null;
}
