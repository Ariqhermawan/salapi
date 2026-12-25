import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { parseCauseV1Id, type CauseV1DonationStep } from "@/lib/cause-v1-route";
import { publicCauseV1PublishedDetail } from "@/lib/server/causeCampaignV1";
import { CauseUnread } from "@/components/CauseMissing";
import CauseV1DonationScreen from "./CauseV1DonationScreen";

export default async function CauseV1DonationRoute({ id, step, amount, transactionHash }: {
  id: string; step: CauseV1DonationStep; amount?: string; transactionHash?: string;
}) {
  const campaignId = id.startsWith("v1-") ? parseCauseV1Id(id.slice(3)) : null;
  if (isLocalPreview || campaignId === null) notFound();
  if (step !== "success") redirect("/causes");
  const result = await publicCauseV1PublishedDetail(campaignId.toString());
  if (!result.ok) return result.unread ? <CauseUnread /> : notFound();
  return <CauseV1DonationScreen campaign={result.campaign} metadata={result.metadata} step={step}
    initialAmount={amount} transactionHash={transactionHash}
    xlmPriceUsd={null} quoteFresh={false} />;
}
