import { causeV5Metadata } from "@/lib/server/causeV5Pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The metadata JSON a Cause v5 cause committed on Stellar. 404 while SALAPI_CAUSE_V5 is `off` [C8]. */
export async function GET(_request: Request, { params }: { params: Promise<{ draftId: string }> }) {
  const json = await causeV5Metadata((await params).draftId);
  if (json === null) return Response.json({ error: "Cause metadata is unavailable." }, { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(json, { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=0, must-revalidate",
    "x-content-type-options": "nosniff" } });
}
