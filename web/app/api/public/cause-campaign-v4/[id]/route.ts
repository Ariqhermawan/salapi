import { causeDetailGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** One published cause of the K14 USDC deployment (route prefix v4, organizer fee claimed apart) (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return causeDetailGET(request, id, "v4");
}
