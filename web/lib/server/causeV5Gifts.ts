import "server-only";

import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { tipSplit } from "@/lib/cause-v5-money";
import type { CauseV5Gift, CauseV5GiftFigures, CauseV5PublicGift } from "@/lib/cause-v5-view";
import { verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { record } from "@/lib/server/causeV5Request";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { publicCauseV2Donations } from "@/lib/server/causeV2Activity";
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
export async function closeGift(gift: SavedGift, status: "confirmed" | "failed", at: number): Promise<CauseV5Gift> {
  await closePayment(gift.id, status, at, savedReceipt(gift));
  return outcome({ ...gift, status, at });
}

async function outcome(gift: SavedGift): Promise<CauseV5Gift> {
  if (gift.status === "failed") {
    // Two tabs or devices giving at once sign with the same number, so one of them always fails. The donor did give then:
    // answer with the gift that landed, never with "nothing was sent".
    const other = await tookItsNumber(gift, "donate");
    return other ? settleGift(giftOf(other)) : { state: "failed", hash: gift.hash };
  }
  if (gift.status !== "confirmed") return { state: "checking", hash: gift.hash };
  return { state: "confirmed", receipt: { ...giftFigures(`v5-${gift.campaignId}`, gift.title, gift.amount, gift.tip), hash: gift.hash, at: gift.at } };
}

/** Asks Stellar what became of an open gift and records the answer. It never sends anything. */
export async function settleGift(gift: SavedGift): Promise<CauseV5Gift> {
  if (gift.status === "confirmed" || gift.status === "failed") return outcome(gift);
  const now = await callOutcome(gift.hash, gift.maxTime, async () => await donorTotal(gift.contractId, gift.campaignId, gift.wallet) > gift.mark);
  return now ? closeGift(gift, now.landed ? "confirmed" : "failed", now.at) : outcome(gift);
}

/** `landed`: also the ones known to have landed, not only those still open. */
type Lookup = { hash: string } | { transactionXdr: string } | { campaignId: bigint; landed?: true };

/** One of this wallet's own payments: by its hash, by its signed review, or the newest on a cause. Null when there is none. */
export async function readPayment({ ownerId, address }: GiftOwner, action: "donate" | "refund", by: Lookup): Promise<SavedPayment | null> {
  const { contractId } = await verifiedCauseV5();
  const query = createSupabaseAdmin().from(TABLE).select(COLUMNS).eq("owner_id", ownerId).eq("wallet_address", address).eq("contract_id", contractId)
    .eq("action", action);
  const found = "hash" in by ? query.eq("transaction_hash", by.hash) : "transactionXdr" in by ? query.eq("transaction_xdr", by.transactionXdr)
    : query.eq("campaign_id", by.campaignId.toString()).in("status", by.landed ? ["submitting", "pending", "confirmed"] : ["submitting", "pending"]);
  const { data, error } = await found.order("created_at", { ascending: false }).limit(1).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved donor payments could not be read.");
  return data.length ? paymentOf(data[0]) : null;
}

/** The payment to the same cause that took a failed one's number, or null. ponytail: only the newest one is looked at, so
 *  an old failed gift opened after a later one still reads failed. */
export async function tookItsNumber(failed: SavedPayment, action: "donate" | "refund"): Promise<SavedPayment | null> {
  const newest = await readPayment({ ownerId: failed.ownerId, address: failed.wallet }, action, { campaignId: failed.campaignId, landed: true });
  return newest?.sequence === failed.sequence ? newest : null;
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
