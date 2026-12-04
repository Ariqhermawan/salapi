import { notFound, redirect } from "next/navigation";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeV2HarnessDetail, harnessSpendingBalance } from "@/lib/server/e2eHarness";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { causeV2DonateGatePath, type CauseV2DonateStep } from "@/lib/cause-v2-route";
import CauseV2DonationScreen from "./CauseV2DonationScreen";

function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

/**
 * Loads a verified Cause v2 record for one donate step (`/donate/v2-<id>`, `/review`, `/success`).
 * Donate is a signed-in step (prototype `Gated`): a confirmed guest goes to sign in before the amount form and comes
 * back to the step it asked for. An unreadable session falls through; the screen then reports its own status.
 */
export default async function CauseV2DonationRoute({ id, step, amount, transactionHash }: {
  id: string; step: CauseV2DonateStep; amount?: string; transactionHash?: string;
}) {
  if (parseCauseV1Id(id) === null) notFound();
  const account = await readAccountWallet();
  if (!account.ok && account.code === "guest")
    redirect(`/signin?${new URLSearchParams({ next: causeV2DonateGatePath(id, step, { amount, tx: transactionHash }) })}`);
  // The dev/CI harness record (null in production) lets E2E drive these real steps; everything else reads Stellar.
  const harness = causeV2HarnessDetail(id);
  const result = harness ?? await publicCauseV2Detail(id, { allowUnlisted: true });
  if (!result.ok) notFound();
  const [display, market] = await Promise.all([harness ? harness.display : publicCauseV2Display(result.campaign, result.contractId), getMarketPrices()]);
  return <CauseV2DonationScreen campaign={result.campaign} display={display} step={step} initialAmount={amount}
    transactionHash={transactionHash} now={nowSeconds()}
    xlmPriceUsd={market.status === "unavailable" ? null : market.assets.xlm.prices.usd} quoteFresh={market.status !== "unavailable"}
    harnessBalance={await harnessSpendingBalance()} />;
}
