import { publicCauseV2Metadata } from "@/lib/server/causeCampaignV2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const result = await publicCauseV2Metadata(draftId);
  if (!result.ok) return Response.json({ error: result.error }, { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(result.metadataJson, { status: 200, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "public, max-age=0, s-maxage=0, must-revalidate",
  } });
}
