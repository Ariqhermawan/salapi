import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import CauseV2DetailRoute from "@/components/screens/CauseV2DetailRoute";
import PrototypeCauseDetailScreen from "@/components/screens/PrototypeCauseDetailScreen";

export const metadata = { title: "Report cause · Salapi" };
export default async function CauseReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (PROTOTYPE_CAUSES.some(cause => cause.id === id))
    return <PrototypeCauseDetailScreen id={id} initialReport />;
  if (id.startsWith("v2-")) return <CauseV2DetailRoute id={id.slice(3)} initialReport />;
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (!campaignId) redirect("/campaigns?mode=testnet");
  redirect(`/campaigns?id=${encodeURIComponent(campaignId)}&report=1`);
}
