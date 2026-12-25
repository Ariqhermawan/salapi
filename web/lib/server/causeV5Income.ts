import "server-only";

import { Keypair } from "@stellar/stellar-sdk";
import type { CauseV5IncomeRecords, CauseV5IncomeRow, CauseV5IncomeStatus } from "@/lib/cause-v5-income";
import { parseExchangeMemo } from "@/lib/cause-v5-money";
import { CauseV5Refusal } from "@/lib/cause-v5-withdrawal";
import { isLocalPreview } from "@/lib/local-preview";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { stoppedNow } from "@/lib/server/causeControls";
import { parsedCauseForwardPayment, prepareCauseForwardPayment } from "@/lib/server/causeForwardPayment";
import { savedAddressRefusal } from "@/lib/server/causeV5Destination";
import { organizerStepFailed } from "@/lib/server/causeV5Operations";
import { networkFeeRefused } from "@/lib/server/causeV5Request";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { readAccountSequence, signedPaymentHash, submitSignedPayment } from "@/lib/server/stellar";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import { recordWalletWithdrawalLabel } from "@/lib/server/walletActivityWithdrawal";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * An organizer's fee and tips on their way to the exchange (table cause_v5_income_sends; the rules are in
 * lib/cause-v5-income.ts). The claim itself is a cause step (app/cause-v5-actions.ts takeStep); this module saves the send
 * beside it, asks Stellar what became of both payments, and makes the second one: the Personal wallet pays the exchange
 * exactly what the contract said the claim paid.
 *
 * Every update names the status and attempt it was decided on, and a payment's hashes are saved before it is submitted, so
 * two requests at once send it once. It is sent again only when the last one provably did not land: that envelope failed or
 * expired, so the old and the new one can never both land, whatever else the Personal wallet paid in between.
 */

const TABLE = "cause_v5_income_sends";
/** bigint columns are read as text: PostgREST would send them as JSON numbers. */
const COLUMNS = "id,owner_id,wallet_address,contract_id,campaign_id::text,practice,exchange,destination,memo,status,claim_hash,"
  + "claim_max_time::text,claimed_before_units::text,claimed_at,amount_units::text,forward_attempts,forward_hash,forward_inner_hash,"
  + "forward_sequence::text,forward_max_time::text,created_at";
const STATUSES: readonly CauseV5IncomeStatus[] = ["claiming", "not_claimed", "held", "sending", "sent", "kept"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNITS = /^(?:0|[1-9]\d{0,18})$/;
const HASH = /^[a-f0-9]{64}$/;
/** ponytail: one page of one cause's sends, and its totals add up this page only; page by created_at once a cause passes it. */
const MAX_ROWS = 200;
/** How long one exchange payment stays valid. After it, an envelope nobody has seen provably never lands. */
const PAYMENT_SECONDS = 120;
/** How often Stellar is asked again for something it just confirmed, while the node that answers has not seen it yet. */
const TRIES = 4;
const PAUSE_MS = 1_000;
const pause = () => new Promise(resolve => setTimeout(resolve, PAUSE_MS));
const timeout = () => AbortSignal.timeout(4_000);

function table() {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error("Fee and tips records are unavailable.");
  return createSupabaseAdmin().from(TABLE);
}

/** One stored row, or an error: a row this app cannot read exactly is never guessed at. */
function rowOf(value: unknown): CauseV5IncomeRow {
  const row = value as Record<string, unknown>;
  const text = (key: string, pattern?: RegExp) => {
    const field = row[key];
    if (typeof field !== "string" || pattern && !pattern.test(field)) throw new Error("A saved fee and tips payment could not be read.");
    return field;
  };
  const units = (key: string) => BigInt(text(key, UNITS));
  const optional = (key: string) => row[key] === null ? null : units(key);
  const status = STATUSES.find(known => known === row.status);
  const at = Date.parse(text(row.claimed_at === null ? "created_at" : "claimed_at"));
  if (!status || typeof row.forward_attempts !== "number" || typeof row.practice !== "boolean" || !(at > 0)
    || row.exchange !== "binance" && row.exchange !== "other") throw new Error("A saved fee and tips payment could not be read.");
  return {
    id: text("id", UUID), ownerId: text("owner_id", UUID), walletAddress: text("wallet_address"), contractId: text("contract_id"),
    campaignId: units("campaign_id"), exchange: row.exchange, destination: text("destination"), memo: text("memo"), practice: row.practice, status,
    claimHash: text("claim_hash", HASH), claimMaxTime: units("claim_max_time"), claimedBefore: units("claimed_before_units"), amount: optional("amount_units"),
    forwardAttempts: row.forward_attempts, forwardHash: row.forward_hash === null ? null : text("forward_hash", HASH),
    forwardInnerHash: row.forward_inner_hash === null ? null : text("forward_inner_hash", HASH),
    forwardSequence: optional("forward_sequence"), forwardMaxTime: optional("forward_max_time"), at,
  };
}

/** This organizer's sends of one cause, newest first. Throws when they cannot be read; "no_table" before the migration. */
export async function readIncomeSends(ownerId: string, contractId: string, campaignId: bigint): Promise<NonNullable<CauseV5IncomeRecords>> {
  const { data, error } = await table().select(COLUMNS).eq("owner_id", ownerId).eq("contract_id", contractId).eq("campaign_id", campaignId.toString())
    .order("created_at", { ascending: false }).limit(MAX_ROWS).abortSignal(timeout());
  if (error && ["PGRST205", "42P01"].includes(error.code)) return "no_table";
  if (error || !Array.isArray(data)) throw new Error("Fee and tips records are unavailable.");
  return (data as unknown[]).map(rowOf);
}

/** One send of this organizer, or null. */
export async function readIncomeSend(id: string, ownerId: string): Promise<CauseV5IncomeRow | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await table().select(COLUMNS).eq("id", id).eq("owner_id", ownerId).abortSignal(timeout()).maybeSingle();
  if (error) throw new Error("Fee and tips records are unavailable.");
  return data ? rowOf(data) : null;
}

export type NewIncomeSend = Pick<CauseV5IncomeRow, "ownerId" | "walletAddress" | "contractId" | "campaignId" | "exchange" | "destination" | "memo"
  | "practice" | "claimHash" | "claimMaxTime" | "claimedBefore"> & { claimInnerHash: string };

/** Saves a send before its claim is submitted. Null when the cause already has an open one: then nothing may be submitted. */
export async function saveIncomeSend(row: NewIncomeSend): Promise<CauseV5IncomeRow | null> {
  const { data, error } = await table().insert({
    owner_id: row.ownerId, wallet_address: row.walletAddress, contract_id: row.contractId, campaign_id: row.campaignId.toString(),
    practice: row.practice, exchange: row.exchange, destination: row.destination, memo: row.memo, claim_hash: row.claimHash,
    claim_inner_hash: row.claimInnerHash, claim_max_time: row.claimMaxTime.toString(), claimed_before_units: row.claimedBefore.toString(),
  }).select(COLUMNS).single();
  if (error?.code === "23505") return null;
  if (error) throw new Error("The fee and tips payment could not be saved. Nothing was sent.");
  return rowOf(data);
}

/** Moves a row on from exactly the status and attempt it was read with. Null when another request moved it first. */
async function advance(row: CauseV5IncomeRow, change: Record<string, unknown>): Promise<CauseV5IncomeRow | null> {
  const { data, error } = await table().update({ ...change, updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("owner_id", row.ownerId).eq("status", row.status).eq("forward_attempts", row.forwardAttempts)
    .select(COLUMNS).maybeSingle();
  if (error) throw new Error("The fee and tips payment could not be saved.");
  return data ? rowOf(data) : null;
}

/** The row after `change`, or as another request left it. */
const moved = async (row: CauseV5IncomeRow, change: Record<string, unknown>) =>
  await advance(row, change) ?? await readIncomeSend(row.id, row.ownerId) ?? row;

/** Records how the claim ended. `paid` is what the contract returned: only that is ever sent on. */
export function closeClaim(row: CauseV5IncomeRow, outcome: { landed: boolean; at: number; value?: unknown }): Promise<CauseV5IncomeRow> {
  if (!outcome.landed) return moved(row, { status: "not_claimed" });
  const paid = typeof outcome.value === "bigint" && outcome.value > 0n ? outcome.value.toString() : null;
  // It landed, and nobody can say any more what it paid: the money stays in the Personal wallet instead of a guess.
  return moved(row, { status: paid === null ? "kept" : "held", amount_units: paid, claimed_at: new Date(outcome.at).toISOString() });
}

async function settleOnce(row: CauseV5IncomeRow): Promise<CauseV5IncomeRow> {
  if (row.status === "claiming") {
    const outcome = await callOutcome(row.claimHash, row.claimMaxTime, async () => {
      const read = await readCauseV5(row.campaignId);
      if (!read) throw new Error("The cause could not be read.");
      return read.campaign.incomeClaimed > row.claimedBefore;
    });
    if (outcome) return closeClaim(row, outcome);
    // A later claim raised that figure too, once this one was on record as failed. That record then tells it.
    return await organizerStepFailed(row.contractId, row.claimHash) ? closeClaim(row, { landed: false, at: 0 }) : row;
  }
  const { forwardHash, forwardInnerHash, forwardMaxTime, forwardSequence } = row;
  if (row.status !== "sending" || forwardHash === null || forwardInnerHash === null || forwardMaxTime === null || forwardSequence === null) return row;
  // The Personal wallet pays other things too, so a used number says nothing about this payment: only its own hashes do.
  // ponytail: a payment first looked up again after the RPC forgot it, whose number something else used and that Horizon
  // answers 404 for, stays "sending". The migration's header says how the owner frees it.
  const outcome = await callOutcome(forwardHash, forwardMaxTime, async () => await readAccountSequence(row.walletAddress) >= forwardSequence, forwardInnerHash);
  if (!outcome) return row;
  if (!outcome.landed) return moved(row, { status: "held" });
  // Activity then calls it a withdrawal, as one made from Home. It is only a label, so failing to save it changes nothing.
  await recordWalletWithdrawalLabel({ ownerId: row.ownerId, walletAddress: row.walletAddress, hash: outcome.hash });
  return moved(row, { status: "sent", forwarded_at: new Date(outcome.at).toISOString() });
}

/** Asks Stellar what became of an open send and records the answer. It never sends anything. `landed`: Stellar already
 *  confirmed the payment, so a node that has not seen it yet is asked again for a few seconds. */
export async function settleIncomeSend(row: CauseV5IncomeRow, landed = false): Promise<CauseV5IncomeRow> {
  for (let tries = landed ? TRIES : 1; ; tries--) {
    const now = await settleOnce(row);
    if (now.status !== row.status || tries <= 1) return now;
    await pause();
  }
}

/** Whether the node that answers has seen the Personal wallet's payment number `sequence`: the next one is built on it. */
async function seenSequence(address: string, sequence: bigint): Promise<boolean> {
  for (let tries = TRIES; tries > 0; tries--) {
    if (await readAccountSequence(address) >= sequence) return true;
    if (tries > 1) await pause();
  }
  return false;
}

/** Refuses what the exchange can't take now. Unless the claim `justLanded`, the money has been in Personal for a while, so
 *  whether it is still there is read too: a payment it cannot cover would only fail. */
export async function requireIncomeReady(row: CauseV5IncomeRow, causeWallet: string, justLanded = false): Promise<void> {
  const refusal = await savedAddressRefusal({ exchange: row.exchange, address: row.destination, memo: row.memo }, [row.walletAddress, causeWallet], row.amount ?? 0n);
  if (refusal) throw new CauseV5Refusal(refusal);
  if (justLanded) return;
  const account = await readTestnetAccount(row.walletAddress);
  if (!account || row.amount === null || BigInt(testnetUsdcBalance(account).balanceUnits) < row.amount) throw new CauseV5Refusal("not_in_personal");
}

/**
 * Pays the exchange once from a `held` row: exactly the amount the claim paid, to the address and memo the organizer
 * approved, signed by their own Personal wallet. Returns the row as it stands afterwards. `claimSequence`: the claim landed
 * a moment ago under that number.
 */
export async function sendIncome(row: CauseV5IncomeRow, causeWallet: string, claimSequence?: bigint): Promise<CauseV5IncomeRow> {
  const memo = parseExchangeMemo(row.memo);
  if (row.status !== "held" || row.amount === null || memo.type === "invalid") return row;
  await requireIncomeReady(row, causeWallet, claimSequence !== undefined);
  if (claimSequence !== undefined && !await seenSequence(row.walletAddress, claimSequence)) return row;
  const signer = await getAuthenticatedSigner(row.ownerId);
  if (signer.publicKey !== row.walletAddress) throw new CauseV5Refusal("not_owner");
  const payment = { source: row.walletAddress, destination: row.destination, amountStroops: row.amount, memo };
  const prepared = await prepareCauseForwardPayment({ ...payment, maxTimeSeconds: PAYMENT_SECONDS });
  const transaction = parsedCauseForwardPayment(prepared.xdr, { ...payment, hash: prepared.hash });
  transaction.sign(Keypair.fromSecret(signer.secret));
  const saved = await advance(row, { status: "sending", forward_attempts: row.forwardAttempts + 1, forward_hash: signedPaymentHash(transaction),
    forward_inner_hash: prepared.hash, forward_sequence: prepared.sequence, forward_max_time: prepared.maxTime });
  // Another request saved its own payment first: that one is sent, and this one never is.
  if (!saved) return await readIncomeSend(row.id, row.ownerId) ?? row;
  // Last of all, as sendCauseForward does (lib/server/causeWallet.ts): an admin may have held the cause while it was signed.
  const stopped = await stoppedNow(row.contractId, row.campaignId);
  if (stopped) { await moved(saved, { status: "held" }); throw new CauseV5Refusal(stopped); }
  const sent = await submitSignedPayment(transaction);
  if (sent.ok || sent.hash) return settleIncomeSend(saved, sent.ok);
  // Without a hash it never left (the sponsor refused the fee, say), so the money waits again at once.
  const back = await moved(saved, { status: "held" });
  if (networkFeeRefused(sent.error)) throw new CauseV5Refusal("network_fee");
  return back;
}

/** Leaves the money of a `held` send in the Personal wallet, for good. Null when it is not waiting any more. */
export async function keepIncome(row: CauseV5IncomeRow): Promise<CauseV5IncomeRow | null> {
  return row.status === "held" ? advance(row, { status: "kept" }) : null;
}
