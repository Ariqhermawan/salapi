import { causeRecentDonationsGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** Home's LIVE strip for open causes of the K14 USDC deployment (route prefix v4, organizer fee claimed apart): `?ids=29,26` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeRecentDonationsGET(request, "v4");
}
