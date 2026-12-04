import "server-only";

import { redirect } from "next/navigation";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeV2DraftIdFromMetadataUri } from "@/lib/cause-v2-disaster-feed";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { publicCauseV2Metadata } from "@/lib/server/causeCampaignV2";
import type { CauseDeployment } from "@/lib/server/causeDeployments";
import { usdcUnitsToCentsExact } from "@/lib/usdc-money";

/**
 * The organizer's screens are signed-in screens (source `Gated`): a guest goes to sign in first and comes
 * back to `next`. Only a confirmed guest is sent away; an unreadable session falls through to the screen,
 * which reports its own error instead of looping through sign in.
 */
export async function requireOrganizerSession(next: string) {
  const wallet = await readAccountWallet();
  if (!wallet.ok && wallet.code === "guest") redirect(`/signin?${new URLSearchParams({ next })}`);
  return wallet;
}

export type CauseV2OrganizerDisplay = {
  goalUsdCents: number | null;
  payoutUsername: string | null;
  stageUsdCents: Array<number | null>;
  /** The full story the cause was published (or last edited) with; the chain keeps only its summary. */
  story: string | null;
};

const EMPTY_DISPLAY: CauseV2OrganizerDisplay = { goalUsdCents: null, payoutUsername: null, stageUsdCents: [], story: null };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** XLM: the published USD goal while its stroops equal the ledger goal; stages back to cents at the published quote. */
function xlmTerms(goal: Record<string, unknown> | null, stages: unknown[], campaign: CauseV2Campaign) {
  const quote = typeof goal?.quoteUsdPerXlm === "number" && Number.isFinite(goal.quoteUsdPerXlm) && goal.quoteUsdPerXlm > 0
    ? goal.quoteUsdPerXlm : null;
  const goalUsdCents = goal && goal.netStroops === campaign.goal && typeof goal.usdCents === "number"
    && Number.isSafeInteger(goal.usdCents) && goal.usdCents >= 100 ? goal.usdCents : null;
  const stageUsdCents = campaign.stages.map((stage, index) => {
    const published = record(stages[index]) ? stages[index] as Record<string, unknown> : null;
    if (!quote || published?.amountStroops !== stage.amount) return null;
    // Display only: the published quote turns the stage's exact stroops back into its USD cents.
    const cents = Math.round(Number(BigInt(stage.amount)) * quote / 100_000);
    return Number.isSafeInteger(cents) && cents >= 100 ? cents : null;
  });
  return { goalUsdCents, stageUsdCents };
}

/**
 * USDC (PR-08): exact. The goal `{ asset: "USDC", units, usdCents }` and each stage's `amountUnits` are whole cents of
 * USDC, so cents come straight from the ledger amounts while they still match what was published. No quote.
 */
function usdcTerms(goal: Record<string, unknown> | null, stages: unknown[], campaign: CauseV2Campaign) {
  const exactCents = (units: string) => { const cents = usdcUnitsToCentsExact(units); return cents === null ? null : Number(cents); };
  const goalUsdCents = goal?.asset === "USDC" && goal.units === campaign.goal && typeof goal.usdCents === "number"
    && Number.isSafeInteger(goal.usdCents) && goal.usdCents >= 100 && exactCents(campaign.goal) === goal.usdCents ? goal.usdCents : null;
  const stageUsdCents = campaign.stages.map((stage, index) => {
    const published = record(stages[index]) ? stages[index] as Record<string, unknown> : null;
    const cents = published?.amountUnits === stage.amount ? exactCents(stage.amount) : null;
    return cents !== null && Number.isSafeInteger(cents) && cents >= 100 ? cents : null;
  });
  return { goalUsdCents, stageUsdCents };
}

/**
 * The USD terms and payout handle a cause was published with, read from its hash-verified metadata.
 * Each figure is used only while it still matches the chain: the goal while its stroops equal the
 * ledger goal, a stage while its stroops equal that stage, the handle while its wallet is the payout wallet.
 * `deployment` is the route's: the metadata link must name its API namespace.
 */
export async function causeV2OrganizerDisplay(campaign: CauseV2Campaign, deployment: CauseDeployment): Promise<CauseV2OrganizerDisplay> {
  try {
    const origin = new URL("/", process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app").href;
    const ref = causeV2DraftIdFromMetadataUri(campaign.metadataUri, origin);
    const published = ref && ref.namespace === deployment.apiNamespace ? await publicCauseV2Metadata(ref.draftId, deployment) : null;
    if (!published?.ok) return EMPTY_DISPLAY;
    const metadata = JSON.parse(published.metadataJson) as Record<string, unknown>;
    const goal = record(metadata.goal) ? metadata.goal : null;
    const beneficiary = record(metadata.beneficiary) ? metadata.beneficiary : null;
    const stages = Array.isArray(metadata.stages) ? metadata.stages : [];
    const { goalUsdCents, stageUsdCents } = deployment.asset === "USDC"
      ? usdcTerms(goal, stages, campaign) : xlmTerms(goal, stages, campaign);
    if (goalUsdCents !== null && !campaign.config.recurring) stageUsdCents[0] = goalUsdCents;
    const payoutUsername = beneficiary && beneficiary.wallet === campaign.config.beneficiary
      && typeof beneficiary.username === "string" && /^[a-z0-9_]{3,32}$/.test(beneficiary.username) ? beneficiary.username : null;
    const story = typeof metadata.story === "string" && metadata.summary === campaign.summary ? metadata.story : null;
    return { goalUsdCents, payoutUsername, stageUsdCents, story };
  } catch {
    return EMPTY_DISPLAY;
  }
}
