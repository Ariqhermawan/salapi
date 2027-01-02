import "server-only";

import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { accountPhotoSource } from "@/lib/account-photo";
import { accountPhotoVersion, type ShownAccountPhoto } from "@/lib/server/accountPhotoVersion";
import { dropTag } from "@/lib/server/publicCatalogSnapshot";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * Which photo an account shows other people, asked of Auth once for every server (Next's data cache, as
 * lib/server/publicCatalogSnapshot.ts uses it) and not once per person on every list: 7,895 account reads on 30 Dec 2026.
 *
 * Only the photo's `v` (lib/server/accountPhotoVersion.ts) is kept, or null for an account that shows none: no account, an
 * anonymous one, or no photo. `v` is a digest already public in the photo's URL. The storage path (it holds the account's
 * id), the Google URL, the email and everything else of the account are never kept, so whoever needs the picture itself
 * reads the account (lib/server/publicAccountPhoto.ts).
 *
 * After ten minutes the kept `v` still answers once while it is read again. Every change the app makes drops it: a photo
 * saved or removed (accountPhoto.ts), a sign-in, when Auth takes over Google's photo of that day (post-login.ts), and a
 * deleted account (account-delete-actions.ts). A photo set by hand (scripts/set-organizer-avatar.mts) shows up after
 * those ten minutes. Inside another snapshot's read Next does not look in the cache: that read asks Auth itself.
 */
const SHARED_SECONDS = 600;

/** The cache key and its tag: a digest, since Next writes the key of a failed refresh to the log. */
const keyOf = (owner: string) => `account-photo:${createHash("sha256").update(owner).digest("base64url").slice(0, 22)}`;

/** The account as Auth has it now (null when there is none). Throws when Auth cannot be read. */
export async function readAuthAccount(id: string): Promise<unknown> {
  const { data, error } = await createSupabaseAdmin().auth.admin.getUserById(id);
  if (error) {
    if ((error as { status?: number }).status === 404) return null;
    throw new Error("The account is unavailable.");
  }
  return data.user ?? null;
}

/** The photo `owner` shows others, from its account as Auth answered: the custom one, else Google's. Null: no account, an
 *  anonymous one, or no photo. Throws when the answer is about another account. */
export function shownAccountPhoto(owner: string, account: unknown): ShownAccountPhoto | null {
  const user = account as Parameters<typeof accountPhotoSource>[0] & { is_anonymous?: unknown } | null;
  if (!user) return null;
  if (user.id !== owner) throw new Error("Auth answered with another account.");
  if (user.is_anonymous !== false) return null;
  const photo = accountPhotoSource(user);
  return photo.kind === "initials" ? null : photo;
}

/** The `v` of the photo `owner` shows others, null for none. Throws when Auth cannot be read: that is never kept. */
export function sharedAccountPhotoVersion(owner: string, read: (id: string) => Promise<unknown> = readAuthAccount): Promise<string | null> {
  const key = keyOf(owner);
  return unstable_cache(async () => {
    const photo = shownAccountPhoto(owner, await read(owner));
    return photo && accountPhotoVersion(photo);
  }, [key], { revalidate: SHARED_SECONDS, tags: [key] })();
}

/** The account's photo may have changed, or the account is gone: every server asks Auth again. Never throws. */
export function dropSharedAccountPhoto(owner: string): void { dropTag(keyOf(owner)); }
