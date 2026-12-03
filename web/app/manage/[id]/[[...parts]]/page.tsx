import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import CauseV1ManageScreen from "@/components/screens/CauseV1ManageScreen";
import CauseV2ManageScreen, { type Section } from "@/components/screens/CauseV2ManageScreen";
import CauseV2EditScreen from "@/components/screens/CauseV2EditScreen";
import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";
import { causeV2OrganizerDisplay, requireOrganizerSession } from "@/app/manage/_lib/organizer-server";

// Every Cause v2 manage URL resolves to exactly one screen. An unknown section is
// a 404, never a silent fallback that renders a different screen under its URL.
const CAUSE_V2_SECTIONS: Record<string, Section | "edit" | "goal"> = {
  payout: "payout", proof: "proof", claim: "claim", release: "claim", refund: "refund", settings: "settings",
  edit: "edit", goal: "goal",
};

export default async function ManageCauseAliasPage({ params }: { params: Promise<{ id: string; parts?: string[] }> }) {
  const { id, parts = [] } = await params;
  if (id.startsWith("v2-")) {
    const causeId = id.slice(3);
    const section = parts.length === 0 ? "hub" : parts.length === 1 ? CAUSE_V2_SECTIONS[parts[0]] : undefined;
    if (!section) notFound();
    // Every Manage screen is a signed-in screen in the source (`Gated`).
    const wallet = isLocalPreview ? null : await requireOrganizerSession(`/manage/${id}${parts.length ? `/${parts.join("/")}` : ""}`);
    const result = await publicCauseV2Detail(causeId, { allowUnlisted: true });
    if (!result.ok) notFound();
    const display = await causeV2OrganizerDisplay(result.campaign);
    if (section === "edit" || section === "goal") return <CauseV2EditScreen key={`${causeId}:${section}`} campaign={result.campaign}
      section={section} goalUsdCents={display.goalUsdCents} payoutUsername={display.payoutUsername} story={display.story}
      owner={!!wallet?.ok && wallet.address === result.campaign.config.creator} />;
    return <CauseV2ManageScreen key={`${causeId}:${section}`} campaign={result.campaign} section={section}
      goalUsdCents={display.goalUsdCents} payoutUsername={display.payoutUsername} stageUsdCents={display.stageUsdCents} />;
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
