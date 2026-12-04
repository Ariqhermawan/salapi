import "server-only";

import { parseCauseV1Campaign } from "@/lib/cause-campaign-v1";
import { parseCauseV2Campaign } from "@/lib/cause-campaign-v2";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { organizerRating } from "@/lib/organizer-rating";
import type { OrganizerCause, PublicCauseOrganizer } from "@/lib/cause-organizer";
import { projectCauseV1CatalogCause, verifiedCauseV1Deployment } from "@/lib/server/causeCampaignV1";
import { projectCauseV2CatalogCause, verifiedCauseV2Deployment } from "@/lib/server/causeCampaignV2";
import { readPublishedOrganizerCauses } from "@/lib/server/causeV1Drafts";
import { readOrganizerV1Reviews } from "@/lib/server/causeV1RatingReviews";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { causeCampaignV1Id, causeCampaignV2Id, CONTRACTS, readContract, sc } from "@/lib/server/stellar";

const MAX_CAUSES = 32;
const MAX_PENDING = 4;
const MAX_CACHED = 128;
const CACHE_MS = 30_000;
type Publication = Awaited<ReturnType<typeof readPublishedOrganizerCauses>>["rows"][number];
const unavailable: PublicCauseOrganizer = { handle: null, rating: null, profile: null, photoUrl: null };
const cache = new Map<string, { expiresAt: number; result: Promise<PublicCauseOrganizer> }>();
let pending = 0;

async function verifyCauses(wallet: string, contractId: string, publications: Publication[], version: "v1" | "v2") {
  if (!publications.length) return { now: 0n, causes: [] };
  const verified = await (version === "v1" ? verifiedCauseV1Deployment() : verifiedCauseV2Deployment());
  if (verified !== contractId) throw new Error("Cause deployment changed.");
  const now = await readContract(contractId, "clock");
  if (typeof now !== "bigint" || now <= 0n) throw new Error("Cause clock is unavailable.");
  const causes: OrganizerCause[] = [];
  for (let offset = 0; offset < publications.length; offset += 4) {
    const results = await Promise.allSettled(publications.slice(offset, offset + 4).map(async row => {
      const id = parseCauseV1Id(row.campaignId);
      if (id === null) return null;
      const raw = await readContract(contractId, "campaign", [sc.u64(id)]);
      const v2 = version === "v2" ? parseCauseV2Campaign(raw) : null;
      const cause = v2 ?? parseCauseV1Campaign(raw);
      if (cause.id !== id.toString() || cause.config.token !== CONTRACTS.tokenXlmSac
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

async function readProfile(wallet: string) {
  const v1 = causeCampaignV1Id();
  const v2 = causeCampaignV2Id();
  const empty = { count: 0, rows: [] };
  const [older, newer] = await Promise.all([
    v1 ? readPublishedOrganizerCauses(v1, wallet, MAX_CAUSES + 1) : empty,
    v2 ? readPublishedOrganizerCauses(v2, wallet, MAX_CAUSES + 1) : empty,
  ]);
  const partial = older.count + newer.count > MAX_CAUSES;
  const selected = [
    ...older.rows.map(row => ({ version: "v1" as const, row })),
    ...newer.rows.map(row => ({ version: "v2" as const, row })),
  ].sort((a, b) => b.row.publishedAt - a.row.publishedAt).slice(0, MAX_CAUSES);
  const blank = { now: 0n, causes: [] };
  const results = await Promise.allSettled([
    v1 ? verifyCauses(wallet, v1, selected.filter(value => value.version === "v1").map(value => value.row), "v1") : blank,
    v2 ? verifyCauses(wallet, v2, selected.filter(value => value.version === "v2").map(value => value.row), "v2") : blank,
  ]);
  if (results[0].status === "rejected" || results[1].status === "rejected") return null;
  const [first, second] = [results[0].value, results[1].value];
  const causes = [...first.causes, ...second.causes]
    .sort((a, b) => BigInt(a.createdAt) > BigInt(b.createdAt) ? -1 : BigInt(a.createdAt) < BigInt(b.createdAt) ? 1 : 0);
  const now = first.now >= second.now ? first.now : second.now;
  const reviews = await readOrganizerV1Reviews(causes.filter(cause => cause.version === "v1" && cause.ratings.count).map(cause => cause.id));
  return { causes, now: now.toString(), reviews, partial };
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
