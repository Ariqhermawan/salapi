import type { Campaign } from "./campaign.ts";
import type { Locale } from "./i18n/config.ts";
import { circleDisplayTitle } from "./i18n/circles-content.ts";
import { campaignDiscoveryCopy } from "./i18n/revamp-campaign-discovery.ts";
import { isInternalD4Title } from "./campaign-discovery.ts";

/**
 * The one title every screen shows for a D4 cause: a verified catalog link's cause title, a neutral title for an
 * internal test cause or a catalog cause whose link is not known (or could not be read), else the on-chain title. Apart from campaign-discovery so status-only screens skip the catalog copy.
 */
export function d4CampaignDisplayTitle(campaign: Pick<Campaign, "id" | "title" | "config">, circleId: string | undefined, locale: Locale): string {
  const circleTitle = circleId ? circleDisplayTitle(circleId, locale) : undefined;
  if (circleTitle) return circleTitle;
  return isInternalD4Title(campaign) ? `${campaignDiscoveryCopy(locale)("Testnet cause")} #${campaign.id}` : campaign.title;
}
