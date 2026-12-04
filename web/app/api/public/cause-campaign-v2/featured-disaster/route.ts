import { causeFeaturedDisasterGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** The Disaster Vault's running disaster from Cause v2 (XLM), bound to CABBME… forever, as a public GET beside the pool (publicCauseV2FeaturedDisaster). */
export async function GET(request: Request) {
  return causeFeaturedDisasterGET(request, "v2");
}
