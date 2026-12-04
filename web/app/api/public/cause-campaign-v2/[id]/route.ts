import { causeDetailGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** One published cause of Cause v2 (XLM), bound to CABBME… forever (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return causeDetailGET(request, id, "v2");
}
