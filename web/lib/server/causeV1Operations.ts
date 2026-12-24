import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { dropCatalogSnapshots } from "@/lib/server/publicCatalogSnapshot";
import { causeCampaignV1Id } from "@/lib/server/stellar";

const TABLE = "cause_campaign_v1_operations";
const HASH = /^[a-f0-9]{64}$/;
const ACTIONS = new Set(["donate", "submit_proof", "rate", "release", "refund", "close_empty",
  "edit_metadata", "update_goal", "set_paused", "set_unlisted", "end"]);
const STATUSES = new Set(["submitting", "pending", "confirmed", "failed"]);

type CauseV1Operation = {
  operation_id: string; owner_id: string; wallet_address: string; contract_id: string; campaign_id: string;
  action: string; status: string; transaction_hash: string; transaction_xdr: string; fee_stroops: string;
  amount_stroops: string | null; payload: unknown; receipt: unknown;
};

async function walletFor(ownerId: unknown) {
  const wallet = await getConfirmationWallet();
  if (typeof ownerId !== "string" || wallet.ownerId !== ownerId)
    throw new Error("Your account changed. Refresh and try again.");
  return wallet;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
}

export async function saveCauseV1Operation(input: {
  ownerId: unknown; campaignId: unknown; action: unknown; transactionHash: unknown; transactionXdr: unknown;
  feeStroops: unknown; amountStroops?: unknown; payload: unknown;
}) {
  const wallet = await walletFor(input.ownerId);
  const contractId = causeCampaignV1Id();
  if (!contractId || typeof input.campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(input.campaignId)
    || BigInt(input.campaignId) > (1n << 64n) - 1n || typeof input.action !== "string" || !ACTIONS.has(input.action)
    || typeof input.transactionHash !== "string" || !HASH.test(input.transactionHash)
    || typeof input.transactionXdr !== "string" || input.transactionXdr.length < 1 || input.transactionXdr.length > 128_000
    || typeof input.feeStroops !== "string" || !/^[1-9]\d{0,15}$/.test(input.feeStroops)
    || input.amountStroops !== undefined && input.amountStroops !== null
      && (typeof input.amountStroops !== "string" || !/^(?:0|[1-9]\d{0,38})$/.test(input.amountStroops))
    || !record(input.payload) || JSON.stringify(input.payload).length > 24_000)
    throw new Error("The cause operation could not be saved safely.");

  const admin = createSupabaseAdmin();
  const { data: existing, error: lookupError } = await admin.from(TABLE).select("operation_id,owner_id,wallet_address,contract_id,campaign_id,action,status,transaction_hash,transaction_xdr,fee_stroops,amount_stroops,payload,receipt")
    .eq("contract_id", contractId).eq("transaction_hash", input.transactionHash).maybeSingle();
  if (lookupError) throw new Error("The cause recovery service is unavailable.");
  if (existing) {
    const current = existing as CauseV1Operation;
    if (current.owner_id !== wallet.ownerId || current.wallet_address !== wallet.address
      || current.campaign_id !== input.campaignId || current.action !== input.action
      || current.transaction_xdr !== input.transactionXdr || current.fee_stroops !== input.feeStroops
      || canonicalJson(current.payload) !== canonicalJson(input.payload))
      throw new Error("This transaction hash is already linked to a different cause operation.");
    return { ok: true as const, operationId: current.operation_id, status: current.status };
  }
  const { data, error } = await admin.from(TABLE).insert({ owner_id: wallet.ownerId, wallet_address: wallet.address,
    contract_id: contractId, campaign_id: input.campaignId, action: input.action, status: "submitting",
    transaction_hash: input.transactionHash, transaction_xdr: input.transactionXdr, fee_stroops: input.feeStroops,
    amount_stroops: input.amountStroops ?? null, payload: input.payload })
    .select("operation_id,status").single();
  if (error || typeof data?.operation_id !== "string") throw new Error("The cause recovery key could not be saved. No transaction was submitted.");
  return { ok: true as const, operationId: data.operation_id, status: data.status as string };
}

export async function setCauseV1OperationStatus(ownerId: unknown, transactionHash: unknown,
  status: unknown, receipt?: unknown) {
  const wallet = await walletFor(ownerId);
  if (typeof transactionHash !== "string" || !HASH.test(transactionHash) || typeof status !== "string" || !STATUSES.has(status)
    || receipt !== undefined && (!record(receipt) || JSON.stringify(receipt).length > 12_000))
    throw new Error("The cause operation result is invalid.");
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  if (status === "confirmed" && record(receipt)) dropCatalogSnapshots(receipt.action);
  const { data, error } = await createSupabaseAdmin().from(TABLE).update({ status,
    ...(receipt !== undefined ? { receipt } : {}), updated_at: new Date().toISOString(),
    ...(status === "confirmed" || status === "failed" ? { confirmed_at: new Date().toISOString() } : {}) })
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("transaction_hash", transactionHash).select("operation_id").maybeSingle();
  if (error || !data) throw new Error("The cause operation result could not be saved.");
  return { ok: true as const };
}

export async function readCauseV1Operation(ownerId: unknown, transactionHash: unknown) {
  const wallet = await walletFor(ownerId);
  if (typeof transactionHash !== "string" || !HASH.test(transactionHash)) throw new Error("Invalid cause transaction hash.");
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const { data, error } = await createSupabaseAdmin().from(TABLE)
    .select("operation_id,owner_id,wallet_address,contract_id,campaign_id,action,status,transaction_hash,transaction_xdr,fee_stroops,amount_stroops,payload,receipt")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("transaction_hash", transactionHash).maybeSingle();
  if (error || !data) throw new Error("Cause transaction could not be found for this account.");
  return data as CauseV1Operation;
}

export async function readPendingCauseV1Donation(ownerId: unknown, campaignId: unknown) {
  const wallet = await walletFor(ownerId);
  if (typeof campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(campaignId)
    || BigInt(campaignId) > (1n << 64n) - 1n) throw new Error("Invalid cause ID.");
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const { data, error } = await createSupabaseAdmin().from(TABLE)
    .select("campaign_id,action,status,transaction_hash")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("campaign_id", campaignId).eq("action", "donate").in("status", ["submitting", "pending"])
    .order("created_at", { ascending: false }).limit(1);
  if (error || !Array.isArray(data)) throw new Error("Pending cause donations are unavailable.");
  const operation = data[0] as Record<string, unknown> | undefined;
  if (!operation) return null;
  if (operation.campaign_id !== campaignId || operation.action !== "donate"
    || !["submitting", "pending"].includes(String(operation.status))
    || typeof operation.transaction_hash !== "string" || !HASH.test(operation.transaction_hash))
    throw new Error("The pending cause donation is invalid.");
  return { campaignId, status: operation.status, transactionHash: operation.transaction_hash };
}

export async function readPendingCauseV1Operation(ownerId: unknown, campaignId: unknown, action: unknown) {
  const wallet = await walletFor(ownerId);
  if (typeof campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(campaignId)
    || BigInt(campaignId) > (1n << 64n) - 1n || typeof action !== "string" || !ACTIONS.has(action))
    throw new Error("Invalid cause operation.");
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const { data, error } = await createSupabaseAdmin().from(TABLE)
    .select("campaign_id,action,status,transaction_hash")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .eq("campaign_id", campaignId).eq("action", action).in("status", ["submitting", "pending"])
    .order("created_at", { ascending: false }).limit(1);
  if (error || !Array.isArray(data)) throw new Error("Pending cause operations are unavailable.");
  const operation = data[0] as Record<string, unknown> | undefined;
  if (!operation) return null;
  if (operation.campaign_id !== campaignId || operation.action !== action
    || !["submitting", "pending"].includes(String(operation.status))
    || typeof operation.transaction_hash !== "string" || !HASH.test(operation.transaction_hash))
    throw new Error("The pending cause operation is invalid.");
  return { campaignId, action, status: operation.status, transactionHash: operation.transaction_hash };
}

export async function listPendingCauseV1Operations(ownerId: unknown) {
  const wallet = await walletFor(ownerId);
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  const { data, error } = await createSupabaseAdmin().from(TABLE)
    .select("campaign_id,action,status,transaction_hash,amount_stroops,created_at")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", contractId)
    .in("status", ["submitting", "pending"]).order("created_at", { ascending: false }).limit(30);
  if (error || !Array.isArray(data)) throw new Error("Pending cause transactions are unavailable.");
  return data;
}
