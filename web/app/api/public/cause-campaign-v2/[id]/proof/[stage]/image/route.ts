import { causeProofImageGET } from "@/lib/server/causePublicRoutes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A payout stage's proof image on Cause v2 (XLM), bound to CABBME… forever, served only once it matches its hash (publicCauseV2ProofImage). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; stage: string }> }) {
  const { id, stage } = await params;
  return causeProofImageGET(id, stage, "v2");
}
