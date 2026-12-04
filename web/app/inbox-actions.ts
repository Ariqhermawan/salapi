"use server";

import { parseCauseV2OwnedCampaignPage } from "@/lib/cause-campaign-v2";
import { readCauseV2Campaign, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { requireCauseDeployment } from "@/lib/server/causeDeployments";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readContract, sc } from "@/lib/server/stellar";

/** A Cause v2 notice the inbox shows, read from the chain for the signed-in wallet only (source Notifications12):
 *  "<cause> is live" for causes this wallet created, and "Rate the proof" for a payout stage whose proof this wallet
 *  may rate now (it gave to that stage and has not rated it). Times come from the chain: a cause's creation time, and
 *  the proof time, which is the stage's review deadline minus the contract's fixed 7-day window. */
export type InboxCauseNotice =
  | { kind: "live"; campaignId: string; title: string; at: string }
  | { kind: "rate"; campaignId: string; title: string; at: string; stage: number; stages: number };
export type InboxCauseNoticesResult =
  | { ok: true; ownerId: string; notices: InboxCauseNotice[] }
  | { ok: false; guest: boolean };

/** Cause v2 `REVIEW_WINDOW_SECONDS` (contracts/cause-campaign-v2): submit_proof sets review_deadline = now + 7 days. */
const REVIEW_WINDOW_SECONDS = 7n * 24n * 60n * 60n;
const MAX_DONATED = 5;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const iso = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString();

/** `donatedIds` are the Cause v2 IDs the inbox saw in this account's confirmed donations; each is checked against the
 *  chain for this wallet, so a listed ID that this wallet never gave to yields nothing. */
export async function readInboxCauseNotices(donatedIds: unknown): Promise<InboxCauseNoticesResult> {
  let wallet: Awaited<ReturnType<typeof getConfirmationWallet>>;
  try { wallet = await getConfirmationWallet(); }
  catch (error) { return { ok: false, guest: (error as { code?: unknown } | null)?.code === "guest" }; }
  const ids = Array.isArray(donatedIds)
    ? [...new Set(donatedIds.filter((id): id is string => typeof id === "string" && /^[1-9]\d{0,19}$/.test(id)))].slice(0, MAX_DONATED)
    : [];
  const notices: InboxCauseNotice[] = [];
  try {
    // Cause v2 (XLM): the ids the inbox collects are bare v2 ids. PR-05 reads { deployment, id } pairs (current and archive).
    const deployment = requireCauseDeployment("v2");
    const contractId = await verifiedCauseDeployment(deployment);
    const [owned, ...rated] = await Promise.all([
      readContract(contractId, "campaigns", [sc.u64(0n), sc.u32(20)])
        .then(value => parseCauseV2OwnedCampaignPage(value, wallet.address, "0").causes).catch(() => []),
      ...ids.map(async id => {
        const { campaign } = await readCauseV2Campaign(deployment, id);
        if (campaign.state !== "InReview" || campaign.currentStage >= campaign.stages.length) return null;
        const stage = campaign.stages[campaign.currentStage];
        if (!stage.proofHash) return null;
        const contribution = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address)]);
        if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.stages)
          || contribution.stages.length !== campaign.stages.length
          || typeof contribution.stages[campaign.currentStage] !== "bigint" || (contribution.stages[campaign.currentStage] as bigint) <= 0n) return null;
        const rating = await readContract(contractId, "rating", [sc.u64(BigInt(campaign.id)), sc.u32(campaign.currentStage), sc.addr(wallet.address)]);
        const deadline = BigInt(stage.reviewDeadline);
        if (rating !== null || deadline <= REVIEW_WINDOW_SECONDS) return null;
        return { kind: "rate" as const, campaignId: campaign.id, title: campaign.title, at: iso(deadline - REVIEW_WINDOW_SECONDS),
          stage: campaign.currentStage + 1, stages: campaign.stages.length };
      }).map(read => read.catch(() => null)),
    ]);
    for (const cause of owned) if (!cause.unlisted && /^[1-9]\d{0,19}$/.test(cause.createdAt))
      notices.push({ kind: "live", campaignId: cause.id, title: cause.title, at: iso(BigInt(cause.createdAt)) });
    for (const notice of rated) if (notice) notices.push(notice);
  } catch { /* No Cause v2 deployment here: the inbox shows its other notices. */ }
  return { ok: true, ownerId: wallet.ownerId, notices };
}
