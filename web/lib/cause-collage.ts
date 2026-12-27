/**
 * Opsi 3 Kolase (owner decision, 16 Dec 2026): a phone's portrait or square photo is not cut to a thin strip in a wide
 * cause card. As many of the cause's own photos stand side by side as fill the card in about their own shape, one to
 * three, the cover first (components/ui/CauseCollage.tsx).
 */
export const COLLAGE_MAX = 3;

/** How many photos fill a frame `frame` wide (width ÷ height) with photos `photo` wide, given `available` photos. */
export function collageCount(frame: number, photo: number, available: number): number {
  if (!(frame > 0) || !(photo > 0) || !Number.isFinite(frame / photo)) return 1;
  return Math.max(1, Math.min(COLLAGE_MAX, available, Math.round(frame / photo)));
}

/** A photo a card may draw: a public https file (no credentials in it) or a path on this site. */
function shownPhoto(url: string): boolean {
  if (url.startsWith("/")) return !url.startsWith("//");
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch { return false; }
}

/** The cause's other still photos after its cover (`media` as the catalog row carries it; a video is never a panel): all of
 *  them, for the popup's swipe and the photo stories. A collage takes the first two (collageCount). */
export function causeMorePhotos(cover: string | null | undefined, media: unknown): string[] {
  if (!cover || !Array.isArray(media)) return [];
  const more: string[] = [];
  for (const item of media) {
    if (!item || typeof item !== "object") continue;
    const { type, url } = item as { type?: unknown; url?: unknown };
    if (type === "image" && typeof url === "string" && url !== cover && !more.includes(url) && shownPhoto(url)) more.push(url);
  }
  return more;
}

/** The cause's one video, which comes after its photos (never without a cover, as the photos). */
export function causeVideo(cover: string | null | undefined, media: unknown): string | undefined {
  if (!cover || !Array.isArray(media)) return undefined;
  return media.find(item => item?.type === "video" && typeof item.url === "string" && shownPhoto(item.url))?.url;
}
