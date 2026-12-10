"use server";

import { validConfirmationIntentId } from "@/lib/confirmation-intent";
import { formatStroops } from "@/lib/format-stroops";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { settlementConfig, settlementDeployment, settlementOperation } from "@/lib/server/sprint2Campaign";
import { prepareContractCallAs, preparedContractCallHashAs, submitPreparedContractCallAs,
  submittedTransactionStatus, txLink, type TxResult } from "@/lib/server/stellar";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

const TABLE = "sprint2_settlement_receipts";
const RECEIPT_FIELDS = "intent_id, action, transaction_hash, status, receipt, updated_at";

function failure(error: unknown) {
  return {
    ok: false as const,
    error: error instanceof Error && error.message.length <= 180 && !/HostError|XDR[=:]|\bS[A-Z2-7]{55}\b/.test(error.message)
      ? error.message : "The settlement action could not be verified. Check the campaign before trying again.",
  };
}

function intentId(input: unknown): string {
  if (!validConfirmationIntentId(input)) throw new Error("Choose a valid settlement review.");
  return input;
}

function ownerRows(ownerId: string, wallet: string, contractId: string) {
  return createSupabaseAdmin().from(TABLE).select("*")
    .eq("owner_id", ownerId).eq("wallet_address", wallet).eq("contract_id", contractId);
}

export async function prepareSettlement(input: unknown) {
  try {
    if (!settlementConfig()) throw new Error("The Sprint 2 Testnet preview is unavailable.");
    const wallet = await getConfirmationWallet();
    const deployment = await settlementDeployment();
    const operation = await settlementOperation(input, wallet.address, deployment);
    const tx = await prepareContractCallAs(wallet.address, deployment.contractId, operation.method, operation.args);
    const expiresAt = new Date(Number(tx.maxTime) * 1000).toISOString();
    const { data, error } = await createSupabaseAdmin().from(TABLE).insert({
      owner_id: wallet.ownerId, wallet_address: wallet.address, contract_id: deployment.contractId,
      action: operation.method, request: operation.request, review: operation.lines,
      transaction_xdr: tx.transactionXdr, fee_stroops: tx.feeStroops, expires_at: expiresAt,
    }).select("intent_id").single();
    if (error || !data) throw new Error("The preview could not save this review.");
    return { ok: true as const, id: data.intent_id as string, lines: operation.lines,
      fee: `${formatStroops(tx.feeStroops)} XLM`, expiresAt };
  } catch (error) { return failure(error); }
}

async function saveOutcome(ownerId: string, wallet: string, id: string, hash: string, action: string, result: TxResult) {
  const matched = result.hash === hash;
  const status = matched && result.ok ? "confirmed" : matched && !result.ok && !result.pending ? "failed" : "pending";
  const resultValue = matched && result.ok && action === "create" && typeof result.value === "bigint"
    ? result.value.toString() : null;
  const receipt = status === "confirmed" ? { campaignId: resultValue } : null;
  const { data, error } = await createSupabaseAdmin().from(TABLE).update({
    status, receipt, updated_at: new Date().toISOString(),
  }).eq("intent_id", id).eq("owner_id", ownerId).eq("wallet_address", wallet)
    .eq("transaction_hash", hash).in("status", ["submitting", "pending"])
    .select("intent_id").maybeSingle();
  const saved = !error && data !== null;
  return { ok: true as const, hash, link: txLink(hash), status: saved ? status : "pending" as const,
    campaignId: saved ? resultValue : null };
}

export async function confirmSettlement(idValue: unknown) {
  try {
    const config = settlementConfig();
    if (!config) throw new Error("The Sprint 2 Testnet preview is unavailable.");
    const id = intentId(idValue);
    const wallet = await getConfirmationWallet();
    const { data, error } = await ownerRows(wallet.ownerId, wallet.address, config.contractId)
      .eq("intent_id", id).eq("status", "review").gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error || !data) throw new Error("This review expired, was used, or is unavailable.");
    const deployment = await settlementDeployment();
    const operation = await settlementOperation(data.request, wallet.address, deployment);
    if (operation.method !== data.action || JSON.stringify(operation.lines) !== JSON.stringify(data.review))
      throw new Error("The campaign changed. Review the action again.");
    const signer = await getAuthenticatedSigner(wallet.ownerId);
    if (signer.demo || signer.publicKey !== wallet.address) throw new Error("The signed-in Testnet wallet changed.");
    const expected = { source: wallet.address, contractId: deployment.contractId, method: operation.method,
      args: operation.args, feeStroops: data.fee_stroops as string };
    const transactionXdr = data.transaction_xdr as string;
    const hash = preparedContractCallHashAs(signer.secret, transactionXdr, expected);
    // One claim per review plus the pending-wallet index prevents parallel submissions.
    const claimed = await createSupabaseAdmin().from(TABLE).update({
      status: "submitting", transaction_hash: hash, updated_at: new Date().toISOString(),
    }).eq("intent_id", id).eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address)
      .eq("contract_id", deployment.contractId).eq("status", "review").gt("expires_at", new Date().toISOString())
      .select("intent_id").maybeSingle();
    if (claimed.error || !claimed.data) throw new Error("Review the saved receipts before submitting another transaction.");
    const result = await submitPreparedContractCallAs(signer.secret, transactionXdr, expected);
    return await saveOutcome(wallet.ownerId, wallet.address, id, hash, operation.method, result);
  } catch (error) { return failure(error); }
}

export async function cancelSettlement(idValue: unknown) {
  try {
    const config = settlementConfig();
    if (!config) throw new Error("The Sprint 2 Testnet preview is unavailable.");
    const id = intentId(idValue);
    const wallet = await getConfirmationWallet();
    const { error } = await createSupabaseAdmin().from(TABLE).update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("intent_id", id).eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address)
      .eq("contract_id", config.contractId).eq("status", "review");
    if (error) throw new Error("The review could not be cancelled.");
    return { ok: true as const };
  } catch (error) { return failure(error); }
}

export async function checkSettlementReceipt(idValue: unknown) {
  try {
    const config = settlementConfig();
    if (!config) throw new Error("The Sprint 2 Testnet preview is unavailable.");
    const id = intentId(idValue);
    const wallet = await getConfirmationWallet();
    const { data, error } = await ownerRows(wallet.ownerId, wallet.address, config.contractId)
      .eq("intent_id", id).in("status", ["submitting", "pending"]).maybeSingle();
    const hash = data?.transaction_hash;
    if (error || !data || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
      throw new Error("No pending receipt was found for this wallet.");
    const result = await submittedTransactionStatus(hash);
    return await saveOutcome(wallet.ownerId, wallet.address, id, hash, data.action as string, result);
  } catch (error) { return failure(error); }
}

export async function listSettlementReceipts() {
  try {
    const config = settlementConfig();
    if (!config) throw new Error("The Sprint 2 Testnet preview is unavailable.");
    const wallet = await getConfirmationWallet();
    const { data, error } = await createSupabaseAdmin().from(TABLE).select(RECEIPT_FIELDS)
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", config.contractId)
      .not("transaction_hash", "is", null).order("updated_at", { ascending: false }).limit(15);
    if (error) throw new Error("The preview could not load your receipts.");
    return { ok: true as const, receipts: (data ?? []).map(row => ({
      id: row.intent_id as string, action: row.action as string, status: row.status as string,
      link: txLink(row.transaction_hash as string), campaignId: (row.receipt?.campaignId ?? null) as string | null,
    })) };
  } catch (error) { return failure(error); }
}
