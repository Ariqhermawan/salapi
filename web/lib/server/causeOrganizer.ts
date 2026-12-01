import "server-only";

import { parseCauseV1Campaign } from "@/lib/cause-campaign-v1";
import { parseCauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeV1RatingTotals } from "@/lib/cause-v1-detail";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { organizerRating, type RatingTotals } from "@/lib/organizer-rating";
import { verifiedCauseV1Deployment } from "@/lib/server/causeCampaignV1";
import { verifiedCauseV2Deployment } from "@/lib/server/causeCampaignV2";
import { readPublishedOrganizerCauses } from "@/lib/server/causeV1Drafts";
import { causeCampaignV1Id, causeCampaignV2Id, CONTRACTS, readContract, sc } from "@/lib/server/stellar";

const MAX_CAUSES = 32;
const MAX_PENDING = 4;
const MAX_CACHED = 128;
const CACHE_MS = 30_000;
type Publication = Awaited<ReturnType<typeof readPublishedOrganizerCauses>>[number];
type Organizer = { handle: string | null; rating: ReturnType<typeof organizerRating> | null };
const unavailable: Organizer = { handle: null, rating: null };
const cache = new Map<string, { expiresAt: number; result: Promise<Organizer> }>();
let pending = 0;

async function verifyRatings(wallet: string, contractId: string, publications: Publication[], version: "v1" | "v2") {
  if (!publications.length) return [];
  const verified = await (version === "v1" ? verifiedCauseV1Deployment() : verifiedCauseV2Deployment());
  if (verified !== contractId) throw new Error("Cause deployment changed.");
  const parse = version === "v1" ? parseCauseV1Campaign : parseCauseV2Campaign;
  const totals: RatingTotals[] = [];
  for (let offset = 0; offset < publications.length; offset += 4) {
    const results = await Promise.allSettled(publications.slice(offset, offset + 4).map(async row => {
      const id = parseCauseV1Id(row.campaign_id);
      if (id === null) return null;
      const cause = parse(await readContract(contractId, "campaign", [sc.u64(id)]));
      if (cause.id !== id.toString() || cause.config.token !== CONTRACTS.tokenXlmSac
        || cause.config.creator !== wallet || cause.metadataHash !== row.metadata_hash
        || cause.unlisted || (cause.state === "Closed" && cause.total === "0")) return null;
      return causeV1RatingTotals(cause);
    }));
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
      if (result.value) totals.push(result.value);
    }
  }
  return totals;
}

async function readRatings(wallet: string) {
  const v1 = causeCampaignV1Id();
  const v2 = causeCampaignV2Id();
  const [older, newer] = await Promise.all([
    v1 ? readPublishedOrganizerCauses(v1, wallet, MAX_CAUSES + 1) : [],
    v2 ? readPublishedOrganizerCauses(v2, wallet, MAX_CAUSES + 1) : [],
  ]);
  // A partial history would give the organizer a different score.
  if (older.length + newer.length > MAX_CAUSES) return null;
  const totals = await Promise.allSettled([
    v1 ? verifyRatings(wallet, v1, older, "v1") : [],
    v2 ? verifyRatings(wallet, v2, newer, "v2") : [],
  ]);
  if (totals[0].status === "rejected" || totals[1].status === "rejected") return null;
  return organizerRating([...totals[0].value, ...totals[1].value]);
}

async function readOrganizer(wallet: string): Promise<Organizer> {
  const [identity, ratings] = await Promise.allSettled([
    readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]),
    readRatings(wallet),
  ]);
  const handle = identity.status === "fulfilled" && typeof identity.value === "string" && /^[a-z0-9_]{3,32}$/.test(identity.value)
    ? identity.value : null;
  return { handle, rating: ratings.status === "fulfilled" ? ratings.value : null };
}

/** Bound the public aggregate and share the same read across concurrent visits to an organizer. */
export function publicCauseOrganizer(wallet: string): Promise<Organizer> {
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
    result: readOrganizer(wallet).catch(() => unavailable).finally(() => {
      entry.expiresAt = Date.now() + CACHE_MS;
      pending--;
    }),
  };
  cache.set(wallet, entry);
  return entry.result;
}
