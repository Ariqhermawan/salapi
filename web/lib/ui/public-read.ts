import type { CircleTestnetCampaignResult } from "@/lib/circles/testnet";
import type { CampaignDonorFeedResult } from "@/lib/campaign-donor";
import type { Campaign } from "@/lib/campaign";
import type { CauseHistoryItem } from "@/lib/cause-history";

export type PublicCampaignState = { ok: true; contractId: string; now: string; campaigns: Omit<Campaign, "contribution">[]; circleLinks?: Record<string, string>;
  /** The links could not be read: a campaign without one may still be a catalog cause. */ linksUnread?: true }
  | { ok: false; error: string };

/** Display-only GETs can run beside private reads without the Server Action queue.
 * No cache, signer, contract selector, third-party origin or mutation fallback. */
async function read<T>(path: string): Promise<T> {
  const response = await fetch(path, { method: "GET", credentials: "same-origin", cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(20_000), headers: { "Accept": "application/json" } });
  if (!response.ok) throw new Error("Public data unavailable");
  return response.json() as Promise<T>;
}

export function readPublicCampaigns(before = "0") {
  return read<PublicCampaignState>(`/api/public/campaigns?before=${encodeURIComponent(before)}`);
}
/** One organizer's earlier Testnet (D4) causes, in one request (their public profile). */
export function readPublicCreatorCampaigns(creator: string) {
  return read<PublicCampaignState>(`/api/public/campaigns?creator=${encodeURIComponent(creator)}`);
}
export function readPublicCircleTestnet(circleId: string) {
  return read<CircleTestnetCampaignResult>(`/api/public/circles-testnet?circleId=${encodeURIComponent(circleId)}`);
}
export function readPublicCampaignDonors(campaignId: string, before = "") {
  return read<CampaignDonorFeedResult>(`/api/public/campaign-donors?campaignId=${encodeURIComponent(campaignId)}${before ? `&before=${encodeURIComponent(before)}` : ""}`);
}
/** One cause's withdrawals and photos (`v2-N` to `v5-N`), as its organizer's public profile lists them. */
export function readPublicCauseHistory(routeId: string) {
  return read<{ ok: true; history: CauseHistoryItem[] }>(`/api/public/cause-history/${encodeURIComponent(routeId)}`);
}
