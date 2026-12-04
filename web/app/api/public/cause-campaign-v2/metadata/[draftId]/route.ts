import { causeMetadataGET } from "@/lib/server/causePublicRoutes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The metadata JSON a cause on Cause v2 (XLM), bound to CABBME… forever committed on Stellar (lib/server/causePublicRoutes.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  return causeMetadataGET(draftId, "v2");
}
