import { causeProofImageGET } from "@/lib/server/causePublicRoutes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A payout stage's proof image on the K14 USDC deployment (route prefix v4, organizer fee claimed apart), served only once it matches its hash (publicCauseV2ProofImage). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; stage: string }> }) {
  const { id, stage } = await params;
  return causeProofImageGET(id, stage, "v4");
}
