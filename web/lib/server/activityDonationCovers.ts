import "server-only";

import { parseCauseV1Campaign } from "@/lib/cause-campaign-v1";
import { parseCauseV2Campaign } from "@/lib/cause-campaign-v2";
import { parseCauseV5Campaign } from "@/lib/cause-campaign-v5";
import { seedCauseCover } from "@/lib/i18n/cause-seed-content";
import { projectCauseV1CatalogCause } from "@/lib/server/causeCampaignV1";
import { projectCauseV2CatalogCause } from "@/lib/server/causeCampaignV2";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { causeV5PageOf } from "@/lib/server/causeV5Pages";

/*
 * The cover behind a donation's Activity row and receipt card (source `ActivityCard`: "a gift to a cause sits on the
 * cause's cover"). Only the cover the Causes catalog itself would show is used: the published row of that exact
 * campaign on that exact deployment, verified against the campaign Activity already read on-chain by the catalog's
 * own projection, or the illustration's for an illustrated disaster (its title is the illustration's too). Never a title
 * match, a placeholder or a stock photo; without one the row stays plain.
 */

export type DonationCoverPublication = Awaited<ReturnType<typeof readPublishedCausesByCampaign>>[number];

/** One batched read of the published rows of these campaigns on one deployment. Throws when the read fails, so a
 *  failure is never cached as "no cover"; the caller then leaves those rows plain. */
export async function readDonationCoverPublications(contractId: string, campaignIds: string[]): Promise<DonationCoverPublication[]> {
  return readPublishedCausesByCampaign(contractId, [...new Set(campaignIds)].slice(0, 20));
}

/** The verified cover of this campaign, or null. `raw` is the campaign Activity read on-chain. */
export function verifiedDonationCover(causeVersion: 1 | 2 | 3 | 4 | 5, contractId: string, raw: unknown, stored: DonationCoverPublication | undefined): string | null {
  if (!stored) return null;
  try {
    if (causeVersion === 5) return causeV5PageOf(parseCauseV5Campaign(raw), stored)?.photos[0] ?? null;
    const projected = causeVersion === 1 ? projectCauseV1CatalogCause(parseCauseV1Campaign(raw), stored, contractId)
      : projectCauseV2CatalogCause(parseCauseV2Campaign(raw), stored, contractId);
    return projected && seedCauseCover({ contractId, id: projected.id }, projected.title, projected.coverSrc ?? null);
  } catch { return null; }
}
