import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { parseCauseV1Campaign, type CauseV1Campaign } from "@/lib/cause-campaign-v1";
import type { CauseV1CatalogCause, CauseV1CatalogResult } from "@/lib/cause-v1-catalog";
import { causeV1RatingTotals } from "@/lib/cause-v1-detail";
import { isMissingCause } from "@/lib/cause-deployment";
import { CAUSE_V1_MAX_ID, parseCauseV1Id } from "@/lib/cause-v1-route";
import { isLocalPreview } from "@/lib/local-preview";
import { causeCampaignV1Id, CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { readPublishedCauseV1CatalogMetadata, readPublishedCauseV1Metadata } from "@/lib/server/causeV1Drafts";
import { readCauseV1Trending } from "@/lib/server/causeV1Trending";
import { causeTrendStats } from "@/lib/cause-trending";
import { memoizeSuccess } from "@/lib/server/memoize-success";

const PAGE_SIZE = 20;

export type PublicCauseV1Page = {
  contractId: string;
  now: string;
  campaigns: CauseV1Campaign[];
  nextBefore: string | null;
};

export function causeV1Id(value: unknown, allowZero = false): bigint {
  const id = parseCauseV1Id(value, allowZero);
  if (id === null) throw new Error("Invalid cause ID.");
  return id;
}

/** Version and token are fixed for a contract ID; verified once a minute per instance. */
const verifiedCauseV1DeploymentRead = memoizeSuccess(readVerifiedCauseV1Deployment, 60_000);

export function verifiedCauseV1Deployment(): Promise<string> {
  return verifiedCauseV1DeploymentRead();
}

async function readVerifiedCauseV1Deployment(): Promise<string> {
  const contractId = causeCampaignV1Id();
  if (!contractId || !StrKey.isValidContract(contractId)) throw new Error("Cause v1 is not configured.");
  const [version, token] = await Promise.all([
    readContract(contractId, "version"),
    readContract(contractId, "token"),
  ]);
  if (version !== 1 || token !== CONTRACTS.tokenXlmSac) throw new Error("Cause v1 deployment does not match its pinned Testnet version.");
  return contractId;
}

function publicCause(value: unknown): CauseV1Campaign {
  const campaign = parseCauseV1Campaign(value);
  if (campaign.config.token !== CONTRACTS.tokenXlmSac) throw new Error("Cause v1 token configuration changed.");
  return campaign;
}

/** Public discovery is read-only and never loads a viewer wallet or contribution. */
export async function publicCauseV1Page(beforeValue: unknown = "0") {
  try {
    const before = causeV1Id(beforeValue, true);
    const contractId = await verifiedCauseV1Deployment();
    const [nowValue, rawValue] = await Promise.all([
      readContract(contractId, "clock"),
      readContract(contractId, "campaigns", [sc.u64(before), sc.u32(PAGE_SIZE)]),
    ]);
    if (typeof nowValue !== "bigint" || nowValue <= 0n || nowValue > CAUSE_V1_MAX_ID
      || !Array.isArray(rawValue) || rawValue.length > PAGE_SIZE) throw new Error("Cause v1 discovery is unavailable.");
    const campaigns = rawValue.map(publicCause);
    if (campaigns.some((campaign, index) => (before > 0n && BigInt(campaign.id) >= before)
      || index > 0 && BigInt(campaign.id) >= BigInt(campaigns[index - 1].id)))
      throw new Error("Cause v1 discovery order is invalid.");
    return {
      ok: true as const,
      page: {
        contractId,
        now: nowValue.toString(),
        campaigns: campaigns.filter(campaign => !campaign.unlisted),
        nextBefore: rawValue.length === PAGE_SIZE ? campaigns[campaigns.length - 1]?.id ?? null : null,
      } satisfies PublicCauseV1Page,
    };
  } catch {
    return { ok: false as const, error: "Cause data is unavailable. Refresh and try again." };
  }
}

/** Direct URLs can show unlisted causes; discovery remains filtered and viewer state stays private. */
export async function publicCauseV1Detail(idValue: unknown, options: { allowUnlisted?: boolean } = {}) {
  const unavailable: { ok: false; error: string; /** It could not be read now, so it may well exist. */ unread?: true } =
    { ok: false, error: "Cause not found or temporarily unavailable." };
  const id = parseCauseV1Id(idValue);
  if (id === null || !causeCampaignV1Id()) return unavailable;
  try {
    const contractId = await verifiedCauseV1Deployment();
    const campaign = publicCause(await readContract(contractId, "campaign", [sc.u64(id)]));
    if (campaign.id !== id.toString() || campaign.unlisted && !options.allowUnlisted)
      return { ok: false as const, error: "Cause not found." };
    return { ok: true as const, contractId, campaign };
  } catch (error) { return isMissingCause(error) ? unavailable : { ...unavailable, unread: true as const }; }
}

type PublishedMetadata = Extract<Awaited<ReturnType<typeof readPublishedCauseV1Metadata>>, { ok: true }>;
type CatalogMetadata = Awaited<ReturnType<typeof readPublishedCauseV1CatalogMetadata>>[number];

function matchingMetadata(stored: Omit<PublishedMetadata, "ok">, campaign: CauseV1Campaign, contractId: string) {
  const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app");
  const expectedUri = new URL(`/api/public/cause-campaign-v1/metadata/${stored.draftId}`, origin).href;
  if (stored.contractId !== contractId || campaign.id !== stored.campaignId
    || campaign.metadataUri !== expectedUri || campaign.metadataHash !== stored.metadataHash)
    throw new Error("Cause metadata does not match the published chain record.");
  const metadata = JSON.parse(stored.metadataJson) as Record<string, unknown>;
  if (metadata.version !== 1 || metadata.draftId !== stored.draftId || metadata.contractId !== contractId
    || metadata.metadataUri !== expectedUri || metadata.title !== campaign.title || metadata.category !== campaign.category
    || metadata.summary !== campaign.summary) throw new Error("Cause metadata is invalid.");
  return metadata;
}

function verifiedPublication(campaign: CauseV1Campaign, stored: CatalogMetadata, contractId: string) {
  const metadata = matchingMetadata(stored, campaign, contractId);
  const organizer = metadata.organizer as { wallet?: unknown } | null;
  const beneficiary = metadata.beneficiary as { location?: unknown; wallet?: unknown } | null;
  const location = beneficiary?.location;
  const manifest = metadata.media;
  if (typeof location !== "string" || location.length < 2 || location.length > 60
    || organizer?.wallet !== campaign.config.creator || beneficiary?.wallet !== campaign.config.beneficiary
    || metadata.fundingDeadline !== campaign.config.fundingDeadline || metadata.recurring !== campaign.config.recurring
    || metadata.organizerFeeBps !== campaign.config.organizerFeeBps
    || !Array.isArray(manifest) || manifest.length !== stored.media.length
    || stored.media.filter(item => item.type === "image").length !== campaign.photoCount) return null;

  // Files were hashed before publication. The manifest binds those exact public objects to the chain record.
  const media = stored.media.map(({ url, type, mimeType, sha256, sizeBytes, cover, width, height }, index) => {
    const item = manifest[index] as Record<string, unknown> | null;
    if (!item || item.url !== url || item.type !== type || item.mimeType !== mimeType || item.sha256 !== sha256
      || item.sizeBytes !== sizeBytes || item.cover !== (cover === true) || item.width !== width || item.height !== height)
      throw new Error("The Cause media manifest changed.");
    return { url, type, sha256, cover: cover === true };
  });
  const coverSrc = media.find(item => item.type === "image" && item.cover)?.url;
  return coverSrc ? { metadata, location, coverSrc, media } : null;
}

export function projectCauseV1CatalogCause(campaign: CauseV1Campaign, stored: CatalogMetadata, contractId: string): CauseV1CatalogCause | null {
  try {
    const publication = verifiedPublication(campaign, stored, contractId);
    if (!publication) return null;
    const goal = publication.metadata.goal as { usdCents?: unknown } | null;
    const goalUsdCents = goal?.usdCents;
    if (typeof goalUsdCents !== "number" || !Number.isSafeInteger(goalUsdCents)
      || goalUsdCents < 100 || goalUsdCents > 10_000_000_000) return null;
    return { id: campaign.id, title: campaign.title, category: campaign.category, summary: campaign.summary,
      creatorWallet: campaign.config.creator, creatorUsername: null,
      location: publication.location, coverSrc: publication.coverSrc, media: publication.media,
      createdAt: campaign.createdAt, fundingDeadline: campaign.config.fundingDeadline, goal: campaign.goal, goalUsdCents,
      total: campaign.total, netTotal: campaign.netTotal, state: campaign.state, paused: campaign.paused, donorCount: campaign.donorCount,
      recentDonorCount: null, ratings: causeV1RatingTotals(campaign), recurring: campaign.config.recurring };
  } catch { return null; }
}

export async function publicCauseV1PublishedDetail(idValue: unknown) {
  const unavailable: { ok: false; error: string; unread?: true } = { ok: false, error: "Published cause is not available." };
  if (isLocalPreview) return unavailable;
  const result = await publicCauseV1Detail(idValue, { allowUnlisted: true });
  if (!result.ok) return result;
  const { campaign, contractId } = result;
  const published = await readPublishedCauseV1CatalogMetadata(contractId, [campaign.id]).catch(() => null);
  if (!published) return { ...unavailable, unread: true as const };
  try {
    const [stored] = published;
    const publication = stored && verifiedPublication(campaign, stored, contractId);
    return publication ? { ...result, metadata: publication.metadata } : unavailable;
  } catch { return unavailable; }
}

/** Home discovery uses verified published records and keeps each on-chain page cursor. */
export async function publicCauseV1Catalog(beforeValue: unknown = "0", browse = false): Promise<CauseV1CatalogResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview does not read the Testnet Cause catalog." };
  const result = await publicCauseV1Page(beforeValue);
  if (!result.ok) return result;
  try {
    const { contractId, now, nextBefore, campaigns } = result.page;
    const eligible = campaigns.filter(campaign => browse
      ? campaign.state !== "Closed" || campaign.total !== "0"
      : campaign.state === "Funding" && !campaign.paused && BigInt(campaign.config.fundingDeadline) > BigInt(now));
    const publications = eligible.length ? await readPublishedCauseV1CatalogMetadata(contractId, eligible.map(campaign => campaign.id)) : [];
    const published = new Map(publications.map(row => [row.campaignId, row]));
    const causes = eligible.flatMap(campaign => {
      const row = published.get(campaign.id);
      const cause = row && projectCauseV1CatalogCause(campaign, row, contractId);
      return cause ? [cause] : [];
    });
    const withCreatorNames = await Promise.all(causes.map(async cause => {
      try {
        const username = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(cause.creatorWallet)]);
        return { ...cause, creatorUsername: typeof username === "string" && /^[a-z0-9_]{3,32}$/.test(username) ? username : null };
      } catch { return cause; }
    }));
    const trending = withCreatorNames.length ? await readCauseV1Trending(contractId) : null;
    if (trending) for (const cause of withCreatorNames) {
      // Trending figures leave out the creator's own gifts and weigh recent donors (lib/cause-trending.ts).
      const trend = causeTrendStats(trending.donations.get(cause.id), cause.creatorWallet, Number(trending.asOf));
      cause.recentDonorCount = trend.donors7d;
      cause.recentDonors72h = trend.donors72h;
      cause.recentNetTotal = trend.raised7d;
      cause.recentDonorHeat = trend.heat;
    }
    return { ok: true, page: { contractId, now, nextBefore, trendingAsOf: trending?.asOf ?? null, causes: withCreatorNames } };
  } catch { return { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." }; }
}

/** Serve only the exact content committed by a published on-chain Cause record. */
export async function publicCauseV1Metadata(draftIdValue: unknown) {
  try {
    const stored = await readPublishedCauseV1Metadata(draftIdValue);
    if (!stored.ok) throw new Error("Cause metadata is unavailable.");
    const contractId = await verifiedCauseV1Deployment();
    if (stored.contractId !== contractId) throw new Error("Cause metadata deployment changed.");
    const campaign = publicCause(await readContract(contractId, "campaign", [sc.u64(causeV1Id(stored.campaignId))]));
    matchingMetadata(stored, campaign, contractId);
    return { ok: true as const, metadataJson: stored.metadataJson };
  } catch {
    return { ok: false as const, error: "Cause metadata is unavailable." };
  }
}
