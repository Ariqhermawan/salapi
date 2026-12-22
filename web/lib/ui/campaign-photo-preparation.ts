import {
  CAMPAIGN_MEDIA_MIN_PHOTOS, CAMPAIGN_MEDIA_MAX_PHOTOS, CAMPAIGN_MEDIA_MAX_FILE_BYTES,
  CAMPAIGN_MEDIA_MAX_TOTAL_BYTES, CAMPAIGN_MEDIA_MAX_DIMENSION,
} from "../campaign-media";

// Any photo a phone takes is accepted and shrunk on the device: up to 64 MB, and up to 210 MP (the 108 and 200 MP camera
// modes) or 32,000 px a side (panoramas). Larger headers are refused before decoding, as a pixel bomb would be.
export const CAMPAIGN_PHOTO_MAX_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_INPUT_PIXELS = 210_000_000;
const MAX_INPUT_EDGE = 32_000;
// A photo with a longer side is downscaled while it is decoded, so a 24 to 200 MP photo never sits in memory at full size:
// iOS Safari caps a canvas at 4096 × 4096 (16.7 MP), and a 200 MP bitmap is 800 MB on any phone.
const DECODE_MAX_EDGE = 4096;
export type CampaignPhotoPreparationCode = "invalid_count" | "invalid_type" | "unsupported_format" | "too_large" | "duplicate_photos"
  | "invalid_image" | "animated" | "unsupported" | "preparation_failed";
export class CampaignPhotoPreparationError extends Error {
  constructor(public readonly code: CampaignPhotoPreparationCode) { super(code); this.name = "CampaignPhotoPreparationError"; }
}
type Dimensions = { width: number; height: number };
type DecodedPhoto = Dimensions & { source: CanvasImageSource; close: () => void };
/** Injectable browser boundaries keep the actual limits/resize algorithm testable. `resizeWidth`, when given, asks the
 *  decoder for an image that wide (after EXIF orientation), its height following the aspect ratio. */
export type CampaignPhotoPreparationEnvironment = {
  decode: (file: Blob, resizeWidth?: number) => Promise<DecodedPhoto>;
  encode: (image: DecodedPhoto, width: number, height: number, quality: number) => Promise<Blob>;
  digest: (bytes: Uint8Array) => Promise<string>;
};
const invalidImage = () => new CampaignPhotoPreparationError("invalid_image");
function validDimensions(width: number, height: number): Dimensions {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw invalidImage();
  if (width > MAX_INPUT_EDGE || height > MAX_INPUT_EDGE || width * height > MAX_INPUT_PIXELS) throw new CampaignPhotoPreparationError("too_large");
  return { width, height };
}

/** Check encoded dimensions before allocating a decoded image, including malformed headers. */
export function campaignPhotoDimensions(bytes: Uint8Array, mime: string): Dimensions {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === "image/png" && bytes.length >= 33 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)
    && String.fromCharCode(...bytes.slice(12, 16)) === "IHDR" && view.getUint32(8) === 13) {
    // A still campaign photo is required. Reject APNG before decoding it.
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset);
      if (length > bytes.length - offset - 12) throw invalidImage();
      if (String.fromCharCode(...bytes.slice(offset + 4, offset + 8)) === "acTL") throw new CampaignPhotoPreparationError("animated");
      offset += length + 12;
    }
    return validDimensions(view.getUint32(16), view.getUint32(20));
  }
  if (mime === "image/jpeg" && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset++] !== 0xff) throw invalidImage();
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda || marker === undefined) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) throw invalidImage();
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8) throw invalidImage();
        return validDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
      }
      offset += length;
    }
  }
  if (mime === "image/webp" && bytes.length >= 25 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") {
    const kind = String.fromCharCode(...bytes.slice(12, 16));
    const length = view.getUint32(16, true);
    if (length > bytes.length - 20) throw invalidImage();
    if (kind === "VP8X" && length >= 10 && bytes.length >= 30) {
      if (bytes[20] & 0x02) throw new CampaignPhotoPreparationError("animated"); // Animated WebP is not a still photo.
      const read24 = (offset: number) => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
      return validDimensions(read24(24) + 1, read24(27) + 1);
    }
    if (kind === "VP8 " && length >= 10 && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a)
      return validDimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    if (kind === "VP8L" && length >= 5 && bytes[20] === 0x2f)
      return validDimensions((bytes[21] | ((bytes[22] & 0x3f) << 8)) + 1, ((bytes[22] >> 6) | (bytes[23] << 2) | ((bytes[24] & 0x0f) << 10)) + 1);
  }
  throw invalidImage();
}

type PhotoType = "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "image/avif";
type InspectedPhoto = { type: PhotoType; size?: Dimensions };
const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
// HEIF/AVIF brands of a still image, and of an image sequence (an animation, refused like APNG and animated WebP).
const HEIF_STILL = ["heic", "heix", "heim", "heis", "mif1", "avif"], HEIF_SEQUENCE = ["msf1", "hevc", "hevx", "avis"];

/** What the file is, read from its bytes: phones and file pickers often send no type at all, or a generic one, so the
 *  type the browser reports is never trusted. JPEG, PNG and WebP are checked for size and animation here; HEIC and AVIF
 *  (the iPhone and Samsung camera formats) are sized from their largest `ispe` box when it is found. */
export function inspectPhoto(bytes: Uint8Array): InspectedPhoto {
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b);
  const webp = bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP";
  const type = jpeg ? "image/jpeg" : png ? "image/png" : webp ? "image/webp" : null;
  if (type) return { type, size: campaignPhotoDimensions(bytes, type) };
  if (bytes.length >= 16 && ascii(bytes, 4, 8) === "ftyp") {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const boxEnd = Math.min(view.getUint32(0), bytes.length), major = ascii(bytes, 8, 12), brands = [major];
    for (let offset = 16; offset + 4 <= boxEnd; offset += 4) brands.push(ascii(bytes, offset, offset + 4));
    if (HEIF_SEQUENCE.includes(major)) throw new CampaignPhotoPreparationError("animated");
    if (brands.some(brand => HEIF_STILL.includes(brand))) {
      let size: Dimensions | undefined;
      for (let at = bytes.indexOf(0x69, 4); at >= 4 && at + 16 <= Math.min(bytes.length, 1 << 20); at = bytes.indexOf(0x69, at + 1)) {
        if (ascii(bytes, at, at + 4) !== "ispe") continue;
        const width = view.getUint32(at + 8), height = view.getUint32(at + 12);
        if (!size || width * height > size.width * size.height) size = { width, height };
      }
      return { type: brands.includes("avif") && !brands.includes("heic") && !brands.includes("heix") ? "image/avif" : "image/heic",
        size: size && validDimensions(size.width, size.height) };
    }
  }
  throw new CampaignPhotoPreparationError("invalid_type");
}

/** The width to decode at, so the longest side is at most DECODE_MAX_EDGE whichever way EXIF turns the photo (browsers
 *  orient, then resize): it is the short side's share of DECODE_MAX_EDGE. A photo EXIF leaves as stored then decodes a
 *  little smaller (3,072 px long for 4:3), still above every upload size. */
function decodeWidth(size?: Dimensions) {
  if (!size || Math.max(size.width, size.height) <= DECODE_MAX_EDGE) return undefined;
  return Math.max(1, Math.round(DECODE_MAX_EDGE * Math.min(size.width, size.height) / Math.max(size.width, size.height)));
}

/** An <img> orients by EXIF in every browser and is drawn once onto a canvas of at most DECODE_MAX_EDGE: the fallback
 *  for Safari before 16 and Chrome before 112 (no "from-image") and for a decoder that refuses a large photo. */
async function decodeWithImage(file: Blob): Promise<DecodedPhoto> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const ratio = Math.min(1, DECODE_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * ratio)), height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context || !image.naturalWidth || !image.naturalHeight) throw invalidImage();
    context.drawImage(image, 0, 0, width, height);
    return { width, height, source: canvas, close: () => { canvas.width = canvas.height = 0; } };
  } finally { image.src = ""; URL.revokeObjectURL(url); }
}

const browserEnvironment: CampaignPhotoPreparationEnvironment = {
  async decode(file, resizeWidth) {
    if (typeof document === "undefined") throw new CampaignPhotoPreparationError("unsupported");
    if (typeof createImageBitmap === "function") {
      try {
        // Chrome and Safari orient first, then resize: resizeWidth is the width as the photo is shown.
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image", ...resizeWidth ? { resizeWidth, resizeQuality: "high" as const } : {} });
        return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() };
      } catch { /* The <img> below is tried next. */ }
    }
    return decodeWithImage(file);
  },
  async encode(image, width, height, quality) {
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new CampaignPhotoPreparationError("unsupported");
    // JPEG is opaque. A white base prevents black transparent areas.
    context.fillStyle = "#ffffff"; context.fillRect(0, 0, width, height);
    context.drawImage(image.source, 0, 0, width, height);
    try { return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(invalidImage()), "image/jpeg", quality)); }
    finally { canvas.width = canvas.height = 0; }
  },
  async digest(bytes) {
    if (!globalThis.crypto?.subtle) throw new CampaignPhotoPreparationError("unsupported");
    const hash = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  },
};

/** What every photo upload shrinks to on this device (the account photo takes its own, smaller size). Each server keeps its
 *  own limit as the guard: 1 MB for a Server Action body, 4.5 MB for five report photos in one request on Vercel. */
export const PHOTO_UPLOAD = { maxEdge: 2048, maxBytes: 700 * 1024 } as const;
export type PhotoUploadSize = { maxEdge: number; maxBytes: number };

/** Why a photo could not be used, as the copy tells it: a format we do not take, one this browser cannot open, too large,
 *  an animation, unreadable bytes, a photo added twice, or anything else. */
export type PhotoProblem = "type" | "format" | "too_large" | "animated" | "unreadable" | "duplicate" | "other";
export function photoProblem(failure: unknown): PhotoProblem {
  const code = failure instanceof CampaignPhotoPreparationError ? failure.code : null;
  return code === "invalid_type" ? "type" : code === "unsupported_format" ? "format" : code === "too_large" ? "too_large"
    : code === "animated" ? "animated" : code === "invalid_image" ? "unreadable" : code === "duplicate_photos" ? "duplicate" : "other";
}
const PHOTO_PROBLEM = {
  type: "Choose a JPG, PNG, WebP or HEIC photo.", format: "This browser can't open this photo format. Choose a JPG, PNG or WebP photo.",
  too_large: "This photo is too large to open. Choose another one.", animated: "Choose a still photo, not an animation.",
  unreadable: "This photo could not be read. Try another one.", duplicate: "This photo is already added.",
  other: "This photo could not be used. Try another one.",
} as const satisfies Record<PhotoProblem, string>;
/** The English line (a lib/i18n/cause-organizer.ts key) for a photo that could not be prepared. */
export const photoProblemText = (failure: unknown) => PHOTO_PROBLEM[photoProblem(failure)];

function checkInput(file: File) {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > CAMPAIGN_PHOTO_MAX_INPUT_BYTES) throw new CampaignPhotoPreparationError("too_large");
}

/** Decode at most DECODE_MAX_EDGE, labelled with the type its bytes show (an empty or generic file type would otherwise
 *  leave some decoders guessing). A decoder that fails on HEIC or AVIF means this browser cannot open the format. */
async function decodePhoto(file: File, photo: InspectedPhoto, environment: CampaignPhotoPreparationEnvironment) {
  try {
    const image = await environment.decode(file.type === photo.type ? file : new Blob([file], { type: photo.type }), decodeWidth(photo.size));
    try { validDimensions(image.width, image.height); } catch (error) { image.close(); throw error; }
    return image;
  } catch (error) {
    if (error instanceof CampaignPhotoPreparationError && (error.code === "unsupported" || error.code === "too_large")) throw error;
    throw new CampaignPhotoPreparationError(photo.type === "image/heic" || photo.type === "image/avif" ? "unsupported_format" : "invalid_image");
  }
}

/** A JPEG of at most `maxBytes`: the longest side `maxEdge` first, then 25 % smaller up to four times, each at falling quality. */
async function encodeWithin(image: DecodedPhoto, size: PhotoUploadSize, environment: CampaignPhotoPreparationEnvironment) {
  for (let resize = 0, maxEdge = size.maxEdge; resize < 5; resize++, maxEdge = Math.floor(maxEdge * .75)) {
    const ratio = Math.min(1, maxEdge / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * ratio)), height = Math.max(1, Math.round(image.height * ratio));
    for (const quality of [.84, .7, .55, .4]) {
      const candidate = await environment.encode(image, width, height, quality);
      if (candidate.type === "image/jpeg" && candidate.size > 0 && candidate.size <= size.maxBytes) return candidate;
    }
  }
  throw new CampaignPhotoPreparationError("preparation_failed");
}

/** One photo of any size the device can open, re-encoded here as a still JPEG within `size`: EXIF orientation applied,
 *  location and other metadata dropped. A browser that cannot re-encode keeps a JPEG, PNG or WebP that already fits. */
export async function shrinkPhoto(file: File, size: PhotoUploadSize = PHOTO_UPLOAD, environment = browserEnvironment): Promise<File> {
  checkInput(file);
  let photo: InspectedPhoto | undefined, image: DecodedPhoto | undefined;
  try {
    photo = inspectPhoto(new Uint8Array(await file.arrayBuffer()));
    image = await decodePhoto(file, photo, environment);
    const output = await encodeWithin(image, size, environment);
    return new File([output], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.jpg`, { type: "image/jpeg" });
  } catch (error) {
    if (error instanceof CampaignPhotoPreparationError && error.code === "unsupported" && photo && file.size <= size.maxBytes) {
      if (photo.type === "image/heic" || photo.type === "image/avif") throw new CampaignPhotoPreparationError("unsupported_format");
      return file.type === photo.type ? file : new File([file], file.name || "photo", { type: photo.type });
    }
    if (error instanceof CampaignPhotoPreparationError) throw error;
    throw invalidImage();
  } finally { image?.close(); }
}

/** SHA-256 hex of a prepared photo, the same digest the preparation uses (Cause update photos name their files by it). */
export const campaignPhotoSha256 = (bytes: Uint8Array) => browserEnvironment.digest(bytes);

/** Re-encode sequentially, stripping metadata, with enough room for multipart overhead below 1 MB. `count` is the D4
 *  gallery's 3 to 6 unless a caller names its own (Cause update photos: 1 to 4). */
export async function prepareCampaignPhotos(files: readonly File[], environment = browserEnvironment,
  count = { min: CAMPAIGN_MEDIA_MIN_PHOTOS, max: CAMPAIGN_MEDIA_MAX_PHOTOS }): Promise<File[]> {
  if (files.length < count.min || files.length > count.max) throw new CampaignPhotoPreparationError("invalid_count");
  for (const file of files) checkInput(file);
  const inputHashes = new Set<string>(), outputHashes = new Set<string>(), prepared: File[] = [];
  for (const file of files) {
    let image: DecodedPhoto | undefined;
    try {
      const input = new Uint8Array(await file.arrayBuffer());
      const photo = inspectPhoto(input);
      const originalHash = await environment.digest(input);
      if (inputHashes.has(originalHash)) throw new CampaignPhotoPreparationError("duplicate_photos");
      inputHashes.add(originalHash);
      image = await decodePhoto(file, photo, environment);
      const output = await encodeWithin(image, { maxEdge: CAMPAIGN_MEDIA_MAX_DIMENSION, maxBytes: CAMPAIGN_MEDIA_MAX_FILE_BYTES }, environment);
      const outputHash = await environment.digest(new Uint8Array(await output.arrayBuffer()));
      if (outputHashes.has(outputHash)) throw new CampaignPhotoPreparationError("duplicate_photos");
      outputHashes.add(outputHash);
      prepared.push(new File([output], `campaign-photo-${prepared.length + 1}.jpg`, { type: "image/jpeg" }));
    } catch (error) {
      if (error instanceof CampaignPhotoPreparationError) throw error;
      throw invalidImage();
    } finally { image?.close(); }
  }
  if (prepared.reduce((total, file) => total + file.size, 0) > CAMPAIGN_MEDIA_MAX_TOTAL_BYTES) throw new CampaignPhotoPreparationError("too_large");
  return prepared;
}
