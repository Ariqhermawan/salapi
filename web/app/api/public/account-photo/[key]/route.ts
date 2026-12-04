import { publicAccountPhotoKey } from "@/lib/public-account-photo";
import { readPublicAccountPhotoImage } from "@/lib/server/publicAccountPhoto";

export const dynamic = "force-dynamic";
const base = { "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
// Brief caches only, so a changed or removed photo is gone within about a minute: the edge keeps a copy 10 s (30 s
// while it refreshes), a browser 60 s. `v` changes with the photo, so a new photo is a new URL.
const cached = { "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/** A Salapi account's profile photo, by wallet or registered @username: a re-encoded 256 px JPEG, or 404 for none. */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const query = new URL(request.url).searchParams;
  if (!publicAccountPhotoKey(key) || [...query.keys()].some(name => name !== "v") || query.getAll("v").length > 1)
    return new Response(null, { status: 404, headers: { ...base, "Cache-Control": "no-store" } });
  const image = await readPublicAccountPhotoImage(key);
  if (image.status === "ok") {
    return new Response(new Uint8Array(image.bytes), { headers: { ...base, ...cached, "Content-Type": "image/jpeg",
      "Content-Length": String(image.bytes.length), "Cache-Control": "public, max-age=60" } });
  }
  return new Response(null, { status: image.status === "none" ? 404 : 503,
    headers: { ...base, "Cache-Control": "no-store", ...(image.status === "none" ? cached : {}) } });
}
