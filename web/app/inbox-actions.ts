"use server";

import { parseCauseV2OwnedCampaignPage, type CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { withdrawClosesAt } from "@/lib/cause-campaign-v5";
import { causeActionRouteId, causeV5RouteId, type CauseV2RouteKey } from "@/lib/cause-deployment";
import { withdrawalsOver } from "@/lib/cause-v5-view-model";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { readCauseV2Campaign, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { causeDeployment, currentCauseDeployment, pinnedCauseDeployments, type CauseDeployment } from "@/lib/server/causeDeployments";
import { refundQuote } from "@/lib/server/causeV5Refunds";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readContract, sc } from "@/lib/server/stellar";
import { readWalletActivityPage } from "@/lib/server/walletActivity";
import { donatedCauseIds, type CauseNotice } from "@/lib/inbox";
import { causeV2ProofDue, causeV2RefundsOpenedAt } from "@/lib/cause-v2-view";

/** A cause notice the inbox shows, read from the chain for the signed-in wallet only (source Notifications12):
 *  "<cause> is live" and "Post your proof by <date>" for causes this wallet created, "Rate the proof" for a payout stage
 *  whose proof this wallet may rate now (it gave to that stage and has not rated it), and "Refund open" for a cause that
 *  still holds this wallet's gift after refunds opened. Times come from the chain: a cause's creation time, the proof
 *  time (the stage's review deadline minus the contract's fixed 7-day window), the day the wait for proof began, and the
 *  day refunds opened. Each notice names its deployment, so `v2-5` and `v3-5` are never one cause. Cause v5 sends only "Refund open". */
export type InboxCauseNotice = CauseNotice;
/** `complete`: false when a read that could have held a Cause v5 refund failed, so "no refund" is not known. */
export type InboxCauseNoticesResult =
  | { ok: true; ownerId: string; notices: InboxCauseNotice[]; complete: boolean }
  | { ok: false; guest: boolean; complete: boolean };

/** Cause v2 `REVIEW_WINDOW_SECONDS` (contracts/cause-campaign-v2): the 7 days to post proof, and the 7 days to rate it. */
const REVIEW_WINDOW_SECONDS = 7n * 24n * 60n * 60n;
const MAX_DONATED = 10;
/** Pages of 20 causes read per deployment for this wallet's own causes (the contract lists every organizer's, newest first). */
const OWNED_PAGES = 3;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const iso = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString();

/** The cause route ids this wallet gave to, from its newest confirmed payments page (the first page Notifications shows),
 *  read here so the inbox no longer waits for /api/account/activity before asking (perf round 3). Fee receipts are not
 *  read: a donated id needs only each movement's direction and verified contract context. Null when unreadable. */
async function donatedFromChain(address: string): Promise<string[] | null> {
  const page = await readWalletActivityPage(address, null, { fees: false }).catch(() => null);
  return page?.ok ? donatedCauseIds(page.items) : null;
}

/** What this wallet can take back now from a Cause v5 cause, in the contract's own figures (the ones its refund card shows),
 *  or null: refunds are not open, or nothing is left for it. Throws when that could not be read. */
async function openRefundV5(id: bigint, donor: string): Promise<InboxCauseNotice | null> {
  const cause = await readCauseV5(id);
  if (!cause) throw new Error("The cause is unavailable.");
  const { contractId, campaign } = cause;
  // The contract quotes an amount before refunds open too: ask only once they are.
  if (!withdrawalsOver(campaign)) return null;
  const { payoutUnits } = await refundQuote(contractId, campaign, donor);
  return payoutUnits === "0" ? null : { kind: "refund", deployment: "v5", campaignId: id.toString(), title: campaign.title,
    at: iso(withdrawClosesAt(campaign)), amountUnits: payoutUnits };
}

/** This wallet's own causes on one deployment. A page that cannot be read ends the walk with what was read before it. */
async function ownedCauses(deployment: CauseDeployment, wallet: string): Promise<CauseV2Campaign[]> {
  const causes: CauseV2Campaign[] = [];
  try {
    const contractId = await verifiedCauseDeployment(deployment);
    for (let page = 0, before = "0"; page < OWNED_PAGES; page++) {
      const read = parseCauseV2OwnedCampaignPage(await readContract(contractId, "campaigns", [sc.u64(BigInt(before)), sc.u32(20)]), wallet, before);
      causes.push(...read.causes);
      if (!read.nextBefore) break;
      before = read.nextBefore;
    }
  } catch { /* The inbox shows its other notices. */ }
  return causes;
}

/** `donatedIds` are the cause route ids (`v2-5`, `v3-7`) the inbox saw in this account's confirmed donations; a bare id
 *  from an older page means Cause v2 for one grace release [C2]. Without them (the current page sends none) they are
 *  read from this wallet's own newest payments. Each is checked against the chain for this wallet, so a listed id that
 *  this wallet never gave to yields nothing. "Rate" notices come from current **and** archive deployments (archive
 *  payouts still need donor ratings), and so do "refund" notices; "live" notices from the deployment this account
 *  creates on; "proof" notices from every USDC deployment, as causes started before v4 still owe theirs. */
export async function readInboxCauseNotices(donatedIds?: unknown): Promise<InboxCauseNoticesResult> {
  let wallet: Awaited<ReturnType<typeof getConfirmationWallet>>;
  try { wallet = await getConfirmationWallet(); }
  catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return { ok: false, guest: code === "guest", complete: code === "guest" || code === "no_wallet" };
  }
  // Where this account's new causes go (Cause v2 while the USDC rollout is off): its "is live" notices.
  let live: CauseV2RouteKey | null = null;
  try {
    const current = currentCauseDeployment(wallet.ownerId);
    live = current.wasm === 2 && current.key !== "v1" && current.key !== "v5" ? current.key : null;
  } catch { live = null; }
  // Started before the donated ids are known: they do not depend on them.
  const owned = Promise.all(pinnedCauseDeployments().flatMap(deployment => deployment.wasm === 2 && deployment.key !== "v1"
    && (deployment.key === live || deployment.asset === "USDC")
    ? [ownedCauses(deployment, wallet.address).then(causes => ({ key: deployment.key as CauseV2RouteKey, causes }))] : []));
  const pairs = new Map<string, { key: CauseV2RouteKey; id: string }>(), v5 = new Set<bigint>();
  const donated = Array.isArray(donatedIds) ? donatedIds : await donatedFromChain(wallet.address);
  let complete = donated !== null;
  for (const value of donated ?? []) {
    if (pairs.size + v5.size >= MAX_DONATED) break;
    const routeV5 = causeV5RouteId(value);
    if (routeV5) v5.add(routeV5.id);
    const route = causeActionRouteId(value);
    if (route) pairs.set(route.routeId, { key: route.key, id: route.id });
  }
  const notices: InboxCauseNotice[] = [];
  // What this wallet can do now on a cause it gave to: rate its proof, or take its gift back.
  const given = async ({ key, id }: { key: CauseV2RouteKey; id: string }): Promise<InboxCauseNotice | null> => {
    const deployment = causeDeployment(key);
    if (!deployment) return null;
    const contractId = await verifiedCauseDeployment(deployment);
    const { campaign } = await readCauseV2Campaign(deployment, id);
    const refundsOpenedAt = causeV2RefundsOpenedAt(campaign);
    if (refundsOpenedAt) {
      const held = await readContract(contractId, "contribution", [sc.u64(BigInt(campaign.id)), sc.addr(wallet.address)]);
      if (!record(held) || held.refunded !== false || !Array.isArray(held.gross_stages)) return null;
      // The contract returns the whole share of every stage not yet paid out, fees included.
      const units = held.gross_stages.slice(campaign.currentStage).reduce((sum: bigint, value: unknown) => typeof value === "bigint" ? sum + value : sum, 0n);
      if (units <= 0n) return null;
      return { kind: "refund", deployment: key, campaignId: campaign.id, title: campaign.title, at: iso(BigInt(refundsOpenedAt)),
        amountUnits: deployment.asset === "USDC" ? units.toString() : null };
    }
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
    const [own, ...gave] = await Promise.all([owned, ...[...pairs.values()].map(pair => given(pair).catch(() => null)),
      ...[...v5].map(id => openRefundV5(id, wallet.address).catch(() => { complete = false; return null; }))]);
    for (const { key, causes } of own) for (const cause of causes) {
      if (key === live && !cause.unlisted && /^[1-9]\d{0,19}$/.test(cause.createdAt))
        notices.push({ kind: "live", deployment: key, campaignId: cause.id, title: cause.title, at: iso(BigInt(cause.createdAt)) });
      const due = causeV2ProofDue(cause);
      if (due) notices.push({ kind: "proof", deployment: key, campaignId: cause.id, title: cause.title,
        at: iso(BigInt(due) - REVIEW_WINDOW_SECONDS), stage: cause.currentStage, due });
    }
    for (const notice of gave) if (notice) notices.push(notice);
  } catch { if (v5.size) complete = false; /* No Cause v2 deployment here: the inbox shows its other notices. */ }
  return { ok: true, ownerId: wallet.ownerId, notices, complete };
}
