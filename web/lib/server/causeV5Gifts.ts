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
const COLUMNS = "operation_id,owner_id,wallet_address,contract_id,campaign_id,status,transaction_hash,transaction_xdr,amount_stroops,payload,confirmed_at";
const UNITS = /^(?:0|[1-9]\d{0,18})$/;
const timeout = () => AbortSignal.timeout(4_000);

export type GiftOwner = { ownerId: string; address: string };
type SavedGift = { id: string; ownerId: string; wallet: string; contractId: string; campaignId: bigint; title: string; status: string; hash: string;
  maxTime: bigint; amount: bigint; tip: bigint; /** The donor's total on the contract just before this gift. */ mark: bigint; at: number };

/** Every figure of one gift: the contract's own split of the tip, and nothing off the gift. */
export function giftFigures(routeId: string, title: string, amount: bigint, tip: bigint): CauseV5GiftFigures {
  const { vault, salapi, organizer } = tipSplit(tip);
  return { routeId, title, amountUnits: amount.toString(), tipUnits: tip.toString(), tipVaultUnits: vault.toString(),
    tipSalapiUnits: salapi.toString(), tipOrganizerUnits: organizer.toString(), totalUnits: (amount + tip).toString() };
}

function giftOf(value: unknown): SavedGift {
  const row = value as Record<string, unknown>, payload = record(row.payload) ? row.payload : {};
  const text = (field: unknown, pattern?: RegExp): string => {
    if (typeof field !== "string" || pattern && !pattern.test(field)) throw new Error("A saved gift is unreadable.");
    return field;
  };
  const transaction = TransactionBuilder.fromXDR(text(row.transaction_xdr), Networks.TESTNET);
  const maxTime = "timeBounds" in transaction ? transaction.timeBounds?.maxTime : undefined;
  if (!maxTime) throw new Error("A saved gift is unreadable.");
  const confirmed = typeof row.confirmed_at === "string" ? Date.parse(row.confirmed_at) : 0;
  return { id: text(row.operation_id), ownerId: text(row.owner_id), wallet: text(row.wallet_address), contractId: text(row.contract_id),
    campaignId: BigInt(text(row.campaign_id, /^[1-9]\d{0,19}$/)), title: text(payload.title), status: text(row.status),
    hash: text(row.transaction_hash, /^[a-f0-9]{64}$/), maxTime: BigInt(maxTime), amount: BigInt(text(row.amount_stroops, UNITS)),
    tip: BigInt(text(payload.tipUnits, UNITS)), mark: BigInt(text(payload.mark, UNITS)), at: confirmed > 0 ? confirmed : 0 };
}

/** Everything this wallet ever gave this cause, tips apart. The contract never lowers it. */
export async function donorTotal(contractId: string, campaignId: bigint, donor: string): Promise<bigint> {
  const value = await readContract(contractId, "donor", [sc.u64(campaignId), sc.addr(donor)]);
  if (!record(value) || typeof value.total !== "bigint" || value.total < 0n) throw new Error("The donor record is unavailable.");
  return value.total;
}

/** Saves a signed gift BEFORE it is submitted. Throws when it cannot be saved: then nothing may be submitted. */
export async function saveGift(input: GiftOwner & { contractId: string; campaignId: bigint; title: string; organizerFeeBps: number; amount: bigint; tip: bigint;
  mark: bigint; hash: string; transactionXdr: string; feeStroops: string }): Promise<SavedGift> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).insert({
    owner_id: input.ownerId, wallet_address: input.address, contract_id: input.contractId, campaign_id: input.campaignId.toString(),
    action: "donate", status: "submitting", transaction_hash: input.hash, transaction_xdr: input.transactionXdr, fee_stroops: input.feeStroops,
    amount_stroops: input.amount.toString(),
    payload: { kind: "cause_v5_donate", asset: "USDC", title: input.title, organizerFeeBps: input.organizerFeeBps, tipUnits: input.tip.toString(), mark: input.mark.toString() },
  }).select(COLUMNS).single();
  if (error) throw new Error("The gift could not be saved. Nothing was sent.");
  return giftOf(data);
}

/** The receipt every reader of the shared table already knows, with the tip beside it. No fee is taken from a gift yet. */
function savedReceipt(gift: SavedGift) {
  const { vault, salapi } = tipSplit(gift.tip), amount = gift.amount.toString();
  return { campaignId: gift.campaignId.toString(), title: gift.title, action: "donate", amountUsd: formatUsdcExact(gift.amount).replace(/[$,]/g, ""), asset: "USDC",
    grossStroops: amount, vaultFeeStroops: "0", salapiFeeStroops: "0", organizerFeeStroops: "0", netStroops: amount,
    tipStroops: gift.tip.toString(), tipVaultStroops: vault.toString(), tipSalapiStroops: salapi.toString(),
    transactionHash: gift.hash, transactionLink: txLink(gift.hash) };
}

/** Records how a gift ended. Only an open one changes, so a late answer never undoes an earlier one. */
export async function closeGift(gift: SavedGift, status: "confirmed" | "failed", at: number): Promise<CauseV5Gift> {
  const { error } = await createSupabaseAdmin().from(TABLE).update({ status, updated_at: new Date().toISOString(),
    ...(status === "confirmed" ? { receipt: savedReceipt(gift), confirmed_at: new Date(at).toISOString() } : {}) })
    .eq("operation_id", gift.id).in("status", ["submitting", "pending"]);
  if (error) throw new Error("The gift could not be saved.");
  return outcome({ ...gift, status, at });
}

function outcome(gift: SavedGift): CauseV5Gift {
  if (gift.status === "failed") return { state: "failed", hash: gift.hash };
  if (gift.status !== "confirmed") return { state: "checking", hash: gift.hash };
  return { state: "confirmed", receipt: { ...giftFigures(`v5-${gift.campaignId}`, gift.title, gift.amount, gift.tip), hash: gift.hash, at: gift.at } };
}

/** Asks Stellar what became of an open gift and records the answer. It never sends anything. */
export async function settleGift(gift: SavedGift): Promise<CauseV5Gift> {
  if (gift.status === "confirmed" || gift.status === "failed") return outcome(gift);
  const now = await callOutcome(gift.hash, gift.maxTime, async () => await donorTotal(gift.contractId, gift.campaignId, gift.wallet) > gift.mark);
  return now ? closeGift(gift, now.landed ? "confirmed" : "failed", now.at) : outcome(gift);
}

type Lookup = { hash: string } | { transactionXdr: string } | { campaignId: bigint };

/** One of this wallet's own gifts: by its hash, by its signed review, or the open one on a cause. Null when there is none. */
export async function readGift({ ownerId, address }: GiftOwner, by: Lookup): Promise<SavedGift | null> {
  const { contractId } = await verifiedCauseV5();
  const query = createSupabaseAdmin().from(TABLE).select(COLUMNS).eq("owner_id", ownerId).eq("wallet_address", address).eq("contract_id", contractId)
    .eq("action", "donate");
  const found = "hash" in by ? query.eq("transaction_hash", by.hash) : "transactionXdr" in by ? query.eq("transaction_xdr", by.transactionXdr)
    : query.eq("campaign_id", by.campaignId.toString()).in("status", ["submitting", "pending"]);
  const { data, error } = await found.order("created_at", { ascending: false }).limit(1).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved gifts could not be read.");
  return data.length ? giftOf(data[0]) : null;
}

/** The newest gifts to one cause for its public page, by the rules every cause has: Anonymous unless the donor chose
 *  otherwise. Null when they could not be read. */
export async function publicCauseV5Gifts(contractId: string, campaignId: bigint): Promise<CauseV5PublicGift[] | null> {
  const { ok, donations } = await publicCauseV2Donations(contractId, campaignId.toString());
  return ok ? donations.map(gift => ({ hash: gift.transactionHash, donor: gift.donor, donorPhotoUrl: gift.donorPhotoUrl ?? null,
    amountUnits: gift.grossStroops, at: Date.parse(gift.confirmedAt) })) : null;
}
