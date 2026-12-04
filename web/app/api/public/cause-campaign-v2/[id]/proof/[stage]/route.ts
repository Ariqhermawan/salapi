import { causeProofGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** A payout stage's verified proof on Cause v2 (XLM), bound to CABBME… forever; answered with Cache-Control no-store (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; stage: string }> }) {
  const { id, stage } = await params;
  return causeProofGET(request, id, stage, "v2");
}
