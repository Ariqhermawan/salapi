import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseOrganizer } from "@/lib/server/causeOrganizer";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (isLocalPreview || !StrKey.isValidEd25519PublicKey(wallet)) return new Response(null, { status: 404, headers });
  const organizer = await publicCauseOrganizer(wallet);
  return Response.json(organizer, { headers });
}
