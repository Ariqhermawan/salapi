import { redirect } from "next/navigation";
import { CAUSES_CATALOG_PATH } from "@/lib/campaign-discovery";
import { isLocalPreview } from "@/lib/local-preview";

// Owner decision, 2 Dec 2026: the fictional Circles catalog is closed in
// production and every /circles route opens the live Cause catalog instead.
// Local preview keeps the example screens. Call this before reading params so
// unknown slugs redirect too. D4 Testnet campaigns that were linked to a
// Circles slug stay reachable at /campaigns?id=N.
export function closeCirclesOutsidePreview(): void {
  if (!isLocalPreview) redirect(CAUSES_CATALOG_PATH);
}
