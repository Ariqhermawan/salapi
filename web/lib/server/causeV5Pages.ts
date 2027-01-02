import "server-only";

import { parseCauseBudget } from "@/lib/cause-budget";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { parseCausePartner } from "@/lib/cause-partner";
import type { CauseV5Page } from "@/lib/cause-v5-view";
import { readCauseV5, verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { record } from "@/lib/server/causeV5Request";
import { readPublishedCausesByCampaign, readPublishedCauseV1Metadata } from "@/lib/server/causeV1Drafts";

/*
 * What a cause's own page says beside its Stellar record: story, photos, who it helps. It comes from the metadata JSON
 * the cause was launched with, and only when its hash is the one on Stellar; otherwise the cause shows without it.
 */

const PER_READ = 20;
type Publication = Awaited<ReturnType<typeof readPublishedCausesByCampaign>>[number];

/** The page of one cause from its published row, or null when the row is another cause's or not the text on Stellar. */
export function causeV5PageOf(campaign: CauseV5Campaign, { campaignId, metadataHash, metadataJson, media }: Publication): CauseV5Page | null {
  if (campaignId !== campaign.id.toString() || metadataHash !== campaign.metadataHash) return null;
  const raw: unknown = JSON.parse(metadataJson);
  if (!record(raw) || !record(raw.organizer) || !record(raw.beneficiary)) return null;
  const text = (value: unknown) => typeof value === "string" ? value : "";
  const photos = media.filter(item => item.type === "image"), cover = photos.find(item => item.cover) ?? photos[0];
  const files = Array.isArray(raw.beneficiaryProofs) ? raw.beneficiaryProofs : [];
  return { story: text(raw.story), organizer: text(raw.organizer.username) || null, helps: text(raw.beneficiary.name), location: text(raw.beneficiary.location),
    photos: [cover, ...photos.filter(item => item !== cover)].flatMap(item => item ? [item.url] : []), video: media.find(item => item.type === "video")?.url ?? null,
    budget: parseCauseBudget(raw.budget) ?? [], partner: parseCausePartner(raw.partner) ?? null,
    helpsProofs: files.flatMap(file => record(file) && text(file.url).startsWith("https://") ? [{ url: text(file.url), mimeType: text(file.mimeType) }] : []) };
}

/** The pages of a few causes, by campaign id. Null: it could not be read. A cause with no page, or one that does not match
 *  Stellar, is left out. */
export async function causeV5Pages(contractId: string, campaigns: readonly CauseV5Campaign[]): Promise<Map<bigint, CauseV5Page | null>> {
  const pages = new Map<bigint, CauseV5Page | null>();
  for (let start = 0; start < campaigns.length; start += PER_READ) {
    const some = campaigns.slice(start, start + PER_READ);
    const published = await readPublishedCausesByCampaign(contractId, some.map(campaign => campaign.id.toString())).catch(() => null);
    for (const campaign of some) {
      if (!published) { pages.set(campaign.id, null); continue; }
      const mine = published.find(item => item.campaignId === campaign.id.toString());
      const page = mine && causeV5PageOf(campaign, mine);
      if (page) pages.set(campaign.id, page);
    }
  }
  return pages;
}

/** The same for the donors' view of one cause, with why it has none: `storyUpdating` only when a page is published and it is not the
 *  text on Stellar, so an edit landed and its text comes. */
export async function causeV5PageToShow(contractId: string, campaign: CauseV5Campaign): Promise<{ page: CauseV5Page | null; storyUpdating?: true }> {
  const published = (await readPublishedCausesByCampaign(contractId, [campaign.id.toString()]).catch(() => null))?.[0];
  return { page: published ? causeV5PageOf(campaign, published) : null, ...(published && published.metadataHash !== campaign.metadataHash ? { storyUpdating: true } : {}) };
}

/** The published metadata JSON of a draft whose cause on Stellar committed to exactly this text; null otherwise. */
export async function causeV5Metadata(draftId: string): Promise<string | null> {
  try {
    const { contractId } = await verifiedCauseV5();
    const stored = await readPublishedCauseV1Metadata(draftId, contractId);
    const read = stored.ok ? await readCauseV5(BigInt(stored.campaignId)) : null;
    return stored.ok && read?.campaign.metadataHash === stored.metadataHash ? stored.metadataJson : null;
  } catch { return null; }
}
