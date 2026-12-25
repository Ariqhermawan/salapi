import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { causeV2DonateAmount, causeV2DonateAnonymous, causeV2DonateTyped } from "@/lib/cause-v2-route";
import { PrototypeDonationScreen } from "@/components/cause/CauseScreens";
import CauseV2DonationRoute from "@/components/screens/CauseV2DonationRoute";
import CauseV5DonateRoute from "@/components/cause-v5/DonateRoute";

export const metadata = { title: "Donate · Salapi" };

export default async function DonateAliasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ amount?: string; typed?: string; tx?: string; anon?: string }> }) {
  const { id } = await params;
  const { amount, typed, tx, anon } = await searchParams;
  // Sample causes are a local-preview fixture; production has no donate step for them.
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.id === id))
    return <PrototypeDonationScreen id={id} step="amount" amount={typeof amount === "string" ? amount : ""} />;
  if (id.startsWith("v5-")) return <CauseV5DonateRoute id={id} query={await searchParams} />;
  if (/^v[234]-/.test(id))
    return <CauseV2DonationRoute routeId={id} step="amount" amount={causeV2DonateAmount(amount)} typed={causeV2DonateTyped(typed)} anonymous={causeV2DonateAnonymous(anon)} transactionHash={typeof tx === "string" ? tx : undefined} />;
  // Cause v1 is closed to new donations (2 Dec 2026): its page keeps the record, refunds and payouts.
  if (id.startsWith("v1-")) redirect(causeV1DetailPath(id.slice(3)));
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (campaignId) redirect(`/campaigns?id=${encodeURIComponent(campaignId)}`);
  notFound();
}
