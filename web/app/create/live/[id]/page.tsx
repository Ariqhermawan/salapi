import { redirect } from "next/navigation";
import CauseCreateLiveScreen from "@/components/screens/CauseCreateLiveScreen";
import { causeActionRouteId, causeV5RouteId } from "@/lib/cause-deployment";
import { formatStroops } from "@/lib/format-stroops";
import { formatUsdcExact } from "@/lib/usdc-money";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeV2OrganizerDisplay, requireOrganizerSession } from "@/app/manage/_lib/organizer-server";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { publicCauseV5 } from "@/lib/server/causeV5Views";
import { usdcUnitsToCentsExact } from "@/lib/usdc-money";

export const metadata = { title: "Your cause is live · Salapi" };

/** Source `CreateLive26e`: the organizer's own Cause v2/v3 cause just launched. Any other cause, and any legacy
 *  D4 id, goes back to Create, as the source sends a cause that is not `mine` back to `/create`. `v2-N` and `v3-N` name
 *  their deployment; a bare id is Cause v2, explicitly, as before v3 existed [C18]. */
export default async function CreatedCausePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const v5 = causeV5RouteId(raw);
  if (v5 && !isLocalPreview) return <CreatedCauseV5 {...v5} />;
  const route = causeActionRouteId(raw, true);
  const deployment = route ? causeDeployment(route.key) : null;
  if (!route || !deployment || isLocalPreview) redirect("/create");
  const wallet = await requireOrganizerSession(`/create/live/${route.routeId}`);
  const result = await publicCauseV2Detail(route.id, { allowUnlisted: true, deployment });
  if (!result.ok && result.unread) redirect(`/manage/${route.routeId}`); // as for Cause v5 below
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

/** The organizer's own Cause v5 cause just launched. One that can't be read now is not gone: Manage says so and offers to try
 *  again (it is not found there while SALAPI_CAUSE_V5 is off), where an empty Create form would ask for it a second time. */
async function CreatedCauseV5({ id, routeId }: { id: bigint; routeId: string }) {
  const wallet = await requireOrganizerSession(`/create/live/${routeId}`);
  const cause = await publicCauseV5(id);
  if (!cause || !wallet.ok) redirect(`/manage/${routeId}`);
  if (wallet.address !== cause.creator) redirect("/create");
  const causeHref = `/cause/${routeId}`, goalCents = usdcUnitsToCentsExact(cause.goalUnits);
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app");
  return <CauseCreateLiveScreen causeHref={causeHref} link={new URL(causeHref, site.origin).href}
    title={cause.title} category={cause.category} coverSrc={cause.photoUrl} summary={cause.summary}
    organizer={cause.page?.organizer ? `@${cause.page.organizer}` : null} goalCents={goalCents === null ? null : Number(goalCents)}
    goalFallback={formatUsdcExact(cause.goalUnits)} endsAt={new Date(cause.deadlineAt).toISOString()} />;
}
