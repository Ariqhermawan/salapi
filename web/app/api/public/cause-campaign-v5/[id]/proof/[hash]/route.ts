import { causeV5RouteId } from "@/lib/cause-deployment";
import { publicProofMetadata } from "@/lib/server/causeV5Proofs";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** The JSON whose SHA-256 is the proof on Stellar, byte for byte. 404 until the contract holds it, and while SALAPI_CAUSE_V5 is `off`. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; hash: string }> }) {
  const { id, hash } = await params;
  const route = causeV5RouteId(`v5-${id}`);
  const metadata = route && await publicProofMetadata(route.id, hash);
  return metadata ? new Response(metadata, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } })
    : Response.json({ ok: false, error: "This proof is not available." }, { status: 404, headers });
}
