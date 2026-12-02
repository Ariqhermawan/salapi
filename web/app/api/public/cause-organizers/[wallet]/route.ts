import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseOrganizer } from "@/lib/server/causeOrganizer";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (isLocalPreview || !StrKey.isValidEd25519PublicKey(wallet)) return new Response(null, { status: 404, headers });
  const query = new URL(request.url).searchParams;
  if (query.size > 1 || (query.size === 1 && query.get("scope") !== "profile")) return new Response(null, { status: 400, headers });
  const { handle, rating, profile } = await publicCauseOrganizer(wallet);
  return Response.json(query.size ? { handle, rating, profile } : { handle, rating }, { headers });
}
