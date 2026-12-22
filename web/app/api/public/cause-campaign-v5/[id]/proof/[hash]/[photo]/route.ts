import { causeV5RouteId } from "@/lib/cause-deployment";
import { publicProofPhoto } from "@/lib/server/causeV5Proofs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One photo of a proof the contract holds, checked against its hash on every request, so a removed photo is gone at once. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; hash: string; photo: string }> }) {
  const { id, hash, photo } = await params;
  const route = causeV5RouteId(`v5-${id}`);
  const image = route && await publicProofPhoto(route.id, hash, photo);
  if (!image) return Response.json({ ok: false, error: "This photo is not available." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(image.bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=0, s-maxage=0, must-revalidate",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", ETag: `"${image.sha256}"` } });
}
