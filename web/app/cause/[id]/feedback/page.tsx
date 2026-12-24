import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { causeV2RouteId, causeV5RouteId } from "@/lib/cause-deployment";
import CauseV2DetailRoute from "@/components/screens/CauseV2DetailRoute";
import PrototypeCauseDetailScreen from "@/components/screens/PrototypeCauseDetailScreen";

export const metadata = { title: "Cause feedback · Salapi" };
export default async function CauseFeedbackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Sample causes are a local-preview fixture: production never fakes a rating for one.
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.id === id))
    return <PrototypeCauseDetailScreen id={id} initialTab="Reviews" />;
  // The prototype's feedback link opens Reviews on a finished cause, and the switch otherwise.
  if (causeV2RouteId(id)) return <CauseV2DetailRoute routeId={id} initialTab="Proof" feedbackEntry />;
  // A Cause v5 takes no ratings yet: its page is where a donor looks.
  const v5 = causeV5RouteId(id);
  if (v5) redirect(`/cause/${v5.routeId}`);
  if (id.startsWith("v1-")) redirect(causeV1DetailPath(id.slice(3), { tab: "reviews" }));
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (!campaignId) notFound();
  redirect(`/campaigns?id=${encodeURIComponent(campaignId)}#campaign-reviews`);
}
