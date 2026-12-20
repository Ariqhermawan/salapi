import { causeCatalogGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** One catalog page of the K14 USDC deployment (route prefix v4, organizer fee claimed apart), with its phase-only `role` and `listed` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeCatalogGET(request, "v4");
}
