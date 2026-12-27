import "server-only";

import { parseCauseV1Campaign } from "@/lib/cause-campaign-v1";
import { parseCauseV2Campaign } from "@/lib/cause-campaign-v2";
import { parseCauseV5Campaign } from "@/lib/cause-campaign-v5";
import { controlKey } from "@/lib/cause-controls";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { organizerRating } from "@/lib/organizer-rating";
import type { OrganizerCause, OrganizerReview, PublicCauseOrganizer } from "@/lib/cause-organizer";
import { projectCauseV1CatalogCause, verifiedCauseV1Deployment } from "@/lib/server/causeCampaignV1";
import { projectCauseV2CatalogCause, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { readCauseControls } from "@/lib/server/causeControls";
import { pinnedCauseDeployments, type CauseDeployment } from "@/lib/server/causeDeployments";
import { publicCauseV5Card } from "@/lib/server/causeV5Lists";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { readPublishedOrganizerCauses } from "@/lib/server/causeV1Drafts";
import { publicD4CreatorCampaigns } from "@/lib/server/d4CreatorCampaigns";
import { publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { readOrganizerV1Reviews } from "@/lib/server/causeV1RatingReviews";
import { readOrganizerV2Reviews } from "@/lib/server/causeV2Reviews";
import { readOrganizerActivity } from "@/lib/server/organizerActivity";
import { readOrganizerAccount } from "@/lib/server/organizerSocials";
import { readCauseCards } from "@/lib/server/youCauses";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";

const MAX_CAUSES = 32;
const MAX_PENDING = 4;
/** Home peek reads (`scope=peek`) may hold at most two of the four slots, so a cause page's organizer row or a
 *  profile always has a slot even while a peek is filling in ratings. */
const MAX_PEEK_PENDING = 2;
const MAX_CACHED = 128;
const CACHE_MS = 30_000;
type Publication = Awaited<ReturnType<typeof readPublishedOrganizerCauses>>["rows"][number];
type OrganizerDeployment = CauseDeployment & { key: OrganizerCause["version"] };
type VerifiedCauses = { now: bigint; causes: OrganizerCause[] };
const unavailable: PublicCauseOrganizer = { handle: null, rating: null, profile: null, photoUrl: null };
const cache = new Map<string, { expiresAt: number; result: Promise<PublicCauseOrganizer> }>();
type ProfileReviews = { reviews: OrganizerReview[] | null; v2Reviews: OrganizerReview[] | null };
const reviewCache = new Map<string, { key: string; expiresAt: number; result: Promise<ProfileReviews> }>();
let pending = 0;
let pendingPeek = 0;

/**
 * Every pinned deployment whose causes this profile can link to: Cause v1, Cause v2 (XLM), v3 and v4 (USDC), and Cause v5
 * once its switch lists it (`default`; in `preview` its causes open by link only). v3 joins together with per-deployment
 * failure isolation in readProfile [C11]; DESIGN PR-17.
 */
function organizerDeployments(): OrganizerDeployment[] {
  return pinnedCauseDeployments().filter(deployment => deployment.key !== "v5" || causeV5Phase() === "default");
}

/**
 * Whether this wallet's profile has a cause to show: a published one on any pinned deployment or an earlier D4 one. Anyone
 * else gets the donor profile (owner, 14 Dec 2026: "the organizer page is only for accounts that have created a campaign").
 * A cause no longer shown to anyone (unlisted, hidden, or ended with no gift) does not count: its maker's page was an
 * organizer's with nothing but zeros on it (owner, 28 Dec 2026). null when a read fails, so the caller keeps the organizer page.
 */
export async function showsAnyCause(wallet: string): Promise<boolean | null> {
  try {
    const pages = await Promise.all(organizerDeployments().map(deployment => readPublishedOrganizerCauses(deployment.contractId!, wallet, 1)));
    if (pages.some(page => page.count > 0)) {
      const shown = await drawnCauses(wallet);
      if (!shown.ok) return null;
      if (shown.any) return true;
    }
    const d4 = await publicD4CreatorCampaigns(wallet);
    return d4.ok ? d4.campaigns.length > 0 : null;
  } catch { return null; }
}

/** Whether the profile itself draws a cause of this wallet. Kept as the catalog's pages are, so only the first visit waits on
 *  Stellar for it; the page corrects an older answer from the profile it then reads. */
const drawnCauses = publicCatalogSnapshot(["organizer-shows"], async (wallet: string) => {
  const { profile } = await baseOrganizer(wallet, false);
  return { ok: !!profile && !profile.degraded, any: !!profile?.causes.length };
});

/** A Cause v5 cause as the profile lists it: the catalog's own card, so the two never disagree. Its organizer is the wallet
 *  that launched it, never the cause wallet a withdrawal passes through. ponytail: no ratings until the app can give one. */
function organizerCauseV5(raw: unknown, row: Publication, id: bigint, wallet: string, deployment: OrganizerDeployment): OrganizerCause | null {
  const campaign = parseCauseV5Campaign(raw);
  if (campaign.id !== id || campaign.creator !== wallet || campaign.token !== deployment.tokenSac) return null;
  const card = publicCauseV5Card(campaign, row);
  if (!card) return null;
  const { title, category, location, coverSrc, createdAt, state, paused, total, netTotal, goal, goalUsdCents, fundingDeadline, donorCount, media } = card;
  return { version: "v5", asset: deployment.asset, id: card.id, title, category, location, coverSrc, createdAt, state, paused, total, netTotal, goal, goalUsdCents,
    fundingDeadline, donorCount, media, ratings: { count: 0, sum: 0 }, proofDocumented: campaign.proofCount > 0 };
}

async function verifyCauses(wallet: string, deployment: OrganizerDeployment, publications: Publication[]): Promise<VerifiedCauses> {
  if (!publications.length || !deployment.contractId) return { now: 0n, causes: [] };
  const contractId = deployment.contractId;
  const version = deployment.key;
  const verified = await (deployment.wasm === 1 ? verifiedCauseV1Deployment() : deployment.wasm === 5 ? verifiedCauseV5().then(v5 => v5.contractId)
    : verifiedCauseDeployment(deployment));
  if (verified !== contractId) throw new Error("Cause deployment changed.");
  const now = await readContract(contractId, "clock");
  if (typeof now !== "bigint" || now <= 0n) throw new Error("Cause clock is unavailable.");
  const causes: OrganizerCause[] = [];
  for (let offset = 0; offset < publications.length; offset += 4) {
    const results = await Promise.allSettled(publications.slice(offset, offset + 4).map(async row => {
      const id = parseCauseV1Id(row.campaignId);
      if (id === null) return null;
      const raw = await readContract(contractId, "campaign", [sc.u64(id)]);
      if (deployment.wasm === 5) return organizerCauseV5(raw, row, id, wallet, deployment);
      // By WASM version, not route key: v3 is a Cause v2-WASM deployment too.
      const v2 = deployment.wasm === 2 ? parseCauseV2Campaign(raw) : null;
      const cause = v2 ?? parseCauseV1Campaign(raw);
      if (cause.id !== id.toString() || cause.config.token !== deployment.tokenSac
        || cause.config.creator !== wallet || cause.unlisted || (cause.state === "Closed" && cause.total === "0")) return null;
      const projected = v2 ? projectCauseV2CatalogCause(v2, row, contractId)
        : projectCauseV1CatalogCause(cause as ReturnType<typeof parseCauseV1Campaign>, row, contractId);
      if (!projected?.ratings) return null;
      const { title, category, location, coverSrc, createdAt, state, paused, total, netTotal, goal, goalUsdCents, fundingDeadline, donorCount, media, ratings } = projected;
      return {
        version, asset: deployment.asset, id: projected.id, title, category, location, coverSrc, createdAt, state, paused, total, netTotal, goal, goalUsdCents,
        fundingDeadline, donorCount, media, ratings,
        proofDocumented: cause.stages.some(stage => !!stage.proofHash && (stage.approved || stage.released)),
        stageFunded: cause.stages.map(stage => stage.funded),
      } satisfies OrganizerCause;
    }));
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
      if (result.value) causes.push(result.value);
    }
  }
  return { now, causes };
}

/**
 * The organizer's history across every pinned deployment with organizer routes (an unpinned one is skipped, never a
 * failure), each verified with its own token check. [C11] Each deployment is read on its own: a failed read, in the
 * database or on Stellar, drops only that deployment and marks the profile `degraded` (and so `partial`: no overall
 * rating, Retry kept, never cached). Only when every deployment fails is the profile unavailable, as before. A cause an admin
 * hid is left out with what was written about it (its stars still count), and one that is held takes no gift, so it reads as paused; with that unread the profile is degraded too.
 */
async function readProfile(wallet: string) {
  const deployments = organizerDeployments(), controlsRead = readCauseControls().catch(() => null);
  const published = await Promise.allSettled(deployments.map(deployment =>
    readPublishedOrganizerCauses(deployment.contractId!, wallet, MAX_CAUSES + 1)));
  const pages = published.map(result => result.status === "fulfilled" ? result.value : null);
  // ponytail: counts published rows, unlisted ones included, so an organizer just over the cap may read partial early.
  const overCap = pages.reduce((count, page) => count + (page?.count ?? 0), 0) > MAX_CAUSES;
  const selected = pages.flatMap((page, index) => page?.rows.map(row => ({ index, row })) ?? [])
    .sort((a, b) => b.row.publishedAt - a.row.publishedAt).slice(0, MAX_CAUSES);
  const results = await Promise.allSettled(deployments.map((deployment, index) => pages[index]
    ? verifyCauses(wallet, deployment, selected.filter(value => value.index === index).map(value => value.row))
    : Promise.reject(new Error("Published causes are unavailable."))));
  const verified = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  if (deployments.length > 0 && verified.length === 0) return null;
  const unread = deployments.flatMap((deployment, index) => results[index].status === "rejected" ? [deployment.key] : []);
  const controls = await controlsRead, degraded = unread.length > 0 || !controls;
  const rated = verified.flatMap(result => result.causes), causes = rated.flatMap(cause => {
    const now = controls?.get(controlKey(deployments.find(({ key }) => key === cause.version)!.contractId!, cause.id));
    return now?.hidden ? [] : [now?.held ? { ...cause, paused: true } : cause];
  })
    .sort((a, b) => BigInt(a.createdAt) > BigInt(b.createdAt) ? -1 : BigInt(a.createdAt) < BigInt(b.createdAt) ? 1 : 0);
  const now = verified.reduce((latest, result) => result.now > latest ? result.now : latest, 0n);
  // Written reviews are read only for the profile scope (profileReviews), never for the summary a cause page's
  // organizer row or the Home peek asks for.
  const profile = { causes, now: now.toString(), reviews: [] as OrganizerReview[], partial: overCap || degraded, degraded, unread };
  ratedCauses.set(profile, rated);
  return profile;
}

/** What a profile's overall rating is of: its causes and the ones an admin hid, for hiding a cause must not better its organizer's
 *  rating. Kept beside the profile, never in it: the profile is public, and it must not list what is hidden. */
const ratedCauses = new WeakMap<object, OrganizerCause[]>();
const ratedOf = (profile: { causes: OrganizerCause[] }) => ratedCauses.get(profile) ?? profile.causes;

/** The profile's ratings: Cause v1 rows, and every app-confirmed rating of the Cause v2 (XLM) and v3 (USDC) causes with
 *  its comment, for rated causes only. A failed read is null (the profile then keeps the on-chain totals). */
async function readProfileReviews(causes: OrganizerCause[]): Promise<ProfileReviews> {
  const rated = (version: OrganizerCause["version"]) => causes.filter(cause => cause.version === version && cause.ratings.count).map(cause => cause.id);
  // Each version's rows read the deployment its causes were verified on.
  const contractOf = (key: "v2" | "v3" | "v4") => organizerDeployments().find(deployment => deployment.key === key)?.contractId ?? null;
  const read = (key: "v2" | "v3" | "v4") => rated(key).length ? readOrganizerV2Reviews(contractOf(key), rated(key), key).catch(() => null) : Promise.resolve([]);
  const [reviews, v2, v3, v4] = await Promise.all([readOrganizerV1Reviews(rated("v1")).catch(() => null), read("v2"), read("v3"), read("v4")]);
  return { reviews, v2Reviews: v2 && v3 && v4 ? [...v2, ...v3, ...v4] : null };
}

/** Shared for 30 s per organizer and set of rated causes; a failed read is not kept. */
function profileReviews(wallet: string, causes: OrganizerCause[]): Promise<ProfileReviews> {
  const key = causes.filter(cause => cause.ratings.count).map(cause => `${cause.version}-${cause.id}:${cause.ratings.count}`).join(",");
  const cached = reviewCache.get(wallet);
  if (cached && cached.key === key && cached.expiresAt > Date.now()) return cached.result;
  if (reviewCache.size >= MAX_CACHED) {
    const oldest = reviewCache.keys().next().value;
    if (oldest !== undefined) reviewCache.delete(oldest);
  }
  const entry = { key, expiresAt: Infinity, result: readProfileReviews(causes).then(result => {
    if (result.reviews && result.v2Reviews) entry.expiresAt = Date.now() + CACHE_MS;
    else if (reviewCache.get(wallet) === entry) reviewCache.delete(wallet);
    return result;
  }) };
  reviewCache.set(wallet, entry);
  return entry.result;
}

async function readOrganizer(wallet: string): Promise<PublicCauseOrganizer> {
  const [identity, lookup, photo] = await Promise.allSettled([
    readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]),
    readProfile(wallet),
    // The organizer's profile photo (custom, else Google; lib/public-account-photo.ts), read beside the rest.
    (async () => readPublicAccountPhotos([wallet]))(),
  ]);
  const handle = identity.status === "fulfilled" && typeof identity.value === "string" && /^[a-z0-9_]{3,32}$/.test(identity.value)
    ? identity.value : null;
  const profile = lookup.status === "fulfilled" ? lookup.value : null;
  // The route takes any wallet: a photo is given only for a person shown by this page, someone the registry names or
  // who has published causes, never for a wallet alone (such as an Anonymous donor's, read off the chain).
  const shown = handle !== null || (profile?.causes.length ?? 0) > 0;
  return { handle, profile, rating: profile && !profile.partial ? organizerRating(ratedOf(profile).map(cause => cause.ratings)) : null,
    photoUrl: shown && photo.status === "fulfilled" ? photo.value.photos.get(wallet) ?? null : null };
}

/**
 * The public organizer aggregate. `summary` (a cause page's organizer row) and `peek` (Home's peek) share one bounded,
 * cached read per wallet; `profile` adds the written reviews. A peek read may start only while fewer than two peek
 * reads are in flight, so it never takes the last slots a cause page or profile needs.
 */
export function publicCauseOrganizer(wallet: string, scope: "summary" | "peek" | "profile" = "summary"): Promise<PublicCauseOrganizer> {
  const base = baseOrganizer(wallet, scope === "peek");
  if (scope !== "profile") return base;
  return base.then(async result => {
    if (!result.profile) return result;
    const [reviews, activity, account] = await Promise.all([profileReviews(wallet, result.profile.causes),
      readOrganizerActivity(wallet, result.profile.causes), result.handle ? readOrganizerAccount(wallet) : Promise.resolve(null)]);
    // The causes its owner shows (board Y6v2): read on Stellar like the catalog, only when some are switched on.
    const cards = account?.supports?.length ? await readCauseCards(account.supports.map(item => item.route)) : null;
    const supports = !account?.supports ? null : !account.supports.length ? [] : !cards ? null
      : account.supports.flatMap(item => { const cause = cards.find(card => card.route === item.route); return cause ? [{ cause, month: item.month }] : []; });
    return { ...result, socials: account?.socials ?? null, giving: account?.giving ?? null, supports, following: account?.following ?? null, joined: account?.joined ?? null, profile: { ...result.profile, ...reviews, activity } };
  });
}

/** Bound the public aggregate and share the same read across concurrent visits to an organizer. */
function baseOrganizer(wallet: string, peek: boolean): Promise<PublicCauseOrganizer> {
  const now = Date.now();
  const cached = cache.get(wallet);
  if (cached && cached.expiresAt > now) return cached.result;
  if (pending >= MAX_PENDING || (peek && pendingPeek >= MAX_PEEK_PENDING)) return Promise.resolve(unavailable);
  cache.delete(wallet);
  if (cache.size >= MAX_CACHED) {
    const oldest = [...cache].find(([, entry]) => entry.expiresAt !== Infinity)?.[0];
    if (oldest) cache.delete(oldest);
  }
  pending++;
  if (peek) pendingPeek++;
  const entry = {
    expiresAt: Infinity,
    result: readOrganizer(wallet).catch(() => unavailable).then(result => {
      // A degraded profile (a deployment failed to read) is not kept, so the next visit or Retry reads again [C11].
      if (result.profile && !result.profile.degraded) entry.expiresAt = Date.now() + CACHE_MS;
      else cache.delete(wallet);
      return result;
    }).finally(() => { pending--; if (peek) pendingPeek--; }),
  };
  cache.set(wallet, entry);
  return entry.result;
}
