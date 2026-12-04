import { causeCatalogGET } from "@/lib/server/causePublicRoutes";

export const dynamic = "force-dynamic";

/** One catalog page of Cause v2 (XLM), bound to CABBME… forever, with its phase-only `role` and `listed` (lib/server/causePublicRoutes.ts). */
export async function GET(request: Request) {
  return causeCatalogGET(request, "v2");
}
