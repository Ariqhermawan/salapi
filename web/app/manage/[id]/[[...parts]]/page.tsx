import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import CauseV1ManageScreen from "@/components/screens/CauseV1ManageScreen";
import CauseV2ManageScreen, { type Section } from "@/components/screens/CauseV2ManageScreen";
import CauseV2EditScreen from "@/components/screens/CauseV2EditScreen";
import CauseV2ActivityManageScreen from "@/components/screens/CauseV2ActivityManageScreen";
import { publicCauseV2Donations, publicCauseV2Updates } from "@/lib/server/causeV2Activity";
import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";
import { causeV2Route } from "@/lib/server/causeDeployments";
import CauseV5Unreadable from "@/app/manage/_lib/CauseV5Unreadable";
import { causeV2OrganizerDisplay, requireOrganizerSession } from "@/app/manage/_lib/organizer-server";
import { causePayoutLineWarning } from "@/lib/server/causeUsdcLines";
import { kycReady } from "@/lib/server/causeKyc";

// Every Cause v2 manage URL resolves to exactly one screen. An unknown section is
// a 404, never a silent fallback that renders a different screen under its URL.
const CAUSE_V2_SECTIONS: Record<string, Section | "edit" | "goal" | "updates" | "donations"> = {
  payout: "payout", proof: "proof", claim: "claim", release: "claim", refund: "refund", settings: "settings",
  edit: "edit", goal: "goal", updates: "updates", donations: "donations",
};
const UPDATE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Never the cause's own title: this is read before the page knows whether the viewer runs the cause.
export const metadata = { title: "Your cause · Salapi" };

type Props = { params: Promise<{ id: string; parts?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ManageCauseAliasPage({ params, searchParams }: Props) {
  const { id, parts = [] } = await params;
  // Cause v5 has a page of its own (_lib/cause-v5-manage.tsx). In local preview sample data stands in for the server's.
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1" && /^v5-\d+$/.test(id)) {
    if (parts.length > 1 || (parts.length === 1 && parts[0] !== "withdraw")) notFound();
    const [{ default: Preview }, { PREVIEW_STATES }, query] = await Promise.all([
      import("@/components/cause-v5/Preview"), import("@/lib/cause-v5-preview"), searchParams]);
    const state = PREVIEW_STATES.find(name => name === query.state) ?? "f0";
    const network = query.net === "mainnet" ? "mainnet" : "testnet";
    return <Preview key={`${state}:${network}`} state={state} network={network} withdraw={parts.length ? { scan: query.scan === "1" } : undefined} />;
  }
  if (id.startsWith("v5-")) {
    const [{ default: CauseV5Manage }, { scan }] = await Promise.all([import("@/app/manage/_lib/cause-v5-manage"), searchParams]);
    return <CauseV5Manage id={id} parts={parts} scan={scan === "1"} />;
  }
  // `v2-N` (XLM) and `v3-N` (USDC) manage the cause of that deployment [C2]; an unpinned or malformed one is not found.
  if (/^v[234]-/.test(id)) {
    const route = causeV2Route(id);
    if (!route) notFound();
    const causeId = route.id;
    const routeId = route.routeId;
    // `updates/new` and `updates/<id>` are the Post an update form (source PostUpdate32f).
    const updateForm = parts.length === 2 && parts[0] === "updates" && (parts[1] === "new" || UPDATE_ID.test(parts[1]));
    const section = parts.length === 0 ? "hub" : parts.length === 1 ? CAUSE_V2_SECTIONS[parts[0]] : updateForm ? "update-form" as const : undefined;
    if (!section) notFound();
    // Every Manage screen is a signed-in screen in the source (`Gated`).
    const wallet = isLocalPreview ? null : await requireOrganizerSession(`/manage/${id}${parts.length ? `/${parts.join("/")}` : ""}`);
    const result = await publicCauseV2Detail(causeId, { allowUnlisted: true, deployment: route.deployment });
    if (!result.ok) return result.unread ? <CauseV5Unreadable /> : notFound();
    const display = await causeV2OrganizerDisplay(result.campaign, route.deployment);
    // The cause's own asset (its deployment's): a USDC cause's figures are exact and its goal edit reads no quote.
    const asset = route.deployment.asset;
    if (section === "edit" || section === "goal") return <CauseV2EditScreen key={`${routeId}:${section}`} routeId={routeId} campaign={result.campaign}
      section={section} goalUsdCents={display.goalUsdCents} payoutUsername={display.payoutUsername} story={display.story}
      owner={!!wallet?.ok && wallet.address === result.campaign.config.creator} {...(asset === "USDC" ? { asset } : {})} />;
    if (section === "updates" || section === "update-form" || section === "donations") {
      const owner = !!wallet?.ok && wallet.address === result.campaign.config.creator;
      const [updates, donations] = await Promise.all([
        section === "donations" ? null : publicCauseV2Updates(result.contractId, result.campaign),
        section === "donations" ? publicCauseV2Donations(result.contractId, result.campaign.id) : null,
      ]);
      const editing = section === "update-form" && parts[1] !== "new" ? updates?.updates.find(update => update.id === parts[1]) ?? null : null;
      // An update link that names no published update goes back to the list (source `<Navigate to={list}>`).
      if (section === "update-form" && parts[1] !== "new" && !editing) redirect(`/manage/${id}/updates`);
      return <CauseV2ActivityManageScreen key={`${routeId}:${parts.join("/")}`} routeId={routeId} campaign={result.campaign} section={section} owner={owner}
        updates={updates?.updates ?? []} updatesAvailable={updates?.ok ?? false} editing={editing}
        donations={donations?.donations ?? []} donationsAvailable={donations?.ok ?? false} />;
    }
    // USDC: warn the organizer early when the payout wallet can't receive USDC yet (DESIGN PR-08; a note, never a block).
    const payoutUsdcWarning = asset === "USDC" && !!wallet?.ok && wallet.address === result.campaign.config.creator
      ? await causePayoutLineWarning(route.deployment, result.campaign) : false;
    return <CauseV2ManageScreen key={`${routeId}:${section}`} routeId={routeId} campaign={result.campaign} section={section}
      goalUsdCents={display.goalUsdCents} payoutUsername={display.payoutUsername} stageUsdCents={display.stageUsdCents}
      kycReady={kycReady()} {...(asset === "USDC" ? { asset, payoutUsdcWarning } : {})} />;
  }
  // Cause v1 uses a namespace because its numeric IDs can overlap legacy D4 IDs.
  if (id.startsWith("v1-")) {
    const causeId = id.slice(3);
    if (parseCauseV1Id(causeId) === null) notFound();
    if (!isLocalPreview) await requireOrganizerSession(`/manage/${id}${parts.length ? `/${parts.join("/")}` : ""}`);
    return <CauseV1ManageScreen key={causeId} id={causeId} mode={parts.length ? "section" : "hub"} section={parts.join("/")} />;
  }
  // A numeric id is a legacy D4 campaign (its archive stays reachable); any other id names no cause, so it gets
  // the in-app "This cause doesn't exist" page (source CauseMissing) rather than a second, D4-styled list.
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (!campaignId) notFound();
  const anchor = parts.some(part => ["proof", "release", "payout"].includes(part)) ? "#campaign-proof"
    : parts.some(part => ["donations", "updates"].includes(part)) ? "#campaign-activity" : "#campaign-story";
  // D4 fixes recipients, reviewer set, creator share and deadlines at creation.
  // The detail page exposes the supported on-chain controls instead of implying
  // that immutable contract terms can be edited after deployment.
  redirect(`/campaigns?id=${encodeURIComponent(campaignId)}${anchor}`);
}
