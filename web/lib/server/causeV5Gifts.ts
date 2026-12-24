import "server-only";

import { Networks, type Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { tipSplit } from "@/lib/cause-v5-money";
import type { CauseV5Gift, CauseV5GiftFigures, CauseV5PublicGift } from "@/lib/cause-v5-view";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { record } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { publicCauseV2Donations } from "@/lib/server/causeV2Activity";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { readContract, sc, txLink } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { formatUsdcExact } from "@/lib/usdc-money";

/*
 * A donor's gifts to Cause v5 causes, saved with their hash in the shared operations table before they are submitted. An
 * outcome nobody saw is looked up here and never sent again.
 */

const TABLE = "cause_campaign_v2_operations";
const COLUMNS = "operation_id,owner_id,wallet_address,contract_id,campaign_id,status,transaction_hash,transaction_xdr,amount_stroops,payload,receipt,confirmed_at";
const UNITS = /^(?:0|[1-9]\d{0,18})$/;
const timeout = () => AbortSignal.timeout(4_000);

export type GiftOwner = { ownerId: string; address: string };
/** One saved payment of a donor: a gift here, a refund in causeV5Refunds.ts. */
export type SavedPayment = { id: string; ownerId: string; wallet: string; contractId: string; campaignId: bigint; title: string; status: string; hash: string;
  maxTime: bigint; /** The wallet's number this payment uses: Stellar takes one payment per number. */ sequence: bigint; amount: bigint;
  /** The contract's own figure that only such a payment raises, just before it. */ mark: bigint;
  payload: Record<string, unknown>; receipt: Record<string, unknown>; at: number };
type SavedGift = SavedPayment & { tip: bigint };

/** Every figure of one gift: the contract's own split of the tip, and nothing off the gift. */
export function giftFigures(routeId: string, title: string, amount: bigint, tip: bigint): CauseV5GiftFigures {
  const { vault, salapi, organizer } = tipSplit(tip);
  return { routeId, title, amountUnits: amount.toString(), tipUnits: tip.toString(), tipVaultUnits: vault.toString(),
    tipSalapiUnits: salapi.toString(), tipOrganizerUnits: organizer.toString(), totalUnits: (amount + tip).toString() };
}

function text(field: unknown, pattern?: RegExp): string {
  if (typeof field !== "string" || pattern && !pattern.test(field)) throw new Error("A saved donor payment is unreadable.");
  return field;
}

/** The wallet's number a signed envelope uses. */
const numberOf = (transactionXdr: string): bigint => BigInt((TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET) as Transaction).sequence);

/** Digits of USDC units from a saved row. */
export const savedUnits = (field: unknown): bigint => BigInt(text(field, UNITS));

function paymentOf(value: unknown): SavedPayment {
  const row = value as Record<string, unknown>, payload = record(row.payload) ? row.payload : {};
  const transaction = TransactionBuilder.fromXDR(text(row.transaction_xdr), Networks.TESTNET);
  if (!("timeBounds" in transaction) || !transaction.timeBounds?.maxTime) throw new Error("A saved donor payment is unreadable.");
  const confirmed = typeof row.confirmed_at === "string" ? Date.parse(row.confirmed_at) : 0;
  return { id: text(row.operation_id), ownerId: text(row.owner_id), wallet: text(row.wallet_address), contractId: text(row.contract_id),
    campaignId: BigInt(text(row.campaign_id, /^[1-9]\d{0,19}$/)), title: text(payload.title), status: text(row.status),
    hash: text(row.transaction_hash, /^[a-f0-9]{64}$/), maxTime: BigInt(transaction.timeBounds.maxTime), sequence: BigInt(transaction.sequence),
    amount: savedUnits(row.amount_stroops), mark: savedUnits(payload.mark), payload, receipt: record(row.receipt) ? row.receipt : {}, at: confirmed > 0 ? confirmed : 0 };
}

const giftOf = (saved: SavedPayment): SavedGift => ({ ...saved, tip: savedUnits(saved.payload.tipUnits) });

/** Saves a signed payment BEFORE it is submitted. Null when another Confirm already saved this very transaction (two tabs
 *  that reviewed the same thing in the same second): that one submits it, this one must not. Throws when it cannot be saved:
 *  then nothing may be submitted either. */
export async function savePayment(input: GiftOwner & { action: "donate" | "refund"; contractId: string; campaignId: bigint; amount: bigint;
  hash: string; transactionXdr: string; feeStroops: string; payload: Record<string, unknown> }): Promise<SavedPayment | null> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).insert({
    owner_id: input.ownerId, wallet_address: input.address, contract_id: input.contractId, campaign_id: input.campaignId.toString(),
    action: input.action, status: "submitting", transaction_hash: input.hash, transaction_xdr: input.transactionXdr, fee_stroops: input.feeStroops,
    amount_stroops: input.amount.toString(), payload: input.payload,
  }).select(COLUMNS).single();
  if (error?.code === "23505") return null;
  if (error) throw new Error("The payment could not be saved. Nothing was sent.");
  return paymentOf(data);
}

/** Records how a payment ended. Only an open one changes, so a late answer never undoes an earlier one. */
export async function closePayment(id: string, status: "confirmed" | "failed", at: number, receipt?: Record<string, unknown>): Promise<void> {
  const { error } = await createSupabaseAdmin().from(TABLE).update({ status, updated_at: new Date().toISOString(),
    ...(status === "confirmed" ? { receipt, confirmed_at: new Date(at).toISOString() } : {}) })
    .eq("operation_id", id).in("status", ["submitting", "pending"]);
  if (error) throw new Error("The payment could not be saved.");
}

/** Everything this wallet ever gave this cause, tips apart. The contract never lowers it. */
export async function donorTotal(contractId: string, campaignId: bigint, donor: string): Promise<bigint> {
  const value = await readContract(contractId, "donor", [sc.u64(campaignId), sc.addr(donor)]);
  if (!record(value) || typeof value.total !== "bigint" || value.total < 0n) throw new Error("The donor record is unavailable.");
  return value.total;
}

/** As `savePayment`. */
export async function saveGift(input: GiftOwner & { contractId: string; campaignId: bigint; title: string; organizerFeeBps: number; amount: bigint; tip: bigint;
  mark: bigint; hash: string; transactionXdr: string; feeStroops: string }): Promise<SavedGift | null> {
  const saved = await savePayment({ ...input, action: "donate", payload: { kind: "cause_v5_donate", asset: "USDC", title: input.title,
    organizerFeeBps: input.organizerFeeBps, tipUnits: input.tip.toString(), mark: input.mark.toString() } });
  return saved && giftOf(saved);
}

/** The receipt every reader of the shared table already knows, with the tip beside it. No fee is taken from a gift yet. */
function savedReceipt(gift: SavedGift) {
  const { vault, salapi } = tipSplit(gift.tip), amount = gift.amount.toString();
  return { campaignId: gift.campaignId.toString(), title: gift.title, action: "donate", amountUsd: formatUsdcExact(gift.amount).replace(/[$,]/g, ""), asset: "USDC",
    grossStroops: amount, vaultFeeStroops: "0", salapiFeeStroops: "0", organizerFeeStroops: "0", netStroops: amount,
    tipStroops: gift.tip.toString(), tipVaultStroops: vault.toString(), tipSalapiStroops: salapi.toString(),
    transactionHash: gift.hash, transactionLink: txLink(gift.hash) };
}

/** Records how a gift ended, and says what the donor's payment became. */
export async function closeGift(gift: SavedGift, status: "confirmed" | "failed", at: number, tell?: "tell"): Promise<CauseV5Gift> {
  await closePayment(gift.id, status, at, savedReceipt(gift));
  return outcome({ ...gift, status, at }, tell);
}

async function outcome(gift: SavedGift, tell?: "tell"): Promise<CauseV5Gift> {
  if (gift.status === "failed") {
    // Two tabs or devices giving at once sign with the same number, so one of them always fails. The donor did give then:
    // answer with the gift that landed, never with "nothing was sent".
    const other = await tookItsNumber(gift, "donate");
    // One already recorded is no news.
    return other && !(tell && other.status === "confirmed") ? settleGift(giftOf(other), tell) : { state: "failed", hash: gift.hash };
  }
  if (gift.status !== "confirmed") return { state: "checking", hash: gift.hash };
  return { state: "confirmed", receipt: { ...giftFigures(`v5-${gift.campaignId}`, gift.title, gift.amount, gift.tip), hash: gift.hash, at: gift.at } };
}

/** `callOutcome` of a donor's payment. Once the RPC forgot one that never landed, nothing tells it from one that did when
 *  its twin raised the same figure: a twin that landed is the proof that this one did not. */
export async function paymentOutcome(payment: SavedPayment, action: "donate" | "refund", raised: () => Promise<boolean>): ReturnType<typeof callOutcome> {
  const now = await callOutcome(payment.hash, payment.maxTime, raised);
  if (now) return now;
  for (const twin of await twinsOf(payment, action))
    if (twin.status === "confirmed" || (await callOutcome(twin.hash, twin.maxTime, raised))?.landed) return { landed: false, at: 0 };
  return null;
}

/** Asks Stellar what became of an open gift and records the answer. It never sends anything. `tell`: only a failure is
 *  recorded. The donor has not heard of one that landed, and an answer can be lost on the way: it stays open, and is told
 *  again, until their screen asks for it by its hash. */
export async function settleGift(gift: SavedGift, tell?: "tell"): Promise<CauseV5Gift> {
  if (gift.status === "confirmed" || gift.status === "failed") return outcome(gift, tell);
  const now = await paymentOutcome(gift, "donate", async () => await donorTotal(gift.contractId, gift.campaignId, gift.wallet) > gift.mark);
  if (!now || now.landed && tell) return outcome(now ? { ...gift, status: "confirmed", at: now.at } : gift);
  const became = await closeGift(gift, now.landed ? "confirmed" : "failed", now.at, tell);
  // Found only now: the landing and the live screens count again. No amount is added, a count since then may hold it.
  if (now.landed) refreshLandingStatsAfter();
  return became;
}

/** `landed`: also the ones known to have landed, not only those still open. */
type Lookup = { hash: string } | { transactionXdr: string } | { campaignId: bigint; landed?: true };

/** This wallet's own payments, newest first: by hash, by signed review, or on one cause. It answers while Stellar can't be read. */
async function readPayments({ ownerId, address }: GiftOwner, action: "donate" | "refund", by: Lookup, limit: number): Promise<SavedPayment[]> {
  const contractId = causeV5Phase() === "off" ? null : causeDeployment("v5")?.contractId;
  if (!contractId) throw new Error("The saved donor payments could not be read.");
  const query = createSupabaseAdmin().from(TABLE).select(COLUMNS).eq("owner_id", ownerId).eq("wallet_address", address).eq("contract_id", contractId)
    .eq("action", action);
  const found = "hash" in by ? query.eq("transaction_hash", by.hash) : "transactionXdr" in by ? query.eq("transaction_xdr", by.transactionXdr)
    : query.eq("campaign_id", by.campaignId.toString()).in("status", by.landed ? ["submitting", "pending", "confirmed"] : ["submitting", "pending"]);
  const { data, error } = await found.order("created_at", { ascending: false }).limit(limit).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved donor payments could not be read.");
  return data.map(paymentOf);
}

/** One of this wallet's own payments, the newest when several match. Null when there is none. */
export async function readPayment(owner: GiftOwner, action: "donate" | "refund", by: Lookup): Promise<SavedPayment | null> {
  return (await readPayments(owner, action, by, 1))[0] ?? null;
}

/** The causes this wallet gave to, the newest gift first, each with when its first one was saved. One whose outcome nobody
 *  saw counts: the contract knows. ponytail: from its newest 1,000 gifts, the most the database answers at once. */
async function causesGivenTo({ ownerId, address }: GiftOwner): Promise<Map<bigint, number>> {
  const contractId = causeDeployment("v5")?.contractId;
  if (!contractId) throw new Error("The saved donor payments could not be read.");
  const { data, error } = await createSupabaseAdmin().from(TABLE).select("campaign_id,created_at").eq("owner_id", ownerId).eq("wallet_address", address)
    .eq("contract_id", contractId).eq("action", "donate").in("status", ["submitting", "pending", "confirmed"])
    .order("created_at", { ascending: false }).limit(1_000).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved donor payments could not be read.");
  // Newest first, so the last one kept for a cause is its first gift.
  return new Map(data.map(row => [BigInt(String(row.campaign_id)), Date.parse(String(row.created_at)) || 0]));
}

/** How many causes are asked at the same time. */
const AT_ONCE = 40;

/** Asks about each one, a few at a time. `complete`: false when an answer is missing. */
export async function settledInTurn<T, R>(items: readonly T[], ask: (item: T) => Promise<R>): Promise<{ values: R[]; complete: boolean }> {
  const read: PromiseSettledResult<R>[] = [];
  for (let from = 0; from < items.length; from += AT_ONCE) read.push(...await Promise.allSettled(items.slice(from, from + AT_ONCE).map(ask)));
  return { values: read.flatMap(one => one.status === "fulfilled" ? [one.value] : []), complete: read.every(one => one.status === "fulfilled") };
}

/** A cause this wallet gave to, as the contract has it now, and when its first gift was saved. */
export type GivenCause = { contractId: string; campaign: CauseV5Campaign; since: number };

/** Every cause this wallet gave to, the newest gift first. `complete`: false when one is missing because it could not be
 *  read. Nothing is read while the switch is off. */
export async function givenCauses(donor: GiftOwner): Promise<{ causes: GivenCause[]; complete: boolean }> {
  if (causeV5Phase() === "off") return { causes: [], complete: true };
  const given = await causesGivenTo(donor).catch(() => null);
  const { values: causes, complete } = await settledInTurn([...given ?? []], async ([id, since]): Promise<GivenCause> => {
    const cause = await readCauseV5(id);
    if (!cause) throw new Error("The cause is unavailable.");
    return { ...cause, since };
  });
  return { causes, complete: given !== null && complete };
}

/** ponytail: how many of a wallet's newest payments to one cause are compared. An open one keeps newer ones out, so only
 *  tabs that confirmed in the same instant are ever between two that matter. */
const RECENT = 10;

/** The wallet's other payments to the same cause on this one's number that did not fail: at most one of them ever lands. */
async function twinsOf(payment: SavedPayment, action: "donate" | "refund"): Promise<SavedPayment[]> {
  const recent = await readPayments({ ownerId: payment.ownerId, address: payment.wallet }, action, { campaignId: payment.campaignId, landed: true }, RECENT);
  return recent.filter(other => other.id !== payment.id && other.sequence === payment.sequence);
}

/** The payment to the same cause that took a failed one's number, or null. */
export async function tookItsNumber(failed: SavedPayment, action: "donate" | "refund"): Promise<SavedPayment | null> {
  const twins = await twinsOf(failed, action);
  return twins.find(twin => twin.status === "confirmed") ?? twins[0] ?? null;
}

/** What comes before a review being confirmed: a payment to the same cause that may still land, or one from another tab that
 *  landed after this review was made, on its number or a later one. Null when nothing does. */
export async function earlierPayment(owner: GiftOwner, action: "donate" | "refund", campaignId: bigint, transactionXdr: string): Promise<SavedPayment | null> {
  const recent = await readPayments(owner, action, { campaignId, landed: true }, RECENT), number = numberOf(transactionXdr);
  const confirmed = recent.filter(payment => payment.status === "confirmed"), used = new Set(confirmed.map(payment => payment.sequence));
  return recent.find(payment => payment.status !== "confirmed" && !used.has(payment.sequence)) ?? confirmed.find(payment => payment.sequence >= number) ?? null;
}

/** As `earlierPayment`, for a gift. */
export async function earlierGift(owner: GiftOwner, campaignId: bigint, transactionXdr: string): Promise<SavedGift | null> {
  const saved = await earlierPayment(owner, "donate", campaignId, transactionXdr);
  return saved && giftOf(saved);
}

/** One of this wallet's own gifts: by its hash, by its signed review, or the open one on a cause. Null when there is none. */
export async function readGift(owner: GiftOwner, by: Exclude<Lookup, { landed?: true }> | { campaignId: bigint }): Promise<SavedGift | null> {
  const saved = await readPayment(owner, "donate", by);
  return saved && giftOf(saved);
}

/** The newest gifts to one cause for its public page, by the rules every cause has: Anonymous unless the donor chose
 *  otherwise. Null when they could not be read. */
export async function publicCauseV5Gifts(contractId: string, campaignId: bigint): Promise<CauseV5PublicGift[] | null> {
  const { ok, donations } = await publicCauseV2Donations(contractId, campaignId.toString());
  return ok ? donations.map(gift => ({ hash: gift.transactionHash, donor: gift.donor, donorPhotoUrl: gift.donorPhotoUrl ?? null,
    amountUnits: gift.grossStroops, at: Date.parse(gift.confirmedAt) })) : null;
}
