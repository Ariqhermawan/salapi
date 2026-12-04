import "server-only";
import { randomUUID } from "node:crypto";
import { isAuthSessionMissingError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { processAccountPhoto } from "@/lib/server/accountPhotoImage";
import {
  ACCOUNT_AVATAR_BUCKET, ACCOUNT_AVATAR_HIDDEN_KEY, ACCOUNT_AVATAR_METADATA_KEY,
  accountPhotoFileAllowed, accountPhotoSource, googleAccountPhoto, ownedAccountPhotoPath,
  type AccountPhoto, type AccountPhotoResult,
} from "@/lib/account-photo";

type Owner = { ok: true; supabase: SupabaseClient; user: User } | { ok: false; code: "unavailable" | "unauthenticated" | "account_changed" };

async function requestOwner(expectedOwner?: string): Promise<Owner> {
  if (isLocalPreview || !supabaseConfigured()) return { ok: false, code: "unavailable" };
  let supabase: SupabaseClient;
  try { supabase = await createSupabaseServer(); }
  catch { return { ok: false, code: "unavailable" }; }
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) return { ok: false, code: data.user === null && isAuthSessionMissingError(error) ? "unauthenticated" : "unavailable" };
    if (data.user === null) return { ok: false, code: "unauthenticated" };
    const user = data.user;
    if (!user || typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id)) return { ok: false, code: "unavailable" };
    if (expectedOwner !== undefined && expectedOwner !== user.id) return { ok: false, code: "account_changed" };
    return { ok: true, supabase, user };
  } catch (error) { return { ok: false, code: isAuthSessionMissingError(error) ? "unauthenticated" : "unavailable" }; }
}

/** The Google (or initials) profile. After "Remove photo" it is initials, while the Google photo stays offered. */
function baseProfile(user: User): AccountPhoto {
  const googlePhotoUrl = googleAccountPhoto(user);
  const shown = user.user_metadata?.[ACCOUNT_AVATAR_HIDDEN_KEY] === true ? null : googlePhotoUrl;
  return { ownerId: user.id, email: typeof user.email === "string" ? user.email.trim() : "",
    photoUrl: shown, googlePhotoUrl, source: shown ? "google" : "initials" };
}

async function profileFor(user: User): Promise<AccountPhoto> {
  const profile = baseProfile(user);
  const source = accountPhotoSource(user);
  if (source.kind !== "custom") {
    // A saved path that does not belong to this account is reported, never followed.
    return user.user_metadata?.[ACCOUNT_AVATAR_HIDDEN_KEY] !== true && user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY]
      ? { ...profile, warning: "storage_unavailable" } : profile;
  }
  const path = source.path;
  try {
    // Private, server-managed storage. The session and exact owner-prefixed
    // path are verified before privileged storage is accessed.
    const { data, error } = await createSupabaseAdmin().storage.from(ACCOUNT_AVATAR_BUCKET).createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return { ...profile, warning: "storage_unavailable" };
    return { ...profile, photoUrl: data.signedUrl, source: "custom" };
  } catch { return { ...profile, warning: "storage_unavailable" }; }
}

export async function readAccountPhoto(): Promise<AccountPhotoResult> {
  const owner = await requestOwner();
  if (!owner.ok) return owner;
  return { ok: true, profile: await profileFor(owner.user) };
}

async function removeOwnedPhoto(supabase: SupabaseClient, path: string | null) {
  if (!path) return;
  // Cleanup cannot turn a confirmed profile update into a false failure. Bucket
  // lifecycle/owner cleanup may remove an orphan if this best-effort request fails.
  try { await supabase.storage.from(ACCOUNT_AVATAR_BUCKET).remove([path]); } catch { /* See setup recipe. */ }
}

export async function uploadAccountPhoto(expectedOwner: string, formData: FormData): Promise<AccountPhotoResult> {
  if (typeof expectedOwner !== "string" || !expectedOwner) return { ok: false, code: "account_changed" };
  const owner = await requestOwner(expectedOwner);
  if (!owner.ok) return owner;
  if (!(formData instanceof FormData)) return { ok: false, code: "invalid_file" };
  const file = formData.get("photo");
  if (!(file instanceof File) || !accountPhotoFileAllowed(file)) return { ok: false, code: "invalid_file" };
  let image: Buffer | null;
  try {
    // Decode, constrain pixels and re-encode raster data (lib/server/accountPhotoImage.ts, shared with the admin
    // script). No SVG, animation, executable payload or embedded EXIF/GPS metadata is retained.
    image = await processAccountPhoto(Buffer.from(await file.arrayBuffer()));
  } catch { image = null; }
  if (!image) return { ok: false, code: "invalid_file" };

  const path = `${owner.user.id}/${randomUUID()}.jpg`;
  let updateStarted = false;
  let storage: SupabaseClient | null = null;
  try {
    // No direct browser bucket access is needed. getUser(), expectedOwner and
    // the raster have been verified; paths are server-generated, not input.
    // Preference updates still use the authenticated owner's JWT, not admin.
    storage = createSupabaseAdmin();
    const bucket = storage.storage.from(ACCOUNT_AVATAR_BUCKET);
    const uploaded = await bucket.upload(path, image, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
    if (uploaded.error || uploaded.data?.path !== path) return { ok: false, code: "storage_unavailable" };
    // Confirm readability before changing the profile preference.
    const signed = await bucket.createSignedUrl(path, 3600);
    if (signed.error || !signed.data?.signedUrl) {
      await removeOwnedPhoto(storage, path);
      return { ok: false, code: "storage_unavailable" };
    }
    updateStarted = true;
    // A new photo also undoes an earlier "Remove photo".
    const saved = await owner.supabase.auth.updateUser({ data: { [ACCOUNT_AVATAR_METADATA_KEY]: path, [ACCOUNT_AVATAR_HIDDEN_KEY]: null } });
    if (saved.error || saved.data.user?.id !== owner.user.id || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY] !== path
      || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_HIDDEN_KEY] === true) {
      // An interrupted Auth response can be ambiguous after persistence. Keep
      // this private object until a verified reload confirms the preference;
      // deleting it here could break a change that did reach the Auth server.
      return { ok: false, code: "save_failed" };
    }
    await removeOwnedPhoto(storage, ownedAccountPhotoPath(owner.user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY], owner.user.id));
    return { ok: true, profile: { ...baseProfile(saved.data.user), photoUrl: signed.data.signedUrl, source: "custom" } };
  } catch {
    if (!updateStarted && storage) await removeOwnedPhoto(storage, path);
    return { ok: false, code: "save_failed" };
  }
}

export async function restoreGoogleAccountPhoto(expectedOwner: string): Promise<AccountPhotoResult> {
  if (typeof expectedOwner !== "string" || !expectedOwner) return { ok: false, code: "account_changed" };
  const owner = await requestOwner(expectedOwner);
  if (!owner.ok) return owner;
  if (!googleAccountPhoto(owner.user)) return { ok: false, code: "google_unavailable" };
  try {
    const saved = await owner.supabase.auth.updateUser({ data: { [ACCOUNT_AVATAR_METADATA_KEY]: null, [ACCOUNT_AVATAR_HIDDEN_KEY]: null } });
    if (saved.error || saved.data.user?.id !== owner.user.id || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY]
      || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_HIDDEN_KEY] === true)
      return { ok: false, code: "save_failed" };
    await removePreviousPhoto(owner.user);
    return { ok: true, profile: baseProfile(saved.data.user) };
  } catch { return { ok: false, code: "save_failed" }; }
}

async function removePreviousPhoto(user: User) {
  const previous = ownedAccountPhotoPath(user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY], user.id);
  if (previous) {
    try { await removeOwnedPhoto(createSupabaseAdmin(), previous); } catch { /* Private orphan cleanup is best effort. */ }
  }
}

/** "Remove photo": the account shows initials to everyone, even when it has a Google photo. The custom file is
 *  deleted after the change is confirmed; a later upload or "Use Google photo" brings a photo back. */
export async function removeAccountPhoto(expectedOwner: string): Promise<AccountPhotoResult> {
  if (typeof expectedOwner !== "string" || !expectedOwner) return { ok: false, code: "account_changed" };
  const owner = await requestOwner(expectedOwner);
  if (!owner.ok) return owner;
  try {
    const saved = await owner.supabase.auth.updateUser({ data: { [ACCOUNT_AVATAR_METADATA_KEY]: null, [ACCOUNT_AVATAR_HIDDEN_KEY]: true } });
    if (saved.error || saved.data.user?.id !== owner.user.id || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY]
      || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_HIDDEN_KEY] !== true)
      return { ok: false, code: "save_failed" };
    await removePreviousPhoto(owner.user);
    return { ok: true, profile: baseProfile(saved.data.user) };
  } catch { return { ok: false, code: "save_failed" }; }
}
