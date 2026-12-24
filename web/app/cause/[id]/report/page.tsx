import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { causeV2RouteId, causeV5RouteId } from "@/lib/cause-deployment";
import CauseV2DetailRoute from "@/components/screens/CauseV2DetailRoute";
import PrototypeCauseDetailScreen from "@/components/screens/PrototypeCauseDetailScreen";

export const metadata = { title: "Report cause · Salapi" };
export default async function CauseReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Sample causes are a local-preview fixture: production never fakes a report for one.
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.id === id))
    return <PrototypeCauseDetailScreen id={id} initialReport />;
  if (causeV2RouteId(id)) return <CauseV2DetailRoute routeId={id} initialReport />;
  // Cause v5 and v1 open their report form at `?report=1`, which asks a guest to sign in first.
  const v5 = causeV5RouteId(id);
  if (v5) redirect(`/cause/${v5.routeId}?report=1`);
  if (id.startsWith("v1-")) redirect(causeV1DetailPath(id.slice(3), { report: "1" }));
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (!campaignId) notFound();
  redirect(`/campaigns?id=${encodeURIComponent(campaignId)}&report=1`);
}
