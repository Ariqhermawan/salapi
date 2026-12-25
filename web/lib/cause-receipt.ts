// D4 receipts for cause money (donations, withdrawals, releases, claims, refunds, and the payments that send a withdrawal
// on). Pure: lib/server/causeReceipts.ts does the reads and the writes, lib/receipt-export.ts makes the report.
//
// Every such payment is saved with its hash before it is submitted. Here a saved row becomes one CausePayment, and
// `checkCausePayment` says whether what Horizon Testnet shows under that hash is exactly that payment: the very envelope
// saved (its hash commits to the Testnet passphrase), its signer, contract, method, cause and integer amounts, and token
// movements that agree to the unit, fees included. Only a settled row is judged. A check never changes a row's status.
import { Address, FeeBumpTransaction, Networks, Transaction, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { causeV1DonationSplit } from "./cause-v1-money.ts";
import { parseExchangeMemo } from "./cause-v5-money.ts";
import { neverLanded, type CauseV5WithdrawalStatus } from "./cause-v5-withdrawal.ts";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact } from "./usdc.ts";

/** One deployed cause contract. `v2` pays the organizer fee in the release, `v4` lets it be claimed apart, `v5` withdraws
 *  any time. `vault` and `salapi` are the two addresses its 1% and 1% go to, fixed when it was deployed. */
export type CauseContract = { family: "v2" | "v4" | "v5"; asset: "XLM" | "USDC"; vault: string; salapi: string };

type Move = { from: string; to: string; units: bigint };
type Fees = { platformFeeUnits: string; organizerFeeUnits: string };
/** What the transaction must be: a contract call or a plain payment, by whom, and what it must move. */
type Expected = { source: string; moved: (moves: Move[]) => boolean; /** The fees this row states follow the contract's own rule. */ feesAgree: boolean;
  /** The fees these movements paid, for a payment whose row does not state them (a release). */ feesOf?: (moves: Move[]) => Fees } & (
  | { contract: string; methods: string[]; /** The first arguments of the call, each with the reason it is told apart by. */ args: [string, unknown][] }
  | { destination: string; units: bigint; memo: string });

export type CausePayment = {
  receiptId: string; ownerId: string; wallet: string; recipient: string; status: string; asset: string;
  action: "donate" | "withdraw" | "release" | "claim" | "refund" | "forward";
  /** What this payment moved for whoever made it, tips and fees included. Blank when the row does not say. */
  amountUnits: string;
  /** Fees this row states, blank when it states none: Salapi's (two parts of 1%) and the organizer's. */
  platformFeeUnits: string; organizerFeeUnits: string;
  /** Those fees were only agreed here: a gift to a cause made before Cause v5 states what its release would pay, and a refund
   *  gives them back. */
  feesLater: boolean;
  maxFeeStroops: string; hash: string; createdAt: string; updatedAt: string;
  /** Null when the row does not state enough to be compared. */
  expected: Expected | null;
};

export type CauseCheck = {
  result: "matched" | "mismatch" | "not_successful";
  reason: string | null;
  ledger: number | null;
  feeChargedStroops: string | null;
  feePayer: string | null;
  /** What a matched release paid, null for every other payment: those say it on their row. */
  platformFeeUnits: string | null; organizerFeeUnits: string | null;
};

/** The operations Horizon keeps under a hash (join=transactions), or that it has none, with the close times (seconds) of the
 *  newest and the oldest ledger it answers for. */
export type HorizonAnswer = { operations: unknown[] } | { newest: bigint; oldest: bigint };

type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const text = (value: unknown) => typeof value === "string" ? value : "";
const units = (value: unknown) => typeof value === "string" && /^(0|[1-9]\d{0,37})$/.test(value) ? BigInt(value) : null;
const sum = (...values: (bigint | null)[]) => values.reduce((total, value) => total === null || value === null ? null : total + value, 0n);
const shown = (value: bigint | null) => value === null ? "" : value.toString();

/** Exactly these transfers and no other: several between the same two addresses count together, a zero one never happens. */
const exactly = (...wanted: [from: string, to: string, units: bigint][]) => {
  const totals = (moves: Move[]) => {
    const pairs = new Map<string, bigint>();
    for (const { from, to, units } of moves) if (units !== 0n) pairs.set(`${from} ${to}`, (pairs.get(`${from} ${to}`) ?? 0n) + units);
    return [...pairs].map(([pair, total]) => `${pair} ${total}`).sort().join();
  };
  const want = totals(wanted.map(([from, to, units]) => ({ from, to, units })));
  return (moves: Move[]) => totals(moves) === want;
};

/** One row of cause_campaign_v2_operations: a donation, release, claim or refund. */
export function operationPayment(row: Row, cause: CauseContract): CausePayment {
  const wallet = text(row.wallet_address), contract = text(row.contract_id), id = units(row.campaign_id);
  const payload = object(row.payload), receipt = object(row.receipt), saved = units(row.amount_stroops);
  const { vault, salapi, family } = cause, v5 = family === "v5";
  const payment = {
    receiptId: text(row.operation_id), ownerId: text(row.owner_id), wallet, recipient: wallet, status: text(row.status), asset: cause.asset,
    action: "claim" as CausePayment["action"], amountUnits: shown(saved), platformFeeUnits: "", organizerFeeUnits: "", feesLater: false, maxFeeStroops: text(row.fee_stroops),
    hash: text(row.transaction_hash), createdAt: text(row.created_at), updatedAt: text(row.updated_at),
  };
  const call = (methods: string[], args: [string, unknown][], moved: Expected["moved"] | null, feesAgree = true, feesOf?: Expected["feesOf"]): Expected | null =>
    id === null || saved === null || saved === 0n || !moved ? null : { source: wallet, contract, methods, args: [["campaign", id], ...args], moved, feesAgree, feesOf };

  if (row.action === "donate" && v5) {
    // The gift alone is the row's amount. The tip leaves the wallet with it: 1% and 1% at once, the rest held for the organizer.
    // The gift itself pays its fees when it is withdrawn.
    const tip = units(payload.tipUnits), total = sum(saved, tip), [toVault, toSalapi] = [units(receipt.tipVaultStroops), units(receipt.tipSalapiStroops)];
    const onGift = sum(units(receipt.vaultFeeStroops), units(receipt.salapiFeeStroops)), organizer = units(receipt.organizerFeeStroops);
    return { ...payment, action: "donate", recipient: contract, amountUnits: shown(total),
      platformFeeUnits: shown(sum(onGift, toVault, toSalapi)), organizerFeeUnits: shown(organizer),
      expected: call(["donate"], [["actor", wallet], ["amount", saved], ["tip", tip]], total === null || toVault === null || toSalapi === null ? null
        : exactly([wallet, contract, total - toVault - toSalapi], [wallet, vault, toVault], [wallet, salapi, toSalapi]), onGift === 0n && organizer === 0n) };
  }
  if (row.action === "donate") {
    const split = object(payload.split), fees = { vault: units(split.vault), salapi: units(split.salapi), organizer: units(split.organizer) };
    return { ...payment, action: "donate", recipient: contract, platformFeeUnits: shown(sum(fees.vault, fees.salapi)), organizerFeeUnits: shown(fees.organizer), feesLater: true,
      // The whole gift goes to the contract, which keeps the fees until the release: they can only be held to its own rule.
      expected: call(["donate"], [["actor", wallet], ["amount", saved]], exactly([wallet, contract, saved ?? 0n]), splitAgrees(saved, payload.organizerFeeBps, fees)) };
  }
  if (row.action === "release") {
    const beneficiary = text(receipt.beneficiary) || text(object(payload.snapshot).beneficiary), total = (moves: Move[]) => moves.reduce((all, move) => all + move.units, 0n);
    // Its fees are not on the row, so they are read from what it moved. The organizer is often the beneficiary too: their fee
    // is 5% at most, so of what does not go to Salapi the largest transfer is the cause's money and the rest is the fee.
    const feesOf = (moves: Move[]): Fees => {
      const others = moves.filter(move => move.to !== vault && move.to !== salapi), most = others.reduce((top, move) => move.units > top ? move.units : top, 0n);
      return { platformFeeUnits: shown(total(moves) - total(others)), organizerFeeUnits: shown(total(others) - most) };
    };
    return { ...payment, action: "release", recipient: beneficiary,
      // What it moved adds up to the row, only to the addresses the contract may pay, in two equal parts to Salapi's.
      expected: call([payload.kycMode === "testnet_waiver" ? "release_testnet" : "release"], [], moves => total(moves) === saved
        && moves.every(move => move.from === contract && [vault, salapi, beneficiary, ...(family === "v2" ? [wallet] : [])].includes(move.to))
        && moves.some(move => move.to === beneficiary)
        && moves.some(one => one.to === vault && moves.some(other => other !== one && other.to === salapi && other.units === one.units)), true, feesOf) };
  }
  if (row.action === "refund") {
    // What a v5 refund pays is known only once it is confirmed: the cause may have been stopped since the review.
    const [paid, toVault, toSalapi] = [receipt.payoutUnits, receipt.vaultUnits, receipt.salapiUnits].map(units);
    return { ...payment, action: "refund", ...(v5 && paid !== null && { amountUnits: shown(paid) }), platformFeeUnits: v5 ? shown(sum(toVault, toSalapi)) : "",
      expected: call(["refund"], [["actor", wallet]], !v5 ? exactly([contract, wallet, saved ?? 0n]) : paid === null || toVault === null || toSalapi === null ? null
        : exactly([contract, wallet, paid], [contract, vault, toVault], [contract, salapi, toSalapi])) };
  }
  // A v5 claim pays fees its withdrawals already state, and tips. An earlier cause's pays the organizer's fee of one stage.
  return { ...payment, organizerFeeUnits: v5 ? "" : shown(saved), expected: call([v5 ? "claim_income" : "claim_fee"], v5 ? [] : [["stage", payload.stageIndex]], exactly([contract, wallet, saved ?? 0n])) };
}

/** Do the fees a gift was saved with follow the contract's own rounding? */
function splitAgrees(gross: bigint | null, organizerFeeBps: unknown, fees: { vault: bigint | null; salapi: bigint | null; organizer: bigint | null }): boolean {
  try {
    const rule = causeV1DonationSplit(gross ?? 0n, organizerFeeBps as number);
    return rule.vault === fees.vault && rule.salapi === fees.salapi && rule.organizer === fees.organizer;
  } catch { return false; }
}

/** What each status says about the contract's withdraw, by the only list of them: once the contract has paid, the withdrawal
 *  itself is settled, whatever happens to the payment after it. A status that is not here is still open. */
export const WITHDRAWAL_SETTLED: Record<Exclude<CauseV5WithdrawalStatus, "withdrawing">, "confirmed" | "failed"> =
  { not_withdrawn: "failed", held: "confirmed", forwarding: "confirmed", forwarded: "confirmed", returning: "confirmed" };

/** One row of cause_v5_withdrawals: the contract pays the cause wallet, and later (`forwardPayment`) that pays the exchange. */
export function withdrawalPayment(row: Row, cause: CauseContract, causeWallet: string): CausePayment {
  const wallet = text(row.wallet_address), contract = text(row.contract_id), id = units(row.campaign_id);
  const [gross, arrive, vault, salapi, organizer] = [row.gross_units, row.arrive_units, row.vault_units, row.salapi_units, row.organizer_units].map(units);
  return {
    receiptId: text(row.id), ownerId: text(row.owner_id), wallet, recipient: causeWallet, asset: cause.asset, action: "withdraw",
    status: (WITHDRAWAL_SETTLED as Record<string, string>)[text(row.status)] ?? "pending",
    amountUnits: shown(gross), platformFeeUnits: shown(sum(vault, salapi)), organizerFeeUnits: shown(organizer), feesLater: false, maxFeeStroops: "",
    hash: text(row.withdraw_hash), createdAt: text(row.created_at), updatedAt: text(row.updated_at),
    expected: id === null || gross === null || arrive === null || vault === null || salapi === null || !causeWallet ? null : {
      source: wallet, contract, methods: ["withdraw"], args: [["campaign", id], ["amount", gross], ["note", row.note]],
      // The organizer's fee stays in the contract as income: it is what is left of the gross.
      feesAgree: sum(arrive, vault, salapi, organizer) === gross,
      moved: exactly([contract, causeWallet, arrive], [contract, cause.vault, vault], [contract, cause.salapi, salapi]) },
  };
}

/** The plain payment that sends a withdrawal (from the cause wallet) or claimed income (from the organizer's own wallet) to
 *  the exchange. Null while no such payment is the current one. */
export function forwardPayment(row: Row, cause: CauseContract, source: string): CausePayment | null {
  const status = ({ forwarding: "pending", sending: "pending", forwarded: "confirmed", sent: "confirmed" } as Record<string, string>)[text(row.status)];
  if (!status || !text(row.forward_hash)) return null;
  const amount = units(row.arrive_units ?? row.amount_units), destination = text(row.destination);
  return {
    receiptId: text(row.id), ownerId: text(row.owner_id), wallet: source, recipient: destination, status, asset: cause.asset, action: "forward",
    amountUnits: shown(amount), platformFeeUnits: "", organizerFeeUnits: "", feesLater: false, maxFeeStroops: "", hash: text(row.forward_hash),
    createdAt: text(row.created_at), updatedAt: text(row.updated_at),
    expected: !source || amount === null ? null : { source, destination, units: amount, memo: text(row.memo), moved: () => true, feesAgree: true },
  };
}

const hex = (transaction: Transaction | FeeBumpTransaction) => Buffer.from(transaction.hash()).toString("hex");
function transactionOf(envelope: unknown): Transaction | FeeBumpTransaction {
  if (typeof envelope !== "string") throw new Error("Horizon did not return the transaction.");
  return TransactionBuilder.fromXDR(envelope, Networks.TESTNET);
}
const innerOf = (transaction: Transaction | FeeBumpTransaction) => transaction instanceof FeeBumpTransaction ? transaction.innerTransaction : transaction;

/** Every token this operation moved, as Horizon lists it. Null when anything but whole units of the cause's asset moved. */
function movesOf(operation: Row, asset: string): Move[] | null {
  const moves = (Array.isArray(operation.asset_balance_changes) ? operation.asset_balance_changes : []).map(value => {
    const change = object(value), amount = usdcToUnitsExact(change.amount);
    const right = asset === "XLM" ? change.asset_type === "native" : change.asset_code === STELLAR_TESTNET_USDC.code && change.asset_issuer === STELLAR_TESTNET_USDC.issuer;
    return change.type === "transfer" && right && amount !== null ? { from: text(change.from), to: text(change.to), units: amount } : null;
  });
  return moves.includes(null) ? null : moves as Move[];
}

/** The first thing in which a successful transaction is not the saved payment, or null when it is. */
function difference(payment: CausePayment, transaction: Transaction, operation: Row): string | null {
  const { expected } = payment;
  if (!expected) return "row_incomplete";
  if (transaction.source !== expected.source) return "actor";
  const [act] = transaction.operations;
  if (transaction.operations.length !== 1 || act.source !== undefined && act.source !== transaction.source) return "operation";
  if ("destination" in expected) {
    if (act.type !== "payment") return "operation";
    if (act.destination !== expected.destination) return "recipient";
    if (act.asset.code !== STELLAR_TESTNET_USDC.code || act.asset.issuer !== STELLAR_TESTNET_USDC.issuer || payment.asset !== "USDC") return "asset";
    if (usdcToUnitsExact(act.amount) !== expected.units) return "amount";
    const memo = parseExchangeMemo(expected.memo), { type, value } = transaction.memo;
    // The SDK reads a text memo back as bytes.
    const sent = value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : String(value);
    return type === memo.type && (memo.type === "none" || "value" in memo && sent === String(memo.value)) ? null : "memo";
  }
  if (act.type !== "invokeHostFunction" || act.func.type !== "hostFunctionTypeInvokeContract") return "operation";
  const call = act.func.invokeContract;
  if (Address.fromScAddress(call.contractAddress).toString() !== expected.contract) return "contract";
  if (!expected.methods.includes(call.functionName.toString())) return "method";
  const wrong = expected.args.find(([, value], at) => !call.args[at] || scValToNative(call.args[at]) !== value);
  if (wrong) return wrong[0];
  if (!expected.feesAgree) return "fees";
  const moves = movesOf(operation, payment.asset);
  return !moves ? "asset" : expected.moved(moves) ? null : "movements";
}

/** The payment as it was reviewed: the hash of the transaction the wallet signed, which a sponsor may have wrapped in a
 *  fee-bump with a hash of its own, and its last valid second. */
export type SavedEnvelope = { innerHash: string; maxTime: bigint };
export function savedEnvelope(xdr: unknown): SavedEnvelope | null {
  try {
    const inner = innerOf(transactionOf(xdr));
    return { innerHash: hex(inner), maxTime: BigInt(inner.timeBounds?.maxTime ?? 0) };
  } catch { return null; }
}

/** Horizon's newest ledger and its answer about one hash can come from two nodes, one of them behind the other. A verdict is
 *  kept for ever, so "not there" counts only this long after the last second the payment could have landed. */
export const MISSING_AFTER_SECONDS = 3_600n;

/**
 * What Stellar shows for a settled payment, or null when nothing can be said yet: the row is still open, or Horizon does not
 * hold every ledger in which the payment could have landed. An answer that cannot be read throws, and nothing is recorded.
 */
export function checkCausePayment(payment: CausePayment, envelope: SavedEnvelope | null, answer: HorizonAnswer): CauseCheck | null {
  if (payment.status !== "confirmed" && payment.status !== "failed") return null;
  const failed = payment.status === "failed", noFees = { platformFeeUnits: null, organizerFeeUnits: null };
  const nothing = { ledger: null, feeChargedStroops: null, feePayer: null, ...noFees };
  if (!envelope) return { result: "mismatch", reason: "saved_envelope", ...nothing };
  if ("newest" in answer) {
    if (envelope.maxTime <= 0n || answer.newest < envelope.maxTime + MISSING_AFTER_SECONDS || !neverLanded({ status: "NOT_FOUND", ledgerTime: answer.newest, oldestTime: answer.oldest }, envelope.maxTime)) return null;
    return failed ? { result: "matched", reason: "never_landed", ...nothing } : { result: "not_successful", reason: "not_on_stellar", ...nothing };
  }

  const operation = object(answer.operations[0]), record = object(operation.transaction);
  const outer = transactionOf(record.envelope_xdr), inner = innerOf(outer), charged = String(record.fee_charged);
  if (typeof record.successful !== "boolean" || typeof record.ledger !== "number" || !/^\d{1,18}$/.test(charged)) throw new Error("Horizon did not return the transaction.");
  const facts = { ledger: record.ledger, feeChargedStroops: charged, feePayer: outer instanceof FeeBumpTransaction ? outer.feeSource : outer.source, ...noFees };
  // The hash is computed here with the Testnet passphrase, never taken from the answer.
  if (hex(inner) !== envelope.innerHash) return { result: "mismatch", reason: "envelope", ...facts };
  if (!record.successful) return failed ? { result: "matched", reason: "failed_on_stellar", ...facts } : { result: "not_successful", reason: "failed_on_stellar", ...facts };
  if (failed) return { result: "mismatch", reason: "landed", ...facts };
  if (hex(outer) !== payment.hash) return { result: "mismatch", reason: "hash", ...facts };
  const reason = answer.operations.length === 1 ? difference(payment, inner, operation) : "operation";
  if (reason) return { result: "mismatch", reason, ...facts };
  return { result: "matched", reason, ...facts, ...payment.expected?.feesOf?.(movesOf(operation, payment.asset) ?? []) };
}
