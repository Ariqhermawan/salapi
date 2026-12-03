import { redirect } from "next/navigation";
import CampaignScreen from "@/components/screens/CampaignScreen";
import RecurringCampaignScreen from "@/components/screens/RecurringCampaignScreen";
import CampaignCausesScreen from "@/components/screens/CampaignCausesScreen";
import CirclesDiscoverScreen from "@/components/screens/CirclesDiscoverScreen";
import CampaignDiscoveryNav from "@/components/CampaignDiscoveryNav";
import { CAUSES_CATALOG_PATH, campaignDiscoveryView } from "@/lib/campaign-discovery";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = { title: "Causes · Salapi", description: "Earlier Testnet causes with escrow, proof review, and donor refunds, settled under their original contract rules." };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ id?: string; create?: string; mode?: string; report?: string; fixture?: string }> }) {
  const { id, create, mode, report, fixture } = await searchParams;
  const campaignId = typeof id === "string" ? id : "";
  if (campaignId.startsWith("r") || mode === "recurring")
    return <RecurringCampaignScreen key={`recurring:${campaignId}:${fixture ?? ""}`} id={campaignId} fixture={fixture} />;
  const view = campaignDiscoveryView({ id: campaignId, create, mode }, isLocalPreview);
  // The fictional Circles catalog closed in production on 2 Dec 2026.
  if (view === "causes") redirect(CAUSES_CATALOG_PATH);
  // A different campaign must not inherit the previous page's draft or async reads.
  if (view === "examples") return <><CampaignDiscoveryNav view={view} examples /><CirclesDiscoverScreen campaignEntry />
  </>;
  if (campaignId || create === "1") return <CampaignScreen key={campaignId + ":" + (create === "1" ? "create" : "view") + ":" + (report === "1" ? "report" : "normal")} id={campaignId} initialCreate={create === "1"} initialReport={report === "1"} />;
  return <><CampaignDiscoveryNav view={view} examples={isLocalPreview} /><CampaignCausesScreen /></>;
}
