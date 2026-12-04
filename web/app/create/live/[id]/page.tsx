import { redirect } from "next/navigation";
import CauseCreateLiveScreen from "@/components/screens/CauseCreateLiveScreen";
import { causeActionRouteId } from "@/lib/cause-deployment";
import { formatStroops } from "@/lib/format-stroops";
import { formatUsdcExact } from "@/lib/usdc-money";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeV2OrganizerDisplay, requireOrganizerSession } from "@/app/manage/_lib/organizer-server";
import { causeDeployment } from "@/lib/server/causeDeployments";

export const metadata = { title: "Your cause is live · Salapi" };

/** Source `CreateLive26e`: the organizer's own Cause v2/v3 cause just launched. Any other cause, and any legacy
 *  D4 id, goes back to Create, as the source sends a cause that is not `mine` back to `/create`. `v2-N` and `v3-N` name
 *  their deployment; a bare id is Cause v2, explicitly, as before v3 existed [C18]. */
export default async function CreatedCausePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const route = causeActionRouteId(raw, true);
  const deployment = route ? causeDeployment(route.key) : null;
  if (!route || !deployment || isLocalPreview) redirect("/create");
  const wallet = await requireOrganizerSession(`/create/live/${route.routeId}`);
  const result = await publicCauseV2Detail(route.id, { allowUnlisted: true, deployment });
  if (!result.ok || !wallet.ok || wallet.address !== result.campaign.config.creator) redirect("/create");
  const { campaign } = result;
  const [display, organizer] = await Promise.all([publicCauseV2Display(campaign, result.contractId), causeV2OrganizerDisplay(campaign, deployment)]);
  const causeHref = `/cause/${route.routeId}`;
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app");
  const deadline = new Date(Number(BigInt(campaign.config.fundingDeadline) * 1000n));
  return <CauseCreateLiveScreen causeHref={causeHref} link={new URL(causeHref, site.origin).href}
    title={campaign.title} category={campaign.category} coverSrc={display?.coverSrc ?? null} summary={campaign.summary}
    organizer={organizer.payoutUsername ? `@${organizer.payoutUsername}` : null} goalCents={organizer.goalUsdCents}
    goalFallback={deployment.asset === "USDC" ? formatUsdcExact(campaign.goal) : `${formatStroops(campaign.goal)} XLM`}
    endsAt={Number.isFinite(deadline.getTime()) ? deadline.toISOString() : null} />;
}
