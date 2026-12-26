import "server-only";

import { Keypair } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { RAMP_CURRENCIES, RAMP_OPEN_STAGES, type RampCurrency, type RampKind, type RampOrder, type RampProblem, type RampStage } from "@/lib/ramp";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { parsedCauseForwardPayment, prepareCauseForwardPayment } from "@/lib/server/causeForwardPayment";
import { networkFeeRefused } from "@/lib/server/causeV5Request";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { readOrder, type PartnerAnswer, type PartnerReturn, type RampSigner } from "@/lib/server/rampAnchor";
import { rampPhase, rampShownTo } from "@/lib/server/rampRollout";
import { forgetReads } from "@/lib/server/shortReadCache";
import { HORIZON, readAccountSequence, signedPaymentHash, submitSignedPayment } from "@/lib/server/stellar";
import { loadCustodialSigner } from "@/lib/server/userWallet";
import { recordWalletWithdrawalLabel } from "@/lib/server/walletActivityWithdrawal";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { publicTransaction } from "@/lib/wallet-activity";

/*
 * Orders of Add money and Withdraw (table ramp_orders; the stages are in lib/ramp.ts, the steps the database allows in
 * supabase/migrations/20261224140000_ramp_orders.sql). app/ramp-actions.ts starts and approves them; this module keeps the
 * rows, asks the partner and Stellar what became of one (settleRampOrder), and makes the one payment of a withdrawal.
 *
 * Every update names the status and attempt it was decided on, and a payment's hashes are saved before it is submitted, so
 * two requests at once pay once. It is paid again only when the last payment provably did not land. A deposit is done only
 * when Stellar shows the USDC in this wallet; the partner's word is not enough.
 */

const TABLE = "ramp_orders";
const PARTNER = "testanchor";
/** bigint columns are read as text: PostgREST would send them as JSON numbers. */
const COLUMNS = "id,owner_id,wallet_address,kind,partner_order_id,currency,method,pay_units::text,fee_units::text,get_units::text,status,memo,"
  + "partner_account,pay_by,transaction_hash,payment_inner_hash,payment_sequence::text,payment_max_time::text,payment_attempts,sent_at,completed_at,created_at";
const STAGES: readonly RampStage[] = [...RAMP_OPEN_STAGES, "done", "cancelled", "expired", "failed"];
/** As the database writes it, so one order never has two spellings. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isOrderId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const UNITS = /^(?:0|[1-9]\d{0,18})$/;
const HASH = /^[a-f0-9]{64}$/;

const MINUTE = 60_000;
/** An order the partner never took on ends after this: its form is dead by then, so it can never move money. */
const STARTED_MS = 10 * MINUTE;
/** ponytail: an order the partner took on and then forgot (its Testnet is wiped now and then) stops blocking new ones after
 *  a day. Money that still came later shows in Activity as received. */
const GIVE_UP_MS = 24 * 60 * MINUTE;
/** A withdrawal is paid within this long after the partner's form was sent; the partner itself waits 30 minutes. */
export const PAY_WITHIN_MS = 25 * MINUTE;
/** How long one payment stays valid. After it, an envelope nobody has seen provably never lands. */
const PAYMENT_SECONDS = 120;
/** The scheduled look starts no more orders after this: with the partner down each one waits for its time-outs. */
const SETTLE_ALL_MS = 25_000;
/** Less than this before `payBy` is too late to start a payment. */
const LAST_PAYMENT_MS = 30_000;
const PREPARE_MS = 10_000;
/** How long an ended order's page waits for the partner: less than the page itself waits (lib/ui/useRampOrder.ts). */
const RETURN_MS = 6_000;
/** The partner's payout can miss its own figure by a few units (it counts in floats). */
const CREDIT_SLACK = 10n;
const timeout = () => AbortSignal.timeout(4_000);

export type RampRow = {
  id: string; ownerId: string; walletAddress: string; kind: RampKind; partnerOrderId: string | null; currency: RampCurrency; method: string;
  payUnits: bigint; feeUnits: bigint | null; getUnits: bigint | null; status: RampStage; memo: string | null; partnerAccount: string | null;
  payBy: number | null; hash: string | null; innerHash: string | null; sequence: bigint | null; maxTime: bigint | null; attempts: number; sentAt: string | null;
  completedAt: string | null; createdAt: string;
};

/** The database does not have the table yet: the feature answers "off". */
export class RampTableMissing extends Error {}

function table() {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error("Orders are unavailable.");
  return createSupabaseAdmin().from(TABLE);
}

function check(error: { code: string } | null): void {
  if (error && NO_TABLE.has(error.code)) throw new RampTableMissing("The orders table is missing.");
  if (error) throw new Error("Orders are unavailable.");
}

/** One stored row, or an error: a row this app cannot read exactly is never guessed at. */
function rowOf(value: unknown): RampRow {
  const row = value as Record<string, unknown>;
  const unreadable = () => new Error("A saved order could not be read.");
  const text = (key: string, pattern?: RegExp) => {
    const field = row[key];
    if (typeof field !== "string" || pattern && !pattern.test(field)) throw unreadable();
    return field;
  };
  const maybe = <T,>(key: string, read: (key: string) => T) => row[key] === null ? null : read(key);
  const units = (key: string) => BigInt(text(key, UNITS));
  const time = (key: string) => { const at = text(key); if (!(Date.parse(at) > 0)) throw unreadable(); return at; };
  const status = STAGES.find(known => known === row.status), currency = RAMP_CURRENCIES.find(known => known === row.currency);
  if (!status || !currency || typeof row.payment_attempts !== "number" || row.kind !== "deposit" && row.kind !== "withdraw") throw unreadable();
  const payBy = maybe("pay_by", time);
  return {
    id: text("id", UUID), ownerId: text("owner_id", UUID), walletAddress: text("wallet_address"), kind: row.kind, currency, status,
    partnerOrderId: maybe("partner_order_id", text), method: text("method"), payUnits: units("pay_units"), feeUnits: maybe("fee_units", units),
    getUnits: maybe("get_units", units), memo: maybe("memo", text), partnerAccount: maybe("partner_account", text),
    payBy: payBy === null ? null : Date.parse(payBy), hash: maybe("transaction_hash", key => text(key, HASH)), innerHash: maybe("payment_inner_hash", key => text(key, HASH)),
    sequence: maybe("payment_sequence", units), maxTime: maybe("payment_max_time", units), attempts: row.payment_attempts,
    sentAt: maybe("sent_at", time), completedAt: maybe("completed_at", time), createdAt: time("created_at"),
  };
}

/** A withdrawal that failed after its USDC reached the partner. */
const lostAtPartner = (row: RampRow) => row.kind === "withdraw" && row.status === "failed" && row.sentAt !== null;

/** An order as its owner's screens see it. A payment that never landed shows no transaction. Whether lost USDC came back is
 *  `unknown` here: only readReturn() asks. */
export function rampOrderOf(row: RampRow): RampOrder {
  const landed = row.kind === "deposit" || row.sentAt !== null || row.status === "sending";
  return {
    id: row.id, kind: row.kind, stage: row.status === "review" && row.payBy !== null && row.payBy <= Date.now() ? "expired" : row.status,
    currency: row.currency, method: row.method, payUnits: row.payUnits.toString(), feeUnits: row.feeUnits?.toString() ?? null,
    getUnits: row.getUnits?.toString() ?? null, partnerOrderId: row.partnerOrderId, transactionHash: landed ? row.hash : null,
    createdAt: row.createdAt, completedAt: row.completedAt, payBy: row.payBy === null ? null : new Date(row.payBy).toISOString(),
    ...(lostAtPartner(row) ? { returned: "unknown" as const } : {}),
  };
}

// ── Rows ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** One order of this person, or null. */
export async function readRampOrder(id: string, ownerId: string): Promise<RampRow | null> {
  if (!isOrderId(id)) return null;
  const { data, error } = await table().select(COLUMNS).eq("id", id).eq("owner_id", ownerId).abortSignal(timeout()).maybeSingle();
  check(error);
  return data ? rowOf(data) : null;
}

/** This person's newest orders, newest first. */
export async function readRampOrders(ownerId: string, limit = 60): Promise<RampRow[]> {
  const { data, error } = await table().select(COLUMNS).eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(limit).abortSignal(timeout());
  check(error);
  if (!Array.isArray(data)) throw new Error("Orders are unavailable.");
  return (data as unknown[]).map(rowOf);
}

/** This person's open orders: at most one of each kind. */
export async function readOpenRampOrders(ownerId: string): Promise<RampRow[]> {
  const { data, error } = await table().select(COLUMNS).eq("owner_id", ownerId).in("status", [...RAMP_OPEN_STAGES]).abortSignal(timeout());
  check(error);
  if (!Array.isArray(data)) throw new Error("Orders are unavailable.");
  return (data as unknown[]).map(rowOf);
}

/** This person's withdrawals that failed after their USDC left in this last while, newest first. */
export async function readLostWithdrawals(ownerId: string, withinMs: number, limit = 60): Promise<RampRow[]> {
  const { data, error } = await table().select(COLUMNS).eq("owner_id", ownerId).eq("kind", "withdraw").eq("status", "failed")
    .gte("sent_at", new Date(Date.now() - withinMs).toISOString()).order("sent_at", { ascending: false }).limit(limit).abortSignal(timeout());
  check(error);
  if (!Array.isArray(data)) throw new Error("Orders are unavailable.");
  return (data as unknown[]).map(rowOf);
}

/** Every order of everyone, newest first, for the admin panel (lib/server/adminRamp.ts). */
export async function readEveryRampOrder(): Promise<RampRow[]> {
  // ponytail: all rows, 500 at a time; let the database add up the totals once there are tens of thousands.
  for (const rows: RampRow[] = []; ;) {
    const { data, error } = await table().select(COLUMNS).order("created_at", { ascending: false }).order("id").range(rows.length, rows.length + 499).abortSignal(timeout());
    check(error);
    if (!Array.isArray(data)) throw new Error("Orders are unavailable.");
    rows.push(...(data as unknown[]).map(rowOf));
    if (data.length < 500) return rows;
  }
}

export const isOpen = (row: Pick<RampRow, "status">) => RAMP_OPEN_STAGES.includes(row.status);

/** Saves a new order, under the id its screen asked with, before the partner hears of it. Null when that id is taken or this
 *  person already has an open one of that kind. */
export async function saveRampOrder(order: Pick<RampRow, "id" | "ownerId" | "walletAddress" | "kind" | "currency" | "method" | "payUnits" | "memo">): Promise<RampRow | null> {
  const { data, error } = await table().insert({
    id: order.id, owner_id: order.ownerId, wallet_address: order.walletAddress, kind: order.kind, partner: PARTNER, currency: order.currency,
    method: order.method, pay_units: order.payUnits.toString(), memo: order.memo,
  }).select(COLUMNS).single();
  if (error?.code === "23505") return null;
  check(error);
  forgetReads(`ramp:${order.ownerId}:`);
  return rowOf(data);
}

/** Moves a row on from exactly the status, partner order and attempt it was read with. Null when another request moved it first. */
export async function advanceRampOrder(row: RampRow, change: Record<string, unknown>): Promise<RampRow | null> {
  const same = table().update({ ...change, updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("owner_id", row.ownerId).eq("status", row.status).eq("payment_attempts", row.attempts);
  const { data, error } = await (row.partnerOrderId === null ? same.is("partner_order_id", null) : same.eq("partner_order_id", row.partnerOrderId))
    .select(COLUMNS).maybeSingle();
  check(error);
  forgetReads(`ramp:${row.ownerId}:`);
  return data ? rowOf(data) : null;
}

/** The row after `change`, or as another request left it. */
export const moveRampOrder = async (row: RampRow, change: Record<string, unknown>) =>
  await advanceRampOrder(row, change) ?? await readRampOrder(row.id, row.ownerId) ?? row;

/** Whether giving this order up can never leave money on its way. */
export const canCancel = (row: RampRow) =>
  row.status === "review" || row.status === "started" && (row.kind === "withdraw" || row.partnerOrderId === null);

// ── What became of an order ──────────────────────────────────────────────────────────────────────────────────────

/** The wallet this order is for, opened by the server itself: a poll and the scheduled job ask without a new review. */
const signerOf = (row: RampRow): RampSigner => ({ address: row.walletAddress, secret: async () => {
  const stored = await loadCustodialSigner(row.ownerId);
  if (!stored.ok || stored.signer.publicKey !== row.walletAddress) throw new Error("This wallet's key is not here.");
  return stored.signer.secret;
} });

/** The USDC this transaction put in the order's wallet, read from Stellar. Null until Stellar shows exactly one such payment
 *  of what the partner said it is, and never more than the order was for. The partner names the transaction, so one from
 *  before `since` does not count. */
async function arrived(row: RampRow, hash: string, said: bigint, since: number): Promise<{ units: bigint; from: string; memo: string | null } | null> {
  try {
    const response = await fetch(`${HORIZON}/transactions/${hash}/operations?join=transactions&limit=20`, { cache: "no-store", redirect: "error", signal: timeout() });
    if (!response.ok) return null;
    const body = await response.json() as { _embedded?: { records?: unknown } };
    const read = publicTransaction(body._embedded?.records, hash);
    if (!read || Date.parse(read.createdAt) < since) return null;
    const paid = read.moves.filter(move => move.asset.code === "USDC" && move.to === row.walletAddress && move.from !== row.walletAddress);
    if (paid.length !== 1) return null;
    const units = BigInt(paid[0].amountStroops), off = units - said;
    return units <= row.payUnits && off <= CREDIT_SLACK && off >= -CREDIT_SLACK ? { units, from: paid[0].from, memo: read.memo } : null;
  } catch { return null; }
}

/** A deposit's payout. Without the partner's figure any transfer would fit, so none does. */
const credited = async (row: RampRow, hash: string) =>
  row.getUnits === null ? null : arrived(row, hash, row.getUnits, Date.parse(row.createdAt) - MINUTE);

/** The USDC of a withdrawal that came back, as Stellar shows it, or null while it does not. Only a payment with this order's
 *  own memo counts: a partner sends USDC back with the memo it came with (SEP-24, no `refund_memo` is asked for), and nothing
 *  else ties a payment to this order, so a friend's transfer or another order's return never passes for it. */
async function cameBack(row: RampRow, sentAt: string, payment: PartnerReturn) {
  const back = await arrived(row, payment.hash, payment.units, Date.parse(sentAt));
  return back && row.memo !== null && back.memo === row.memo ? { units: back.units.toString(), transactionHash: payment.hash } : null;
}

/**
 * What came back of a withdrawal that failed after its USDC left (RampOrder["returned"]): `unknown` when nobody could say in
 * time, or when the partner says it sent the USDC back and Stellar does not show it. `paid`: the partner paid it out after
 * all, too late for the order to change. Undefined for every other order.
 * ponytail: asked again on every look, because ramp_orders has no column for a return. The admin panel and the daily digest
 * therefore still count the order as unfinished; store it once the table can hold it.
 */
export async function readReturn(row: RampRow): Promise<RampOrder["returned"] | "paid"> {
  const { partnerOrderId, sentAt } = row;
  if (!lostAtPartner(row) || sentAt === null) return undefined;
  if (partnerOrderId === null) return "unknown";
  const look = async () => {
    const answer = await readOrder(signerOf(row), row.kind, partnerOrderId);
    if (answer === null) return "unknown";
    if (answer.state === "completed") return "paid";
    return answer.state !== "returned" ? null : answer.payment && await cameBack(row, sentAt, answer.payment) || "unknown";
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([look().catch(() => "unknown" as const), new Promise<"unknown">(resolve => { timer = setTimeout(() => resolve("unknown"), RETURN_MS); })])
    .finally(() => clearTimeout(timer));
}

/** Asks Stellar what became of the saved payment. */
async function settlePayment(row: RampRow): Promise<RampRow> {
  const { hash, innerHash, maxTime, sequence } = row;
  if (hash === null || innerHash === null || maxTime === null || sequence === null) return row;
  // The wallet pays other things too, so a used number says nothing about this payment: only its own hashes do.
  const outcome = await callOutcome(hash, maxTime, async () => await readAccountSequence(row.walletAddress) >= sequence, innerHash);
  if (!outcome) return row;
  if (!outcome.landed) return moveRampOrder(row, { status: row.payBy !== null && row.payBy > Date.now() ? "review" : "failed" });
  // Activity then calls it a withdrawal. It is only a label, so failing to save it changes nothing.
  await recordWalletWithdrawalLabel({ ownerId: row.ownerId, walletAddress: row.walletAddress, hash: outcome.hash });
  // From here the order shows the hash Stellar keeps it under: that is the one an explorer opens.
  return moveRampOrder(row, { status: "sent", sent_at: new Date(outcome.at).toISOString(), transaction_hash: outcome.hash });
}

const done = { status: "done" } as const, failed = { status: "failed" } as const, expired = { status: "expired" } as const;
const figures = (answer: { figures: { feeUnits: bigint; getUnits: bigint } }) =>
  ({ fee_units: answer.figures.feeUnits.toString(), get_units: answer.figures.getUnits.toString() });

async function settleDeposit(row: RampRow, answer: PartnerAnswer | null, age: number): Promise<RampRow> {
  if (answer?.state === "refused") return moveRampOrder(row, failed);
  if (row.status === "started") {
    if (answer?.state === "incomplete") return age > STARTED_MS ? moveRampOrder(row, expired) : row;
    // The partner's figures are kept only when they are about the amount this person approved.
    if (answer) return moveRampOrder(row, { status: "processing", ...(answer.figures?.payUnits === row.payUnits ? figures({ figures: answer.figures }) : {}) });
  } else if (answer && "figures" in answer) {
    if (row.getUnits === null && answer.figures?.payUnits === row.payUnits) row = await moveRampOrder(row, figures({ figures: answer.figures }));
    // Another look may have finished it in between.
    if (row.status !== "processing") return row;
    const paid = answer.state === "completed" && answer.hash !== null && await credited(row, answer.hash);
    if (paid) return moveRampOrder(row, { ...done, transaction_hash: answer.hash, get_units: paid.units.toString(), partner_account: paid.from, completed_at: new Date().toISOString() });
  }
  return age > GIVE_UP_MS ? moveRampOrder(row, failed) : row;
}

async function settleWithdrawal(row: RampRow, answer: PartnerAnswer | null, age: number): Promise<RampRow> {
  if (row.status === "sent") {
    if (answer?.state === "completed") return moveRampOrder(row, { ...done, completed_at: new Date().toISOString() });
    // The USDC is with the partner, so only a clear end counts: that it failed, or that it sent USDC back, all or a part.
    // Either is `failed`, where the team sees it with its number, and readReturn() then says what Stellar shows of a
    // return. An `unusable` answer is no end.
    const over = answer?.state === "refused" || answer?.state === "returned";
    return over || Date.now() - Date.parse(row.sentAt ?? row.createdAt) > GIVE_UP_MS ? moveRampOrder(row, failed) : row;
  }
  if (answer?.state === "refused" || answer?.state === "unusable" || answer?.state === "returned") return moveRampOrder(row, failed);
  if (row.payBy === null || row.payBy <= Date.now() || answer?.state === "incomplete" && age > STARTED_MS) return moveRampOrder(row, expired);
  if (answer?.state !== "payable") return row;
  // It is about another amount than the person asked for: never offered for approval.
  if (answer.figures.payUnits !== row.payUnits) return moveRampOrder(row, failed);
  return moveRampOrder(row, { status: "review", ...figures(answer), memo: answer.memo, partner_account: answer.account });
}

async function settleOnce(row: RampRow): Promise<RampRow> {
  if (!isOpen(row)) return row;
  if (row.status === "sending") return settlePayment(row);
  if (row.status === "review") return row.payBy === null || row.payBy <= Date.now() ? moveRampOrder(row, expired) : row;
  const age = Date.now() - Date.parse(row.createdAt);
  if (row.partnerOrderId === null) return age > STARTED_MS ? moveRampOrder(row, expired) : row;
  // Silence says nothing about the money: the order waits, and only its own time limits move it on.
  const answer = await readOrder(signerOf(row), row.kind, row.partnerOrderId).catch(() => null);
  return row.kind === "deposit" ? settleDeposit(row, answer, age) : settleWithdrawal(row, answer, age);
}

/** Asks the partner and Stellar what became of an open order and records it. It never sends anything. */
export async function settleRampOrder(row: RampRow): Promise<RampRow> {
  let now = row;
  // One look can carry an order over a few stages at once: a deposit that finished before anybody asked, say.
  for (let steps = 0; steps < 3; steps++) {
    const next = await settleOnce(now);
    if (next.status === now.status) return next;
    now = next;
  }
  return now;
}

/** The scheduled look at every open order (app/api/cron/transaction-receipts), so one settles when nobody has it open. It
 *  runs whatever SALAPI_RAMP says, and never sends money. */
export async function settleOpenRampOrders(limit: number): Promise<{ ok: boolean; checked: number; changed: number }> {
  const report = { ok: true, checked: 0, changed: 0 }, start = Date.now();
  try {
    // ponytail: the longest unasked first and at most `limit` a run, so with more open orders each waits a few runs.
    const { data, error } = await table().select(COLUMNS).in("status", [...RAMP_OPEN_STAGES]).order("updated_at", { ascending: true }).limit(limit).abortSignal(timeout());
    check(error);
    const rows = ((data ?? []) as unknown[]).map(rowOf);
    for (let at = 0; at < rows.length && Date.now() - start < SETTLE_ALL_MS; at += 5) await Promise.all(rows.slice(at, at + 5).map(async row => {
      report.checked++;
      try {
        // To the back of the line first: an order that stays as it is, or can't be asked about, never hides the ones after it.
        const turn = await advanceRampOrder(row, {});
        if (turn && (await settleRampOrder(turn)).status !== row.status) report.changed++;
      }
      catch { report.ok = false; }
    }));
  } catch (error) { if (!(error instanceof RampTableMissing)) report.ok = false; }
  return report;
}

/** Whether money of an order may still be on its way in or out: then the wallet's key must stay. That is also so while nobody
 *  can say whether a failed withdrawal's USDC came back, for a day after it left at most. Throws when unknown. */
export async function rampOrderUnderWay(ownerId: string): Promise<boolean> {
  try {
    if ((await readOpenRampOrders(ownerId)).some(row => ["processing", "sending", "sent"].includes(row.status)
      || row.status === "started" && row.kind === "deposit")) return true;
    // Read after the open ones: an order that fails in between is seen as one or the other.
    return (await Promise.all((await readLostWithdrawals(ownerId, GIVE_UP_MS)).map(readReturn))).includes("unknown");
  } catch (error) { if (error instanceof RampTableMissing) return false; throw error; }
}

// ── The one payment of a withdrawal ──────────────────────────────────────────────────────────────────────────────

/** Whether there is still time to pay this order. */
export const payable = (row: RampRow) => row.status === "review" && row.payBy !== null && row.payBy - Date.now() >= LAST_PAYMENT_MS;

/**
 * Pays the partner once from a `review` row: exactly the amount and memo the person approved, signed by their own wallet.
 * `refused`: nothing was sent, and why. Otherwise the row as it stands afterwards; it may still be `sending`.
 */
export async function payRampOrder(row: RampRow, secret: string): Promise<{ row: RampRow; refused?: "fee" | "unavailable" }> {
  if (!payable(row) || row.payBy === null || row.partnerAccount === null || row.memo === null) return { row, refused: "unavailable" };
  const payment = { source: row.walletAddress, destination: row.partnerAccount, amountStroops: row.payUnits, memo: { type: "id" as const, value: BigInt(row.memo) } };
  // Some seconds are kept back for the reads before the envelope is built, and its own time is checked again after them.
  const left = row.payBy - PREPARE_MS - Date.now(), seconds = (left - left % 1000) / 1000;
  const prepared = await prepareCauseForwardPayment({ ...payment, maxTimeSeconds: seconds < PAYMENT_SECONDS ? seconds : PAYMENT_SECONDS });
  if (BigInt(prepared.maxTime) * 1000n > BigInt(row.payBy)) return { row, refused: "unavailable" };
  const transaction = parsedCauseForwardPayment(prepared.xdr, { ...payment, hash: prepared.hash });
  transaction.sign(Keypair.fromSecret(secret));
  let hash: string;
  try { hash = signedPaymentHash(transaction); }
  catch (error) {
    if (error instanceof Error && networkFeeRefused(error.message)) return { row, refused: "fee" };
    throw error;
  }
  const saved = await advanceRampOrder(row, { status: "sending", payment_attempts: row.attempts + 1, transaction_hash: hash,
    payment_inner_hash: prepared.hash, payment_sequence: prepared.sequence, payment_max_time: prepared.maxTime });
  // Another request saved its own payment first, or the order was cancelled: that one stands, and this one is never sent.
  if (!saved) return { row: await readRampOrder(row.id, row.ownerId) ?? row };
  const sent = await submitSignedPayment(transaction);
  // From here a failure to read or save says nothing about the money: the saved hash is asked again later.
  if (sent.ok || sent.hash) return { row: await settleRampOrder(saved).catch(() => saved) };
  // Without a hash it never left (the sponsor refused the fee, say), so the order waits for approval again.
  return { row: await moveRampOrder(saved, { status: "review" }).catch(() => saved), refused: networkFeeRefused(sent.error) ? "fee" : "unavailable" };
}

// ── Who asks ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The signed-in person this feature is open to, or why not. */
export async function rampViewer(): Promise<{ ok: true; ownerId: string; address: string } | { ok: false; problem: Extract<RampProblem, "off" | "signin" | "unavailable"> }> {
  if (rampPhase() === "off") return { ok: false, problem: "off" };
  const wallet = await readAccountWallet();
  if (!wallet.ok) return { ok: false, problem: wallet.code === "guest" ? "signin" : "unavailable" };
  return rampShownTo(wallet.ownerId) ? wallet : { ok: false, problem: "off" };
}
