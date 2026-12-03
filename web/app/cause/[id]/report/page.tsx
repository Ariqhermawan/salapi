import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import CauseV2DetailRoute from "@/components/screens/CauseV2DetailRoute";
import PrototypeCauseDetailScreen from "@/components/screens/PrototypeCauseDetailScreen";

export const metadata = { title: "Report cause · Salapi" };
export default async function CauseReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Sample causes are a local-preview fixture: production never fakes a report for one.
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.id === id))
    return <PrototypeCauseDetailScreen id={id} initialReport />;
  if (id.startsWith("v2-")) return <CauseV2DetailRoute id={id.slice(3)} initialReport />;
  // Cause v1's own report entry is `?report=1`, which asks a guest to sign in first.
  if (id.startsWith("v1-")) redirect(causeV1DetailPath(id.slice(3), { report: "1" }));
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (!campaignId) notFound();
  redirect(`/campaigns?id=${encodeURIComponent(campaignId)}&report=1`);
}
