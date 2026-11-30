import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause request." }, { status: 400, headers });
  const { id } = await params;
  const result = await publicCauseV2Detail(id, { allowUnlisted: true });
  return Response.json(result, { status: result.ok ? 200 : 503, headers });
}
