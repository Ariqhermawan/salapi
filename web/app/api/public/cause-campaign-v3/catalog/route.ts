import { causeCatalogGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** One catalog page of the USDC Cause v2 deployment (route prefix v3), with its phase-only `role` and `listed` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeCatalogGET(request, "v3");
}
