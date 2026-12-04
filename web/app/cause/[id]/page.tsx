import type { Metadata } from "next";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailTab, type CauseV1DetailQuery } from "@/lib/cause-v1-route";
import { publicCauseV1PublishedDetail } from "@/lib/server/causeCampaignV1";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { publicCauseV2Activity } from "@/lib/server/causeV2Activity";
import { CAUSE_V2_ACTIVITY_EMPTY } from "@/lib/cause-v2-activity";
import { publicCauseV2Reviews } from "@/lib/server/causeV2Reviews";
import { CAUSE_V2_REVIEWS_UNAVAILABLE } from "@/lib/cause-v2-reviews";
import { causeV2HarnessDetail } from "@/lib/server/e2eHarness";
import CauseV1DetailScreen from "@/components/screens/CauseV1DetailScreen";
import CauseV2DetailScreen from "@/components/screens/CauseV2DetailScreen";
import PrototypeCauseDetailScreen from "@/components/screens/PrototypeCauseDetailScreen";

/** One verified read per request, shared by the page and its title. */
// The dev/CI harness record (null in production) lets E2E drive the real route; everything else reads Stellar.
const readCauseV2 = cache(async (id: string) => causeV2HarnessDetail(id) ?? publicCauseV2Detail(id, { allowUnlisted: true }));

/** The tab and share preview name the cause (`Title · Salapi`). */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!id.startsWith("v2-")) return {};
  const result = await readCauseV2(id.slice(3)).catch(() => null);
  return result?.ok ? { title: `${result.campaign.title} · Salapi` } : {};
}

/** The server's clock in ledger seconds, so the first client frame of a countdown matches the markup. */
function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

export default async function CauseAliasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<CauseV1DetailQuery> }) {
  const { id } = await params;
  const { tab, donate, rate, report } = await searchParams;
  // Sample causes are a local-preview fixture: production shows no illustrative figures, rating or report as fact.
  if (isLocalPreview && (PROTOTYPE_CAUSES.some(cause => cause.id === id) || /^local-[0-9a-z-]+$/.test(id)))
    return <PrototypeCauseDetailScreen id={id} initialTab={tab === "proof" ? "Proof" : "Story"} />;
  if (id.startsWith("v2-")) {
    // Donate is its own route (Amount → Review → Success); the old deep link keeps working for Home and profiles.
    if (donate === "1") redirect(`/donate/${id}`);
    const result = await readCauseV2(id.slice(3));
    if (!result.ok) notFound();
    const harness = causeV2HarnessDetail(id.slice(3));
    // Activity (donations and organizer updates) streams in after the page: its section shimmers meanwhile, and the
    // cover, story and figures do not wait for it.
    const activity = publicCauseV2Activity(result.contractId, result.campaign).catch(() => CAUSE_V2_ACTIVITY_EMPTY);
    // Donor reviews stream the same way (read only for a cause with on-chain ratings).
    const reviews = publicCauseV2Reviews(result.contractId, result.campaign).catch(() => CAUSE_V2_REVIEWS_UNAVAILABLE);
    const [display, market] = await Promise.all([harness ? harness.display : publicCauseV2Display(result.campaign, result.contractId), getMarketPrices()]);
    const initialTab = tab === "proof" ? "Proof" : tab === "activity" ? "Activity" : tab === "reviews" ? "Reviews" : "Story";
    return <CauseV2DetailScreen display={display} key={`${id}:${tab ?? "story"}`} initialReport={report === "1"} contractId={result.contractId}
      campaign={result.campaign} now={nowSeconds()} market={market.status === "unavailable" ? null : market} activity={activity} reviews={reviews} initialTab={initialTab} />;
  }
  if (id.startsWith("v1-")) {
    const result = await publicCauseV1PublishedDetail(id.slice(3));
    if (!result.ok) notFound();
    const initialTab = causeV1DetailTab(tab);
    const market = await getMarketPrices();
    const initialDonate = donate === "1";
    const initialRate = rate === "1";
    const initialReport = report === "1";
    return <CauseV1DetailScreen key={`${id}:${initialTab}:${initialDonate}:${initialRate}:${initialReport}`} campaign={result.campaign} metadata={result.metadata}
      initialTab={initialTab} initialDonate={initialDonate} initialRate={initialRate} initialReport={initialReport}
      xlmPriceUsd={market.status === "unavailable" ? null : market.assets.xlm.prices.usd} />;
  }
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (campaignId) redirect(`/campaigns?id=${encodeURIComponent(campaignId)}`);
  // A link that points at no cause gets the in-app "This cause doesn't exist" (./not-found.tsx).
  notFound();
}
