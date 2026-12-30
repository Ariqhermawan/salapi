import "server-only";
import { parseCauseBudget } from "@/lib/cause-budget";
import { parseCausePartner } from "@/lib/cause-partner";

import { createHash, randomBytes } from "node:crypto";
import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { parseCauseFeeClaims, parseCauseV2Campaign, type CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { controlKey } from "@/lib/cause-controls";
import { causeRaisedUnits, isMissingCause } from "@/lib/cause-deployment";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { causeV1RatingTotals } from "@/lib/cause-v1-detail";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { causeV2Struct } from "@/lib/cause-campaign-v2";
import { causeV2DraftIdFromMetadataUri, isActiveDisasterCause } from "@/lib/cause-v2-disaster-feed";
import { disasterShowcase } from "@/lib/disaster-showcase";
import { causeV2BeneficiaryProofs } from "@/lib/cause-v2-view";
import { CAUSE_V2_CATALOG_PAGE_SIZE, type CauseV2CatalogCause, type CauseV2CatalogResult } from "@/lib/cause-v2-catalog";
import { readPublishedCatalogCause, readPublishedCauseV1Metadata, readPublishedCauseV2CatalogMetadata } from "@/lib/server/causeV1Drafts";
import { readCauseV2Trending } from "@/lib/server/causeV2Trending";
import { causeTrendStats } from "@/lib/cause-trending";
import { causeHeld, readCauseControls } from "@/lib/server/causeControls";
import { causeDeployment, causeDeploymentByContract, type CauseDeployment } from "@/lib/server/causeDeployments";
import { memoizeSuccessByKey } from "@/lib/server/memoize-success";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { causeCampaignV1Id, CONTRACTS, invokeAs, readContract, sc, txLink } from "@/lib/server/stellar";

const PROOF_BUCKET = "cause-campaign-v2-proof";
const PROOF_TABLE = "cause_campaign_v2_proofs";
const unavailable: { ok: false; error: string; /** It could not be read now, so it may well exist. */ unread?: true } = { ok: false, error: "Cause v2 is not available." };
const MAX_CATALOG_OFFSET = 10_000;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * The published goal of a cause on `asset`: XLM causes publish `{ usdCents, netStroops, quoteUsdPerXlm }` (the USD goal
 * at launch, converted at that quote); USDC causes publish `{ asset: "USDC", units, usdCents }`, where units are exactly
 * `usdCents × 100,000` (DESIGN §1.4, PR-08). `stroops` is the goal in the deployment's 7-decimal base units either way.
 * A goal of the other asset's shape is refused, never converted.
 */
function publishedGoal(value: unknown, asset: CauseDeployment["asset"] = "XLM") {
  if (!record(value)) return null;
  if (asset === "USDC") {
    if (value.asset !== "USDC" || typeof value.units !== "string" || !/^[1-9]\d{0,38}$/.test(value.units)
      || typeof value.usdCents !== "number" || !Number.isSafeInteger(value.usdCents) || value.usdCents < 1
      || BigInt(value.usdCents) * 100_000n !== BigInt(value.units)) return null;
    return { stroops: value.units, usdCents: value.usdCents };
  }
  return value.asset === undefined && typeof value.netStroops === "string" && /^[1-9]\d{0,38}$/.test(value.netStroops)
    ? { stroops: value.netStroops, usdCents: value.usdCents } : null;
}

function siteUrl(path: string) {
  return new URL(path, process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app").href;
}

/**
 * ONE keyed reader for every Cause v2-WASM deployment (v2 and, once pinned, v3) [C20]. A contract id's deployment facts
 * (version, token, attestation key) are fixed, so each is verified once a minute per instance, keyed by contract id.
 */
const verifiedCauseDeploymentRead = memoizeSuccessByKey(readVerifiedCauseDeployment, 60_000);

/** The deployment's contract id once its version, token and attestation key match its registry entry. */
export function verifiedCauseDeployment(deployment: CauseDeployment | null): Promise<string> {
  if (!deployment?.contractId || deployment.wasm !== 2) return Promise.reject(new Error("Cause v2 is not configured."));
  return verifiedCauseDeploymentRead(deployment.contractId);
}

async function readVerifiedCauseDeployment(contractId: string) {
  const deployment = causeDeploymentByContract(contractId);
  if (!deployment || deployment.wasm !== 2 || !StrKey.isValidContract(contractId) || contractId === causeCampaignV1Id())
    throw new Error("Cause v2 is not configured.");
  const [version, token, attestor] = await Promise.all([
    readContract(contractId, "version"), readContract(contractId, "token"), readContract(contractId, "payout_attestation_key"),
  ]);
  if (version !== deployment.version || token !== deployment.tokenSac || !(attestor instanceof Uint8Array)
    || attestor.length !== 32 || attestor.every(byte => byte === 0)) throw new Error("Cause v2 deployment is invalid.");
  return contractId;
}

/** The Cause v2 (XLM) deployment the cause-campaign-v2 API namespace serves forever, or null when it is not pinned. */
function xlmCauseV2(): CauseDeployment | null {
  return causeDeployment("v2");
}

/** Enabled by default for the Testnet-only release method on a deployment that defaults it on; the contract rejects it off Testnet. */
export function causeV2TestnetKycWaiverEnabled(deployment: CauseDeployment | null) {
  const setting = process.env.CAUSE_V2_TESTNET_KYC_WAIVER;
  return setting === "1" || (setting === undefined && !!deployment?.contractId && deployment.testnetKycWaiverDefault);
}

/** One published cause of `deployment` (the route's deployment; the cause-campaign-v2 namespace when not given). */
export async function publicCauseV2Detail(idValue: unknown, options: { allowUnlisted?: boolean; deployment?: CauseDeployment | null } = {}) {
  const id = parseCauseV1Id(idValue);
  const deployment = options.deployment === undefined ? xlmCauseV2() : options.deployment;
  if (isLocalPreview || id === null || !deployment?.contractId) return unavailable;
  try { return await checkedCauseV2Campaign(id, deployment, options.allowUnlisted === true) ?? unavailable; }
  catch (error) { return isMissingCause(error) ? unavailable : { ...unavailable, unread: true as const }; }
}

/** Campaign `id` of `deployment`, checked as every public read checks it. null when Stellar answered with a campaign the
 *  app does not show (its record does not parse, another id or token, or unlisted without `allowUnlisted`); throws when
 *  it could not be read, so a caller can tell "not shown" from "not read". */
export async function checkedCauseV2Campaign(id: bigint, deployment: CauseDeployment | null, allowUnlisted = false) {
  // The campaign is read alongside the deployment check, not after it (one Stellar round, ~300 ms, instead of two
  // whenever the check is not memoized); it is only used once the check passes for that same contract.
  const [contractId, raw, claims] = await Promise.all([verifiedCauseDeployment(deployment),
    deployment?.contractId ? readContract(deployment.contractId, "campaign", [sc.u64(id)]) : null,
    deployment?.contractId ? readFeeClaims(deployment, id) : null]);
  let campaign: CauseV2Campaign;
  try { campaign = withFeeClaims(parseCauseV2Campaign(raw), claims); } catch { return null; }
  if (campaign.id !== id.toString() || campaign.config.token !== deployment?.tokenSac || campaign.unlisted && !allowUnlisted) return null;
  // One more read only while an approved payout can wait for it. Left out when it can't be read: not known is not "not done".
  if (campaign.state === "Approved") {
    const passed = await readContract(contractId, "kyc_passed", [sc.addr(campaign.config.beneficiary)]).then(at => typeof at === "bigint", () => undefined);
    if (passed !== undefined) campaign = { ...campaign, identityPassed: passed };
  }
  return { ok: true as const, contractId, campaign };
}

/** The metadata link a cause of `namespace` commits on Stellar: `/api/public/<namespace>/metadata/<draftId>`. */
function metadataUri(namespace: CauseDeployment["apiNamespace"], draftId: string) {
  return siteUrl(`/api/public/${namespace}/metadata/${draftId}`);
}

export async function publicCauseV2Metadata(draftIdValue: unknown, deployment: CauseDeployment | null = xlmCauseV2()) {
  try {
    const contractId = await verifiedCauseDeployment(deployment);
    const stored = await readPublishedCauseV1Metadata(draftIdValue, contractId);
    if (!stored.ok || stored.contractId !== contractId || !deployment) throw new Error("Cause metadata is unavailable.");
    const metadata = JSON.parse(stored.metadataJson) as Record<string, unknown>;
    const expectedUri = metadataUri(deployment.apiNamespace, stored.draftId);
    const detail = await publicCauseV2Detail(stored.campaignId, { allowUnlisted: true, deployment });
    if (!detail.ok || detail.contractId !== contractId || detail.campaign.id !== stored.campaignId
      || detail.campaign.metadataUri !== expectedUri || detail.campaign.metadataHash !== stored.metadataHash
      || metadata.version !== 1 || metadata.draftId !== stored.draftId || metadata.contractId !== contractId
      || metadata.metadataUri !== expectedUri || metadata.title !== detail.campaign.title
      || metadata.category !== detail.campaign.category || metadata.summary !== detail.campaign.summary)
      throw new Error("Cause metadata does not match its confirmed Stellar campaign.");
    return { ok: true as const, metadataJson: stored.metadataJson };
  } catch {
    return { ok: false as const, error: "Cause metadata is unavailable." };
  }
}

type CatalogPublication = Awaited<ReturnType<typeof readPublishedCauseV2CatalogMetadata>>["rows"][number];

export function projectCauseV2CatalogCause(campaign: CauseV2Campaign, stored: CatalogPublication, contractId: string): CauseV2CatalogCause | null {
  // The namespace its metadata link must name comes from the pinned deployment of this contract.
  const deployment = causeDeploymentByContract(contractId);
  if (campaign.id !== stored.campaignId || stored.contractId !== contractId || deployment?.wasm !== 2) return null;
  const metadata = JSON.parse(stored.metadataJson) as Record<string, unknown>;
  const organizer = record(metadata.organizer) ? metadata.organizer : null;
  const beneficiary = record(metadata.beneficiary) ? metadata.beneficiary : null;
  const goal = publishedGoal(metadata.goal, deployment.asset);
  const manifest = metadata.media;
  const expectedUri = metadataUri(deployment.apiNamespace, stored.draftId);
  if (metadata.version !== 1 || metadata.draftId !== stored.draftId || metadata.contractId !== contractId
    || metadata.metadataUri !== expectedUri || campaign.metadataUri !== expectedUri
    || campaign.metadataHash !== stored.metadataHash || metadata.title !== campaign.title
    || metadata.category !== campaign.category || metadata.summary !== campaign.summary
    || organizer?.wallet !== campaign.config.creator || beneficiary?.wallet !== campaign.config.beneficiary
    || typeof beneficiary?.location !== "string" || beneficiary.location.trim().length < 2
    || beneficiary.location.length > 60 || !goal
    || typeof goal.usdCents !== "number" || !Number.isSafeInteger(goal.usdCents)
    || goal.usdCents < 100 || goal.usdCents > 10_000_000_000
    || metadata.fundingDeadline !== campaign.config.fundingDeadline
    || metadata.recurring !== campaign.config.recurring
    || metadata.organizerFeeBps !== campaign.config.organizerFeeBps
    || !Array.isArray(manifest) || manifest.length !== stored.media.length
    || stored.media.filter(file => file.type === "image").length !== campaign.photoCount) return null;
  const mediaMatches = stored.media.every((file, index) => {
    const item = manifest[index];
    if (!record(item)) return false;
    return item.url === file.url && item.type === file.type && item.mimeType === file.mimeType
      && item.sha256 === file.sha256 && item.sizeBytes === file.sizeBytes
      && item.cover === (file.cover === true) && item.width === file.width && item.height === file.height;
  });
  const media = stored.media.map(({ url, type, sha256, cover }) => ({ url, type, sha256, cover: cover === true }));
  const coverSrc = media.find(file => file.type === "image" && file.cover)?.url;
  if (!mediaMatches || !coverSrc) return null;
  return {
    id: campaign.id, title: campaign.title, category: campaign.category, summary: campaign.summary,
    creatorWallet: campaign.config.creator, creatorUsername: null, location: beneficiary.location, coverSrc, media,
    createdAt: campaign.createdAt, fundingDeadline: campaign.config.fundingDeadline, goal: campaign.goal,
    // V2 can update the ledger goal without replacing the published metadata or quote.
    goalUsdCents: goal.stroops === campaign.goal ? goal.usdCents : null, total: campaign.total, netTotal: campaign.netTotal,
    state: campaign.state === "TestnetWaived" ? "Approved" : campaign.state,
    paused: campaign.paused, donorCount: campaign.donorCount, recentDonorCount: null,
    ratings: causeV1RatingTotals(campaign),
    recurring: campaign.config.recurring,
  } satisfies CauseV2CatalogCause;
}

export async function verifiedCauseV2Publication(campaign: CauseV2Campaign, contractId: string) {
  try {
    const ref = causeV2DraftIdFromMetadataUri(campaign.metadataUri, siteUrl("/"));
    const namespace = causeDeploymentByContract(contractId)?.apiNamespace;
    const stored = ref && ref.namespace === namespace ? await readPublishedCatalogCause(contractId, ref.draftId) : null;
    const projected = stored && projectCauseV2CatalogCause(campaign, stored, contractId);
    return projected && stored ? { projected, proofs: stored.proofs, metadata: JSON.parse(stored.metadataJson) as Record<string, unknown> } : null;
  } catch { return null; }
}

export async function publicCauseV2Display(campaign: CauseV2Campaign, contractId: string) {
  // The organizer's registered @username, read the way the catalog reads it (beside the publication check, not after
  // it); the wallet stays the identity on failure.
  const usernameRead = readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(campaign.config.creator)]).catch(() => null);
  // Their public photo (lib/public-account-photo.ts) beside it: someone with a published cause is shown by this page, as
  // the organizer route shows them (lib/server/causeOrganizer.ts). Null on failure: the initials, as before.
  const creator = campaign.config.creator;
  const photoRead = readPublicAccountPhotos([creator]).then(({ photos }) => photos.get(creator) ?? null, () => null);
  // An admin holds it (lib/server/causeControls.ts): the page offers no Donate. Unread it says nothing special: the donation
  // itself asks again, and is refused.
  const heldRead = causeHeld(contractId, campaign.id).catch(() => false);
  const publication = await verifiedCauseV2Publication(campaign, contractId);
  if (!publication) return undefined;
  let organizerUsername: string | null = null;
  const username = await usernameRead;
  if (typeof username === "string" && /^[a-z0-9_]{3,32}$/.test(username)) organizerUsername = username;
  return { place: publication.projected.location, coverSrc: publication.projected.coverSrc,
    story: typeof publication.metadata.story === "string" ? publication.metadata.story : campaign.summary,
    // Create step 2 promises donors see the beneficiary proof on the cause page: the published public copies only.
    beneficiaryProofs: causeV2BeneficiaryProofs(publication.metadata.beneficiaryProofs, publication.proofs),
    // The verified public media manifest (cover first) and the published USD goal, as the catalog card reads them.
    media: publication.projected.media.map(({ url, type, cover }) => ({ url, type, cover })),
    goalUsdCents: publication.projected.goalUsdCents, organizerUsername, organizerPhotoUrl: await photoRead,
    ...(await heldRead ? { held: true as const } : {}),
    // K13: the organizer's published budget; none (or one that is not a budget) shows no card.
    budget: parseCauseBudget(publication.metadata.budget) ?? [],
    // K7: the partner NGO the organizer named, as they wrote it; none (or an invalid one) shows no card.
    partner: parseCausePartner(publication.metadata.partner) ?? null };
}

/** A report can target only a verified published v2 cause and its on-chain organizer/beneficiary. */
export async function publicCauseV2ReportTarget(idValue: unknown, deployment: CauseDeployment | null = xlmCauseV2()) {
  const detail = await publicCauseV2Detail(idValue, { allowUnlisted: true, deployment });
  if (!detail.ok) return { ok: false as const };
  const publication = await verifiedCauseV2Publication(detail.campaign, detail.contractId);
  if (!publication) return { ok: false as const };
  return { ok: true as const, organizerWallet: publication.projected.creatorWallet,
    beneficiaryWallet: detail.campaign.config.beneficiary };
}

/** Home reads active funding; Donate also follows verified published causes through payout. */
export async function publicCauseV2Catalog(offsetValue: unknown = 0, browse = false,
  deployment: CauseDeployment | null = xlmCauseV2()): Promise<CauseV2CatalogResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview does not read the Testnet Cause catalog." };
  if (typeof offsetValue !== "number" || !Number.isSafeInteger(offsetValue)
    || offsetValue < 0 || offsetValue > MAX_CATALOG_OFFSET)
    return { ok: false, error: "Invalid Cause v2 catalog cursor." };
  try {
    const contractId = await verifiedCauseDeployment(deployment);
    // The ledger clock and the published page do not depend on each other: one round trip, not two.
    const [now, catalog] = await Promise.all([readContract(contractId, "clock"),
      readPublishedCauseV2CatalogMetadata(contractId, offsetValue, CAUSE_V2_CATALOG_PAGE_SIZE)]);
    if (typeof now !== "bigint" || now <= 0n) throw new Error("Cause v2 clock is unavailable.");
    // Trending is read beside the campaigns (it keeps its own short cache) and used only when a cause is funding.
    const trendingRead = catalog.rows.length ? readCauseV2Trending(contractId) : Promise.resolve(null);
    // One registry read per organizer on the page, however many of their causes it lists.
    const usernames = new Map<string, Promise<unknown>>();
    const usernameOf = (creator: string) => {
      let read = usernames.get(creator);
      if (!read) { read = readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(creator)]); usernames.set(creator, read); read.catch(() => undefined); }
      return read;
    };
    let partial = false;
    const causeRows: Array<CauseV2CatalogCause | null> = await Promise.all(catalog.rows.map(async stored => {
      const id = parseCauseV1Id(stored.campaignId);
      if (id === null) return null;
      // One read per cause: a failed one is asked once more, and a second failure makes the page say it is short.
      const read = () => readContract(contractId, "campaign", [sc.u64(id)]);
      let raw: unknown;
      try { raw = await read().catch(read); }
      catch (error) {
        // The contract's Missing is an answer: it has no cause with this number.
        if (!isMissingCause(error)) partial = true;
        return null;
      }
      try {
        const campaign = parseCauseV2Campaign(raw);
        if (campaign.id !== id.toString() || campaign.config.token !== deployment?.tokenSac || campaign.unlisted) return null;
        if (browse ? campaign.state === "Closed" && campaign.total === "0"
          : campaign.state !== "Funding" || campaign.paused || BigInt(campaign.config.fundingDeadline) <= now) return null;

        const projected = projectCauseV2CatalogCause(campaign, stored, contractId);
        if (!projected) return null;
        try {
          const username = await usernameOf(campaign.config.creator);
          if (typeof username === "string" && /^[a-z0-9_]{3,32}$/.test(username)) projected.creatorUsername = username;
        } catch { /* The verified wallet remains a usable organizer identity. */ }
        return projected;
      } catch { return null; }
    }));
    const causes = causeRows.filter((cause): cause is CauseV2CatalogCause => cause !== null);
    const trending = causes.some(cause => cause.state === "Funding" && !cause.paused) ? await trendingRead : null;
    if (trending) for (const cause of causes) {
      // Trending counts eligible donors only and weighs recent ones (lib/cause-trending.ts).
      const trend = causeTrendStats(trending.donations.get(cause.id), cause.creatorWallet, Number(trending.asOf));
      cause.recentDonorCount = trend.donors7d;
      cause.recentDonors72h = trend.donors72h;
      cause.recentNetTotal = trend.raised7d;
      cause.recentDonorHeat = trend.heat;
    }
    return { ok: true, page: { contractId, now: now.toString(),
      nextOffset: catalog.hasMore ? String(offsetValue + CAUSE_V2_CATALOG_PAGE_SIZE) : null, causes }, ...(partial ? { partial } : {}) };
  } catch {
    return { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." };
  }
}

export type CauseV2FeaturedDisaster = {
  id: string;
  title: string;
  summary: string;
  story: string;
  location: string;
  coverSrc: string;
  media: Array<{ url: string; cover: boolean }>;
  goal: string;
  raised: string;
  createdAt: string;
  state: string;
  /** Unix seconds when funding closes (the cause's own deadline). */
  fundingDeadline: string;
  /** The organizer's registered @username, or null (the registry has none, or its read failed). */
  organizer: string | null;
  /** The organizer's public photo URL (lib/public-account-photo.ts), or null: initials. */
  organizerPhoto: string | null;
  /** How many wallets have given to it (the contract's donor count). */
  donors: number;
};

/** The most active disasters one feed answer carries (the client checks the same bound). */
export const MAX_FEATURED_DISASTERS = 20;

/**
 * The Vault lists every public, active Disaster relief cause with metadata committed on-chain, in catalog order;
 * `featured` is the first (the single-disaster answer older callers read). `deployment` is the cause deployment whose
 * fees fund the vault shown ([C19]; Cause v2 for the XLM vault).
 */
export async function publicCauseV2FeaturedDisaster(deployment: CauseDeployment | null = xlmCauseV2()) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read the Testnet disaster feed." };
  try {
    const contractId = await verifiedCauseDeployment(deployment);
    const namespace = deployment!.apiNamespace;
    // The clock and the first page do not depend on each other: one round trip, not two.
    const firstPage = readPublishedCauseV2CatalogMetadata(contractId, 0, 40);
    firstPage.catch(() => undefined);
    // Beside them: the causes an admin holds or keeps out of the lists. With that unread the feed is short, and not kept.
    const controlsRead = readCauseControls().catch(() => null);
    const now = await readContract(contractId, "clock");
    if (typeof now !== "bigint" || now <= 0n) throw new Error("The Cause v2 clock is unavailable.");
    // One registry read per organizer, started as each cause passes and awaited once at the end. A failed read is no
    // @username (the card shows none), never a failed feed.
    const usernames = new Map<string, Promise<string | null>>();
    const usernameOf = (wallet: string) => {
      let read = usernames.get(wallet);
      if (!read) {
        read = readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)])
          .then(value => typeof value === "string" && /^[a-z0-9_]{3,32}$/.test(value) ? value : null, () => null);
        usernames.set(wallet, read);
      }
      return read;
    };
    const found: Array<Omit<CauseV2FeaturedDisaster, "organizer" | "organizerPhoto"> & { organizer: Promise<string | null>; creator: string }> = [];
    // One of the disaster causes could not be read, so the feed is short and is not kept for the next visitor.
    const controls = await controlsRead;
    let partial = !controls;
    const answer = async () => {
      // Every card's organizer photo in one read, as the cause page shows it; a failed read is initials, never a failed feed.
      const photos = await readPublicAccountPhotos([...new Set(found.map(item => item.creator))])
        .then(read => read.photos, () => new Map<string, string>());
      const disasters: CauseV2FeaturedDisaster[] = await Promise.all(found.map(async ({ creator, ...item }) =>
        ({ ...item, organizer: await item.organizer, organizerPhoto: photos.get(creator) ?? null })));
      return { ok: true as const, featured: disasters[0] ?? null, disasters, ...(partial ? { partial } : {}) };
    };
    for (let pageNumber = 0; pageNumber < 20; pageNumber += 1) {
      const catalog = pageNumber === 0 ? await firstPage : await readPublishedCauseV2CatalogMetadata(contractId, pageNumber * 40, 40);
      // Every disaster cause on the page is read from Stellar at once, not one after another; the loop below still
      // checks them in the page's order, so the cause featured (or the error answered) is the same as a serial read.
      const details = new Map(catalog.rows.flatMap(record => {
        try {
          if ((JSON.parse(record.metadataJson) as Record<string, unknown>).category !== "Disaster relief") return [];
        } catch { return []; }
        const id = parseCauseV1Id(record.campaignId);
        return id === null ? [] : [[record.draftId, checkedCauseV2Campaign(id, deployment, true).catch((error: unknown) => {
          if (!isMissingCause(error)) partial = true;
          return null;
        })] as const];
      }));
      // A disaster cause that fails any check below (unreadable, or its record does not match the ledger) is left out,
      // never shown unverified, and never takes the other disasters down with it.
      for (const record of catalog.rows) {
        let metadata: Record<string, unknown>;
        try { metadata = JSON.parse(record.metadataJson) as Record<string, unknown>; }
        catch { continue; }
        if (metadata.category !== "Disaster relief") continue;
        if (metadata.version !== 1 || metadata.draftId !== record.draftId || metadata.contractId !== contractId
          || typeof metadata.title !== "string" || typeof metadata.summary !== "string")
          continue;

        const detail = await details.get(record.draftId);
        if (!detail || detail.contractId !== contractId) continue;
        const campaign = detail.campaign;
        if (!isActiveDisasterCause(campaign, now, disasterShowcase({ contractId, id: campaign.id }, campaign.title) !== null)
          || controls?.has(controlKey(contractId, campaign.id))) continue;

        const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app").origin;
        const ref = causeV2DraftIdFromMetadataUri(campaign.metadataUri, origin);
        const expectedUri = metadataUri(namespace, record.draftId);
        const organizer = metadata.organizer && typeof metadata.organizer === "object" && !Array.isArray(metadata.organizer)
          ? metadata.organizer as Record<string, unknown> : null;
        const beneficiary = metadata.beneficiary && typeof metadata.beneficiary === "object" && !Array.isArray(metadata.beneficiary)
          ? metadata.beneficiary as Record<string, unknown> : null;
        const manifest = metadata.media;
        if (ref?.draftId !== record.draftId || ref.namespace !== namespace || campaign.metadataUri !== expectedUri || campaign.metadataHash !== record.metadataHash
          || metadata.title !== campaign.title || metadata.category !== campaign.category || metadata.summary !== campaign.summary
          || !organizer || organizer.wallet !== campaign.config.creator || !beneficiary
          || beneficiary.wallet !== campaign.config.beneficiary || typeof beneficiary.location !== "string"
          || beneficiary.location.trim().length < 2 || beneficiary.location.length > 60
          || !publishedGoal(metadata.goal, deployment!.asset) || !Array.isArray(manifest) || manifest.length !== record.media.length)
          continue;
        const mediaMatches = record.media.every((file, index) => {
          const item = manifest[index];
          if (!item || typeof item !== "object" || Array.isArray(item)) return false;
          const photo = item as Record<string, unknown>;
          return photo.url === file.url && photo.type === file.type && photo.mimeType === file.mimeType
            && photo.sizeBytes === file.sizeBytes && photo.sha256 === file.sha256 && photo.cover === (file.cover === true)
            && photo.width === file.width && photo.height === file.height;
        });
        if (!mediaMatches) continue;
        const media = record.media.filter(item => item.type === "image").map(item => ({ url: item.url, cover: item.cover === true }));
        const cover = media.find(item => item.cover);
        if (!cover) continue;
        found.push({
          id: campaign.id,
          title: metadata.title,
          summary: metadata.summary,
          story: typeof metadata.story === "string" ? metadata.story : metadata.summary,
          location: beneficiary.location,
          coverSrc: cover.url,
          media: [cover, ...media.filter(item => item.url !== cover.url)],
          goal: campaign.goal,
          raised: causeRaisedUnits(campaign),
          createdAt: campaign.createdAt,
          state: campaign.state,
          fundingDeadline: campaign.config.fundingDeadline,
          organizer: usernameOf(campaign.config.creator),
          creator: campaign.config.creator,
          donors: campaign.donorCount,
        });
        if (found.length === MAX_FEATURED_DISASTERS) return await answer();
      }
      if (!catalog.hasMore) return await answer();
    }
    throw new Error("Cause v2 catalog exceeded its safe scan limit.");
  } catch {
    return { ok: false as const, error: "The verified disaster response feed is temporarily unavailable. Try again." };
  }
}

/**
 * One campaign of an explicit deployment [C2]: the route's, or for confirm and reconcile the one the intent payload or
 * operation row names [C1]. Never "current".
 */
export async function readCauseV2Campaign(deployment: CauseDeployment | null, idValue: unknown) {
  const id = parseCauseV1Id(idValue);
  if (id === null) throw new Error("Invalid cause ID.");
  const contractId = await verifiedCauseDeployment(deployment);
  const [raw, nowValue, claims] = await Promise.all([
    readContract(contractId, "campaign", [sc.u64(id)]), readContract(contractId, "clock"), readFeeClaims(deployment, id),
  ]).catch((error: unknown) => {
    // The contract's Missing: a number no cause has is the caller's, not a network failure (lib/action-errors.ts).
    throw isMissingCause(error) ? new Error("There is no cause with this number.") : error;
  });
  const campaign = withFeeClaims(parseCauseV2Campaign(raw), claims);
  if (campaign.id !== id.toString() || campaign.config.token !== deployment?.tokenSac
    || typeof nowValue !== "bigint") throw new Error("Cause v2 is unavailable.");
  return { contractId, campaign, now: nowValue };
}

/** K14 (contract version 3): the stage organizer-fee claims, read beside the campaign. null for earlier contracts. */
function readFeeClaims(deployment: CauseDeployment | null, id: bigint): Promise<unknown> | null {
  return deployment?.version === 3 && deployment.contractId ? readContract(deployment.contractId, "fee_claims", [sc.u64(id)]) : null;
}

function withFeeClaims(campaign: CauseV2Campaign, claims: unknown): CauseV2Campaign {
  return claims === null ? campaign : { ...campaign, feeClaims: parseCauseFeeClaims(claims, campaign.stages.length) };
}

/** The same, for a campaign read from a list: only one that released an organizer fee costs a read. */
export async function withReleasedFeeClaims(deployment: CauseDeployment, campaign: CauseV2Campaign): Promise<CauseV2Campaign> {
  return campaign.stages.some(stage => stage.released && BigInt(stage.organizerFee) > 0n)
    ? withFeeClaims(campaign, await readFeeClaims(deployment, BigInt(campaign.id))) : campaign;
}

/** The server-only seed that signs this deployment's attestations, or undefined when it is not configured. */
function attestorSecret(deployment: CauseDeployment) {
  return deployment.attestorEnv ? process.env[deployment.attestorEnv] : undefined;
}

/**
 * Record the timestamp of a passed identity check (Didit) against the exact
 * payout wallet. The dedicated key is checked against the immutable contract
 * key before signing; it is never returned or logged.
 */
export async function attestCauseV2KycPass(input: { walletAddress: unknown; verifiedAt: unknown }, deployment: CauseDeployment | null) {
  if (!deployment?.contractId) return { ok: true as const, configured: false as const };
  if (isLocalPreview) return { ok: false as const, configured: true as const, error: "Local preview cannot write Testnet KYC attestations." };
  try {
    const walletAddress = input.walletAddress;
    const verifiedAtMs = typeof input.verifiedAt === "string" ? Date.parse(input.verifiedAt) : NaN;
    if (typeof walletAddress !== "string" || !StrKey.isValidEd25519PublicKey(walletAddress)
      || !Number.isFinite(verifiedAtMs) || verifiedAtMs <= 0) throw new Error("The verified wallet binding is invalid.");
    const verifiedAt = BigInt(Math.floor(verifiedAtMs / 1000));
    const contractId = await verifiedCauseDeployment(deployment);
    const secret = attestorSecret(deployment);
    if (!secret || secret !== secret.trim()) throw new Error("Cause v2 KYC attestation is not configured.");
    const signer = Keypair.fromSecret(secret);
    const [pinnedKey, nowValue, existing] = await Promise.all([
      readContract(contractId, "payout_attestation_key"), readContract(contractId, "clock"),
      readContract(contractId, "kyc_passed", [sc.addr(walletAddress)]),
    ]);
    if (!(pinnedKey instanceof Uint8Array) || pinnedKey.length !== 32
      || Buffer.from(signer.rawPublicKey()).toString("hex") !== Buffer.from(pinnedKey).toString("hex"))
      throw new Error("Cause v2 KYC attestation key does not match this deployment.");
    if (typeof nowValue !== "bigint" || nowValue <= 0n || verifiedAt > nowValue)
      throw new Error("The identity check's approval time is not valid for the Testnet ledger.");
    if (typeof existing === "bigint" && existing <= verifiedAt) return { ok: true as const, configured: true as const, recordedAt: existing.toString() };

    const issuedAt = nowValue;
    const expiresAt = issuedAt + 300n;
    const fields = {
      domain: sc.str("salapi:cause:v2:kyc:1"),
      network_id: sc.bytes(createHash("sha256").update(Networks.TESTNET).digest()),
      contract_id: sc.addr(contractId),
      payout_wallet: sc.addr(walletAddress),
      verified_at: sc.u64(verifiedAt),
      issued_at: sc.u64(issuedAt),
      expires_at: sc.u64(expiresAt),
      nonce: sc.bytes(randomBytes(32)),
    };
    const attestation = causeV2Struct(fields);
    const signature = signer.sign(attestation.toXDR());
    const result = await invokeAs(secret, contractId, "attest_kyc_pass", [attestation, sc.bytes(signature)], undefined, { sourcePays: true });
    if (!result.ok) throw new Error(result.pending ? "KYC pass is still being recorded on Stellar." : result.error);
    const confirmed = await readContract(contractId, "kyc_passed", [sc.addr(walletAddress)]);
    if (typeof confirmed !== "bigint" || confirmed > verifiedAt)
      throw new Error("The KYC pass transaction confirmed but its wallet record is still syncing.");
    return { ok: true as const, configured: true as const, recordedAt: confirmed.toString(), hash: result.hash, link: txLink(result.hash) };
  } catch (error) {
    return { ok: false as const, configured: true as const,
      error: error instanceof Error ? error.message : "Cause v2 KYC pass could not be recorded." };
  }
}

/** Record a separately labeled Testnet waiver for a single approved stage. */
export async function attestCauseV2TestnetKycWaiver(input: {
  campaignId: unknown; stageIndex: unknown; walletAddress: unknown;
}, deployment: CauseDeployment | null) {
  if (!causeV2TestnetKycWaiverEnabled(deployment))
    return { ok: false as const, configured: false as const, error: "The Testnet-only KYC waiver is disabled." };
  if (!deployment?.contractId) return { ok: false as const, configured: false as const, error: "Cause v2 is not configured." };
  if (isLocalPreview) return { ok: false as const, configured: true as const, error: "Local preview cannot write Testnet KYC waivers." };
  try {
    const walletAddress = input.walletAddress;
    if (typeof walletAddress !== "string" || !StrKey.isValidEd25519PublicKey(walletAddress)
      || typeof input.campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(input.campaignId)
      || BigInt(input.campaignId) > (1n << 64n) - 1n
      || !Number.isInteger(input.stageIndex) || Number(input.stageIndex) < 0 || Number(input.stageIndex) > 5)
      throw new Error("The Testnet waiver binding is invalid.");
    const campaignId = input.campaignId;
    const stageIndex = Number(input.stageIndex);
    const contractId = await verifiedCauseDeployment(deployment);
    const { campaign, now } = await readCauseV2Campaign(deployment, campaignId);
    const stage = campaign.stages[stageIndex];
    if (!stage || campaign.currentStage !== stageIndex || !stage.approved || !stage.approvedAt
      || campaign.config.beneficiary !== walletAddress || campaign.refundStarted)
      throw new Error("This Testnet waiver is not available for the current payout stage.");
    const deadline = BigInt(stage.approvedAt) + 30n * 86_400n;
    const [pinnedKey, existing] = await Promise.all([
      readContract(contractId, "payout_attestation_key"),
      readContract(contractId, "testnet_kyc_waived", [sc.u64(BigInt(campaignId)), sc.u32(stageIndex), sc.addr(walletAddress)]),
    ]);
    if (typeof existing === "bigint" && existing <= deadline)
      return { ok: true as const, configured: true as const, recordedAt: existing.toString() };
    if (now > deadline) throw new Error("The Testnet waiver window has closed; donor refunds are available.");
    const secret = attestorSecret(deployment);
    if (!secret || secret !== secret.trim()) throw new Error("Cause v2 Testnet waiver attestation is not configured.");
    const signer = Keypair.fromSecret(secret);
    if (!(pinnedKey instanceof Uint8Array) || pinnedKey.length !== 32
      || Buffer.from(signer.rawPublicKey()).toString("hex") !== Buffer.from(pinnedKey).toString("hex"))
      throw new Error("Cause v2 attestation key does not match this deployment.");
    const networkId = createHash("sha256").update(Networks.TESTNET).digest();
    const issuedAt = now;
    const fields = {
      domain: sc.str("salapi:cause:v2:testnet-kyc-waiver:1"),
      network_id: sc.bytes(networkId),
      contract_id: sc.addr(contractId),
      campaign_id: sc.u64(BigInt(campaignId)),
      stage_index: sc.u32(stageIndex),
      payout_wallet: sc.addr(walletAddress),
      issued_at: sc.u64(issuedAt),
      expires_at: sc.u64(issuedAt + 300n),
      nonce: sc.bytes(randomBytes(32)),
    };
    const attestation = causeV2Struct(fields);
    const signature = signer.sign(attestation.toXDR());
    const result = await invokeAs(secret, contractId, "attest_testnet_kyc_waiver", [attestation, sc.bytes(signature)], undefined, { sourcePays: true });
    if (!result.ok) throw new Error(result.pending ? "Testnet waiver is still being recorded on Stellar." : result.error);
    const confirmed = await readContract(contractId, "testnet_kyc_waived", [
      sc.u64(BigInt(campaignId)), sc.u32(stageIndex), sc.addr(walletAddress),
    ]);
    if (typeof confirmed !== "bigint" || confirmed > deadline)
      throw new Error("The Testnet waiver transaction confirmed but its stage record is still syncing.");
    return { ok: true as const, configured: true as const, recordedAt: confirmed.toString(), hash: result.hash, link: txLink(result.hash) };
  } catch (error) {
    return { ok: false as const, configured: true as const,
      error: error instanceof Error ? error.message : "Testnet waiver could not be recorded." };
  }
}

async function readVerifiedCauseV2Proof(idValue: unknown, stageValue: unknown, deployment: CauseDeployment | null) {
  try {
    const id = parseCauseV1Id(idValue);
    if (id === null || typeof stageValue !== "string" || !/^(?:0|[1-5])$/.test(stageValue)) return unavailable;
    const stageIndex = Number(stageValue);
    const result = await publicCauseV2Detail(id.toString(), { allowUnlisted: true, deployment });
    if (!result.ok || !deployment) return unavailable;
    const stage = result.campaign.stages[stageIndex];
    // The proof links this namespace commits on Stellar (`cause-campaign-v3/<id>/proof/<stage>` for a USDC cause).
    const expectedUri = siteUrl(`/api/public/${deployment.apiNamespace}/${id}/proof/${stageIndex}`);
    const expectedImageUrl = siteUrl(`/api/public/${deployment.apiNamespace}/${id}/proof/${stageIndex}/image`);
    if (!stage?.proofHash || stage.proofUri !== expectedUri) return unavailable;

    const { data, error } = await createSupabaseAdmin().from(PROOF_TABLE)
      .select("proof_hash,proof_uri,storage_path,metadata_json,transaction_hash")
      .eq("contract_id", result.contractId).eq("campaign_id", id.toString()).eq("stage_index", stageIndex)
      .eq("proof_hash", stage.proofHash).eq("proof_uri", expectedUri).eq("status", "confirmed").maybeSingle();
    if (error || !data || typeof data.metadata_json !== "string" || typeof data.storage_path !== "string"
      || typeof data.transaction_hash !== "string" || data.proof_hash !== stage.proofHash || data.proof_uri !== expectedUri
      || createHash("sha256").update(data.metadata_json).digest("hex") !== stage.proofHash) return unavailable;

    const metadata = JSON.parse(data.metadata_json) as Record<string, unknown>;
    const image = metadata.image && typeof metadata.image === "object" && !Array.isArray(metadata.image)
      ? metadata.image as Record<string, unknown> : null;
    if (metadata.version !== 1 || metadata.contractId !== result.contractId || metadata.campaignId !== id.toString()
      || metadata.stageIndex !== stageIndex || typeof metadata.note !== "string" || !metadata.note.trim()
      || metadata.note.length > 200 || !image || image.url !== expectedImageUrl
      || !["image/jpeg", "image/png", "image/webp"].includes(String(image.mimeType))
      || !Number.isSafeInteger(image.sizeBytes) || Number(image.sizeBytes) < 1 || Number(image.sizeBytes) > 10 * 1024 * 1024
      || typeof image.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(image.sha256)) return unavailable;

    const storage = createSupabaseAdmin().storage.from(PROOF_BUCKET);
    const downloaded = await storage.download(data.storage_path);
    if (downloaded.error || !downloaded.data || downloaded.data.type !== image.mimeType
      || downloaded.data.size !== image.sizeBytes) return unavailable;
    const fileHash = createHash("sha256").update(Buffer.from(await downloaded.data.arrayBuffer())).digest("hex");
    if (fileHash !== image.sha256) return unavailable;

    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    return { ok: true as const, bytes, mimeType: image.mimeType, proof: {
      campaignId: id.toString(), stageIndex, proofHash: stage.proofHash, proofUri: expectedUri,
      note: metadata.note, imageUrl: expectedImageUrl, imageMimeType: image.mimeType,
      imageSizeBytes: image.sizeBytes, imageSha256: image.sha256,
      transactionHash: data.transaction_hash,
    } };
  } catch {
    return unavailable;
  }
}

export async function publicCauseV2Proof(idValue: unknown, stageValue: unknown, deployment: CauseDeployment | null = xlmCauseV2()) {
  const verified = await readVerifiedCauseV2Proof(idValue, stageValue, deployment);
  return verified.ok ? { ok: true as const, proof: verified.proof } : unavailable;
}

export async function publicCauseV2ProofImage(idValue: unknown, stageValue: unknown, deployment: CauseDeployment | null = xlmCauseV2()) {
  const verified = await readVerifiedCauseV2Proof(idValue, stageValue, deployment);
  return verified.ok ? { ok: true as const, bytes: verified.bytes, mimeType: verified.mimeType,
    sha256: verified.proof.imageSha256 } : unavailable;
}

export type PublicCauseV2 = Extract<Awaited<ReturnType<typeof publicCauseV2Detail>>, { ok: true }>;
export type PublicCauseV2Campaign = CauseV2Campaign;
