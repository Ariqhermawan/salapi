// Reads an exchange's deposit QR on the device: a photo or a camera frame. Nothing here uploads, saves or logs a
// picture. The browser's own BarcodeDetector is used where it exists (Android Chrome); everywhere else (iPhone,
// computers) the small `qr` decoder is downloaded, only when someone scans or picks a photo.

export type QrHit = {
  text: string;
  /** Where the QR ends in the picture, 0 (top) to 1 (bottom): the memo is printed under it. */
  bottom: number;
};
export type QrPixels = { width: number; height: number; data: Uint8ClampedArray };

/** A phone screenshot is about 1200 x 2600. A longer photo is scaled down: a canvas on iPhone has a size limit. */
const PHOTO_MAX_EDGE = 2600;
/** The camera picture is cut to the square the frame shows, this many pixels a side. */
const FRAME_EDGE = 640;
/** One photo is worth a second look; a camera frame is not, because the next one is already coming. */
const PHOTO_TIME_MS = 600;
const FRAME_TIME_MS = 24;

type NativeDetector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string; boundingBox: { y: number; height: number } }[]> };
type NativeDetectorClass = { new (options: { formats: string[] }): NativeDetector; getSupportedFormats?: () => Promise<string[]> };

/** The bundled decoder over plain pixels. Null when the picture has no QR it can read. */
export async function qrInPixels(image: QrPixels, timeLimit = PHOTO_TIME_MS): Promise<QrHit | null> {
  const { decodeQR } = await import("qr/decode.js");
  let bottom = 1;
  try {
    const text = decodeQR(image, {
      timeLimit,
      pointsOnDetect: ({ boundingBox }) => { bottom = (boundingBox.y + boundingBox.height) / image.height; },
    });
    return { text, bottom: Math.min(1, Math.max(0, bottom)) };
  } catch { return null; } // The decoder throws when there is no QR: that is an answer, not a fault.
}

async function nativeDetector(): Promise<NativeDetector | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Native) return null;
  try {
    // Some browsers have the class but not the service behind it: they list no format.
    if (Native.getSupportedFormats && !(await Native.getSupportedFormats()).includes("qr_code")) return null;
    return new Native({ formats: ["qr_code"] });
  } catch { return null; }
}

async function qrInCanvas(canvas: HTMLCanvasElement, native: NativeDetector | null, frame: boolean): Promise<QrHit | null> {
  if (native) {
    try {
      const [hit] = await native.detect(canvas);
      if (hit) return { text: hit.rawValue, bottom: Math.min(1, (hit.boundingBox.y + hit.boundingBox.height) / canvas.height) };
      if (frame) return null;
    } catch { /* The phone's own reader is not available: the bundled one takes over. */ }
  }
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return context ? qrInPixels(context.getImageData(0, 0, canvas.width, canvas.height), frame ? FRAME_TIME_MS : PHOTO_TIME_MS) : null;
}

/** The QR in a photo or a screenshot, or null when there is none (or the file is not a picture this browser opens).
 *  Rejects when the decoder could not be downloaded. */
export async function qrInPhoto(file: Blob): Promise<QrHit | null> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { return null; }
  try {
    const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d", { willReadFrequently: true })?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await qrInCanvas(canvas, await nativeDetector(), false);
  } finally { bitmap.close(); }
}

/** `reader`: the decoder could not be downloaded, so neither the camera nor a photo can be read now. */
export type CameraProblem = "blocked" | "missing" | "reader";

/** This page was loaded without the camera permission (proxy.ts opens it on the withdraw page only), so a reload of the
 *  withdraw address is needed before the browser will even ask. Browsers without the check ignore that header. */
export function cameraNeedsReload(): boolean {
  const policy = (document as { featurePolicy?: { allowsFeature?: (name: string) => boolean } }).featurePolicy;
  return policy?.allowsFeature?.("camera") === false;
}

/** Looks for a QR in the back camera until one is read or `signal` aborts, which also turns the camera off. Resolves a
 *  problem when there is no picture to look at, else null once the camera runs. */
export async function scanWithCamera(video: HTMLVideoElement, onText: (text: string) => void, signal: AbortSignal): Promise<CameraProblem | null> {
  if (!navigator.mediaDevices?.getUserMedia) return "missing";
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } });
  } catch (cause) {
    const name = cause instanceof DOMException ? cause.name : "";
    return name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "blocked";
  }
  const stop = () => { stream.getTracks().forEach(track => track.stop()); video.srcObject = null; };
  if (signal.aborted) { stop(); return null; }
  signal.addEventListener("abort", stop, { once: true });
  video.srcObject = stream;
  try { await video.play(); } catch { /* Autoplay is allowed for a muted camera; a paused video still decodes. */ }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = FRAME_EDGE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const native = await nativeDetector();
  try { if (!native) await import("qr/decode.js"); } catch { stop(); return "reader"; }
  const look = async () => {
    if (signal.aborted) return;
    const edge = Math.min(video.videoWidth, video.videoHeight);
    if (edge > 0 && context) {
      context.drawImage(video, (video.videoWidth - edge) / 2, (video.videoHeight - edge) / 2, edge, edge, 0, 0, FRAME_EDGE, FRAME_EDGE);
      const hit = await qrInCanvas(canvas, native, true).catch(() => null); // The next frame is another try.
      if (signal.aborted) return;
      if (hit) { onText(hit.text); return; }
    }
    window.setTimeout(() => void look(), 120);
  };
  void look();
  return null;
}

/** The address inside a deposit QR: the bare address most exchanges print, or the one a payment link carries
 *  (`web+stellar:pay?destination=G…`, `stellar:G…`). Anything else comes back as it is, so the same check that reads a
 *  pasted address can say what is wrong with it. */
export function addressFromQr(text: string): string {
  const value = text.trim();
  const link = /^(?:web\+)?stellar:(?:pay\?|tx\?)?(.*)$/i.exec(value);
  if (!link) return value;
  const destination = new URLSearchParams(link[1]).get("destination");
  return destination ?? link[1].split("?")[0];
}

/** Which other network an address that is not Stellar's most likely belongs to; null when it is not recognisable. */
export function otherNetwork(text: string): "evm" | "tron" | null {
  if (/(?:^|:)0x[0-9a-f]{40}/i.test(text.trim())) return "evm";
  return /^(?:tron:)?T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text.trim()) ? "tron" : null;
}
