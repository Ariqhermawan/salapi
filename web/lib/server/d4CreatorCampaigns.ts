import "server-only";

import { publicCampaignState } from "@/app/campaign-actions";
import { publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { isInternalD4Campaign } from "@/lib/campaign-discovery";

/*
 * An organizer's earlier Testnet (D4) causes for their public profile. The profile used to page the whole D4 list
 * from the browser (up to ten requests, one after another) on every visit, for every organizer, to keep the few whose
 * creator is this wallet. Here the server pages it once into a shared public snapshot (lib/server/publicCatalogSnapshot.ts,
 * guest data only) and answers one organizer's causes in one request, so the browser asks once, and an organizer with
 * no D4 cause gets an empty list from the warm copy. The causes themselves are the same verified public records.
 */

const PAGE_SIZE = 10;
const MAX_PAGES = 10;
type Page = Awaited<ReturnType<typeof publicCampaignState>>;
type Campaigns = Extract<Page, { ok: true }>["campaigns"];
export type D4CreatorCampaigns = { ok: true; contractId: string; now: string; campaigns: Campaigns } | { ok: false; error: string };

/** Every public D4 cause, newest first, read the way the profile read it: ten pages of ten at most. */
async function readAllD4Campaigns(): Promise<D4CreatorCampaigns> {
  const campaigns: Campaigns = [];
  let contractId = "";
  let now = "0";
  let before = "0";
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await publicCampaignState(before);
    if (!result.ok) return result;
    if (contractId && result.contractId !== contractId) return { ok: false, error: "Cause discovery data is unavailable" };
    contractId = result.contractId;
    now = result.now;
    for (const campaign of result.campaigns) if (!campaigns.some(existing => existing.id === campaign.id)) campaigns.push(campaign);
    const last = result.campaigns.at(-1)?.id;
    if (result.campaigns.length < PAGE_SIZE || !last || last === before) break;
    before = last;
  }
  return { ok: true, contractId, now, campaigns };
}

const allD4Campaigns = publicCatalogSnapshot(["d4-campaigns", "all"], readAllD4Campaigns);

/** The public D4 causes this wallet created (the creator wallet is public on-chain). */
export async function publicD4CreatorCampaigns(creator: string): Promise<D4CreatorCampaigns> {
  const all = await allD4Campaigns();
  return all.ok ? { ...all, campaigns: all.campaigns.filter(campaign => campaign.config.creator === creator && !isInternalD4Campaign(campaign)) } : all;
}
