import { publicCauseV1Detail } from "@/lib/server/causeCampaignV1";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Public versioned detail; unlisted campaigns and raw contract values stay hidden. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause request." }, { status: 400, headers });
  const { id } = await params;
  const result = await publicCauseV1Detail(id);
  return Response.json(result, { status: result.ok ? 200 : 404, headers });
}
