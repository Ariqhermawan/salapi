import { causeFeaturedDisasterGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** The Disaster Vault's running disaster from the USDC Cause v2 deployment (route prefix v3), as a public GET beside the pool (publicCauseV2FeaturedDisaster). */
export async function GET(request: Request) {
  return causeFeaturedDisasterGET(request, "v3");
}
