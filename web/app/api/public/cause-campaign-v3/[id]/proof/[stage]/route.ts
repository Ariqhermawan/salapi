import { causeProofGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** A payout stage's verified proof on the USDC Cause v2 deployment (route prefix v3); answered with Cache-Control no-store (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; stage: string }> }) {
  const { id, stage } = await params;
  return causeProofGET(request, id, stage, "v3");
}
