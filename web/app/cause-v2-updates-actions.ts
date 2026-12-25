"use server";

/*
 * Cause v2 organizer Updates (v4.2 source Manage32 Updates32e / PostUpdate32f), written to cause_v2_updates
 * (20261203110000_cause_v2_activity.sql). Every write first checks that the signed-in owner's wallet is the cause's
 * on-chain `config.creator`, read from Stellar at the moment of the write; the public reader drops any row whose
 * author is not the creator, so a stale or forged row can never show. No money moves and nothing is signed.
 * Photos (owner, 14 Dec 2026) go to the public `campaign-media` bucket through signed upload URLs made here, and the
 * row stores only public URLs built from paths in this cause's own folder, each checked in storage first.
 */

import { createHash, randomUUID } from "node:crypto";
import { CAMPAIGN_MEDIA_BUCKET, CAMPAIGN_MEDIA_MAX_FILE_BYTES } from "@/lib/campaign-media";
import {
  CAUSE_V2_UPDATE_PHOTOS_INVALID, causeV2UpdatePhotoFolder, causeV2UpdatePhotoMedia, causeV2UpdatePhotoPathOf, causeV2UpdatePhotoSha,
  checkedCauseV2UpdatePhotoFiles, checkedCauseV2UpdatePhotoPaths, checkedCauseV2UpdateText, isCauseV2UpdatePhotoPath,
} from "@/lib/cause-v2-updates";
import { failureSentence } from "@/lib/spend-check";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readCauseV2Campaign } from "@/lib/server/causeCampaignV2";
import { causeActionDeployment } from "@/lib/server/causeDeployments";

const UPDATES = "cause_v2_updates";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOAD_FAILED = "The photos could not be uploaded. Nothing was posted. Try again.";

/** The answer a screen shows, never network or chain text (lib/spend-check.ts). */
function fail(error: unknown, fallback = "The update could not be posted. Try again.") {
  return { ok: false as const, error: failureSentence(error, fallback) };
}

/** The signed-in organizer of this cause, verified against the chain; anyone else is refused. */
async function organizerOf(routeIdValue: unknown) {
  if (!supabaseAdminConfigured()) throw new Error("Updates are not available right now.");
  const wallet = await getConfirmationWallet("Sign in to post an update.");
  // [C2] The full route id names the deployment (a bare id means Cause v2 for one grace release), never "current";
  // updates stay open on an archive [C24].
  const { deployment, id } = causeActionDeployment(routeIdValue);
  const { contractId, campaign } = await readCauseV2Campaign(deployment, id);
  if (campaign.config.creator !== wallet.address) throw new Error("Only this cause's organizer can post updates.");
  return { wallet, contractId, campaign };
}

const photoBucket = () => createSupabaseAdmin().storage.from(CAMPAIGN_MEDIA_BUCKET);

/** Each photo is really in storage: a JPEG of at most 150 KB whose bytes hash to the sha256 its path is named by. */
async function checkPhotosStored(paths: readonly string[]) {
  const bucket = photoBucket();
  await Promise.all(paths.map(async path => {
    const { data, error } = await bucket.download(path);
    const bytes = data && !error ? new Uint8Array(await data.arrayBuffer()) : null;
    if (!bytes || bytes.length < 3 || bytes.length > CAMPAIGN_MEDIA_MAX_FILE_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff
      || createHash("sha256").update(bytes).digest("hex") !== causeV2UpdatePhotoSha(path)) throw new Error(CAUSE_V2_UPDATE_PHOTOS_INVALID);
  }));
}

/**
 * Signed upload URLs for 1 to 4 update photos (`files`: each prepared JPEG's size and sha256), in a fresh batch folder.
 * Only this cause's organizer gets them; the bucket itself refuses anything but image/jpeg up to 150 KB.
 */
export async function causeV2PrepareUpdatePhotos(routeIdValue: unknown, filesValue: unknown) {
  // ponytail: no cap beyond organizer-only and 4 per call; count the cause's folder first if uploads are ever abused.
  const created: string[] = [];
  try {
    const files = checkedCauseV2UpdatePhotoFiles(filesValue);
    const { contractId, campaign } = await organizerOf(routeIdValue);
    const folder = `${causeV2UpdatePhotoFolder(contractId, campaign.id)}${randomUUID()}/`;
    const bucket = photoBucket();
    const tickets: Array<{ path: string; token: string }> = [];
    for (const [index, file] of files.entries()) {
      const path = `${folder}${index}-${file.sha256}.jpg`;
      const { data, error } = await bucket.createSignedUploadUrl(path, { upsert: false });
      created.push(path);
      if (error || !data?.token || data.path !== path) throw new Error(UPLOAD_FAILED);
      tickets.push({ path, token: data.token });
    }
    return { ok: true as const, tickets };
  } catch (error) {
    if (created.length) await photoBucket().remove(created).catch(() => undefined);
    return fail(error, UPLOAD_FAILED);
  }
}

/** Removes photos uploaded for an update that was never saved (an upload or the save failed). Best effort. */
export async function causeV2DiscardUpdatePhotos(routeIdValue: unknown, pathsValue: unknown) {
  try {
    const { contractId, campaign } = await organizerOf(routeIdValue);
    const paths = checkedCauseV2UpdatePhotoPaths(pathsValue, contractId, campaign.id);
    if (paths.length) await photoBucket().remove(paths);
    return { ok: true as const };
  } catch (error) { return fail(error); }
}

/** Followers read these in News, so one organizer posts at most this many a day, over all their causes. */
const MAX_UPDATES_PER_DAY = 20;

/**
 * Post a new update, or save an edit to one this organizer posted (`updateId`). `photos` lists the update's photo paths
 * in order (kept ones and new uploads, at most 4); left out, as by a page from before photos, an edit keeps the
 * update's photos and a new update has none. A photo taken off an edited update is removed from storage.
 */
export async function causeV2SaveUpdate(routeIdValue: unknown, titleValue: unknown, bodyValue: unknown, updateIdValue?: unknown,
  photosValue?: unknown) {
  try {
    const { title, body } = checkedCauseV2UpdateText(titleValue, bodyValue);
    if (updateIdValue !== undefined && (typeof updateIdValue !== "string" || !UUID.test(updateIdValue)))
      throw new Error("This update could not be found.");
    const { wallet, contractId, campaign } = await organizerOf(routeIdValue);
    const paths = photosValue === undefined ? null : checkedCauseV2UpdatePhotoPaths(photosValue, contractId, campaign.id);
    const media = paths && causeV2UpdatePhotoMedia(new URL(SUPABASE_URL).origin, paths);
    const admin = createSupabaseAdmin();
    if (typeof updateIdValue === "string") {
      const before = await admin.from(UPDATES).select("media")
        .eq("update_id", updateIdValue).eq("contract_id", contractId).eq("campaign_id", campaign.id)
        .eq("owner_id", wallet.ownerId).eq("author_wallet", wallet.address).eq("status", "published").maybeSingle();
      if (before.error || !before.data) throw new Error("This update could not be found.");
      const folder = causeV2UpdatePhotoFolder(contractId, campaign.id);
      const had = (Array.isArray(before.data.media) ? before.data.media : []).flatMap((item: { url?: unknown }) => {
        const path = typeof item?.url === "string" ? causeV2UpdatePhotoPathOf(item.url) : null;
        return isCauseV2UpdatePhotoPath(path, folder) ? [path] : [];
      });
      if (paths) await checkPhotosStored(paths.filter(path => !had.includes(path)));
      const { data, error } = await admin.from(UPDATES).update({ title, body, ...(media ? { media } : {}), updated_at: new Date().toISOString() })
        .eq("update_id", updateIdValue).eq("contract_id", contractId).eq("campaign_id", campaign.id)
        .eq("owner_id", wallet.ownerId).eq("author_wallet", wallet.address).eq("status", "published")
        .select("update_id").maybeSingle();
      if (error || !data) throw new Error("This update could not be found.");
      const dropped = paths ? had.filter(path => !paths.includes(path)) : [];
      if (dropped.length) await photoBucket().remove(dropped).catch(() => undefined);
      return { ok: true as const, updateId: updateIdValue, edited: true };
    }
    // The organizer's own updates of the last day, removed ones too. Edits are never counted.
    const { count } = await admin.from(UPDATES).select("update_id", { count: "exact", head: true })
      .eq("owner_id", wallet.ownerId).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
    if ((count ?? 0) >= MAX_UPDATES_PER_DAY) throw new Error("You've posted many updates today. Try again tomorrow.");
    if (paths) await checkPhotosStored(paths);
    const { data, error } = await admin.from(UPDATES).insert({
      contract_id: contractId, campaign_id: campaign.id, owner_id: wallet.ownerId, author_wallet: wallet.address,
      title, body, media: media ?? [], status: "published",
    }).select("update_id").single();
    if (error || typeof data?.update_id !== "string") throw new Error("The update could not be posted. Try again.");
    return { ok: true as const, updateId: data.update_id, edited: false };
  } catch (error) { return fail(error); }
}

/** Take an update off the cause page. The row stays, marked removed, so nothing is deleted. */
export async function causeV2RemoveUpdate(routeIdValue: unknown, updateIdValue: unknown) {
  try {
    if (typeof updateIdValue !== "string" || !UUID.test(updateIdValue)) throw new Error("This update could not be found.");
    const { wallet, contractId, campaign } = await organizerOf(routeIdValue);
    const { data, error } = await createSupabaseAdmin().from(UPDATES).update({ status: "removed", updated_at: new Date().toISOString() })
      .eq("update_id", updateIdValue).eq("contract_id", contractId).eq("campaign_id", campaign.id)
      .eq("owner_id", wallet.ownerId).eq("author_wallet", wallet.address).eq("status", "published")
      .select("update_id").maybeSingle();
    if (error || !data) throw new Error("This update could not be found.");
    return { ok: true as const };
  } catch (error) { return fail(error, "The update could not be deleted. Try again."); }
}
