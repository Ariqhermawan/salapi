import "server-only";

import { Networks, scValToNative, TransactionBuilder } from "@stellar/stellar-sdk";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import type { CauseV5PublicWithdrawal } from "@/lib/cause-v5-view";
import { expiredUnseen, forwardOutcome, neverLanded, withdrawOutcome, type CauseV5WithdrawalRow, type CauseV5WithdrawalStatus, type ChainAnswer } from "@/lib/cause-v5-withdrawal";
import { isLocalPreview } from "@/lib/local-preview";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { HORIZON, readAccountSequence, readTransactionForReceipt } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * The saved Cause v5 withdrawals (table cause_v5_withdrawals) and their reconcile. Nothing here signs or submits: it
 * saves what is about to be submitted, asks Stellar what became of it, and records the answer. Every update names the
 * status and attempt it was decided on, so two reconciles at once cannot undo each other.
 */

const TABLE = "cause_v5_withdrawals";
/** bigint columns are read as text: PostgREST would send them as JSON numbers. */
const COLUMNS = "id,owner_id,wallet_address,contract_id,campaign_id::text,withdrawal_index,gross_units::text,arrive_units::text,"
  + "vault_units::text,salapi_units::text,organizer_units::text,note,first_to_address,practice,exchange,destination,memo,status,"
  + "withdraw_hash,withdraw_max_time::text,withdrawn_at,forward_attempts,forward_hash,forward_sequence::text,forward_max_time::text,"
  + "seen_at,created_at";
const STATUSES: readonly CauseV5WithdrawalStatus[] = ["withdrawing", "not_withdrawn", "held", "forwarding", "forwarded", "returning"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNITS = /^(?:0|[1-9]\d{0,18})$/;
const HASH = /^[a-f0-9]{64}$/;
/** ponytail: one page of an organizer's own withdrawals; page by created_at once someone passes it. */
const MAX_ROWS = 200;
const timeout = () => AbortSignal.timeout(4_000);

/** Every row a query finds, however many: the database answers at most a page at once, and says nothing of the rest. */
const PAGE = 500;
export async function everyRow(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<unknown[]> {
  for (const rows: unknown[] = []; ;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error || !Array.isArray(data)) throw new Error("The saved records are unavailable.");
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

function table() {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error("Withdrawal records are unavailable.");
  return createSupabaseAdmin().from(TABLE);
}

/** One stored row, or an error: a row this app cannot read exactly is never guessed at. */
function rowOf(value: unknown): CauseV5WithdrawalRow {
  const row = value as Record<string, unknown>;
  const text = (key: string, pattern?: RegExp) => {
    const field = row[key];
    if (typeof field !== "string" || pattern && !pattern.test(field)) throw new Error("A saved withdrawal could not be read.");
    return field;
  };
  const units = (key: string) => BigInt(text(key, UNITS));
  const optional = (key: string) => row[key] === null ? null : units(key);
  const status = STATUSES.find(known => known === row.status);
  const at = Date.parse(row.withdrawn_at === null ? text("created_at") : text("withdrawn_at"));
  if (!status || typeof row.withdrawal_index !== "number" || typeof row.forward_attempts !== "number"
    || typeof row.first_to_address !== "boolean" || typeof row.practice !== "boolean" || !(at > 0)
    || row.exchange !== "binance" && row.exchange !== "other") throw new Error("A saved withdrawal could not be read.");
  return {
    id: text("id", UUID), ownerId: text("owner_id", UUID), walletAddress: text("wallet_address"), contractId: text("contract_id"),
    campaignId: units("campaign_id"), index: row.withdrawal_index, gross: units("gross_units"), arrive: units("arrive_units"),
    vault: units("vault_units"), salapi: units("salapi_units"), organizer: units("organizer_units"), note: text("note"),
    first: row.first_to_address, practice: row.practice, exchange: row.exchange, destination: text("destination"), memo: text("memo"),
    status, withdrawHash: text("withdraw_hash", HASH), withdrawMaxTime: units("withdraw_max_time"), forwardAttempts: row.forward_attempts,
    forwardHash: row.forward_hash === null ? null : text("forward_hash", HASH), forwardSequence: optional("forward_sequence"),
    forwardMaxTime: optional("forward_max_time"), seen: row.seen_at !== null, at,
  };
}

/** The organizer's own withdrawals on this contract, newest first. Throws when they cannot be read. */
export async function readOrganizerWithdrawals(ownerId: string, contractId: string): Promise<CauseV5WithdrawalRow[]> {
  const { data, error } = await table().select(COLUMNS).eq("owner_id", ownerId).eq("contract_id", contractId)
    .order("created_at", { ascending: false }).limit(MAX_ROWS).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("Withdrawal records are unavailable.");
  return (data as unknown[]).map(rowOf);
}

/** One withdrawal of this organizer, or null. */
export async function readWithdrawal(id: string, ownerId: string): Promise<CauseV5WithdrawalRow | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await table().select(COLUMNS).eq("id", id).eq("owner_id", ownerId).abortSignal(timeout()).maybeSingle();
  if (error) throw new Error("Withdrawal records are unavailable.");
  return data ? rowOf(data) : null;
}

export type NewWithdrawal = Pick<CauseV5WithdrawalRow, "ownerId" | "walletAddress" | "contractId" | "campaignId" | "index" | "gross"
  | "arrive" | "vault" | "salapi" | "organizer" | "note" | "first" | "practice" | "exchange" | "destination" | "memo" | "withdrawHash"
  | "withdrawMaxTime"> & { withdrawInnerHash: string };

/** Saves a withdrawal before its first submit. Null when the cause already has an open one (or this index is taken). */
export async function saveWithdrawal(row: NewWithdrawal): Promise<CauseV5WithdrawalRow | null> {
  const { data, error } = await table().insert({
    owner_id: row.ownerId, wallet_address: row.walletAddress, contract_id: row.contractId, campaign_id: row.campaignId.toString(),
    withdrawal_index: row.index, gross_units: row.gross.toString(), arrive_units: row.arrive.toString(), vault_units: row.vault.toString(),
    salapi_units: row.salapi.toString(), organizer_units: row.organizer.toString(), note: row.note, first_to_address: row.first,
    practice: row.practice, exchange: row.exchange, destination: row.destination, memo: row.memo, withdraw_hash: row.withdrawHash,
    withdraw_inner_hash: row.withdrawInnerHash, withdraw_max_time: row.withdrawMaxTime.toString(),
  }).select(COLUMNS).single();
  if (error?.code === "23505") return null;
  if (error) throw new Error("The withdrawal could not be saved. Nothing was sent.");
  return rowOf(data);
}

/** Moves a row on from exactly the status, attempt and address it was read with. Null when another request moved it first. */
async function advance(row: CauseV5WithdrawalRow, change: Record<string, unknown>): Promise<CauseV5WithdrawalRow | null> {
  const { data, error } = await table().update({ ...change, updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("owner_id", row.ownerId).eq("status", row.status).eq("forward_attempts", row.forwardAttempts)
    .eq("destination", row.destination).eq("memo", row.memo)
    .select(COLUMNS).maybeSingle();
  // Before 20261224130000 there is no place for that figure, and the withdrawal goes on without it.
  if (error?.code === "PGRST204" && "donated_units" in change) return advance(row, Object.fromEntries(Object.entries(change).filter(([column]) => column !== "donated_units")));
  if (error) throw new Error("The withdrawal could not be saved.");
  return data ? rowOf(data) : null;
}

/** A saved withdrawal that was never submitted: the money is still in the cause, and the next one may be made at once. */
export function withdrawNeverLeft(row: CauseV5WithdrawalRow) {
  return advance(row, { status: "not_withdrawn" });
}

/** Names another address for money that waits in the cause wallet. Null when the row moved: then the old one stands. */
export function changeDestination(row: CauseV5WithdrawalRow, to: Pick<CauseV5WithdrawalRow, "exchange" | "destination" | "memo" | "practice" | "first">) {
  return advance(row, { exchange: to.exchange, destination: to.destination, memo: to.memo, practice: to.practice, first_to_address: to.first });
}

/** Records a signed exchange payment BEFORE it is submitted. Null when the row moved: then nothing may be submitted. */
export function saveForward(row: CauseV5WithdrawalRow, payment: { hash: string; innerHash: string; sequence: string; maxTime: string }) {
  return advance(row, { status: "forwarding", forward_attempts: row.forwardAttempts + 1, forward_hash: payment.hash,
    forward_inner_hash: payment.innerHash, forward_sequence: payment.sequence, forward_max_time: payment.maxTime });
}

/** A saved payment that never left: the money waits again at once, and the next try uses the number this one was built on. */
export function forwardNeverLeft(row: CauseV5WithdrawalRow) {
  return advance(row, { status: "held" });
}

/** Salapi stopped the cause: from here on this money only goes back to donors. Null when the row moved first. */
export function startReturn(row: CauseV5WithdrawalRow) {
  return advance(row, { status: "returning" });
}

/** The last withdrawal of a cause that landed, whoever asks. */
export async function lastWithdrawal(contractId: string, campaign: Pick<CauseV5Campaign, "id" | "withdrawalCount">): Promise<CauseV5WithdrawalRow> {
  const { data, error } = await table().select(COLUMNS).eq("contract_id", contractId).eq("campaign_id", campaign.id.toString())
    .eq("withdrawal_index", campaign.withdrawalCount - 1).neq("status", "not_withdrawn").abortSignal(timeout()).maybeSingle();
  if (error || !data) throw new Error("Withdrawal records are unavailable.");
  return rowOf(data);
}

/** The withdrawal a donor's part comes from (lib/server/causeV5Returns.ts), or null unless it goes back to donors. */
export async function readReturning(id: string): Promise<CauseV5WithdrawalRow | null> {
  const { data, error } = await table().select(COLUMNS).eq("id", id).eq("status", "returning").abortSignal(timeout()).maybeSingle();
  if (error) throw new Error("Withdrawal records are unavailable.");
  return data ? rowOf(data) : null;
}

/** All the cause had been given when this withdrawal was seen to land, or null for one from before that was kept. */
export async function donatedByThen({ id }: Pick<CauseV5WithdrawalRow, "id">): Promise<bigint | null> {
  const { data, error } = await table().select("donated_units::text").eq("id", id).abortSignal(timeout()).maybeSingle();
  const units: unknown = data?.donated_units;
  if (error || units !== null && !(typeof units === "string" && UNITS.test(units))) throw new Error("Withdrawal records are unavailable.");
  return units === null ? null : BigInt(units);
}

/** "Yes, I see it": the first withdrawal's address and memo are verified. Null when it has not landed or is not theirs. */
export async function markWithdrawalSeen(id: string, ownerId: string): Promise<CauseV5WithdrawalRow | null> {
  const row = await readWithdrawal(id, ownerId);
  if (row?.status !== "forwarded") return null;
  return row.seen ? row : await advance(row, { seen_at: new Date().toISOString() }) ?? readWithdrawal(id, ownerId);
}

/** What Stellar says about one saved hash; null when it could not be asked. */
export async function chainAnswer(hash: string): Promise<ChainAnswer> {
  const result = await readTransactionForReceipt(hash);
  if (!result) return null;
  if (result.status === "NOT_FOUND") return { status: "NOT_FOUND", ledgerTime: BigInt(result.latestLedgerCloseTime), oldestTime: BigInt(result.oldestLedgerCloseTime) };
  if (result.status !== "SUCCESS") return { status: "FAILED" };
  return { status: "SUCCESS", at: result.createdAt * 1000, value: result.returnValue && scValToNative(result.returnValue),
    hash: result.feeBump ? Buffer.from(TransactionBuilder.fromXDR(result.envelopeXdr.toXdr("base64"), Networks.TESTNET).hash()).toString("hex") : hash };
}

/** Horizon keeps the whole history, the RPC a few days: whether this saved payment succeeded, when, and under which hash.
 *  Null: unknown. */
async function landedOnHorizon(hash: string): Promise<{ landed: boolean; at: number; hash: string } | null> {
  try {
    const response = await fetch(`${HORIZON}/transactions/${hash}`, { cache: "no-store", redirect: "error", signal: timeout() });
    if (!response.ok) return null;
    const value = await response.json() as { hash?: unknown; successful?: unknown; created_at?: unknown; fee_bump_transaction?: { hash?: unknown } };
    if (value.hash !== hash && value.fee_bump_transaction?.hash !== hash) return null;
    const at = Date.parse(String(value.created_at));
    const outer = value.fee_bump_transaction?.hash;
    return typeof value.successful === "boolean" && at > 0 ? { landed: value.successful, at, hash: typeof outer === "string" ? outer : hash } : null;
  } catch { return null; }
}

/**
 * How a saved proof, claim or gift ended, or null while nobody can say. `raised` reads whether the contract's own figure
 * that only such a call raises is higher than just before it. The RPC forgets a hash after a few days and the contract never
 * forgets the call, but another call may have raised that figure, so then only Horizon's record of this hash counts.
 * `value` is what the contract returned, while the RPC still knows it.
 *
 * With a sponsored fee it has two hashes, the fee-bump's and its own (`innerHash`), and Stellar answers for each. It landed
 * when either one did, and it did not only when both are gone. `hash` is the one its transaction is kept under.
 */
export async function callOutcome(hash: string, maxTime: bigint, raised: () => Promise<boolean>, innerHash = hash): Promise<Outcome | null> {
  const outcome = await hashOutcome(hash, maxTime, raised);
  if (innerHash === hash || outcome?.landed) return outcome;
  const inner = await hashOutcome(innerHash, maxTime, raised);
  return inner?.landed ? inner : outcome && inner;
}

type Outcome = { landed: true; at: number; hash: string; value?: unknown } | { landed: false; at: number; value?: undefined };
async function hashOutcome(hash: string, maxTime: bigint, raised: () => Promise<boolean>): Promise<Outcome | null> {
  const answer = await chainAnswer(hash);
  if (answer?.status === "SUCCESS") return { landed: true, at: answer.at, hash: answer.hash ?? hash, value: answer.value };
  if (answer?.status === "FAILED" || neverLanded(answer, maxTime)) return { landed: false, at: 0 };
  if (!expiredUnseen(answer, maxTime)) return null;
  // Read after the hash, so the figure is at least as new as that answer.
  const higher = await raised().catch(() => null);
  return higher ? landedOnHorizon(hash) : higher === null ? null : { landed: false, at: 0 };
}

async function settleWithdraw(row: CauseV5WithdrawalRow) {
  const answer = await chainAnswer(row.withdrawHash);
  // The cause is read after the hash, so it is at least as new as the answer.
  const cause = answer === null || answer.status === "FAILED" ? null : await readCauseV5(row.campaignId).then(read => read?.campaign ?? null, () => null);
  const status = withdrawOutcome(answer, row, cause?.withdrawalCount ?? null);
  if (status === "checking") return row;
  if (status === "not_withdrawn") return advance(row, { status });
  // What donors had given by now is kept with it: should Salapi stop the cause, money that comes later has no part of this
  // withdrawal (lib/cause-v5-returns.ts). A node that does not have the withdrawal yet can't say, so the next look asks again.
  if (cause === null || cause.withdrawalCount <= row.index) return row;
  return advance(row, { status, donated_units: cause.donated.toString(), ...(answer?.status === "SUCCESS" ? { withdrawn_at: new Date(answer.at).toISOString() } : {}) });
}

/** What became of one saved payment out of a cause wallet, by `forwardOutcome`'s rules, and when it landed. */
export async function causeWalletPayment(payment: { hash: string; sequence: bigint; maxTime: bigint }, causeWallet: string): Promise<
  { status: "forwarded"; at: number } | { status: "held"; sequence: bigint } | { status: "checking" }> {
  const answer = await chainAnswer(payment.hash);
  let after: { sequence: bigint; landed: boolean | null } | null = null, at = answer?.status === "SUCCESS" ? answer.at : 0;
  if (answer?.status === "NOT_FOUND") {
    const sequence = await readAccountSequence(causeWallet).catch(() => null);
    const kept = sequence !== null && sequence >= payment.sequence ? await landedOnHorizon(payment.hash) : null;
    after = sequence === null ? null : { sequence, landed: kept?.landed ?? null };
    at = kept?.at ?? 0;
  }
  const outcome = forwardOutcome(answer, { forwardSequence: payment.sequence, forwardMaxTime: payment.maxTime }, after);
  return outcome.status === "forwarded" ? { status: "forwarded", at } : outcome.status === "held" ? outcome : { status: "checking" };
}

async function settleForward(row: CauseV5WithdrawalRow, causeWallet: string) {
  if (row.forwardHash === null || row.forwardSequence === null || row.forwardMaxTime === null) return row;
  const outcome = await causeWalletPayment({ hash: row.forwardHash, sequence: row.forwardSequence, maxTime: row.forwardMaxTime }, causeWallet);
  if (outcome.status === "checking") return row;
  return outcome.status === "held"
    ? advance(row, { status: "held", forward_sequence: outcome.sequence.toString() })
    : advance(row, { status: "forwarded", forwarded_at: new Date(outcome.at).toISOString() });
}

/** Asks Stellar what became of an open withdrawal and records the answer. It never sends anything. */
export async function settleWithdrawal(row: CauseV5WithdrawalRow, causeWallet: string): Promise<CauseV5WithdrawalRow> {
  const settled = row.status === "withdrawing" ? await settleWithdraw(row)
    : row.status === "forwarding" ? await settleForward(row, causeWallet) : row;
  return settled ?? await readWithdrawal(row.id, row.ownerId) ?? row;
}

/** Every withdrawal of a cause that landed, newest first. Throws when the saved rows and the contract do not agree. A row
 *  below the contract's own count landed (a permit fits one index), even while nobody has asked Stellar about its hash yet. */
export async function landedWithdrawals(contractId: string, campaign: Pick<CauseV5Campaign, "id" | "withdrawalCount" | "withdrawn">): Promise<CauseV5WithdrawalRow[]> {
  const rows = (await everyRow((from, to) => table().select(COLUMNS).eq("contract_id", contractId).eq("campaign_id", campaign.id.toString())
    .neq("status", "not_withdrawn").lt("withdrawal_index", campaign.withdrawalCount).order("withdrawal_index", { ascending: false }).range(from, to)
    .abortSignal(timeout()))).map(rowOf);
  if (rows.length !== campaign.withdrawalCount || rows.reduce((sum, row) => sum + row.gross, 0n) !== campaign.withdrawn)
    throw new Error("The saved withdrawals and the contract do not agree.");
  return rows;
}

/** The withdrawals donors see, newest first, or null when they can't be read whole: the page then says so instead of showing
 *  a list that leaves money out. Money that waited in the cause wallet when the cause was stopped is the donors' again,
 *  and so is every organizer fee since the last proof: the contract's `fee_held` is the sum of exactly those. */
export async function publicCauseV5Withdrawals(contractId: string, campaign: CauseV5Campaign): Promise<CauseV5PublicWithdrawal[] | null> {
  if (campaign.withdrawalCount === 0) return [];
  let unproven = campaign.frozenAt === null ? 0n : campaign.feeHeld;
  try {
    return (await landedWithdrawals(contractId, campaign)).map(row => {
      const feeReturned = unproven > 0n && row.organizer > 0n;
      if (feeReturned) unproven -= row.organizer;
      return { index: row.index, grossUnits: row.gross.toString(), arriveUnits: row.arrive.toString(),
      vaultUnits: row.vault.toString(), salapiUnits: row.salapi.toString(), organizerUnits: row.organizer.toString(),
      note: row.note, at: row.at, hash: row.withdrawHash, forwarded: row.status === "forwarded",
      ...(campaign.frozenAt !== null && row.status !== "forwarded" && row.status !== "forwarding" ? { stopped: true as const } : {}), ...(feeReturned ? { feeReturned } : {}) };
    });
  } catch { return null; }
}
