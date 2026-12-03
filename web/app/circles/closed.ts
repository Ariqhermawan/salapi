import { redirect } from "next/navigation";
import { CAUSES_CATALOG_PATH } from "@/lib/campaign-discovery";
import { canonicalCircleTestnetSlug } from "@/lib/circles/testnet";
import { isLocalPreview } from "@/lib/local-preview";
import { readCircleDiscoveryMappings } from "@/lib/server/circlesTestnet";

// Owner decision, 2 Dec 2026: the fictional Circles catalog is closed in
// production and every /circles route opens the live Cause catalog instead.
// Local preview keeps the example screens. Call this before reading params so
// unknown slugs redirect too. D4 Testnet campaigns that were linked to a
// Circles slug stay reachable at /campaigns?id=N.
export function closeCirclesOutsidePreview(): void {
  if (!isLocalPreview) redirect(CAUSES_CATALOG_PATH);
}

/** Where a closed /circles/<slug> address goes: the D4 campaign its reviewed Testnet mapping names, so a
 *  donor with Testnet XLM in that escrow can still follow it and claim a refund; otherwise the live catalog. */
export async function closedCirclePath(slug: unknown): Promise<string> {
  const circleId = canonicalCircleTestnetSlug(slug);
  if (!circleId) return CAUSES_CATALOG_PATH;
  try {
    // One bounded DB read; every row is validated against the configured D4 contract and token.
    const mapping = (await readCircleDiscoveryMappings()).find(row => row.circleId === circleId);
    return mapping && /^[1-9]\d{0,19}$/.test(mapping.campaignId) ? `/campaigns?id=${mapping.campaignId}` : CAUSES_CATALOG_PATH;
  } catch {
    return CAUSES_CATALOG_PATH;
  }
}

/** The /circles/[id] routes: outside local preview, redirect before any fictional cause is read. */
export async function closeCircleSlugOutsidePreview(params: Promise<{ id: string }>): Promise<void> {
  if (isLocalPreview) return;
  const { id } = await params;
  redirect(await closedCirclePath(id));
}
