import { notFound } from "next/navigation";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import CauseV2DetailScreen from "./CauseV2DetailScreen";

/** Resolves a `v2-<id>` route to the verified Cause v2 detail screen in the state the route asks for.
 *  Sub-routes (report, feedback, donate) share it so every `v2-` link lands on the same screen. */
export default async function CauseV2DetailRoute({ id, initialTab = "Story", initialDonate = false, initialReport = false }: {
  id: string; initialTab?: "Story" | "Proof"; initialDonate?: boolean; initialReport?: boolean;
}) {
  const result = await publicCauseV2Detail(id, { allowUnlisted: true });
  if (!result.ok) notFound();
  const display = await publicCauseV2Display(result.campaign, result.contractId);
  return <CauseV2DetailScreen display={display} contractId={result.contractId} campaign={result.campaign}
    initialTab={initialTab} initialDonate={initialDonate} initialReport={initialReport} />;
}
