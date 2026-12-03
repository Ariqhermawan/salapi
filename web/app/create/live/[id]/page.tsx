import { redirect } from "next/navigation";
import CauseCreateLiveScreen from "@/components/screens/CauseCreateLiveScreen";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { formatStroops } from "@/lib/format-stroops";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeV2OrganizerDisplay, requireOrganizerSession } from "@/app/manage/_lib/organizer-server";

export const metadata = { title: "Your cause is live · Salapi" };

/** Source `CreateLive26e`: the organizer's own Cause v2 just launched. Any other cause, and any legacy
 *  D4 id, goes back to Create, as the source sends a cause that is not `mine` back to `/create`. */
export default async function CreatedCausePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = raw.startsWith("v2-") ? raw.slice(3) : raw;
  if (parseCauseV1Id(id) === null || isLocalPreview) redirect("/create");
  const wallet = await requireOrganizerSession(`/create/live/v2-${id}`);
  const result = await publicCauseV2Detail(id, { allowUnlisted: true });
  if (!result.ok || !wallet.ok || wallet.address !== result.campaign.config.creator) redirect("/create");
  const { campaign } = result;
  const [display, organizer] = await Promise.all([publicCauseV2Display(campaign, result.contractId), causeV2OrganizerDisplay(campaign)]);
  const causeHref = `/cause/v2-${campaign.id}`;
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app");
  const deadline = new Date(Number(BigInt(campaign.config.fundingDeadline) * 1000n));
  return <CauseCreateLiveScreen causeHref={causeHref} link={new URL(causeHref, site.origin).href}
    title={campaign.title} category={campaign.category} coverSrc={display?.coverSrc ?? null} summary={campaign.summary}
    organizer={organizer.payoutUsername ? `@${organizer.payoutUsername}` : null} goalCents={organizer.goalUsdCents}
    goalFallback={`${formatStroops(campaign.goal)} XLM`}
    endsAt={Number.isFinite(deadline.getTime()) ? deadline.toISOString() : null} />;
}
