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

async function readRatings(wallet: string, source: "v1" | "v2") {
  const v1 = source === "v1";
  const contractId = v1 ? causeCampaignV1Id() : causeCampaignV2Id();
  if (!contractId) return [];
  const publications = await readPublishedOrganizerCauses(contractId, wallet);
  if (!publications.length) return [];
  const verified = await (v1 ? verifiedCauseV1Deployment() : verifiedCauseV2Deployment());
  if (verified !== contractId) throw new Error("Cause deployment changed.");
  const parse = v1 ? parseCauseV1Campaign : parseCauseV2Campaign;
  const totals: RatingTotals[] = [];
  for (let offset = 0; offset < publications.length; offset += 8) {
    const results = await Promise.all(publications.slice(offset, offset + 8).map(async row => {
      const id = parseCauseV1Id(row.campaign_id);
      if (id === null) return null;
      const cause = parse(await readContract(contractId, "campaign", [sc.u64(id)]));
      if (cause.id !== id.toString() || cause.config.token !== CONTRACTS.tokenXlmSac
        || cause.config.creator !== wallet || cause.metadataHash !== row.metadata_hash
        || cause.unlisted || (cause.state === "Closed" && cause.total === "0")) return null;
      return causeV1RatingTotals(cause);
    }));
    for (const result of results) if (result) totals.push(result);
  }
  return totals;
}

export async function publicCauseOrganizer(wallet: string) {
  const [identity, ratings] = await Promise.allSettled([
    readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]),
    Promise.all([readRatings(wallet, "v1"), readRatings(wallet, "v2")]),
  ]);
  const handle = identity.status === "fulfilled" && typeof identity.value === "string" && /^[a-z0-9_]{3,32}$/.test(identity.value)
    ? identity.value : null;
  return { handle, rating: ratings.status === "fulfilled" ? organizerRating(ratings.value.flat()) : null };
}
