import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailTab, type CauseV1DetailQuery } from "@/lib/cause-v1-route";
import { publicCauseV1PublishedDetail } from "@/lib/server/causeCampaignV1";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { getMarketPrices } from "@/lib/server/marketPrices";
import CauseV1DetailScreen from "@/components/screens/CauseV1DetailScreen";
import CauseV2DetailScreen from "@/components/screens/CauseV2DetailScreen";
import PrototypeCauseDetailScreen from "@/components/screens/PrototypeCauseDetailScreen";

export default async function CauseAliasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<CauseV1DetailQuery> }) {
  const { id } = await params;
  const { tab, donate, rate, report } = await searchParams;
  if (PROTOTYPE_CAUSES.some(cause => cause.id === id) || isLocalPreview && /^local-[0-9a-z-]+$/.test(id))
    return <PrototypeCauseDetailScreen id={id} initialTab={tab === "proof" ? "Proof" : "Story"} />;
  if (id.startsWith("v2-")) {
    const result = await publicCauseV2Detail(id.slice(3), { allowUnlisted: true });
    if (!result.ok) notFound();
    const display = await publicCauseV2Display(result.campaign, result.contractId);
    return <CauseV2DetailScreen display={display} key={`${id}:${tab ?? "story"}:${donate === "1"}`} initialDonate={donate === "1"} initialReport={report === "1"} contractId={result.contractId} campaign={result.campaign}
      initialTab={tab === "proof" ? "Proof" : "Story"} />;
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
  redirect("/campaigns?mode=testnet");
}
