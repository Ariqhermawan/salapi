import type { CauseV5Campaign } from "./cause-campaign-v5.ts";
import type { CauseV5PublicView, CauseV5PublicWithdrawal } from "./cause-v5-view.ts";
import { ledgerMs } from "./ledger-time.ts";

// Turns a parsed Cause v5 record into what the screens read (lib/cause-v5-view.ts). Amounts only ever change from bigint
// to a digit string here.

/** The cause as anyone may see it. `withdrawals` is null when the list could not be read, unless there are none. */
export function causeV5PublicView(campaign: CauseV5Campaign,
  { photoUrl, withdrawals }: { photoUrl: string | null; withdrawals: CauseV5PublicWithdrawal[] | null }): CauseV5PublicView {
  return {
    routeId: `v5-${campaign.id}`, title: campaign.title, category: campaign.category, summary: campaign.summary, photoUrl,
    network: "testnet", state: campaign.state, unlisted: campaign.unlisted, kycWaived: campaign.kycWaived,
    creator: campaign.creator, createdAt: ledgerMs(campaign.createdAt), deadlineAt: ledgerMs(campaign.deadline),
    goalUnits: campaign.goal.toString(), donatedUnits: campaign.donated.toString(), donorCount: campaign.donorCount,
    withdrawnUnits: campaign.withdrawn.toString(), poolUnits: campaign.pool.toString(),
    organizerFeeBps: campaign.organizerFeeBps, proofCount: campaign.proofCount,
    lastProofAt: campaign.lastProofAt === null ? null : ledgerMs(campaign.lastProofAt),
    withdrawals: campaign.withdrawalCount === 0 ? [] : withdrawals,
  };
}
