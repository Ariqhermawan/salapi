import { causeRecentDonationsGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** Home's LIVE strip for open Cause v5 causes (withdraw anytime), empty until SALAPI_CAUSE_V5 is `default`: `?ids=29,26` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeRecentDonationsGET(request, "v5");
}
