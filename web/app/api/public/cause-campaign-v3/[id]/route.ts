import { causeDetailGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** One published cause of the USDC Cause v2 deployment (route prefix v3) (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return causeDetailGET(request, id, "v3");
}
