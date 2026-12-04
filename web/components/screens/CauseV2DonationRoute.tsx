import { notFound, redirect } from "next/navigation";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeDeployment, causeDeploymentRole, causeV2Route } from "@/lib/server/causeDeployments";
import { causeV2HarnessDetail, harnessRolloutPhase, harnessSpendingBalance, harnessUsdcSpending } from "@/lib/server/e2eHarness";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";
import { causeV2RouteId } from "@/lib/cause-deployment";
import { causeV2DonateGatePath, type CauseV2DonateStep } from "@/lib/cause-v2-route";
import CauseV2DonationScreen from "./CauseV2DonationScreen";

function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

/**
 * Loads a verified Cause v2/v3 record for one donate step (`/donate/v2-<id>`, `/review`, `/success`; the same under
 * `v3-`). Donate is a signed-in step (prototype `Gated`): a confirmed guest goes to sign in before the amount form and
 * comes back to the step it asked for. An unreadable session falls through; the screen then reports its own status.
 * The route id names the deployment [C2]; an unpinned one is not found.
 */
export default async function CauseV2DonationRoute({ routeId, step, amount, transactionHash }: {
  routeId: string; step: CauseV2DonateStep; amount?: string; transactionHash?: string;
}) {
  const parsed = causeV2RouteId(routeId);
  if (!parsed) notFound();
  const account = await readAccountWallet();
  if (!account.ok && account.code === "guest")
    redirect(`/signin?${new URLSearchParams({ next: causeV2DonateGatePath(parsed.routeId, step, { amount, tx: transactionHash }) })}`);
  // The dev/CI harness record (null in production) lets E2E drive these real steps, before the pin check [C21];
  // everything else reads its own pinned deployment on Stellar.
  const harness = causeV2HarnessDetail(parsed.routeId);
  const route = harness ? null : causeV2Route(parsed.routeId);
  const result = harness ?? (route ? await publicCauseV2Detail(route.id, { allowUnlisted: true, deployment: route.deployment }) : null);
  if (!result?.ok) notFound();
  // [C1] An archive deployment takes no new gift for this viewer: the page says so instead of offering a form. Only a
  // preview owner or `default` ever sees it (the harness phase cookie drives it in E2E, [C21]); while the rollout is off
  // every Cause v2 cause stays current.
  const deployment = route?.deployment ?? causeDeployment(parsed.key);
  const phase = (await harnessRolloutPhase()) ?? usdcRolloutPhase();
  const archived = !!deployment && causeDeploymentRole(deployment, account.ok ? account.ownerId : null, phase) === "archive";
  // A USDC cause (PR-09) is exact: its gift needs no market quote, so none is read for it.
  if (harness ? harness.key === "v3" : deployment?.asset === "USDC") {
    const display = harness ? harness.display : await publicCauseV2Display(result.campaign, result.contractId);
    return <CauseV2DonationScreen routeId={parsed.routeId} contractId={result.contractId} campaign={result.campaign} display={display} step={step}
      initialAmount={amount} transactionHash={transactionHash} now={nowSeconds()} archived={archived} asset="USDC"
      xlmPriceUsd={null} quoteFresh={false} harnessBalance={await harnessSpendingBalance()} harnessUsdc={await harnessUsdcSpending()} />;
  }
  const [display, market] = await Promise.all([harness ? harness.display : publicCauseV2Display(result.campaign, result.contractId), getMarketPrices()]);
  return <CauseV2DonationScreen routeId={parsed.routeId} contractId={result.contractId} campaign={result.campaign} display={display} step={step}
    initialAmount={amount} transactionHash={transactionHash} now={nowSeconds()} archived={archived}
    xlmPriceUsd={market.status === "unavailable" ? null : market.assets.xlm.prices.usd} quoteFresh={market.status !== "unavailable"}
    harnessBalance={await harnessSpendingBalance()} />;
}
