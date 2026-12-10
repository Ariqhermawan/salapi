// Cause photos are published to the configured Supabase project's public Storage bucket at their full upload size
// (about 1500 px wide, 180–350 KB JPEG, served `private, no-cache`). Home's three pick tiles and the LIVE strip's
// 46 px thumbnails drew those originals, so a phone downloaded megabytes for a 393 px screen. Covers on that one origin
// go through Next's image optimizer instead (resized, WebP, cached), with a `srcset` so the phone picks the width its
// screen needs. Anything else (a same-origin file, another host, a blob/data preview) is left exactly as given.
// `next.config.ts` allows the same origin and path in `images.remotePatterns`; both read NEXT_PUBLIC_SUPABASE_URL at
// build time, so they always agree. The elements keep their own markup and CSS (`<img>` with the same class), and a
// failed optimized load falls back to the original file (components/ui/MediaImg.tsx).

export const PUBLIC_MEDIA_PATH = "/storage/v1/object/public/";

/** Widths offered in a cover's srcset: all within Next's default `deviceSizes`/`imageSizes`, so the optimizer serves
 *  them. 1080 covers a 393 pt phone at 2.75×; the originals are 1500 px wide. */
export const MEDIA_WIDTHS = [128, 256, 384, 640, 828, 1080] as const;
export type MediaWidth = (typeof MEDIA_WIDTHS)[number];
const QUALITY = 75;

/** The https origin of the configured public media, or null when Supabase is not configured. */
export function publicMediaOrigin(supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!supabaseUrl) return null;
  try {
    const url = new URL(supabaseUrl);
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

/** True for a photo in the configured project's public Storage, the only remote files the optimizer accepts. */
export function isOptimizableMedia(src: string | null | undefined, origin = publicMediaOrigin()): src is string {
  if (!src || !origin) return false;
  try {
    const url = new URL(src);
    // No query string: next.config's remotePattern has `search: ""`, so the optimizer would refuse it.
    return url.origin === origin && url.pathname.startsWith(PUBLIC_MEDIA_PATH) && !url.search && !url.username && !url.password;
  } catch { return false; }
}

/** The optimizer's URL for `src` at `width` (the same form next/image's default loader writes). */
export function optimizedMediaUrl(src: string, width: MediaWidth): string {
  return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${QUALITY}`;
}

export type MediaSources = { src: string; srcSet?: string; sizes?: string };

/** `src`/`srcSet`/`sizes` for a cover drawn `sizes` wide, using only the widths from `min` to `max`. A file the
 *  optimizer does not handle comes back unchanged with no srcset. */
export function mediaSources(src: string, sizes: string, { min = 128, max = 1080 }: { min?: MediaWidth; max?: MediaWidth } = {},
  origin = publicMediaOrigin()): MediaSources {
  if (!isOptimizableMedia(src, origin)) return { src };
  const widths = MEDIA_WIDTHS.filter(width => width >= min && width <= max);
  return {
    src: optimizedMediaUrl(src, widths[widths.length - 1]),
    srcSet: widths.map(width => `${optimizedMediaUrl(src, width)} ${width}w`).join(", "),
    sizes,
  };
}
