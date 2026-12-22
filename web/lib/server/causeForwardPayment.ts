import "server-only";

import {
  Asset, BASE_FEE, Memo, MuxedAccount, Networks, Operation, rpc, StrKey, Transaction, TransactionBuilder,
} from "@stellar/stellar-sdk";
import type { ExchangeMemo } from "@/lib/cause-v5-money";
import { isLocalPreview } from "@/lib/local-preview";
import { RPC_URL } from "@/lib/server/stellar";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";

/*
 * The exchange forward of a Cause v5 withdrawal (owner decisions 20 Dec 2026): exactly ONE classic Circle USDC payment
 * from the cause wallet to the organizer's exchange deposit address, with the exchange's memo. Exchanges credit classic
 * payments with memos, not contract transfers. No Salapi fee operation: the contract took its fees before the money
 * reached the cause wallet. Amounts are USDC stroops (7 decimals) as bigint.
 *
 * Built unsigned. The signer (lib/server/causeWallet.ts) signs only what parsedCauseForwardPayment accepts for
 * a confirmed withdrawal row. The inner transaction is a plain classic Transaction with a G source, fee BASE_FEE and one
 * operation, so stellar.ts's submitUserSigned can wrap it in the sponsor's fee-bump like any user write; while fees are
 * sponsored the network then also knows it by the fee-bump's hash, which that path reports as `hash` beside `innerHash`.
 */

/** A memo the exchange gave: none, MEMO_ID (u64) or MEMO_TEXT (1 to 28 UTF-8 bytes). parseExchangeMemo makes one. */
export type ForwardMemo = Exclude<ExchangeMemo, { type: "invalid" }>;

export type CauseForwardPayment = { source: string; destination: string; amountStroops: bigint; memo: ForwardMemo };
export type PreparedCauseForwardPayment = { xdr: string; hash: string; sequence: string; maxTime: string };

const MAX_I64 = 9_223_372_036_854_775_807n;
const MAX_U64 = 18_446_744_073_709_551_615n;
const MAX_MEMO_TEXT_BYTES = 28;
/** The server builds, records and submits a forward in one go, so its envelope lives at most 5 minutes. */
const MAX_LIFETIME_SECONDS = 300;
/** Leeway for this server's clock against the one that built the envelope. */
const CLOCK_SKEW_SECONDS = 30;
const INVALID = "The exchange payment details are invalid. Nothing was sent.";
const MISMATCH = "The exchange payment does not match the recorded withdrawal. Nothing was sent.";

const baseAccount = (address: string) => StrKey.isValidMed25519PublicKey(address)
  ? MuxedAccount.fromAddress(address, "0").baseAccount().accountId() : address;

/** A G destination may carry a memo; an M (muxed) destination already names the exchange's sub-account, so never. */
function valid({ source, destination, amountStroops, memo }: CauseForwardPayment): boolean {
  const muxed = StrKey.isValidMed25519PublicKey(destination);
  const textBytes = memo?.type === "text" && typeof memo.value === "string" ? Buffer.byteLength(memo.value, "utf8") : 0;
  return StrKey.isValidEd25519PublicKey(source)
    && (muxed || StrKey.isValidEd25519PublicKey(destination)) && baseAccount(destination) !== source
    && typeof amountStroops === "bigint" && amountStroops > 0n && amountStroops <= MAX_I64
    && (memo?.type === "none"
      || !muxed && memo?.type === "id" && typeof memo.value === "bigint" && memo.value >= 0n && memo.value <= MAX_U64
      || !muxed && textBytes >= 1 && textBytes <= MAX_MEMO_TEXT_BYTES);
}

/**
 * Builds the unsigned forward on the cause wallet's current sequence. `maxTimeSeconds` is how long from now the
 * envelope stays valid (1 to 300). `expectedSequence` is the number a repeated payment must reuse: any other current
 * sequence refuses, so the old envelope and the new one can never both land. Returns the hash so the caller can record
 * it before anything is submitted.
 */
export async function prepareCauseForwardPayment(
  { maxTimeSeconds, expectedSequence = null, ...payment }: CauseForwardPayment & { maxTimeSeconds: number; expectedSequence?: bigint | null },
): Promise<PreparedCauseForwardPayment> {
  if (isLocalPreview) throw new Error("Local preview cannot prepare Testnet transactions.");
  if (!valid(payment) || typeof maxTimeSeconds !== "number" || maxTimeSeconds % 1 !== 0
    || !(maxTimeSeconds >= 1 && maxTimeSeconds <= MAX_LIFETIME_SECONDS)) throw new Error(INVALID);
  const srv = new rpc.Server(RPC_URL);
  if ((await srv.getNetwork()).passphrase !== Networks.TESTNET)
    throw new Error("The configured Stellar RPC is not connected to Testnet.");
  const account = await srv.getAccount(payment.source);
  if (expectedSequence !== null && BigInt(account.sequenceNumber()) + 1n !== expectedSequence)
    throw new Error("The cause wallet moved on since the last attempt. Nothing was sent.");
  const builder = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({
      destination: payment.destination,
      asset: new Asset(STELLAR_TESTNET_USDC.code, STELLAR_TESTNET_USDC.issuer),
      amount: usdcUnitsToAmount(payment.amountStroops),
    }));
  if (payment.memo.type === "id") builder.addMemo(Memo.id(payment.memo.value.toString()));
  else if (payment.memo.type === "text") builder.addMemo(Memo.text(payment.memo.value));
  const transaction = builder.setTimeout(maxTimeSeconds).build();
  const xdr = transaction.toXDR();
  const hash = Buffer.from(transaction.hash()).toString("hex");
  parsedCauseForwardPayment(xdr, { ...payment, hash });
  return { xdr, hash, sequence: transaction.sequence, maxTime: transaction.timeBounds!.maxTime };
}

/**
 * The strict check before signing: `xdr` must be exactly the recorded forward. Its Testnet hash must equal `hash` (an
 * envelope made for another network hashes differently), with one USDC payment, no operation source, the recorded
 * source, destination, amount and memo, fee BASE_FEE, and an expiry that has not passed and is at most
 * MAX_LIFETIME_SECONDS (plus CLOCK_SKEW_SECONDS) away. Throws on anything else.
 *
 * `expected` (the hash included) must come from the stored withdrawal row, never from the XDR being checked: a hash
 * taken from the envelope itself proves nothing.
 */
export function parsedCauseForwardPayment(xdr: string, expected: CauseForwardPayment & { hash: string }): Transaction {
  if (typeof xdr !== "string" || xdr.length > 4_096 || !valid(expected) || !/^[a-f0-9]{64}$/.test(expected.hash))
    throw new Error(INVALID);
  let transaction: ReturnType<typeof TransactionBuilder.fromXDR>;
  try { transaction = TransactionBuilder.fromXDR(xdr, Networks.TESTNET); }
  catch { throw new Error(INVALID); }
  if (!(transaction instanceof Transaction) || Buffer.from(transaction.hash()).toString("hex") !== expected.hash)
    throw new Error(MISMATCH);
  const [payment, ...extra] = transaction.operations;
  if (extra.length !== 0 || payment?.type !== "payment" || payment.source !== undefined
    || transaction.source !== expected.source || transaction.fee !== BASE_FEE
    || payment.destination !== expected.destination || payment.asset.isNative()
    || payment.asset.code !== STELLAR_TESTNET_USDC.code || payment.asset.issuer !== STELLAR_TESTNET_USDC.issuer
    || usdcToUnitsExact(payment.amount) !== expected.amountStroops || !transaction.timeBounds)
    throw new Error(MISMATCH);
  const now = BigInt(Date.now()) / 1000n;
  const maxTime = BigInt(transaction.timeBounds.maxTime);
  // 0 (no expiry) is in the past too.
  if (maxTime <= now || maxTime > now + BigInt(MAX_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS))
    throw new Error("The exchange payment expired or lives too long. Nothing was sent.");
  const { type, value } = transaction.memo;
  // MEMO_TEXT parses as bytes (a Uint8Array, not always a Buffer); compare it as UTF-8.
  const text = typeof value === "string" ? value
    : ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("utf8") : null;
  const memo = expected.memo;
  if (memo.type === "none" ? type !== "none"
    : memo.type === "id" ? type !== "id" || value !== memo.value.toString()
      : type !== "text" || text !== memo.value)
    throw new Error(MISMATCH);
  return transaction;
}
