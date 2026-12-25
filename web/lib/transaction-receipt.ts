// Transaction receipts (Instawards Sprint 2 D4). Pure decoding and checks only: no RPC, database or signing here, so
// every rule is testable with fixtures. lib/server/transactionReceipts.ts does the reads and writes.
//
// A receipt is accepted only when the confirmed Testnet transaction is the exact envelope the participant reviewed:
// its hash (which commits to the Testnet passphrase), source, contract, method and arguments match the saved prepared
// envelope, and its SAC transfer events move exactly the reviewed integer amounts. An unrelated or forged hash fails.
import { Address, Asset, FeeBumpTransaction, Networks, StrKey, Transaction, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";
import { activityXlmToStroops } from "./wallet-activity.ts";

export const RECEIPT_STATUSES = ["review", "cancelled", "submitting", "pending", "confirmed", "failed", "expired"] as const;
export type ReceiptStatus = typeof RECEIPT_STATUSES[number];

const HASH = /^[a-f0-9]{64}$/;
const UNITS = /^[1-9]\d{0,38}$/;

/** One SAC transfer event, identified by its transaction, operation and event position: two events with the same ledger
 *  timestamp, amount and parties still have different identities. */
export type ReceiptTransfer = { id: string; token: string; from: string; to: string; amountUnits: string };

export type ReceiptSnapshot = {
  network: "testnet";
  hash: string;
  innerHash: string | null;
  ledger: number;
  closedAt: number;
  applicationOrder: number;
  feeChargedStroops: string;
  /** Who was charged that fee: the fee-bump's fee source (a sponsor), or the wallet itself when there was no fee bump. */
  feePayer: string;
  contractId: string;
  method: string;
  /** The call's integer return value as text (a created campaign's id), when it returned one. Null too when the result was
   *  read from Horizon, which does not keep it. */
  result: string | null;
  transfers: ReceiptTransfer[];
};

/** What the reviewed envelope was, read from the saved prepared XDR, and what it must move. */
export type ReceiptExpectation = {
  hash: string;
  source: string;
  preparedXdr: string;
  /** Every transfer that must appear, by token and recipient, with the exact integer amount it must total. */
  credits: Array<{ token: string; to: string; amountUnits: string }>;
  /** The exact total the source must send, per token. Nothing else may leave the source. */
  debits: Array<{ token: string; amountUnits: string }>;
};

export type ConfirmedTransaction = {
  status: string;
  txHash: string;
  ledger: number;
  /** Unix seconds; RPC really answers them as text. */
  createdAt: number | string;
  applicationOrder: number;
  feeBump: boolean;
  envelopeXdr: { toXdr(format: "base64"): string };
  resultXdr: xdr.TransactionResult;
  returnValue?: xdr.ScVal;
  events?: { contractEventsXdr?: xdr.ContractEvent[][] };
  /** The transfers themselves, from a source that lists them in place of its events (horizonTransaction); null if unreadable. */
  transfers?: ReceiptTransfer[] | null;
};

export type ReceiptCheck = { ok: true; snapshot: ReceiptSnapshot } | { ok: false; reason: string };

type Invocation = { contractId: string; method: string; args: string[] };

function invocationOf(tx: Transaction): Invocation | null {
  if (tx.operations.length !== 1) return null;
  const operation = tx.operations[0];
  if (operation.type !== "invokeHostFunction" || (operation.source !== undefined && operation.source !== tx.source)
    || operation.func.type !== "hostFunctionTypeInvokeContract") return null;
  const invocation = operation.func.invokeContract;
  return {
    contractId: Address.fromScAddress(invocation.contractAddress).toString(),
    method: invocation.functionName.toString(),
    args: invocation.args.map(arg => arg.toXdr("base64")),
  };
}

/** The reviewed call, read from the saved prepared envelope (unsigned; its time bounds are not checked here). */
export function preparedInvocation(preparedXdr: string, source: string): Invocation | null {
  try {
    if (typeof preparedXdr !== "string" || preparedXdr.length < 1 || preparedXdr.length > 128_000) return null;
    const tx = TransactionBuilder.fromXDR(preparedXdr, Networks.TESTNET);
    if (!(tx instanceof Transaction) || tx.source !== source) return null;
    return invocationOf(tx);
  } catch { return null; }
}

function eventAmount(data: xdr.ScVal): bigint | null {
  const value = scValToNative(data) as unknown;
  if (typeof value === "bigint") return value;
  // CAP-67: a transfer to a muxed destination carries { amount, to_muxed_id }.
  if (value && typeof value === "object" && "amount" in value && typeof (value as { amount: unknown }).amount === "bigint")
    return (value as { amount: bigint }).amount;
  return null;
}

/** The SAC transfer events of the transaction's one operation, in order, each with its own identity. */
export function transferEvents(hash: string, events: xdr.ContractEvent[][] | undefined): ReceiptTransfer[] | null {
  if (!HASH.test(hash)) return null;
  const transfers: ReceiptTransfer[] = [];
  for (const [operation, list] of (events ?? []).entries()) for (const [index, event] of list.entries()) {
    if (event.type.name !== "contract" || !event.contractId || event.body.type !== "v0") continue;
    const body = event.body.v0;
    const topics = body.topics;
    if (topics.length < 3 || topics[0].type !== "scvSymbol" || scValToNative(topics[0]) !== "transfer") continue;
    let from: string, to: string;
    try { from = Address.fromScVal(topics[1]).toString(); to = Address.fromScVal(topics[2]).toString(); }
    catch { return null; }
    const amount = eventAmount(body.data);
    if (amount === null || amount <= 0n) return null;
    transfers.push({ id: `${hash}:${operation}:${index}`, token: StrKey.encodeContract(Buffer.from(event.contractId.toBytes())),
      from, to, amountUnits: amount.toString() });
  }
  return transfers;
}

/** The same transfers as Horizon lists them on the operation, read from those events: every movement of an asset by its
 *  Stellar asset contract, or null where there was none. The last part of an id is the place in that list. */
function listedTransfers(hash: string, changes: unknown): ReceiptTransfer[] | null {
  if (changes === null) return [];
  if (!Array.isArray(changes)) return null;
  const transfers: ReceiptTransfer[] = [];
  for (const [index, change] of (changes as Record<string, string>[]).entries()) {
    if (change.type !== "transfer") continue;
    const amountUnits = activityXlmToStroops(change.amount), asset = change.asset_type === "native" ? Asset.native() : new Asset(change.asset_code, change.asset_issuer);
    if (!amountUnits || !change.from || !change.to) return null;
    transfers.push({ id: `${hash}:0:${index}`, token: asset.contractId(Networks.TESTNET), from: change.from, to: change.to, amountUnits });
  }
  return transfers;
}

/**
 * Horizon's answer about one hash (transactions/<hash>/operations?join=transactions) in the shape RPC gives, so the same
 * checks judge both. The hash is computed here from the envelope, never taken from the answer. Horizon keeps neither the
 * events nor the return value: the transfers come from its list. Null when the answer cannot be read.
 */
export function horizonTransaction(body: unknown): ConfirmedTransaction | null {
  try {
    const [operation] = (body as { _embedded: { records: Record<string, unknown>[] } })._embedded.records;
    const record = operation.transaction as Record<string, unknown>, envelope = String(record.envelope_xdr);
    const txHash = Buffer.from(TransactionBuilder.fromXDR(envelope, Networks.TESTNET).hash()).toString("hex");
    const createdAt = Date.parse(String(record.created_at)) / 1000;
    if (typeof record.successful !== "boolean" || typeof record.ledger !== "number" || !Number.isSafeInteger(createdAt)) return null;
    return {
      status: record.successful ? "SUCCESS" : "FAILED", txHash, ledger: record.ledger, createdAt,
      // A paging token holds the ledger (32 bits), the transaction's place in it (20 bits) and the operation (12 bits).
      applicationOrder: Number(BigInt(String(record.paging_token)) >> 12n & 0xfffffn),
      feeBump: !!record.fee_bump_transaction, envelopeXdr: xdr.TransactionEnvelope.fromXdr(envelope, "base64"),
      resultXdr: xdr.TransactionResult.fromXdr(String(record.result_xdr), "base64"),
      transfers: listedTransfers(txHash, operation.asset_balance_changes),
    };
  } catch { return null; }
}

/** Totals in integer units, keyed by `token|address`. */
function totals(transfers: ReceiptTransfer[], side: "from" | "to"): Map<string, bigint> {
  const sums = new Map<string, bigint>();
  for (const transfer of transfers) {
    const key = `${transfer.token}|${transfer[side]}`;
    sums.set(key, (sums.get(key) ?? 0n) + BigInt(transfer.amountUnits));
  }
  return sums;
}

function successful(result: xdr.TransactionResult, outer: Transaction | FeeBumpTransaction, inner: Transaction): boolean {
  const body = result.result;
  if (outer instanceof FeeBumpTransaction) {
    if (body.type !== "txFeeBumpInnerSuccess") return false;
    const pair = body.innerResultPair;
    return pair.result.result.type === "txSuccess"
      && Buffer.from(pair.transactionHash.toBytes()).equals(Buffer.from(inner.hash()));
  }
  return body.type === "txSuccess";
}

/** Accept a confirmed result only when it is the reviewed envelope and moved exactly the reviewed amounts. */
export function verifyConfirmedReceipt(response: ConfirmedTransaction | null, expected: ReceiptExpectation): ReceiptCheck {
  try {
    if (!response || response.status !== "SUCCESS") return { ok: false, reason: "not_confirmed" };
    if (!HASH.test(expected.hash) || response.txHash !== expected.hash) return { ok: false, reason: "hash_mismatch" };
    if (!Number.isSafeInteger(response.ledger) || response.ledger <= 0) return { ok: false, reason: "invalid_ledger" };
    const reviewed = preparedInvocation(expected.preparedXdr, expected.source);
    if (!reviewed) return { ok: false, reason: "invalid_review" };
    // Parsing with the Testnet passphrase and re-deriving the hash proves the network: the hash commits to it.
    const outer = TransactionBuilder.fromXDR(response.envelopeXdr.toXdr("base64"), Networks.TESTNET);
    if (Buffer.from(outer.hash()).toString("hex") !== expected.hash) return { ok: false, reason: "network_or_hash_mismatch" };
    if (response.feeBump !== (outer instanceof FeeBumpTransaction)) return { ok: false, reason: "fee_bump_mismatch" };
    const inner = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
    if (!(inner instanceof Transaction) || inner.source !== expected.source) return { ok: false, reason: "actor_mismatch" };
    const call = invocationOf(inner);
    if (!call || call.contractId !== reviewed.contractId || call.method !== reviewed.method
      || call.args.length !== reviewed.args.length || call.args.some((arg, index) => arg !== reviewed.args[index]))
      return { ok: false, reason: "action_mismatch" };
    if (!successful(response.resultXdr, outer, inner)) return { ok: false, reason: "not_successful" };
    const transfers = response.transfers === undefined ? transferEvents(expected.hash, response.events?.contractEventsXdr) : response.transfers;
    if (!transfers) return { ok: false, reason: "invalid_events" };
    const credited = totals(transfers, "to"), debited = totals(transfers, "from");
    for (const credit of expected.credits) {
      if (!UNITS.test(credit.amountUnits) || credited.get(`${credit.token}|${credit.to}`) !== BigInt(credit.amountUnits))
        return { ok: false, reason: "amount_mismatch" };
    }
    const debitTokens = new Set(expected.debits.map(debit => debit.token));
    for (const debit of expected.debits)
      if (!UNITS.test(debit.amountUnits) || debited.get(`${debit.token}|${expected.source}`) !== BigInt(debit.amountUnits))
        return { ok: false, reason: "amount_mismatch" };
    for (const transfer of transfers)
      if (transfer.from === expected.source && !debitTokens.has(transfer.token)) return { ok: false, reason: "unexpected_transfer" };
    const fee = response.resultXdr.feeCharged.toString();
    const returned = response.returnValue ? scValToNative(response.returnValue) as unknown : null;
    const result = typeof returned === "bigint" || (typeof returned === "number" && Number.isSafeInteger(returned)) ? String(returned) : null;
    return { ok: true, snapshot: {
      network: "testnet", hash: expected.hash,
      innerHash: outer instanceof FeeBumpTransaction ? Buffer.from(inner.hash()).toString("hex") : null,
      ledger: response.ledger, closedAt: Number(response.createdAt), applicationOrder: response.applicationOrder,
      feeChargedStroops: fee, feePayer: outer instanceof FeeBumpTransaction ? outer.feeSource : inner.source, contractId: call.contractId, method: call.method, result, transfers,
    } };
  } catch { return { ok: false, reason: "invalid_result" }; }
}

/** Who a submitted envelope charged its fee to: the fee-bump's fee source, else the transaction's source; null if unreadable. */
export function envelopeFeePayer(envelopeXdr: { toXdr(format: "base64"): string } | undefined): string | null {
  try {
    if (!envelopeXdr) return null;
    const outer = TransactionBuilder.fromXDR(envelopeXdr.toXdr("base64"), Networks.TESTNET);
    return outer instanceof FeeBumpTransaction ? outer.feeSource : outer.source;
  } catch { return null; }
}

/** Longer than any review's envelope lives (minutes): RPC must still hold this much history before the time bound. */
const ENVELOPE_HISTORY_SECONDS = 3_600;

/**
 * An envelope that RPC cannot find and whose upper time bound is already behind a closed ledger can never be included:
 * only then may its receipt become 'expired' and the wallet submit a new review. RPC forgets a transaction after about
 * seven days, so its "not found" counts only while its oldest ledger is from before the envelope existed. Any doubt (no
 * close time, a time bound still ahead, history already gone, a lookup error) keeps it unresolved.
 */
export function envelopeExpired(input: { rpcStatus: string; maxTime: number; latestLedgerCloseTime: number | null;
  oldestLedgerCloseTime: number | null }): boolean {
  return input.rpcStatus === "NOT_FOUND" && Number.isSafeInteger(input.maxTime) && input.maxTime > 0
    && typeof input.latestLedgerCloseTime === "number" && Number.isSafeInteger(input.latestLedgerCloseTime)
    && input.latestLedgerCloseTime > input.maxTime
    && typeof input.oldestLedgerCloseTime === "number" && Number.isSafeInteger(input.oldestLedgerCloseTime)
    && input.oldestLedgerCloseTime > 0 && input.oldestLedgerCloseTime <= input.maxTime - ENVELOPE_HISTORY_SECONDS;
}

/** The envelope's upper time bound in Unix seconds, read from the saved prepared XDR; null if it has none. */
export function preparedMaxTime(preparedXdr: string): number | null {
  try {
    const tx = TransactionBuilder.fromXDR(preparedXdr, Networks.TESTNET);
    const max = tx instanceof Transaction && tx.timeBounds ? Number(tx.timeBounds.maxTime) : 0;
    return Number.isSafeInteger(max) && max > 0 ? max : null;
  } catch { return null; }
}

/** Status changes a receipt may make. A confirmed, failed or expired receipt is final. */
const MOVES: Record<string, readonly ReceiptStatus[]> = {
  review: ["cancelled", "submitting"],
  submitting: ["pending", "confirmed", "failed", "expired"],
  pending: ["pending", "confirmed", "failed", "expired"],
};
export function receiptMoveAllowed(from: ReceiptStatus, to: ReceiptStatus): boolean {
  return (MOVES[from] ?? []).includes(to);
}
