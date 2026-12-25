// Server side only (sharp). No "server-only" import, so the admin script
// scripts/set-organizer-avatar.mts runs this exact pipeline from Node.
import sharp from "sharp";
import { ACCOUNT_AVATAR_MAX_BYTES, accountPhotoSignatureAllowed } from "../account-photo.ts";

/** The pixel ceiling for any decoded account photo (4096 × 4096). */
export const ACCOUNT_PHOTO_MAX_INPUT_PIXELS = 16_777_216;

/**
 * The one account photo pipeline (upload, admin script): check the JPEG/PNG/WebP signature, decode with a pixel
 * limit, keep a single still frame, apply the EXIF orientation, crop to a 512 × 512 square and re-encode as JPEG q85.
 * No SVG, animation, executable payload or EXIF/GPS metadata survives. Null when the input is refused.
 */
export async function processAccountPhoto(input: Uint8Array): Promise<Buffer | null> {
  try {
    if (!accountPhotoSignatureAllowed(input)) return null;
    const decoder = sharp(input, { limitInputPixels: ACCOUNT_PHOTO_MAX_INPUT_PIXELS, failOn: "warning", animated: false });
    const metadata = await decoder.metadata();
    if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) !== 1) return null;
    const image = await decoder.rotate().resize(512, 512, { fit: "cover", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    return image.length && image.length <= ACCOUNT_AVATAR_MAX_BYTES ? image : null;
  } catch { return null; }
}

/** The 128 px copy of a photo publicAccountPhotoCopy() made, for the small circles (40 px on a 3x display). */
export const smallAccountPhotoCopy = (photo: Uint8Array): Promise<Buffer> => sharp(photo).resize(128, 128, { withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();

/**
 * A smaller public copy of a stored photo for other people's screens (avatars are at most 72 px, so 256 px covers a
 * 3x display). The stored JPEG is decoded and re-encoded again, so nothing but pixels is ever served.
 */
export async function publicAccountPhotoCopy(input: Uint8Array): Promise<Buffer | null> {
  try {
    if (!input.length || input.length > 4 * 1024 * 1024 || !accountPhotoSignatureAllowed(input)) return null;
    const decoder = sharp(input, { limitInputPixels: ACCOUNT_PHOTO_MAX_INPUT_PIXELS, failOn: "warning", animated: false });
    const metadata = await decoder.metadata();
    if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) !== 1) return null;
    const image = await decoder.rotate().resize(256, 256, { fit: "cover", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    return image.length ? image : null;
  } catch { return null; }
}
