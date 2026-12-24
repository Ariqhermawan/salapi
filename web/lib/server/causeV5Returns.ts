import "server-only";

import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { OUTSIDE, outsideBefore, returnParts, type CauseGift } from "@/lib/cause-v5-returns";
import type { CauseV5Return } from "@/lib/cause-v5-view";
import { EXPIRY_MARGIN_SECONDS, type CauseV5WithdrawalRow } from "@/lib/cause-v5-withdrawal";
import { isLocalPreview } from "@/lib/local-preview";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { donorTotal, savedUnits } from "@/lib/server/causeV5Gifts";
import { causeWalletPayment, donatedByThen, everyRow, landedWithdrawals, lastWithdrawal, readReturning, settleWithdrawal, startReturn } from "@/lib/server/causeV5Withdrawals";
import { HORIZON } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * When Salapi stops a cause, a withdrawal whose money is still in the cause's own wallet goes back to the donors whose money
 * it took, never to the exchange (Ariq, 23 and 24 Dec 2026). The parts are worked out once (lib/cause-v5-returns.ts), saved
 * together, and never change. A donor then takes theirs from the cause's page, so one who can't hold USDC yet just waits.
 *
 * A payment's hashes are saved before it is submitted, an outcome nobody saw is looked up and never sent again, and one is
 * paid at a time: they share the cause wallet's numbers. The trigger of 20261224130000 refuses every other step.
 */

const TABLE = "cause_v5_returns";
const COLUMNS = "id,withdrawal_id,wallet_address,units::text,status,attempts,payment_hash,payment_sequence::text,payment_max_time::text,paid_at";
const HASH = /^[a-f0-9]{64}$/;
const timeout = () => AbortSignal.timeout(4_000);
/** How many hashes Horizon is asked about at the same time. */
const AT_ONCE = 40;

export type CauseV5Part = {
  id: string; withdrawalId: string;
  /** Null: gifts Salapi has no record of. Nobody can take that part here. */
  wallet: string | null;
  units: bigint; status: "waiting" | "paying" | "paid"; attempts: number; hash: string | null;
  /** While `waiting`: the number its next payment must use, as in a held withdrawal. */
  sequence: bigint | null;
  maxTime: bigint | null;
  /** Milliseconds: when it was paid, else 0. */
  at: number;
};

function table() {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error("The saved returns are unavailable.");
  return createSupabaseAdmin().from(TABLE);
}

/** One stored row, or an error: a row this app cannot read exactly is never guessed at. */
function partOf(value: unknown): CauseV5Part {
  const row = value as Record<string, unknown>, unreadable = () => { throw new Error("A saved return could not be read."); };
  const optional = (field: unknown) => field === null ? null : savedUnits(field);
  if (typeof row.id !== "string" || typeof row.withdrawal_id !== "string" || typeof row.attempts !== "number") return unreadable();
  if (row.status !== "waiting" && row.status !== "paying" && row.status !== "paid") return unreadable();
  if (row.wallet_address !== null && typeof row.wallet_address !== "string" || row.payment_hash !== null && !HASH.test(String(row.payment_hash))) return unreadable();
  return { id: row.id, withdrawalId: row.withdrawal_id, wallet: row.wallet_address, units: savedUnits(row.units), status: row.status, attempts: row.attempts,
    hash: row.payment_hash as string | null, sequence: optional(row.payment_sequence), maxTime: optional(row.payment_max_time),
    at: row.paid_at === null ? 0 : Date.parse(String(row.paid_at)) };
}

async function onePart(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<CauseV5Part | null> {
  const { data, error } = await query;
  if (error) throw new Error("The saved returns are unavailable.");
  return data ? partOf(data) : null;
}

export const readPart = (id: string) => onePart(table().select(COLUMNS).eq("id", id).abortSignal(timeout()).maybeSingle());

// ── Whose money it is ────────────────────────────────────────────────────────────────────────────────────────────────

async function horizon(path: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(`${HORIZON}${path}`, { cache: "no-store", redirect: "error", signal: timeout() });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Stellar's history could not be read.");
  return await response.json() as Record<string, unknown>;
}

/** Where each of these payments stands in Stellar's one history, which Horizon keeps whole; null for one that never landed.
 *  ponytail: one request per gift, of the 3,600 an hour Horizon allows one address; page the contract's events past that. */
async function ordersOf(hashes: string[]): Promise<Map<string, bigint | null>> {
  const orders = new Map<string, bigint | null>();
  for (let from = 0; from < hashes.length; from += AT_ONCE) await Promise.all(hashes.slice(from, from + AT_ONCE).map(async hash => {
    const found = await horizon(`/transactions/${hash}`);
    if (!found) { orders.set(hash, null); return; }
    const known = found.hash === hash || (found.fee_bump_transaction as { hash?: unknown } | undefined)?.hash === hash;
    if (!known || typeof found.successful !== "boolean" || !/^[1-9]\d{0,18}$/.test(String(found.paging_token))) throw new Error("Stellar's history could not be read.");
    orders.set(hash, found.successful ? BigInt(String(found.paging_token)) : null);
  }));
  return orders;
}

/** Every saved gift to this cause that did not fail, whoever's. The database keeps those of a donor who deleted their account
 *  apart, as they go (20261224130000). Asked for in that order, one that moves in between is read twice, never missed. */
async function savedGifts(contractId: string, campaignId: bigint): Promise<Record<string, unknown>[]> {
  const rows = (from: string) => createSupabaseAdmin().from(from).select("wallet_address,transaction_hash,amount_stroops,status")
    .eq("contract_id", contractId).eq("campaign_id", campaignId.toString()).neq("status", "failed");
  const theirs = await everyRow((from, to) => rows("cause_campaign_v2_operations").eq("action", "donate").order("operation_id").range(from, to).abortSignal(timeout())) as Record<string, unknown>[];
  const left = await everyRow((from, to) => rows("cause_v5_left_gifts").order("transaction_hash").range(from, to).abortSignal(timeout())) as Record<string, unknown>[];
  return [...new Map([...theirs, ...left].map(gift => [String(gift.transaction_hash), gift])).values()];
}

/** Works out every donor's part of a stopped withdrawal and saves them all, once. Throws while any figure can't be read or
 *  does not agree with the contract: nothing is saved then, and the next reader tries again. */
async function saveParts(contractId: string, campaign: CauseV5Campaign, withdrawal: CauseV5WithdrawalRow): Promise<void> {
  const newest = Date.parse(String((await horizon("/"))?.history_latest_ledger_closed_at));
  // No gift or withdrawal comes after the stop, so a history that passed it holds every one of them.
  if (campaign.frozenAt === null || !(newest > 0) || BigInt(newest) / 1000n <= campaign.frozenAt + EXPIRY_MARGIN_SECONDS) throw new Error("Stellar's history does not cover the stop yet.");
  const [landedOuts, saved, then] = await Promise.all([landedWithdrawals(contractId, campaign), savedGifts(contractId, campaign.id), donatedByThen(withdrawal)]);
  const orders = await ordersOf([...landedOuts.map(out => out.withdrawHash), ...saved.map(gift => String(gift.transaction_hash))]);
  const landed = (hash: string) => {
    const order = orders.get(hash);
    if (!order) throw new Error("Stellar has no record of a saved payment.");
    return order;
  };
  const gifts = saved.flatMap((gift): CauseGift[] => {
    const hash = String(gift.transaction_hash);
    // One whose outcome nobody recorded counts if it landed.
    if (gift.status !== "confirmed" && orders.get(hash) === null) return [];
    return [{ donor: String(gift.wallet_address), amount: savedUnits(gift.amount_stroops), order: landed(hash) }];
  });
  const outs = landedOuts.map(out => ({ gross: out.gross, order: landed(out.withdrawHash) }));
  const parts = returnParts({ gifts, outs, outside: outsideBefore({ gifts, outs, donated: campaign.donated, then }), arrive: withdrawal.arrive });
  // From this step on the money can only go back. A request that stops right after it leaves the parts to the next reader.
  if (withdrawal.status !== "returning") await startReturn(withdrawal);
  const { error } = await table().insert([...parts].map(([wallet, units]) => ({ withdrawal_id: withdrawal.id, wallet_address: wallet === OUTSIDE ? null : wallet, units: units.toString() })));
  // Another reader saved the same parts in the same moment.
  if (error && error.code !== "23505") throw new Error("The returns could not be saved.");
}

/** This donor's part of the withdrawal Salapi stopped, with its last payment asked about, or null when they have none. It
 *  never sends anything. Throws while it can't be known, also before the table exists. */
export async function donorPart({ contractId, campaign }: { contractId: string; campaign: CauseV5Campaign }, donor: string): Promise<CauseV5Part | null> {
  if (campaign.frozenAt === null || campaign.withdrawalCount === 0) return null;
  let withdrawal = await lastWithdrawal(contractId, campaign);
  if (withdrawal.status === "forwarded") return null;
  const mine = () => onePart(table().select(COLUMNS).eq("withdrawal_id", withdrawal.id).eq("wallet_address", donor).abortSignal(timeout()).maybeSingle());
  const saved = async () => {
    const { data, error } = await table().select("id").eq("withdrawal_id", withdrawal.id).limit(1).abortSignal(timeout());
    if (error || !Array.isArray(data)) throw new Error("The saved returns are unavailable.");
    return data.length > 0;
  };
  if (withdrawal.status !== "returning" || !await saved()) {
    if (await donorTotal(contractId, campaign.id, donor) === 0n) return null;
    withdrawal = await settleWithdrawal(withdrawal, campaign.causeWallet);
    if (withdrawal.status === "forwarded") return null;
    if (withdrawal.status !== "held" && withdrawal.status !== "returning") throw new Error("The last withdrawal has no known outcome yet.");
    await saveParts(contractId, campaign, withdrawal);
  }
  const part = await mine();
  return part && settlePart(part, campaign.causeWallet);
}

export const returnView = (part: CauseV5Part): CauseV5Return => ({ units: part.units.toString(),
  state: part.status === "paid" ? "confirmed" : part.status === "paying" ? "checking" : "waiting", hash: part.status === "waiting" ? null : part.hash, at: part.at });

// ── Paying it ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Moves a part on from exactly the status and attempt it was read with. Null when another request moved it first. */
async function advance(part: CauseV5Part, change: Record<string, unknown>): Promise<CauseV5Part | null> {
  const { data, error } = await table().update({ ...change, updated_at: new Date().toISOString() })
    .eq("id", part.id).eq("status", part.status).eq("attempts", part.attempts).select(COLUMNS).maybeSingle();
  // The database's own rules: this wallet is paying another donor, or that number was used in the meantime.
  if (error?.code === "23505" || error?.code === "P0001") return null;
  if (error) throw new Error("The return could not be saved.");
  return data ? partOf(data) : null;
}

/** Records a signed payment to a donor BEFORE it is submitted. Null when nothing may be submitted. */
export function savePartPayment(part: CauseV5Part, payment: { hash: string; innerHash: string; sequence: string; maxTime: string }) {
  return advance(part, { status: "paying", attempts: part.attempts + 1, payment_hash: payment.hash, payment_inner_hash: payment.innerHash,
    payment_sequence: payment.sequence, payment_max_time: payment.maxTime });
}

/** A saved payment that never left: this part waits again at once, and the next one uses the number this was built on. */
export function partNeverLeft(part: CauseV5Part) {
  return advance(part, { status: "waiting" });
}

/** Asks Stellar what became of a payment to a donor and records the answer. It never sends anything. */
export async function settlePart(part: CauseV5Part, causeWallet: string): Promise<CauseV5Part> {
  if (part.status !== "paying" || part.hash === null || part.sequence === null || part.maxTime === null) return part;
  const outcome = await causeWalletPayment({ hash: part.hash, sequence: part.sequence, maxTime: part.maxTime }, causeWallet);
  if (outcome.status === "checking") return part;
  return await advance(part, outcome.status === "held" ? { status: "waiting", payment_sequence: outcome.sequence.toString() }
    : { status: "paid", paid_at: new Date(outcome.at).toISOString() }) ?? await readPart(part.id) ?? part;
}

/** Whether another donor of this withdrawal is being paid right now, once Stellar was asked. */
export async function anotherIsPaid(part: CauseV5Part, causeWallet: string): Promise<boolean> {
  const other = await onePart(table().select(COLUMNS).eq("withdrawal_id", part.withdrawalId).eq("status", "paying").neq("id", part.id).abortSignal(timeout()).maybeSingle());
  return other !== null && (await settlePart(other, causeWallet)).status === "paying";
}

/** The wallet that pays a withdrawal back: the one saved for its own contract and cause, as lib/server/causeWallet.ts signs
 *  with. The contract in use now may be a newer one. */
async function walletOf({ ownerId, contractId, campaignId }: CauseV5WithdrawalRow): Promise<string> {
  const { data, error } = await createSupabaseAdmin().from("cause_wallets").select("public_key").eq("owner_id", ownerId)
    .eq("contract_id", contractId).eq("campaign_id", campaignId.toString()).abortSignal(timeout()).maybeSingle();
  if (error || typeof data?.public_key !== "string") throw new Error("The cause wallet is unavailable.");
  return data.public_key;
}

/** Whether a payment back to this wallet can still land, once Stellar was asked. Throws while that can't be known. */
export async function returnUnderWay(wallet: string): Promise<boolean> {
  const { data, error } = await table().select(COLUMNS).eq("wallet_address", wallet).eq("status", "paying").abortSignal(timeout());
  if (error && NO_TABLE.has(error.code)) return false;
  if (error || !Array.isArray(data)) throw new Error("The saved returns are unavailable.");
  for (const part of data.map(partOf)) {
    const withdrawal = await readReturning(part.withdrawalId);
    if (!withdrawal || (await settlePart(part, await walletOf(withdrawal))).status === "paying") return true;
  }
  return false;
}

/** The number the next payment out of this cause wallet must use, or null when the next free one is right. */
export async function nextNumber(withdrawal: CauseV5WithdrawalRow): Promise<bigint | null> {
  // Paid sorts before waiting: the number of a payment that landed is used, that of one that never did is not.
  const { data, error } = await table().select(COLUMNS).eq("withdrawal_id", withdrawal.id).not("payment_sequence", "is", null)
    .order("payment_sequence", { ascending: false }).order("status").limit(1).abortSignal(timeout());
  if (error || !Array.isArray(data)) throw new Error("The saved returns are unavailable.");
  const last = data.length ? partOf(data[0]) : null;
  return last?.sequence ? last.sequence + (last.status === "paid" ? 1n : 0n) : withdrawal.forwardSequence;
}
