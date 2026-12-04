import { causeRecentDonationsGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** Home's LIVE strip for open causes of the USDC Cause v2 deployment (route prefix v3): `?ids=29,26` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeRecentDonationsGET(request, "v3");
}
