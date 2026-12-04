import "server-only";

import { parseCauseV1Campaign } from "@/lib/cause-campaign-v1";
import { parseCauseV2Campaign } from "@/lib/cause-campaign-v2";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { organizerRating } from "@/lib/organizer-rating";
import type { OrganizerCause, PublicCauseOrganizer } from "@/lib/cause-organizer";
import { projectCauseV1CatalogCause, verifiedCauseV1Deployment } from "@/lib/server/causeCampaignV1";
import { projectCauseV2CatalogCause, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { pinnedCauseDeployments, type CauseDeployment } from "@/lib/server/causeDeployments";
import { readPublishedOrganizerCauses } from "@/lib/server/causeV1Drafts";
import { readOrganizerV1Reviews } from "@/lib/server/causeV1RatingReviews";
import { readOrganizerV2Reviews } from "@/lib/server/causeV2Reviews";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";

const MAX_CAUSES = 32;
const MAX_PENDING = 4;
const MAX_CACHED = 128;
const CACHE_MS = 30_000;
type Publication = Awaited<ReturnType<typeof readPublishedOrganizerCauses>>["rows"][number];
type OrganizerDeployment = CauseDeployment & { key: OrganizerCause["version"] };
type VerifiedCauses = { now: bigint; causes: OrganizerCause[] };
const unavailable: PublicCauseOrganizer = { handle: null, rating: null, profile: null, photoUrl: null };
const cache = new Map<string, { expiresAt: number; result: Promise<PublicCauseOrganizer> }>();
let pending = 0;

/**
 * Every pinned deployment whose causes this profile can link to. v3 joins (after PR-05 gives it routes) only together
 * with per-deployment failure isolation [C11]; DESIGN PR-17.
 */
function organizerDeployments(): OrganizerDeployment[] {
  return pinnedCauseDeployments().filter((deployment): deployment is OrganizerDeployment =>
    deployment.key === "v1" || deployment.key === "v2");
}

async function verifyCauses(wallet: string, deployment: OrganizerDeployment, publications: Publication[]): Promise<VerifiedCauses> {
  if (!publications.length || !deployment.contractId) return { now: 0n, causes: [] };
  const contractId = deployment.contractId;
  const version = deployment.key;
  const verified = await (deployment.wasm === 1 ? verifiedCauseV1Deployment() : verifiedCauseDeployment(deployment));
  if (verified !== contractId) throw new Error("Cause deployment changed.");
  const now = await readContract(contractId, "clock");
  if (typeof now !== "bigint" || now <= 0n) throw new Error("Cause clock is unavailable.");
  const causes: OrganizerCause[] = [];
  for (let offset = 0; offset < publications.length; offset += 4) {
    const results = await Promise.allSettled(publications.slice(offset, offset + 4).map(async row => {
      const id = parseCauseV1Id(row.campaignId);
      if (id === null) return null;
      const raw = await readContract(contractId, "campaign", [sc.u64(id)]);
      // By WASM version, not route key: v3 is a Cause v2-WASM deployment too.
      const v2 = deployment.wasm === 2 ? parseCauseV2Campaign(raw) : null;
      const cause = v2 ?? parseCauseV1Campaign(raw);
      if (cause.id !== id.toString() || cause.config.token !== deployment.tokenSac
        || cause.config.creator !== wallet || cause.unlisted || (cause.state === "Closed" && cause.total === "0")) return null;
      const projected = v2 ? projectCauseV2CatalogCause(v2, row, contractId)
        : projectCauseV1CatalogCause(cause as ReturnType<typeof parseCauseV1Campaign>, row, contractId);
      if (!projected?.ratings) return null;
      const { title, category, location, coverSrc, createdAt, state, paused, netTotal, goal, goalUsdCents, fundingDeadline, donorCount, ratings } = projected;
      return {
        version, id: projected.id, title, category, location, coverSrc, createdAt, state, paused, netTotal, goal, goalUsdCents,
        fundingDeadline, donorCount, ratings,
        proofDocumented: cause.stages.some(stage => !!stage.proofHash && (stage.approved || stage.released)),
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
 * failure), each verified with its own token check. Any failed read, in the database or on Stellar, makes the profile
 * unavailable (Retry), exactly as before the registry: while only the XLM pair is read, nothing users see changes
 * (DESIGN PR-04 "Dark"). [C11] Isolating failures per deployment (a failed one marks the profile `partial` and the
 * rest still renders) lands with the PR that adds v3 to organizerDeployments(), together with keeping Retry on such a
 * degraded profile and keeping it out of the edge cache.
 */
async function readProfile(wallet: string) {
  const deployments = organizerDeployments();
  const published = await Promise.all(deployments.map(deployment =>
    readPublishedOrganizerCauses(deployment.contractId!, wallet, MAX_CAUSES + 1)));
  const partial = published.reduce((count, page) => count + page.count, 0) > MAX_CAUSES;
  const selected = published.flatMap((page, index) => page.rows.map(row => ({ index, row })))
    .sort((a, b) => b.row.publishedAt - a.row.publishedAt).slice(0, MAX_CAUSES);
  const results = await Promise.allSettled(deployments.map((deployment, index) =>
    verifyCauses(wallet, deployment, selected.filter(value => value.index === index).map(value => value.row))));
  const verified: VerifiedCauses[] = [];
  for (const result of results) {
    if (result.status === "rejected") return null;
    verified.push(result.value);
  }
  const causes = verified.flatMap(result => result.causes)
    .sort((a, b) => BigInt(a.createdAt) > BigInt(b.createdAt) ? -1 : BigInt(a.createdAt) < BigInt(b.createdAt) ? 1 : 0);
  const now = verified.reduce((latest, result) => result.now > latest ? result.now : latest, 0n);
  const rated = (version: OrganizerCause["version"]) => causes.filter(cause => cause.version === version && cause.ratings.count).map(cause => cause.id);
  // v2 rows read the deployment the "v2" causes were verified on; a failed read is null (the profile keeps the totals).
  const v2ContractId = deployments.find(deployment => deployment.key === "v2")?.contractId ?? null;
  const [reviews, v2Reviews] = await Promise.all([
    readOrganizerV1Reviews(rated("v1")),
    readOrganizerV2Reviews(v2ContractId, rated("v2")).catch(() => null),
  ]);
  return { causes, now: now.toString(), reviews, v2Reviews, partial };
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
  return { handle, profile, rating: profile && !profile.partial ? organizerRating(profile.causes.map(cause => cause.ratings)) : null,
    photoUrl: shown && photo.status === "fulfilled" ? photo.value.photos.get(wallet) ?? null : null };
}

/** Bound the public aggregate and share the same read across concurrent visits to an organizer. */
export function publicCauseOrganizer(wallet: string): Promise<PublicCauseOrganizer> {
  const now = Date.now();
  const cached = cache.get(wallet);
  if (cached && cached.expiresAt > now) return cached.result;
  if (pending >= MAX_PENDING) return Promise.resolve(unavailable);
  cache.delete(wallet);
  if (cache.size >= MAX_CACHED) {
    const oldest = [...cache].find(([, entry]) => entry.expiresAt !== Infinity)?.[0];
    if (oldest) cache.delete(oldest);
  }
  pending++;
  const entry = {
    expiresAt: Infinity,
    result: readOrganizer(wallet).catch(() => unavailable).then(result => {
      if (result.profile) entry.expiresAt = Date.now() + CACHE_MS;
      else cache.delete(wallet);
      return result;
    }).finally(() => { pending--; }),
  };
  cache.set(wallet, entry);
  return entry.result;
}
