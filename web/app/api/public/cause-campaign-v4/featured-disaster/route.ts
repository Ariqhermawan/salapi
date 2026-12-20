import { causeFeaturedDisasterGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** The Disaster Vault's running disaster from the K14 USDC deployment (route prefix v4, organizer fee claimed apart), as a public GET beside the pool (publicCauseV2FeaturedDisaster). */
export async function GET(request: Request) {
  return causeFeaturedDisasterGET(request, "v4");
}
