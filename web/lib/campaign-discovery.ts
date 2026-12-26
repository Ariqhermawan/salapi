import type { Campaign } from "./campaign.ts";
import type { Locale } from "./i18n/config.ts";
import { campaignDiscoveryCopy } from "./i18n/revamp-campaign-discovery.ts";
import { legacyXlmClosedCopy } from "./i18n/legacy-xlm-donations.ts";

/**
 * D4 causes an internal test run created on the Testnet D4 contract. Their on-chain titles are internal labels and
 * immutable, so public D4 lists leave them out and a direct view shows a neutral title (d4-campaign-title.ts). Pinned by id and immutable
 * config, never by a title pattern; escrow, history and refunds stay readable at /campaigns?id=<id>.
 */
const INTERNAL_D4_CAMPAIGNS: readonly { id: string; creator: string; fundingDeadline: string }[] = [
  // "QA Salapi Revamp 2026-11-26T09:52:56", released 26 Nov 2026.
  { id: "35", creator: "GBIA3XYGWIA56GR5EXYW4HFIAJOTVKSWUUOKAGLW6RBPM4WKTXRFK6LT", fundingDeadline: "1795687260" },
];

export function isInternalD4Campaign(campaign: Pick<Campaign, "id" | "config">): boolean {
  return INTERNAL_D4_CAMPAIGNS.some(item => item.id === campaign.id && item.creator === campaign.config.creator
    && item.fundingDeadline === campaign.config.funding_deadline);
}

/** Whether a D4 cause's on-chain title is an internal label, which no screen shows: an internal test cause's, or the
 *  "QA Circles: <slug>" of a catalog cause, whose own title comes only from its verified link. It says nothing about which. */
export function isInternalD4Title(campaign: Pick<Campaign, "id" | "title" | "config">): boolean {
  return campaign.title.startsWith("QA Circles: ") || isInternalD4Campaign(campaign);
}

export type CampaignDiscoveryView = "examples" | "testnet";
export type D4CampaignLayout = "grid" | "list";
export type D4CampaignStatusTone = "open" | "review" | "approved" | "refund" | "ready" | "released" | "closed";
export type D4CampaignStatusPresentation = {
  tone: D4CampaignStatusTone;
  label: string;
  detail?: string;
  accessibleLabel: string;
};

export function d4CampaignStatus(campaign: Omit<Campaign, "contribution">, now: bigint): string {
  if (campaign.state === "Refundable") return "Refund available";
  const active = campaign.state === "Funding" || campaign.state === "PendingProof";
  const quorum = campaign.approvals.length >= 2;
  if (active && now >= BigInt(campaign.config.review_deadline) && !quorum)
    return campaign.total === "0" ? "Ready to close" : "Refund available";
  if (campaign.state === "Funding" && now >= BigInt(campaign.config.funding_deadline)) return "Awaiting proof";
  if (campaign.state === "PendingProof" && quorum) return "Proof approved";
  if (campaign.state === "PendingProof") return "In review";
  if (campaign.state === "Closed") return "Ended";
  return campaign.state;
}

/**
 * A D4 cause's status on a shared cause card (the organizer profile). `donationsClosed` [C17]: once USDC is the default
 * a cause still in funding reads Closed, as Cause v1 causes do on the catalog (CauseV1CausesScreen).
 */
export function d4CardStatus(campaign: Omit<Campaign, "contribution">, now: bigint, options: { donationsClosed?: boolean } = {}): string {
  const text = d4CampaignStatus(campaign, now);
  return text === "Ended" || text === "Ready to close" || (text === "Funding" && options.donationsClosed) ? "Closed"
    : text === "Refund available" ? "Refunds open" : text;
}

function deadlineText(seconds: string, locale: Locale): string | undefined {
  const date = new Date(Number(seconds) * 1000);
  if (!Number.isFinite(date.getTime())) return undefined;
  const dateLocale = { en: "en-GB", tl: "tl-PH", id: "id-ID", vi: "vi-VN" }[locale];
  try {
    return new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date) + " UTC";
  } catch { return undefined; }
}

/**
 * `donationsClosed` [C17]: once USDC is the default an earlier XLM cause takes no new donation (DESIGN.md PR-17b), so a
 * cause whose contract still reads Funding says it is closed to new donations instead of open. Every other status is
 * the contract's own.
 */
export function d4CampaignStatusPresentation(
  campaign: Omit<Campaign, "contribution">, now: bigint, locale: Locale, options: { donationsClosed?: boolean } = {},
): D4CampaignStatusPresentation {
  const status = d4CampaignStatus(campaign, now);
  const copy = campaignDiscoveryCopy(locale);
  if (status === "Funding" && options.donationsClosed) {
    const label = legacyXlmClosedCopy(locale).status;
    return { tone: "closed", label, accessibleLabel: label };
  }
  if (status === "Funding") {
    const date = deadlineText(campaign.config.funding_deadline, locale);
    const label = copy("Open for contributions");
    const detail = date ? copy("Funding closes") + ": " + date : undefined;
    return { tone: "open", label, detail, accessibleLabel: detail ? label + " · " + detail : label };
  }

  const messages: Record<string, { tone: D4CampaignStatusTone; key: Parameters<typeof copy>[0] }> = {
    "Awaiting proof": { tone: "review", key: "Closed to contributions · awaiting proof" },
    "In review": { tone: "review", key: "Closed to contributions · proof in review" },
    "Proof approved": { tone: "approved", key: "Closed to contributions · proof approved, release pending" },
    "Refund available": { tone: "refund", key: "Closed · refund available" },
    "Ready to close": { tone: "ready", key: "Closed to contributions · ready to close" },
    Released: { tone: "released", key: "Closed · funds released" },
  };
  if (status === "Ended") {
    const key = campaign.total === "0" ? "Closed · no contributions received" : "Closed · refunds completed";
    const label = copy(key);
    return { tone: "closed", label, accessibleLabel: label };
  }
  const message = messages[status];
  if (message) {
    const label = copy(message.key);
    return { tone: message.tone, label, accessibleLabel: label };
  }
  const label = status === "My campaigns" ? copy("My causes") : status;
  return { tone: "closed", label, accessibleLabel: label };
}

/** The status filter's label: the same words the cards use, so `donationsClosed` [C17] relabels Funding as they do. */
export function d4CampaignStatusFilterLabel(status: string, locale: Locale, options: { donationsClosed?: boolean } = {}): string {
  const copy = campaignDiscoveryCopy(locale);
  switch (status) {
    case "All": return copy("All");
    case "My campaigns": return copy("My causes");
    case "Funding": return options.donationsClosed ? legacyXlmClosedCopy(locale).status : copy("Open for contributions");
    case "Awaiting proof": return copy("Closed to contributions · awaiting proof");
    case "In review": return copy("Closed to contributions · proof in review");
    case "Proof approved": return copy("Closed to contributions · proof approved, release pending");
    case "Refund available": return copy("Closed · refund available");
    case "Ready to close": return copy("Closed to contributions · ready to close");
    case "Released": return copy("Closed · funds released");
    case "Ended": case "Closed": return copy("Closed");
    default: return status;
  }
}

export function filterD4Campaigns(
  campaigns: Campaign[], filter: string, query: string, viewer: string | null, now: bigint,
): Campaign[] {
  const words = query.trim().toLocaleLowerCase();
  return campaigns.filter(campaign => {
    const matchesFilter = filter === "All"
      || filter === "My campaigns" && campaign.config.creator === viewer
      || d4CampaignStatus(campaign, now) === filter;
    const searchable = `${campaign.title} ${campaign.id} ${campaign.state} ${d4CampaignStatus(campaign, now)} ${campaign.config.creator} ${campaign.config.beneficiary}`.toLocaleLowerCase();
    const matchesQuery = !words || searchable.includes(words);
    return matchesFilter && matchesQuery;
  });
}

/** A rendered /campaigns view, or "causes" for a redirect to the live catalog. */
export type CampaignDiscoveryRoute = CampaignDiscoveryView | "causes";

/** The one live browse screen, matching the v4.2 source route. */
export const CAUSES_CATALOG_PATH = "/causes";

// Keep direct D4 IDs, creation links and the explicit Testnet list
// authoritative: D4 escrow still owes donors read, refund and release. The
// Circles catalog is a fictional prototype, never a set of deployed escrow
// contracts. Since the owner decision of 2 Dec 2026 it renders only in local
// preview; production sends every other /campaigns request to /causes.
export function campaignDiscoveryView(
  params: { id?: string; create?: string; mode?: string }, localPreview: boolean,
): CampaignDiscoveryRoute {
  if (params.id || params.create === "1" || params.mode === "testnet") return "testnet";
  return localPreview ? "examples" : "causes";
}
