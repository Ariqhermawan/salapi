import { causeRecentDonationsGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** Home's LIVE strip for open causes of Cause v2 (XLM), bound to CABBME… forever: `?ids=29,26` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeRecentDonationsGET(request, "v2");
}
