"use server";

import { parseCauseV2OwnedCampaignPage } from "@/lib/cause-campaign-v2";
import { causeActionRouteId, type CauseV2RouteKey } from "@/lib/cause-deployment";
import { readCauseV2Campaign, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { causeDeployment, currentCauseDeployment } from "@/lib/server/causeDeployments";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readContract, sc } from "@/lib/server/stellar";

/** A Cause v2 notice the inbox shows, read from the chain for the signed-in wallet only (source Notifications12):
 *  "<cause> is live" for causes this wallet created, and "Rate the proof" for a payout stage whose proof this wallet
 *  may rate now (it gave to that stage and has not rated it). Times come from the chain: a cause's creation time, and
 *  the proof time, which is the stage's review deadline minus the contract's fixed 7-day window. Each notice names its
 *  deployment, so `v2-5` and `v3-5` are never one cause. */
export type InboxCauseNotice =
  | { kind: "live"; deployment: CauseV2RouteKey; campaignId: string; title: string; at: string }
  | { kind: "rate"; deployment: CauseV2RouteKey; campaignId: string; title: string; at: string; stage: number; stages: number };
export type InboxCauseNoticesResult =
  | { ok: true; ownerId: string; notices: InboxCauseNotice[] }
  | { ok: false; guest: boolean };

/** Cause v2 `REVIEW_WINDOW_SECONDS` (contracts/cause-campaign-v2): submit_proof sets review_deadline = now + 7 days. */
const REVIEW_WINDOW_SECONDS = 7n * 24n * 60n * 60n;
const MAX_DONATED = 5;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const iso = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString();

/** `donatedIds` are the cause route ids (`v2-5`, `v3-7`) the inbox saw in this account's confirmed donations; a bare id
 *  from an older page means Cause v2 for one grace release [C2]. Each is checked against the chain for this wallet, so
 *  a listed id that this wallet never gave to yields nothing. "Rate" notices come from current **and** archive
 *  deployments (archive payouts still need donor ratings); "live" notices from the deployment this account creates on. */
export async function readInboxCauseNotices(donatedIds: unknown): Promise<InboxCauseNoticesResult> {
  let wallet: Awaited<ReturnType<typeof getConfirmationWallet>>;
  try { wallet = await getConfirmationWallet(); }
  catch (error) { return { ok: false, guest: (error as { code?: unknown } | null)?.code === "guest" }; }
  const pairs = new Map<string, { key: CauseV2RouteKey; id: string }>();
  if (Array.isArray(donatedIds)) for (const value of donatedIds) {
    const route = causeActionRouteId(value);
    if (route && !pairs.has(route.routeId) && pairs.size < MAX_DONATED) pairs.set(route.routeId, { key: route.key, id: route.id });
  }
  const notices: InboxCauseNotice[] = [];
  const rate = async ({ key, id }: { key: CauseV2RouteKey; id: string }): Promise<InboxCauseNotice | null> => {
    const deployment = causeDeployment(key);
    if (!deployment) return null;
    const contractId = await verifiedCauseDeployment(deployment);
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
    return { kind: "rate", deployment: key, campaignId: campaign.id, title: campaign.title, at: iso(deadline - REVIEW_WINDOW_SECONDS),
      stage: campaign.currentStage + 1, stages: campaign.stages.length };
  };
  try {
    // Where this account's new causes go (Cause v2 while the USDC rollout is off): its "is live" notices.
    const current = currentCauseDeployment(wallet.ownerId);
    const live = current.wasm === 2 && (current.key === "v2" || current.key === "v3") ? current.key : null;
    const [owned, ...rated] = await Promise.all([
      live ? verifiedCauseDeployment(current).then(contractId => readContract(contractId, "campaigns", [sc.u64(0n), sc.u32(20)]))
        .then(value => parseCauseV2OwnedCampaignPage(value, wallet.address, "0").causes).catch(() => []) : Promise.resolve([]),
      ...[...pairs.values()].map(pair => rate(pair).catch(() => null)),
    ]);
    if (live) for (const cause of owned) if (!cause.unlisted && /^[1-9]\d{0,19}$/.test(cause.createdAt))
      notices.push({ kind: "live", deployment: live, campaignId: cause.id, title: cause.title, at: iso(BigInt(cause.createdAt)) });
    for (const notice of rated) if (notice) notices.push(notice);
  } catch { /* No Cause v2 deployment here: the inbox shows its other notices. */ }
  return { ok: true, ownerId: wallet.ownerId, notices };
}
