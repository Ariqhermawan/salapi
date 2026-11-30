import { publicCauseV2Proof } from "@/lib/server/causeCampaignV2";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string; stage: string }> }) {
  if (new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause proof request." }, { status: 400, headers });
  const { id, stage } = await params;
  const result = await publicCauseV2Proof(id, stage);
  return Response.json(result, { status: result.ok ? 200 : 404, headers });
}
