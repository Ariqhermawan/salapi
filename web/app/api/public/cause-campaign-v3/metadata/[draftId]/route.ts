import { causeMetadataGET } from "@/lib/server/causePublicRoutes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The metadata JSON a cause on the USDC Cause v2 deployment (route prefix v3) committed on Stellar (lib/server/causePublicRoutes.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  return causeMetadataGET(draftId, "v3");
}
