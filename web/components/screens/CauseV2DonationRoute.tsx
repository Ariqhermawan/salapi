import { notFound, redirect } from "next/navigation";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { causeDeployment, causeDeploymentRole, causeV2Route } from "@/lib/server/causeDeployments";
import { causeV2HarnessDetail, harnessRolloutPhase, harnessSpendingBalance, harnessUsdcSpending, harnessUsername } from "@/lib/server/e2eHarness";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";
import { causeV2LinkId, causeV2RouteId } from "@/lib/cause-deployment";
import { causeV2DonateGatePath, type CauseV2DonateStep } from "@/lib/cause-v2-route";
import { readAccountBalances } from "@/lib/server/accountSpending";
import { organizerTipsReady } from "@/lib/server/organizerTips";
import { myHandle } from "@/app/actions";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { causeV2ReadPendingOperation } from "@/app/cause-v2-actions";
import CauseV2DonationScreen, { type CauseV2DonateDonor, type CauseV2DonateInitialReads } from "./CauseV2DonationScreen";

/** A read the first paint can use, given a moment more once the cause is here; undefined when it is not back by then. */
const DONOR_READ_MS = 250;
const soon = <T,>(read: Promise<T> | null | undefined): Promise<T | undefined> => read
  ? Promise.race([read, new Promise<undefined>(resolve => { setTimeout(resolve, DONOR_READ_MS, undefined); })]) : Promise.resolve(undefined);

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
  // The dev/CI harness record (null in production) lets E2E drive these real steps, before the pin check [C21];
  // everything else reads its own pinned deployment on Stellar. That public read starts beside the session's.
  const harness = causeV2HarnessDetail(parsed.routeId);
  const route = harness ? null : causeV2Route(parsed.routeId);
  const detailRead = harness ? Promise.resolve(harness)
    : route ? publicCauseV2Detail(route.id, { allowUnlisted: true, deployment: route.deployment }) : Promise.resolve(null);
  // A guest is sent to sign in before it is awaited: it must not be reported as unhandled meanwhile.
  detailRead.catch(() => {});
  const account = await readAccountWallet();
  if (!account.ok && account.code === "guest")
    redirect(`/signin?${new URLSearchParams({ next: causeV2DonateGatePath(parsed.routeId, step, { amount, tx: transactionHash }) })}`);
  // Perf round 4: the screen's first reads (spendable balance, sign-in state, a donation still confirming, the donor's @username, whether tips work) start here,
  // beside the cause read, instead of after hydration one after another. The same functions and guards run; each
  // answer streams to the screen, which uses it once in place of its first call. Never in the E2E harness.
  const initialReads: CauseV2DonateInitialReads | null = harness || !route || step === "success" ? null : {
    spending: readAccountBalances().catch(() => null),
    signedIn: causeV1SignedInState().catch(() => null),
    pending: account.ok ? causeV2ReadPendingOperation(causeV2LinkId(parsed.routeId), "donate").catch(() => null) : null,
    handle: account.ok ? myHandle().catch(() => null) : null,
    tips: account.ok && route.deployment.asset === "USDC" ? organizerTipsReady().catch(() => false) : null,
  };
  const result = await detailRead;
  if (!result?.ok) notFound();
  // [C1] An archive deployment takes no new gift for this viewer: the page says so instead of offering a form. Only a
  // preview owner or `default` ever sees it (the harness phase cookie drives it in E2E, [C21]); while the rollout is off
  // every Cause v2 cause stays current.
  const deployment = route?.deployment ?? causeDeployment(parsed.key);
  const phase = (await harnessRolloutPhase()) ?? usdcRolloutPhase();
  const archived = !!deployment && causeDeploymentRole(deployment, account.ok ? account.ownerId : null, phase) === "archive";
  // Ariq, 22 Dec 2026: the donor's name and whether a tip can be offered are in the first paint when they are back in time.
  const [handle, tips] = await Promise.all([harness ? harnessUsername() : soon(initialReads?.handle), soon(initialReads?.tips)]);
  const donor: CauseV2DonateDonor = { ownCause: account.ok && account.address === result.campaign.config.creator, handle, tips };
  // A USDC cause (PR-09) is exact: its gift needs no market quote, so none is read for it.
  if (harness ? harness.key !== "v2" : deployment?.asset === "USDC") {
    const display = harness ? harness.display : await publicCauseV2Display(result.campaign, result.contractId);
    return <CauseV2DonationScreen routeId={parsed.routeId} contractId={result.contractId} campaign={result.campaign} display={display} step={step}
      initialAmount={amount} transactionHash={transactionHash} now={nowSeconds()} archived={archived} donor={donor} asset="USDC" initialReads={initialReads}
      xlmPriceUsd={null} quoteFresh={false} harnessBalance={await harnessSpendingBalance()} harnessUsdc={await harnessUsdcSpending()} />;
  }
  const [display, market] = await Promise.all([harness ? harness.display : publicCauseV2Display(result.campaign, result.contractId), getMarketPrices()]);
  return <CauseV2DonationScreen routeId={parsed.routeId} contractId={result.contractId} campaign={result.campaign} display={display} step={step}
    initialAmount={amount} transactionHash={transactionHash} now={nowSeconds()} archived={archived} donor={donor} initialReads={initialReads}
    xlmPriceUsd={market.status === "unavailable" ? null : market.assets.xlm.prices.usd} quoteFresh={market.status !== "unavailable"}
    harnessBalance={await harnessSpendingBalance()} />;
}
