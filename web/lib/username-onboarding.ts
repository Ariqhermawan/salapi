export const USERNAME_PATTERN = /^[a-z0-9_]{3,32}$/;
export const OWNER_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type UsernameStatus =
  | { status: "ready"; ownerId: string; address: string; handle: string }
  | { status: "required"; ownerId: string; address: string }
  | { status: "wallet_missing"; ownerId: string }
  | { status: "guest" | "unavailable" | "account_changed" };
export type UsernameSaveResult =
  /** `hash`: the confirmed transaction of this very claim. Left out when the account already had its name. */
  | { ok: true; ownerId: string; handle: string; hash?: string }
  | { ok: false; code: "invalid" | "taken" | "unavailable" | "account_changed" | "wallet_missing" | "failed"
      /** Their wallet signs with a passkey, which can't claim a name yet. */ | "passkey" }
  | { ok: false; code: "pending"; hash?: string };

/** The username registry on Testnet (lib/server/stellar.ts `CONTRACTS.usernameRegistry`, which is server only). */
export const USERNAME_REGISTRY = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";

/** Where anyone can check a name: the claim's own transaction, or the registry that keeps every name when this account
 *  sent none here (it had the name already, or the transaction is not known). */
export function usernameProofUrl(hash: string | null): string {
  return `https://stellar.expert/explorer/testnet/${hash ? `tx/${hash}` : `contract/${USERNAME_REGISTRY}`}`;
}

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
