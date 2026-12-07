"use server";

import { parseCauseV2OwnedCampaignPage } from "@/lib/cause-campaign-v2";
import { causeActionRouteId, type CauseV2RouteKey } from "@/lib/cause-deployment";
import { readCauseV2Campaign, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { causeDeployment, currentCauseDeployment } from "@/lib/server/causeDeployments";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readContract, sc } from "@/lib/server/stellar";
import { readWalletActivityPage } from "@/lib/server/walletActivity";
import { donatedCauseV2Ids } from "@/lib/inbox";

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

/** The cause route ids this wallet gave to, from its newest confirmed payments page (the first page Notifications shows),
 *  read here so the inbox no longer waits for /api/account/activity before asking (perf round 3). Fee receipts are not
 *  read: a donated id needs only each movement's direction and verified contract context. Unreadable means none. */
async function donatedFromChain(address: string): Promise<string[]> {
  const page = await readWalletActivityPage(address, null, { fees: false }).catch(() => null);
  return page?.ok ? donatedCauseV2Ids(page.items) : [];
}

/** `donatedIds` are the cause route ids (`v2-5`, `v3-7`) the inbox saw in this account's confirmed donations; a bare id
 *  from an older page means Cause v2 for one grace release [C2]. Without them (the current page sends none) they are
 *  read from this wallet's own newest payments. Each is checked against the chain for this wallet, so a listed id that
 *  this wallet never gave to yields nothing. "Rate" notices come from current **and** archive deployments (archive
 *  payouts still need donor ratings); "live" notices from the deployment this account creates on. */
export async function readInboxCauseNotices(donatedIds?: unknown): Promise<InboxCauseNoticesResult> {
  let wallet: Awaited<ReturnType<typeof getConfirmationWallet>>;
  try { wallet = await getConfirmationWallet(); }
  catch (error) { return { ok: false, guest: (error as { code?: unknown } | null)?.code === "guest" }; }
  // Where this account's new causes go (Cause v2 while the USDC rollout is off): its "is live" notices. Started before the
  // donated ids are known: it does not depend on them.
  let live: CauseV2RouteKey | null = null;
  let owned: Promise<ReturnType<typeof parseCauseV2OwnedCampaignPage>["causes"]> = Promise.resolve([]);
  try {
    const current = currentCauseDeployment(wallet.ownerId);
    live = current.wasm === 2 && (current.key === "v2" || current.key === "v3") ? current.key : null;
    if (live) owned = verifiedCauseDeployment(current).then(contractId => readContract(contractId, "campaigns", [sc.u64(0n), sc.u32(20)]))
      .then(value => parseCauseV2OwnedCampaignPage(value, wallet.address, "0").causes).catch(() => []);
  } catch { live = null; }
  const pairs = new Map<string, { key: CauseV2RouteKey; id: string }>();
  for (const value of Array.isArray(donatedIds) ? donatedIds : await donatedFromChain(wallet.address)) {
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
    // The contribution and the rating are independent reads of the same stage: read them together, judge them in order.
    const [contribution, rating] = await Promise.all([
      readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address)]),
      readContract(contractId, "rating", [sc.u64(BigInt(campaign.id)), sc.u32(campaign.currentStage), sc.addr(wallet.address)]),
    ]);
    if (!record(contribution) || contribution.refunded !== false || !Array.isArray(contribution.stages)
      || contribution.stages.length !== campaign.stages.length
      || typeof contribution.stages[campaign.currentStage] !== "bigint" || (contribution.stages[campaign.currentStage] as bigint) <= 0n) return null;
    const deadline = BigInt(stage.reviewDeadline);
    if (rating !== null || deadline <= REVIEW_WINDOW_SECONDS) return null;
    return { kind: "rate", deployment: key, campaignId: campaign.id, title: campaign.title, at: iso(deadline - REVIEW_WINDOW_SECONDS),
      stage: campaign.currentStage + 1, stages: campaign.stages.length };
  };
  try {
    const [ownedCauses, ...rated] = await Promise.all([owned, ...[...pairs.values()].map(pair => rate(pair).catch(() => null))]);
    if (live) for (const cause of ownedCauses) if (!cause.unlisted && /^[1-9]\d{0,19}$/.test(cause.createdAt))
      notices.push({ kind: "live", deployment: live, campaignId: cause.id, title: cause.title, at: iso(BigInt(cause.createdAt)) });
    for (const notice of rated) if (notice) notices.push(notice);
  } catch { /* No Cause v2 deployment here: the inbox shows its other notices. */ }
  return { ok: true, ownerId: wallet.ownerId, notices };
}
