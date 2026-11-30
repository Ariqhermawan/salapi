import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import CauseV1ManageScreen from "@/components/screens/CauseV1ManageScreen";
import CauseV2ManageScreen from "@/components/screens/CauseV2ManageScreen";
import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";

export default async function ManageCauseAliasPage({ params }: { params: Promise<{ id: string; parts?: string[] }> }) {
  const { id, parts = [] } = await params;
  if (id.startsWith("v2-")) {
    const causeId = id.slice(3);
    const result = await publicCauseV2Detail(causeId, { allowUnlisted: true });
    if (!result.ok) notFound();
    const section = parts[0] === "proof" ? "proof" : parts[0] === "claim" || parts[0] === "release" ? "claim"
      : parts[0] === "refund" ? "refund" : "payout";
    return <CauseV2ManageScreen key={`${causeId}:${section}`} campaign={result.campaign} section={section} />;
  }
  // Cause v1 uses a namespace because its numeric IDs can overlap legacy D4 IDs.
  if (id.startsWith("v1-")) {
    const causeId = id.slice(3);
    if (parseCauseV1Id(causeId) === null) notFound();
    return <CauseV1ManageScreen key={causeId} id={causeId} mode={parts.length ? "section" : "hub"} section={parts.join("/")} />;
  }
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (!campaignId) {
    if (!/^[a-z0-9-]{1,64}$/i.test(id)) notFound();
    redirect("/campaigns?mode=testnet&mine=1");
  }
  const anchor = parts.some(part => ["proof", "release", "payout"].includes(part)) ? "#campaign-proof"
    : parts.some(part => ["donations", "updates"].includes(part)) ? "#campaign-activity" : "#campaign-story";
  // D4 fixes recipients, reviewer set, creator share and deadlines at creation.
  // The detail page exposes the supported on-chain controls instead of implying
  // that immutable contract terms can be edited after deployment.
  redirect(`/campaigns?id=${encodeURIComponent(campaignId)}${anchor}`);
}
