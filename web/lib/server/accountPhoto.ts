import "server-only";
import { randomUUID } from "node:crypto";
import { isAuthSessionMissingError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { dropSharedAccountPhoto } from "@/lib/server/sharedAccountPhoto";
import {
  ACCOUNT_AVATAR_BUCKET, ACCOUNT_AVATAR_METADATA_KEY,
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

/** The Google (or initials) profile: what everyone sees when the account has no custom photo. */
function baseProfile(user: User): AccountPhoto {
  const googlePhotoUrl = googleAccountPhoto(user);
  return { ownerId: user.id, email: typeof user.email === "string" ? user.email.trim() : "",
    photoUrl: googlePhotoUrl, googlePhotoUrl, source: googlePhotoUrl ? "google" : "initials" };
}

/** Signed URLs for owner-verified photo paths, kept for half of their one-hour life (perf round 3). A path is
 *  owner-prefixed and new for every upload (ownedAccountPhotoPath), so a kept URL is only ever returned for that same
 *  owner's same file; the stable URL also lets the browser reuse the image it already downloaded. */
const SIGNED_URL_SECONDS = 3600;
const SIGNED_URL_REUSE_MS = 30 * 60_000;
const MAX_SIGNED_URLS = 256;
const signedUrls = new Map<string, { url: string; until: number }>();

async function signedPhotoUrl(path: string): Promise<string | null> {
  const kept = signedUrls.get(path);
  if (kept && kept.until > Date.now()) return kept.url;
  const { data, error } = await createSupabaseAdmin().storage.from(ACCOUNT_AVATAR_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) { signedUrls.delete(path); return null; }
  if (signedUrls.size >= MAX_SIGNED_URLS) signedUrls.delete(signedUrls.keys().next().value as string);
  signedUrls.set(path, { url: data.signedUrl, until: Date.now() + SIGNED_URL_REUSE_MS });
  return data.signedUrl;
}

async function profileFor(user: User): Promise<AccountPhoto> {
  const profile = baseProfile(user);
  const source = accountPhotoSource(user);
  if (source.kind !== "custom") {
    // A saved path that does not belong to this account is reported, never followed.
    return user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY] ? { ...profile, warning: "storage_unavailable" } : profile;
  }
  const path = source.path;
  try {
    // Private, server-managed storage. The session and exact owner-prefixed
    // path are verified before privileged storage is accessed.
    const signedUrl = await signedPhotoUrl(path);
    if (!signedUrl) return { ...profile, warning: "storage_unavailable" };
    return { ...profile, photoUrl: signedUrl, source: "custom" };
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

/** Saves the path of the owner's custom photo (null: none). Other people's screens then ask for the photo again, also when
 *  the answer was lost: the change may have been made. */
async function savePhotoPath(owner: Extract<Owner, { ok: true }>, path: string | null) {
  try { return await owner.supabase.auth.updateUser({ data: { [ACCOUNT_AVATAR_METADATA_KEY]: path } }); }
  finally { dropSharedAccountPhoto(owner.user.id); }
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
    // Loaded only when a photo is uploaded: sharp's native binary no longer slows every cold photo READ (perf round 3).
    const { processAccountPhoto } = await import("@/lib/server/accountPhotoImage");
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
    const saved = await savePhotoPath(owner, path);
    if (saved.error || saved.data.user?.id !== owner.user.id || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY] !== path) {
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

/** Drops the custom photo, so the account shows what it has without one: its Google photo, else initials. The custom
 *  file is deleted only after the change is confirmed. No photo is ever hidden: an account with a Google photo always
 *  shows a photo (owner decision, 4 Dec 2026). */
async function clearCustomPhoto(owner: Extract<Owner, { ok: true }>): Promise<AccountPhotoResult> {
  try {
    const saved = await savePhotoPath(owner, null);
    if (saved.error || saved.data.user?.id !== owner.user.id || saved.data.user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY])
      return { ok: false, code: "save_failed" };
    await removePreviousPhoto(owner.user);
    return { ok: true, profile: baseProfile(saved.data.user) };
  } catch { return { ok: false, code: "save_failed" }; }
}

/** "Use Google photo": back from a custom photo to the account's Google photo. */
export async function restoreGoogleAccountPhoto(expectedOwner: string): Promise<AccountPhotoResult> {
  if (typeof expectedOwner !== "string" || !expectedOwner) return { ok: false, code: "account_changed" };
  const owner = await requestOwner(expectedOwner);
  if (!owner.ok) return owner;
  if (!googleAccountPhoto(owner.user)) return { ok: false, code: "google_unavailable" };
  return clearCustomPhoto(owner);
}

async function removePreviousPhoto(user: User) {
  const previous = ownedAccountPhotoPath(user.user_metadata?.[ACCOUNT_AVATAR_METADATA_KEY], user.id);
  if (previous) {
    try { await removeOwnedPhoto(createSupabaseAdmin(), previous); } catch { /* Private orphan cleanup is best effort. */ }
  }
}

/** "Remove photo", offered only to an account without a Google photo: deletes the custom upload, so people see the
 *  initials because there is no other photo. It never hides a photo: with a Google photo the result is that photo. */
export async function removeAccountPhoto(expectedOwner: string): Promise<AccountPhotoResult> {
  if (typeof expectedOwner !== "string" || !expectedOwner) return { ok: false, code: "account_changed" };
  const owner = await requestOwner(expectedOwner);
  if (!owner.ok) return owner;
  return clearCustomPhoto(owner);
}
