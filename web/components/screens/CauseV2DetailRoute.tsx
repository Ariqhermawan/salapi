import { notFound } from "next/navigation";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeV2Route } from "@/lib/server/causeDeployments";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { causeV2DonationsClosed } from "@/lib/server/legacyCauseV2";
import { usdcForUser, usdcRolloutPhase } from "@/lib/server/usdcRollout";
import { currentUserId } from "@/lib/server/userWallet";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { publicCauseV2Activity } from "@/lib/server/causeV2Activity";
import { CAUSE_V2_ACTIVITY_EMPTY } from "@/lib/cause-v2-activity";
import { publicCauseV2Reviews } from "@/lib/server/causeV2Reviews";
import { CAUSE_V2_REVIEWS_UNAVAILABLE } from "@/lib/cause-v2-reviews";
import { CauseUnread } from "@/components/CauseMissing";
import CauseV2DetailScreen from "./CauseV2DetailScreen";

function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

/** Resolves a `v2-<id>` or `v3-<id>` route to the verified detail screen of that deployment, in the state the route asks
 *  for. Sub-routes (report, feedback) share it so every link lands on the same screen. An unpinned deployment is not
 *  found. */
export default async function CauseV2DetailRoute({ routeId, initialTab = "Story", initialReport = false, feedbackEntry = false }: {
  routeId: string; initialTab?: "Story" | "Activity" | "Proof" | "Reviews"; initialReport?: boolean; feedbackEntry?: boolean;
}) {
  const route = causeV2Route(routeId);
  if (!route) notFound();
  const result = await publicCauseV2Detail(route.id, { allowUnlisted: true, deployment: route.deployment });
  if (!result.ok) return result.unread ? <CauseUnread /> : notFound();
  // Activity streams in after the page (its section shimmers meanwhile); the rest does not wait for it.
  const activity = publicCauseV2Activity(result.contractId, result.campaign).catch(() => CAUSE_V2_ACTIVITY_EMPTY);
  const reviews = publicCauseV2Reviews(result.contractId, result.campaign).catch(() => CAUSE_V2_REVIEWS_UNAVAILABLE);
  const [display, market] = await Promise.all([publicCauseV2Display(result.campaign, result.contractId), getMarketPrices()]);
  // [C17] The same closed state as the cause page once USDC is the default (lib/server/legacyCauseV2.ts).
  const phase = (await harnessRolloutPhase()) ?? usdcRolloutPhase();
  const donationsClosed = causeV2DonationsClosed(route.deployment, phase);
  // As the cause page: a viewer whose money is USDC sees an XLM cause in dollars only (owner decision, 7 Dec 2026).
  const dollarsOnly = route.deployment.asset !== "USDC" && phase !== "off"
    && usdcForUser(phase === "preview" ? await currentUserId().catch(() => null) : null, phase);
  // The cause's asset is its deployment's: a USDC cause (v3) shows exact `$` on every sub-route (feedback, report), where
  // donors rate stages, never an XLM estimate.
  return <CauseV2DetailScreen display={display} routeId={route.routeId} contractId={result.contractId} campaign={result.campaign} now={nowSeconds()}
    market={market.status === "unavailable" ? null : market} activity={activity} reviews={reviews} initialTab={initialTab} initialReport={initialReport} feedbackEntry={feedbackEntry}
    donationsClosed={donationsClosed} dollarsOnly={dollarsOnly} {...(route.deployment.asset === "USDC" ? { asset: "USDC" as const } : {})} />;
}
