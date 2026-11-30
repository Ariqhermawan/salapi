import { publicCauseV2ProofImage } from "@/lib/server/causeCampaignV2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; stage: string }> }) {
  const { id, stage } = await params;
  const result = await publicCauseV2ProofImage(id, stage);
  if (!result.ok) return Response.json({ error: result.error }, { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(Buffer.from(result.bytes), { status: 200, headers: {
    "content-type": result.mimeType,
    "content-length": String(result.bytes.byteLength),
    "cache-control": "public, max-age=0, s-maxage=0, must-revalidate",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "etag": `\"${result.sha256}\"`,
  } });
}
