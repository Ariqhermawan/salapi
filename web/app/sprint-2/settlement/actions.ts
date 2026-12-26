"use server";

import { validConfirmationIntentId } from "@/lib/confirmation-intent";
import { formatStroops } from "@/lib/format-stroops";
import { passkeyRefusal } from "@/lib/passkey-wallet";
import { settlementDeployment, settlementOperation, settlementSession } from "@/lib/server/sprint2Campaign";
import { networkFeeSponsored, prepareContractCallAs, preparedContractCallHashAs, submitPreparedContractCallAs, txLink } from "@/lib/server/stellar";
import { applyObservation, neverSubmitted, observeReceipt, recordReceiptEvent, type Observation } from "@/lib/server/transactionReceipts";
import { preparedMaxTime, type ReceiptStatus } from "@/lib/transaction-receipt";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

const TABLE = "sprint2_settlement_receipts";
const RECEIPT_FIELDS = "intent_id, action, transaction_hash, status, receipt, updated_at";

// Every action here begins with settlementSession(): it alone decides who may use the pilot.

function failure(error: unknown) {
  return {
    ok: false as const,
    error: error instanceof Error && error.message.length <= 300 && !/HostError|XDR[=:]|\bS[A-Z2-7]{55}\b/.test(error.message)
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
    const { wallet } = await settlementSession();
    if (wallet.passkey) throw passkeyRefusal("passkey_wallet");
    const deployment = await settlementDeployment();
    const operation = await settlementOperation(input, wallet.address, deployment);
    const tx = await prepareContractCallAs(wallet.address, deployment.contractId, operation.method, operation.args);
    const expiresAt = new Date(Number(tx.maxTime) * 1000).toISOString();
    // D4: what the action must move is fixed with the review and checked against the confirmed result.
    const { data, error } = await createSupabaseAdmin().from(TABLE).insert({
      owner_id: wallet.ownerId, wallet_address: wallet.address, contract_id: deployment.contractId,
      action: operation.method, request: { ...operation.request, expect: operation.expect }, review: operation.lines,
      transaction_xdr: tx.transactionXdr, fee_stroops: tx.feeStroops, expires_at: expiresAt,
    }).select("intent_id").single();
    if (error || !data) throw new Error("The pilot could not save this review. Nothing was sent.");
    return { ok: true as const, id: data.intent_id as string, rows: operation.rows,
      fee: networkFeeSponsored() ? "Paid by Salapi" : `${formatStroops(tx.feeStroops)} XLM`,
      // Counted on the device from its arrival: a clock that is minutes off must not make every review look expired.
      seconds: Math.max(0, Math.floor(Number(tx.maxTime) - Date.now() / 1000)) };
  } catch (error) { return failure(error); }
}

type SettlementRow = { intent_id: string; owner_id: string; transaction_hash: string; status: ReceiptStatus;
  action: string; transaction_xdr: string; wallet_address: string; request: Record<string, unknown> };

function expectationOf(row: SettlementRow) {
  const expect = row.request?.expect as { credits?: unknown; debits?: unknown } | undefined;
  if (!expect || !Array.isArray(expect.credits) || !Array.isArray(expect.debits)) return null;
  return { hash: row.transaction_hash, source: row.wallet_address, preparedXdr: row.transaction_xdr,
    credits: expect.credits as { token: string; to: string; amountUnits: string }[],
    debits: expect.debits as { token: string; amountUnits: string }[] };
}

/**
 * D4: settle one submitted receipt from what Testnet shows: 'confirmed' only when the result is the reviewed envelope
 * and amounts, 'failed' for a failed result, 'expired' when the envelope can no longer be included, otherwise pending.
 * Never signs or resubmits.
 */
async function reconcile(row: SettlementRow) {
  const expected = expectationOf(row);
  const maxTime = preparedMaxTime(row.transaction_xdr);
  let status: ReceiptStatus = row.status;
  let campaignId: string | null = null;
  if (expected && maxTime !== null) {
    const seen: Observation = await observeReceipt(expected, maxTime);
    if (seen.status === "confirmed" && row.action === "create") {
      campaignId = typeof seen.receipt.result === "string" ? seen.receipt.result : null;
      seen.receipt = { ...seen.receipt, campaignId };
    }
    status = await applyObservation("settlement", row, seen);
  }
  const hash = row.transaction_hash;
  return { ok: true as const, link: txLink(hash), reason: null, status: status === "submitting" ? "pending" as const : status,
    campaignId: status === "confirmed" ? campaignId : null };
}

export async function confirmSettlement(idValue: unknown) {
  try {
    const { config, wallet } = await settlementSession();
    const id = intentId(idValue);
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
    // 23505: the one-unresolved-per-wallet index. Nothing was sent for this review.
    if (claimed.error?.code === "23505")
      throw new Error("Nothing was sent: an earlier action of this wallet has no result yet. Open Your receipts and press Check status.");
    if (claimed.error || !claimed.data) throw new Error("This review expired or was already used. Nothing was sent.");
    await recordReceiptEvent({ source: "settlement", intentId: id, ownerId: wallet.ownerId, hash, from: "review", to: "submitting" });
    const result = await submitPreparedContractCallAs(signer.secret, transactionXdr, expected);
    const row: SettlementRow = { intent_id: id, owner_id: wallet.ownerId, transaction_hash: hash, status: "submitting",
      action: operation.method, transaction_xdr: transactionXdr, wallet_address: wallet.address, request: data.request };
    if (!result.ok && !result.pending) {
      const reason = failure(new Error(result.error)).error;
      // Any other answer with a hash saw it fail on a ledger (a deadline passed on its way, for example). A second read that
      // can't find it yet proves nothing, so the receipt stays pending until Check status reads that ledger and its fee.
      if (!neverSubmitted(result)) return { ...await reconcile(row), reason };
      // Refused before any ledger could take it: the receipt is final and says it was never sent.
      const status = await applyObservation("settlement", row, { status: "failed", rpc: "FAILED", ledger: null,
        receipt: { network: "testnet", hash, submitted: false } });
      return { ok: true as const, link: null, reason, status: status === "submitting" ? "pending" as const : status, campaignId: null };
    }
    return await reconcile(row);
  } catch (error) { return failure(error); }
}

export async function cancelSettlement(idValue: unknown) {
  try {
    const { config, wallet } = await settlementSession();
    const id = intentId(idValue);
    const { data, error } = await createSupabaseAdmin().from(TABLE).update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("intent_id", id).eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address)
      .eq("contract_id", config.contractId).eq("status", "review").select("intent_id").maybeSingle();
    if (error) throw new Error("The review could not be cancelled.");
    if (data) await recordReceiptEvent({ source: "settlement", intentId: id, ownerId: wallet.ownerId, hash: null, from: "review", to: "cancelled" });
    return { ok: true as const };
  } catch (error) { return failure(error); }
}

export async function checkSettlementReceipt(idValue: unknown) {
  try {
    const { config, wallet } = await settlementSession();
    const id = intentId(idValue);
    const { data, error } = await ownerRows(wallet.ownerId, wallet.address, config.contractId)
      .eq("intent_id", id).in("status", ["submitting", "pending"]).maybeSingle();
    const hash = data?.transaction_hash;
    if (error || !data || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
      throw new Error("No pending receipt was found for this wallet.");
    return await reconcile(data as SettlementRow);
  } catch (error) { return failure(error); }
}

export async function listSettlementReceipts() {
  try {
    const { config, wallet } = await settlementSession();
    const { data, error } = await createSupabaseAdmin().from(TABLE).select(RECEIPT_FIELDS)
      .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("contract_id", config.contractId)
      .not("transaction_hash", "is", null).order("updated_at", { ascending: false }).limit(15);
    if (error) throw new Error("The pilot could not load your receipts.");
    return { ok: true as const, receipts: (data ?? []).map(row => ({
      id: row.intent_id as string, action: row.action as string, status: row.status as string,
      link: row.receipt?.submitted === false ? null : txLink(row.transaction_hash as string), campaignId: (row.receipt?.campaignId ?? null) as string | null,
    })) };
  } catch (error) { return failure(error); }
}
