import "server-only";

// Server-side transaction receipts (Instawards Sprint 2 D4): the @username Send receipts (wallet_send_receipts) and the
// Sprint 2 settlement pilot's receipts (sprint2_settlement_receipts), with one append-only audit trail
// (transaction_receipt_events). See supabase/migrations/20261217130000_transaction_receipts.sql.
//
// Rules: a receipt is written before its envelope is submitted; its hash is never replaced; it becomes 'confirmed' only
// when lib/transaction-receipt.ts verifies the confirmed result against the reviewed envelope and amounts; it becomes
// 'expired' only when the envelope can no longer be included; any doubt keeps it unresolved. Nothing here signs,
// prepares or resubmits.
import { after } from "next/server";
import { MISSING_AFTER_SECONDS } from "@/lib/cause-receipt";
import { validConfirmationIntentId } from "@/lib/confirmation-intent";
import { tipRouterSplit } from "@/lib/organizer-tip";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { horizon } from "@/lib/server/adminGasFee";
import { preparedContractCallHashAs, readTransactionForReceipt, type PreparedContractCallExpectation, type UserSigning } from "@/lib/server/stellar";
import { USDC_TESTNET_SAC } from "@/lib/usdc";
import {
  envelopeExpired, envelopeFeePayer, horizonTransaction, preparedMaxTime, receiptMoveAllowed, verifyConfirmedReceipt,
  type ConfirmedTransaction, type ReceiptExpectation, type ReceiptStatus,
} from "@/lib/transaction-receipt";

export const SEND_RECEIPTS = "wallet_send_receipts";
export const SETTLEMENT_RECEIPTS = "sprint2_settlement_receipts";
const EVENTS = "transaction_receipt_events";
const UNRESOLVED = ["submitting", "pending"] as const;

export type ReceiptSource = "send" | "settlement";

/** The receipt tables are not there yet: this code reached a database before its migration (deploy order, §3.8). */
function schemaMissing(error: unknown): boolean {
  return !!error && typeof error === "object" && ["42P01", "PGRST205"].includes(String((error as { code?: unknown }).code));
}

type ReceiptEvent = {
  source: ReceiptSource; intentId: string; ownerId: string; hash: string | null;
  from: ReceiptStatus | null; to: ReceiptStatus; rpcStatus?: string | null; ledger?: number | null;
  detail?: Record<string, unknown> | null;
};

/** Append one audit event. Best effort for observations; callers that must not continue without it check the result. */
export async function recordReceiptEvent(event: ReceiptEvent): Promise<boolean> {
  const { error } = await createSupabaseAdmin().from(EVENTS).insert({
    source: event.source, intent_id: event.intentId, owner_id: event.ownerId, transaction_hash: event.hash,
    from_status: event.from, to_status: event.to, rpc_status: event.rpcStatus ?? null,
    ledger: event.ledger ?? null, detail: event.detail ?? null,
  });
  return !error;
}

export type SendSubmission = {
  intentId: string; ownerId: string; wallet: string; asset: "XLM" | "USDC"; contractId: string;
  method: "transfer" | "tip"; recipient: string; amountUnits: string; feeStroops: string;
  hash: string; maxTime: number;
};

/**
 * Record a reviewed Send before its envelope is submitted. Throws when it cannot be recorded: then nothing is sent.
 * Returns false only while the receipt table does not exist yet (this code deployed before its migration): Send then
 * works as it did before D4, its unknown outcome kept by hash in the browser, until the migration is applied.
 */
export async function recordSendSubmission(input: SendSubmission): Promise<boolean> {
  const { error } = await createSupabaseAdmin().from(SEND_RECEIPTS).insert({
    intent_id: input.intentId, owner_id: input.ownerId, wallet_address: input.wallet, asset: input.asset,
    contract_id: input.contractId, method: input.method, recipient: input.recipient, amount_units: input.amountUnits,
    fee_stroops: input.feeStroops, transaction_hash: input.hash, max_time: new Date(input.maxTime * 1000).toISOString(),
    status: "submitting",
  });
  if (schemaMissing(error)) return false;
  if (error) throw new Error("The confirmation service is unavailable. No transaction was submitted.");
  await recordReceiptEvent({ source: "send", intentId: input.intentId, ownerId: input.ownerId, hash: input.hash, from: null, to: "submitting" });
  return true;
}

/** What a Send must move: the whole amount from the sender, and to the recipient the whole amount (a plain transfer) or
 *  the organizer's share computed as the tip router does (a USDC tip). */
export function sendExpectation(row: {
  transaction_hash: string; wallet_address: string; asset: string; contract_id: string; method: string;
  recipient: string; amount_units: string;
}, preparedXdr: string): ReceiptExpectation {
  const amount = BigInt(row.amount_units);
  if (row.method === "tip") {
    const organizer = tipRouterSplit(amount).organizer;
    return { hash: row.transaction_hash, source: row.wallet_address, preparedXdr,
      credits: [{ token: USDC_TESTNET_SAC, to: row.recipient, amountUnits: (organizer > 0n ? organizer : amount).toString() }],
      debits: [{ token: USDC_TESTNET_SAC, amountUnits: row.amount_units }] };
  }
  return { hash: row.transaction_hash, source: row.wallet_address, preparedXdr,
    credits: [{ token: row.contract_id, to: row.recipient, amountUnits: row.amount_units }],
    debits: [{ token: row.contract_id, amountUnits: row.amount_units }] };
}

/** `rpc` is what RPC answered. NOT_FOUND beside a result means RPC no longer keeps it and Horizon showed it (`detail`). */
export type Observation =
  | { status: "confirmed"; rpc: "SUCCESS" | "NOT_FOUND"; ledger: number; receipt: Record<string, unknown>; detail?: Record<string, unknown> }
  | { status: "failed"; rpc: "FAILED" | "NOT_FOUND"; ledger: number | null; receipt: Record<string, unknown>; detail?: Record<string, unknown> }
  | { status: "expired"; rpc: "NOT_FOUND"; ledger: null; receipt: Record<string, unknown>; detail?: Record<string, unknown> }
  | { status: "pending"; rpc: "SUCCESS" | "NOT_FOUND" | "UNREACHABLE"; ledger: number | null; detail: Record<string, unknown> };

/** What a result on a ledger makes of its receipt. */
function observeLanded(response: ConfirmedTransaction, expected: ReceiptExpectation): Observation {
  const { ledger } = response;
  if (response.status === "SUCCESS") {
    const check = verifyConfirmedReceipt(response, expected);
    // A hash whose confirmed result is not the reviewed action is never shown as that action's receipt.
    if (!check.ok) return { status: "pending", rpc: "SUCCESS", ledger, detail: { reason: check.reason } };
    return { status: "confirmed", rpc: "SUCCESS", ledger, receipt: check.snapshot as unknown as Record<string, unknown> };
  }
  return { status: "failed", rpc: "FAILED", ledger, receipt: { network: "testnet", hash: expected.hash, ledger,
    closedAt: Number(response.createdAt), feeChargedStroops: response.resultXdr.feeCharged.toString(),
    feePayer: envelopeFeePayer(response.envelopeXdr) } };
}

async function horizonLedger(order: "desc" | "asc"): Promise<{ sequence: number; closedAt: number }> {
  const body = await horizon(`ledgers?order=${order}&limit=1`) as { _embedded?: { records?: { sequence?: unknown; closed_at?: unknown }[] } } | null;
  const ledger = body?._embedded?.records?.[0];
  return { sequence: Number(ledger?.sequence), closedAt: Math.floor(Date.parse(String(ledger?.closed_at)) / 1000) };
}

/**
 * What Horizon, which keeps every Testnet ledger, shows for a hash that RPC no longer keeps. The same checks decide, and
 * "not there" makes a receipt expired only when Horizon holds every ledger the envelope was valid in and is an hour past the
 * last one. Null while it cannot say.
 */
async function observeOnHorizon(expected: ReceiptExpectation, maxTime: number): Promise<Observation | null> {
  // Read before the hash, so an answer that it is not there covers these ledgers.
  const [newest, oldest] = await Promise.all([horizonLedger("desc"), horizonLedger("asc")]);
  const body = await horizon(`transactions/${expected.hash}/operations?join=transactions&limit=1`);
  const rpc = "NOT_FOUND", detail = { reason: "read_on_horizon" };
  if (body === null) {
    if (!(newest.closedAt >= maxTime + Number(MISSING_AFTER_SECONDS)) || !envelopeExpired({ rpcStatus: "NOT_FOUND", maxTime,
      latestLedgerCloseTime: newest.closedAt, oldestLedgerCloseTime: oldest.closedAt })) return null;
    return { status: "expired", rpc, ledger: null, detail, receipt: { network: "testnet", hash: expected.hash,
      maxTime, checkedLedger: newest.sequence, checkedLedgerCloseTime: newest.closedAt } };
  }
  const found = horizonTransaction(body);
  if (found?.txHash !== expected.hash) return { status: "pending", rpc, ledger: null, detail: { reason: found ? "hash_mismatch" : "invalid_result" } };
  const seen = observeLanded(found, expected);
  return { ...seen, rpc, detail: seen.detail ?? detail };
}

/** One scheduled run over many receipts. Horizon can take 10 seconds to give no answer, and the run has 60: after the first
 *  time it is not asked again until the next run. */
type ReceiptRun = { horizonDown: boolean };

/** Read one known hash and decide what its receipt may become. Never signs or resubmits. */
export async function observeReceipt(expected: ReceiptExpectation, maxTime: number, run?: ReceiptRun): Promise<Observation> {
  const response = await readTransactionForReceipt(expected.hash);
  if (!response) return { status: "pending", rpc: "UNREACHABLE", ledger: null, detail: { reason: "rpc_unreachable" } };
  if (response.status === "SUCCESS" || response.status === "FAILED") return observeLanded(response as unknown as ConfirmedTransaction, expected);
  if (envelopeExpired({ rpcStatus: response.status, maxTime, latestLedgerCloseTime: Number(response.latestLedgerCloseTime),
    oldestLedgerCloseTime: Number(response.oldestLedgerCloseTime) }))
    return { status: "expired", rpc: "NOT_FOUND", ledger: null, receipt: { network: "testnet", hash: expected.hash,
      maxTime, checkedLedger: response.latestLedger, checkedLedgerCloseTime: Number(response.latestLedgerCloseTime) } };
  if (!(Number(response.latestLedgerCloseTime) > maxTime))
    return { status: "pending", rpc: "NOT_FOUND", ledger: null, detail: { reason: "not_found_within_time_bounds" } };
  // While Horizon does not answer, or cannot say, nothing changes.
  const seen = run?.horizonDown ? null : await observeOnHorizon(expected, maxTime).catch(() => { if (run) run.horizonDown = true; return null; });
  return seen ?? { status: "pending", rpc: "NOT_FOUND", ledger: null, detail: { reason: "rpc_history_gone" } };
}

/**
 * Move one unresolved receipt to what was observed, only from the status it was read in, and record the audit event.
 * Returns the status the row now holds.
 */
export async function applyObservation(source: ReceiptSource, row: {
  intent_id: string; owner_id: string; transaction_hash: string; status: ReceiptStatus;
}, seen: Observation): Promise<ReceiptStatus> {
  const table = source === "send" ? SEND_RECEIPTS : SETTLEMENT_RECEIPTS;
  if (!receiptMoveAllowed(row.status, seen.status)) return row.status;
  if (seen.status === "pending" && row.status === "pending") {
    await recordReceiptEvent({ source, intentId: row.intent_id, ownerId: row.owner_id, hash: row.transaction_hash,
      from: "pending", to: "pending", rpcStatus: seen.rpc, ledger: seen.ledger, detail: seen.detail });
    return "pending";
  }
  const update: Record<string, unknown> = { status: seen.status, updated_at: new Date().toISOString() };
  if (seen.status !== "pending") update.receipt = seen.receipt;
  const { data, error } = await createSupabaseAdmin().from(table).update(update)
    .eq("intent_id", row.intent_id).eq("owner_id", row.owner_id).eq("transaction_hash", row.transaction_hash)
    .eq("status", row.status).select("intent_id").maybeSingle();
  if (error || !data) return row.status;
  await recordReceiptEvent({ source, intentId: row.intent_id, ownerId: row.owner_id, hash: row.transaction_hash,
    from: row.status, to: seen.status, rpcStatus: seen.rpc, ledger: seen.ledger,
    detail: seen.detail ?? null });
  return seen.status;
}

export type SendReceiptRow = {
  intent_id: string; owner_id: string; wallet_address: string; asset: string; contract_id: string; method: string;
  recipient: string; amount_units: string; fee_stroops: string; transaction_hash: string; inner_hash: string | null;
  max_time: string; status: ReceiptStatus; receipt: Record<string, unknown> | null; created_at: string; updated_at: string;
};
const SEND_FIELDS = "intent_id, owner_id, wallet_address, asset, contract_id, method, recipient, amount_units, fee_stroops, transaction_hash, inner_hash, max_time, status, receipt, created_at, updated_at";

async function preparedXdrOf(intentId: string, ownerId: string): Promise<string | null> {
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents").select("transaction_xdr")
    .eq("id", intentId).eq("owner_id", ownerId).not("consumed_at", "is", null).maybeSingle();
  return error || typeof data?.transaction_xdr !== "string" ? null : data.transaction_xdr;
}

/** Reconcile one Send receipt. Unresolved rows are read from RPC, then Horizon; final rows are returned as they are. */
export async function reconcileSendReceipt(row: SendReceiptRow, run?: ReceiptRun): Promise<ReceiptStatus> {
  if (row.status !== "submitting" && row.status !== "pending") return row.status;
  const preparedXdr = await preparedXdrOf(row.intent_id, row.owner_id);
  if (!preparedXdr) return row.status;
  const seen = await observeReceipt(sendExpectation(row, preparedXdr), Math.floor(Date.parse(row.max_time) / 1000), run);
  return applyObservation("send", row, seen);
}

type SubmitAnswer = { ok: boolean; pending?: boolean; hash?: string; innerHash?: string; error?: string };

/** Whether a submission was refused before any ledger could take it: no hash, or Testnet rejected the envelope outright
 *  (submitUserSigned in stellar.ts). Any other failure with a hash was read from a ledger, which its receipt must name. */
export const neverSubmitted = (result: SubmitAnswer): boolean =>
  !result.ok && !result.pending && (!result.hash || !!result.error?.startsWith("Transaction rejected by Testnet"));

/** After Confirm: what the submission answered, kept without waiting on another read. A sent envelope becomes 'pending'
 *  (reconcile confirms it, or reads the ledger it failed on); one RPC rejected outright, or never sent, becomes 'failed'. */
export async function recordSendSubmitResult(row: Pick<SendReceiptRow, "intent_id" | "owner_id" | "transaction_hash">,
  result: SubmitAnswer): Promise<void> {
  const sent = !neverSubmitted(result);
  const to: ReceiptStatus = sent ? "pending" : "failed";
  const update: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
  if (typeof result.innerHash === "string" && /^[a-f0-9]{64}$/.test(result.innerHash) && result.innerHash !== row.transaction_hash)
    update.inner_hash = result.innerHash;
  if (!sent) update.receipt = { network: "testnet", hash: row.transaction_hash, submitted: false };
  const { data } = await createSupabaseAdmin().from(SEND_RECEIPTS).update(update)
    .eq("intent_id", row.intent_id).eq("owner_id", row.owner_id).eq("transaction_hash", row.transaction_hash)
    .eq("status", "submitting").select("intent_id").maybeSingle();
  // A result the submission itself read is kept on the trail: that transfer is no longer unknown (latestUnresolvedSendReceipt).
  if (data) await recordReceiptEvent({ source: "send", intentId: row.intent_id, ownerId: row.owner_id,
    hash: row.transaction_hash, from: "submitting", to, rpcStatus: !sent ? "ERROR" : result.ok ? "SUCCESS" : result.pending ? null : "FAILED" });
}

/** Null is "no such receipt"; a read that failed throws, so it is never taken for "nothing was sent". */
export async function readSendReceipt(intentId: string, ownerId: string, wallet: string): Promise<SendReceiptRow | null> {
  const { data, error } = await createSupabaseAdmin().from(SEND_RECEIPTS).select(SEND_FIELDS)
    .eq("intent_id", intentId).eq("owner_id", ownerId).eq("wallet_address", wallet).maybeSingle();
  if (error) throw new Error("The transfer receipt could not be read.");
  return data ? data as SendReceiptRow : null;
}

/** The newest Send of this wallet whose result nobody knows, so Send restores it after refresh, sign-out or another device.
 *  One a ledger already answered for (SUCCESS or FAILED on its trail) only waits for its receipt to be verified: it can never
 *  land again, so it holds nothing. `tipTo` asks for tips to that organizer only, `except` leaves one review out. Throws when
 *  it cannot be read: then nobody may say there is none.
 *  ponytail: the newest 20 only; a wallet with more of them open at once is already held by one of these. */
export async function latestUnresolvedSendReceipt(ownerId: string, wallet: string, { tipTo, except }: { tipTo?: string; except?: string } = {}): Promise<SendReceiptRow | null> {
  const db = createSupabaseAdmin();
  const { data, error } = await db.from(SEND_RECEIPTS).select(SEND_FIELDS)
    .match({ owner_id: ownerId, wallet_address: wallet, ...(tipTo ? { method: "tip", recipient: tipTo } : {}) }).in("status", [...UNRESOLVED])
    .order("created_at", { ascending: false }).limit(20);
  if (error) throw new Error("The transfer receipts could not be read.");
  const rows = (data as SendReceiptRow[]).filter(row => row.intent_id !== except);
  if (!rows.length) return null;
  const answered = await db.from(EVENTS).select("intent_id").eq("source", "send").in("intent_id", rows.map(row => row.intent_id))
    .in("rpc_status", ["SUCCESS", "FAILED"]);
  if (answered.error) throw new Error("The transfer receipts could not be read.");
  const known = new Set((answered.data as { intent_id: string }[]).map(event => event.intent_id));
  return rows.find(row => !known.has(row.intent_id)) ?? null;
}

/** Scheduled reconcile of the oldest unresolved Send receipts. */
export async function reconcileUnresolvedSendReceipts(limit = 25): Promise<{ checked: number; changed: number; ok: boolean }> {
  const { data, error } = await createSupabaseAdmin().from(SEND_RECEIPTS).select(SEND_FIELDS)
    .in("status", [...UNRESOLVED]).order("updated_at", { ascending: true }).limit(limit);
  if (schemaMissing(error)) return { checked: 0, changed: 0, ok: true };
  if (error) return { checked: 0, changed: 0, ok: false };
  let changed = 0;
  const run: ReceiptRun = { horizonDown: false };
  for (const row of (data ?? []) as SendReceiptRow[]) {
    const now = await reconcileSendReceipt(row, run).catch(() => row.status);
    if (now !== row.status) changed += 1;
  }
  return { checked: data?.length ?? 0, changed, ok: true };
}

/** recorded: false only while the receipt table does not exist yet (see recordSendSubmission). */
export type StartedSendReceipt = { intentId: string; ownerId: string; wallet: string; hash: string; recorded: boolean };

/**
 * Confirm's first D4 step: compute the hash the network will know the reviewed envelope by (the fee-bump's while fees
 * are sponsored) and record the receipt. Throws, so nothing is submitted, when either cannot be done.
 */
export async function beginSendReceipt(signing: UserSigning, preparedXdr: string, call: PreparedContractCallExpectation & { feeStroops: string },
  review: { intentId: string; ownerId: string; asset: "XLM" | "USDC"; recipient: string; amountUnits: string }): Promise<StartedSendReceipt> {
  if (call.method !== "transfer" && call.method !== "tip") throw new Error("The saved transfer details are invalid. Review the transaction again.");
  const hash = preparedContractCallHashAs(signing, preparedXdr, call);
  const maxTime = preparedMaxTime(preparedXdr);
  if (maxTime === null) throw new Error("The saved transfer details are invalid. Review the transaction again.");
  const recorded = await recordSendSubmission({ intentId: review.intentId, ownerId: review.ownerId, wallet: call.source, asset: review.asset,
    contractId: call.contractId, method: call.method, recipient: review.recipient, amountUnits: review.amountUnits,
    feeStroops: call.feeStroops, hash, maxTime });
  return { intentId: review.intentId, ownerId: review.ownerId, wallet: call.source, hash, recorded };
}

/** Confirm's last D4 step: keep what the submission answered, then verify the receipt after the response is sent. The
 *  scheduled reconcile (app/api/cron/transaction-receipts) repeats it for any receipt this misses. Never throws. */
export async function finishSendReceipt(started: StartedSendReceipt, result: SubmitAnswer): Promise<void> {
  if (!started.recorded) return;
  const row = { intent_id: started.intentId, owner_id: started.ownerId, transaction_hash: started.hash };
  await recordSendSubmitResult(row, result).catch(() => undefined);
  if (neverSubmitted(result)) return;
  try {
    after(async () => {
      const saved = await readSendReceipt(started.intentId, started.ownerId, started.wallet).catch(() => null);
      if (saved) await reconcileSendReceipt(saved).catch(() => undefined);
    });
  } catch { /* outside a request (scripts, tests): the scheduled reconcile picks it up */ }
}

/** The owner's own Send receipt, reconciled now. Null when the id is not this owner's and wallet's receipt. */
export async function checkOwnSendReceipt(receiptId: unknown, ownerId: string, wallet: string): Promise<{ status: ReceiptStatus; hash: string } | null> {
  if (!validConfirmationIntentId(receiptId)) return null;
  const row = await readSendReceipt(receiptId, ownerId, wallet);
  if (!row) return null;
  return { status: await reconcileSendReceipt(row), hash: row.transaction_hash };
}
