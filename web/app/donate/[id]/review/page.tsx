import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { causeV2DonateAmount, causeV2DonateAnonymous, causeV2DonatePath } from "@/lib/cause-v2-route";
import { PrototypeDonationScreen } from "@/components/cause/CauseScreens";

export const metadata = { title: "Donate · Salapi" };

export default async function DonateReviewAliasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ amount?: string; anon?: string }> }) {
  const { id } = await params;
  const { amount, anon } = await searchParams;
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.id === id))
    return <PrototypeDonationScreen id={id} step="review" amount={typeof amount === "string" ? amount : ""} />;
  // K2 (Ariq, 19 Dec 2026): a Cause v2/v3 gift has one Donate screen, so an old Review link opens it with its amount.
  if (/^v[2345]-/.test(id)) redirect(causeV2DonatePath(id, "amount", { amount: causeV2DonateAmount(amount), anonymous: causeV2DonateAnonymous(anon) }));
  // Cause v1 is closed to new donations (2 Dec 2026): its page keeps the record, refunds and payouts.
  if (id.startsWith("v1-")) redirect(causeV1DetailPath(id.slice(3)));
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (campaignId) redirect(`/campaigns?id=${encodeURIComponent(campaignId)}`);
  notFound();
}
