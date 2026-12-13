import { CAMPAIGN_MEDIA_BUCKET, CAMPAIGN_MEDIA_MAX_FILE_BYTES } from "./campaign-media.ts";

/** Organizer Updates on a Cause v2 (v4.2 source PostUpdate32f: title up to 60, body up to 500 characters). */
export const CAUSE_V2_UPDATE_TITLE_MAX = 60;
export const CAUSE_V2_UPDATE_BODY_MAX = 500;

/** Trimmed title and body inside the source limits (the table allows more, the screen asks for these). */
export function checkedCauseV2UpdateText(titleValue: unknown, bodyValue: unknown) {
  if (typeof titleValue !== "string" || typeof bodyValue !== "string") throw new Error("Add a title and your update.");
  const title = titleValue.trim(), body = bodyValue.trim();
  if (!title || !body) throw new Error("Add a title and your update.");
  if ([...title].length > CAUSE_V2_UPDATE_TITLE_MAX) throw new Error("Use a title of 60 characters or fewer.");
  if ([...body].length > CAUSE_V2_UPDATE_BODY_MAX) throw new Error("Use 500 characters or fewer for your update.");
  return { title, body };
}

/*
 * Photos on an update (owner, 14 Dec 2026): up to 4 JPEGs of at most 150 KB in the public `campaign-media` bucket,
 * at `testnet/<contractId>/<campaignId>/updates/<batch uuid v4>/<index>-<sha256>.jpg`. Browsers upload through
 * server-made signed URLs; the update row stores public URLs the server builds from paths it validated here.
 */
export const CAUSE_V2_UPDATE_PHOTOS_MAX = 4;
export const CAUSE_V2_UPDATE_PHOTOS_INVALID = "The photos could not be verified. Add them again.";
const PUBLIC_PATH = `/storage/v1/object/public/${CAMPAIGN_MEDIA_BUCKET}/`;
const SHA256 = /^[a-f0-9]{64}$/;
const PHOTO_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/[0-3]-[a-f0-9]{64}\.jpg$/;

/** This cause's own folder for update photos. */
export const causeV2UpdatePhotoFolder = (contractId: string, campaignId: string) => `testnet/${contractId}/${campaignId}/updates/`;

/** The sha256 a valid photo path is named by. */
export const causeV2UpdatePhotoSha = (path: string) => path.slice(-68, -4);

/** True for a photo path in exactly this folder's pattern. */
export const isCauseV2UpdatePhotoPath = (path: unknown, folder: string): path is string =>
  typeof path === "string" && path.startsWith(folder) && PHOTO_FILE.test(path.slice(folder.length));

/** The photos a browser asks to upload: 1 to 4 distinct JPEGs, each named by its sha256 and at most 150 KB. */
export function checkedCauseV2UpdatePhotoFiles(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > CAUSE_V2_UPDATE_PHOTOS_MAX) throw new Error(CAUSE_V2_UPDATE_PHOTOS_INVALID);
  const files = value.map(file => {
    const { size, sha256 } = (file ?? {}) as { size?: unknown; sha256?: unknown };
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > CAMPAIGN_MEDIA_MAX_FILE_BYTES
      || typeof sha256 !== "string" || !SHA256.test(sha256)) throw new Error(CAUSE_V2_UPDATE_PHOTOS_INVALID);
    return { size, sha256 };
  });
  if (new Set(files.map(file => file.sha256)).size !== files.length) throw new Error(CAUSE_V2_UPDATE_PHOTOS_INVALID);
  return files;
}

/** The photo paths saved with one update: at most 4 distinct photos, each in this cause's own folder. */
export function checkedCauseV2UpdatePhotoPaths(value: unknown, contractId: string, campaignId: string): string[] {
  const folder = causeV2UpdatePhotoFolder(contractId, campaignId);
  if (!Array.isArray(value) || value.length > CAUSE_V2_UPDATE_PHOTOS_MAX || !value.every(path => isCauseV2UpdatePhotoPath(path, folder))
    || new Set(value.map(causeV2UpdatePhotoSha)).size !== value.length) throw new Error(CAUSE_V2_UPDATE_PHOTOS_INVALID);
  return [...value];
}

/** What the update row stores for validated paths: public URLs on this deployment's own storage, never a sent URL. */
export function causeV2UpdatePhotoMedia(storageOrigin: string, paths: readonly string[]) {
  return paths.map(path => ({ url: `${storageOrigin}${PUBLIC_PATH}${path}`, type: "image" as const }));
}

/** The storage path behind a photo URL on an update (the composer sends kept photos back as paths), else null. */
export function causeV2UpdatePhotoPathOf(url: string): string | null {
  const at = url.indexOf(PUBLIC_PATH);
  return at < 0 ? null : url.slice(at + PUBLIC_PATH.length);
}
