import { publicAccountPhotoKey } from "@/lib/public-account-photo";
import { smallAccountPhotoCopy } from "@/lib/server/accountPhotoImage";
import { readPublicAccountPhotoImage } from "@/lib/server/publicAccountPhoto";

export const dynamic = "force-dynamic";
const base = { "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
/** Exactly `?v=<16 characters>`, or that and `&s=128` for the small copy, spelled one way only, so every viewer of one
 *  photo shares one edge copy of each size. */
const QUERY = /^\?v=[A-Za-z0-9_-]{16}(?:&s=128)?$/;
// `v` names one exact photo and only the account's current `v` is served (lib/server/publicAccountPhoto.ts): a changed
// photo is a new URL, and an old or made-up `v` is a 404. The bytes of a URL never change, so a browser keeps them a
// day and Vercel's edge an hour (after a photo change the old URL's edge copy is gone within the hour).
const kept = { "Cache-Control": "public, max-age=86400, immutable", "Vercel-CDN-Cache-Control": "max-age=3600" };
const notKept = { ...base, "Cache-Control": "no-store" };

/** A Salapi account's profile photo, by wallet or registered @username and its current `v`: a re-encoded 256 px JPEG
 *  (128 px with `&s=128`),
 *  404 for none (no account, no photo, or not its current `v`), 503 when that cannot be told. */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { search, searchParams } = new URL(request.url);
  if (!publicAccountPhotoKey(key) || !QUERY.test(search)) return new Response(null, { status: 404, headers: notKept });
  const image = await readPublicAccountPhotoImage(key, searchParams.get("v") ?? "");
  if (image.status === "ok") {
    const bytes = searchParams.has("s") ? await smallAccountPhotoCopy(image.bytes) : image.bytes;
    return new Response(new Uint8Array(bytes), { headers: { ...base, "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.length),
      // A Google photo standing in for a custom photo Storage could not serve: briefly, and never in a shared cache.
      ...(image.fallback ? { "Cache-Control": "private, max-age=60" } : kept) } });
  }
  return new Response(null, { status: image.status === "none" ? 404 : 503, headers: notKept });
}
