import { notFound } from "next/navigation";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { getMarketPrices } from "@/lib/server/marketPrices";
import CauseV2DetailScreen from "./CauseV2DetailScreen";

function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

/** Resolves a `v2-<id>` route to the verified Cause v2 detail screen in the state the route asks for.
 *  Sub-routes (report, feedback) share it so every `v2-` link lands on the same screen. */
export default async function CauseV2DetailRoute({ id, initialTab = "Story", initialReport = false, feedbackEntry = false }: {
  id: string; initialTab?: "Story" | "Activity" | "Proof" | "Reviews"; initialReport?: boolean; feedbackEntry?: boolean;
}) {
  const result = await publicCauseV2Detail(id, { allowUnlisted: true });
  if (!result.ok) notFound();
  const [display, market] = await Promise.all([publicCauseV2Display(result.campaign, result.contractId), getMarketPrices()]);
  return <CauseV2DetailScreen display={display} contractId={result.contractId} campaign={result.campaign} now={nowSeconds()}
    market={market.status === "unavailable" ? null : market} initialTab={initialTab} initialReport={initialReport} feedbackEntry={feedbackEntry} />;
}
