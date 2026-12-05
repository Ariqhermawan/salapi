import { redirect } from "next/navigation";
import CampaignScreen from "@/components/screens/CampaignScreen";
import RecurringCampaignScreen from "@/components/screens/RecurringCampaignScreen";
import CampaignCausesScreen from "@/components/screens/CampaignCausesScreen";
import CirclesDiscoverScreen from "@/components/screens/CirclesDiscoverScreen";
import CampaignDiscoveryNav from "@/components/CampaignDiscoveryNav";
import { CAUSES_CATALOG_PATH, campaignDiscoveryView } from "@/lib/campaign-discovery";
import { isLocalPreview } from "@/lib/local-preview";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { legacyXlmDonationsOpen } from "@/lib/server/legacyXlmDonations";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";

export const metadata = { title: "Causes · Salapi", description: "Earlier Testnet causes with escrow, proof review, and donor refunds, settled under their original contract rules." };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ id?: string; create?: string; mode?: string; report?: string; fixture?: string }> }) {
  const { id, create, mode, report, fixture } = await searchParams;
  const campaignId = typeof id === "string" ? id : "";
  // [C17] Once USDC is the default these earlier Testnet XLM causes (D4, D5) take no new donation: the screens show a
  // closed state in place of Donate, and the server refuses too (lib/server/legacyXlmDonations.ts). Phase only, never
  // per user; the dev/CI harness cookie drives it in E2E [C21]. Refunds, payouts, proof and history are unchanged.
  const donationsClosed = !legacyXlmDonationsOpen((await harnessRolloutPhase()) ?? usdcRolloutPhase());
  if (campaignId.startsWith("r") || mode === "recurring")
    return <RecurringCampaignScreen key={`recurring:${campaignId}:${fixture ?? ""}`} id={campaignId} fixture={fixture} donationsClosed={donationsClosed} />;
  const view = campaignDiscoveryView({ id: campaignId, create, mode }, isLocalPreview);
  // The fictional Circles catalog closed in production on 2 Dec 2026.
  if (view === "causes") redirect(CAUSES_CATALOG_PATH);
  // A different campaign must not inherit the previous page's draft or async reads.
  if (view === "examples") return <><CampaignDiscoveryNav view={view} examples /><CirclesDiscoverScreen campaignEntry />
  </>;
  if (campaignId || create === "1") return <CampaignScreen key={campaignId + ":" + (create === "1" ? "create" : "view") + ":" + (report === "1" ? "report" : "normal")} id={campaignId} initialCreate={create === "1"} initialReport={report === "1"} donationsClosed={donationsClosed} />;
  return <><CampaignDiscoveryNav view={view} examples={isLocalPreview} /><CampaignCausesScreen donationsClosed={donationsClosed} /></>;
}
