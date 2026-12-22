import { causeMetadataGET } from "@/lib/server/causePublicRoutes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The metadata JSON a cause on the K14 USDC deployment (route prefix v4, organizer fee claimed apart) committed on Stellar (lib/server/causePublicRoutes.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  return causeMetadataGET(draftId, "v4");
}
