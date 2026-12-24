import { StrKey } from "@stellar/stellar-sdk";

// Cause v5 money rules, mirroring contracts/cause-campaign-v5/src/lib.rs. Amounts are token stroops (7 decimals)
// as bigint. Every fee rounds DOWN (`amount * bps / 10_000`, unlike Cause v1, which rounds to the nearest stroop);
// the cause wallet keeps the remainder.

/** Salapi's 2%, paid as 1% each to the contract's `vault` and `salapi` addresses, both Salapi wallets (contract `FEE_BPS`).
 *  Each part rounds down on its own, so a figure shown is `vault + salapi`, never `fee(amount, 200)`. */
export const FEE_BPS = 100;
export const MAX_ORGANIZER_FEE_BPS = 500;
/** $15.00: the least a withdrawal delivers to the cause wallet (the exchange), and the fixed first test amount. */
export const MIN_WITHDRAW = 150_000_000n;

const MAX_U64 = 2n ** 64n - 1n;
const MAX_MEMO_TEXT_BYTES = 28;

/** `amount * bps / 10_000`, rounded down (contract `fee`). */
export function fee(amount: bigint, bps: number): bigint {
  if (amount < 0n) throw new RangeError("Amounts are never negative.");
  return amount * BigInt(bps) / 10_000n;
}

function organizerBps(bps: number) {
  // The contract refuses any other organizer fee at create.
  if (!(bps >= 0 && bps <= MAX_ORGANIZER_FEE_BPS && bps % 50 === 0)) {
    throw new RangeError("The organizer fee is 0 to 500 basis points in steps of 50.");
  }
  return bps;
}

/** A tip: Salapi's two parts of 1% paid at once, the rest held as the organizer's income (contract `donate`). */
export function tipSplit(tip: bigint) {
  const vault = fee(tip, FEE_BPS);
  const salapi = fee(tip, FEE_BPS);
  return { vault, salapi, organizer: tip - vault - salapi };
}

/** One take-out: Salapi's two parts of 1%, the organizer fee held as income, the rest to the cause wallet (contract `withdraw`). */
export function withdrawSplit(gross: bigint, organizerFeeBps: number) {
  const vault = fee(gross, FEE_BPS);
  const salapi = fee(gross, FEE_BPS);
  const organizer = fee(gross, organizerBps(organizerFeeBps));
  return { vault, salapi, organizer, toCause: gross - vault - salapi - organizer };
}

/**
 * The smallest gross whose `withdrawSplit(...).toCause` is at least `arrive`. `toCause` is not monotonic in gross:
 * it drops by up to 2 stroops where the fees step up (99 stroops deliver 95, 100 deliver 93), so this scans the few
 * candidates instead of inverting the formula. With keep = 10_000 - 200 - organizerFeeBps,
 * toCause(g) < g * keep / 10_000 + 3, so no gross at or below (arrive - 3) * 10_000 / keep can deliver `arrive`,
 * and ceil(arrive * 10_000 / keep) always does: at most five steps.
 */
export function grossForArrival(arrive: bigint, organizerFeeBps: number): bigint {
  if (arrive <= 0n) return 0n;
  const keep = BigInt(10_000 - 2 * FEE_BPS - organizerBps(organizerFeeBps));
  let gross = (arrive - 3n) * 10_000n / keep;
  if (gross < 0n) gross = 0n;
  while (withdrawSplit(gross, organizerFeeBps).toCause < arrive) gross += 1n;
  return gross;
}

/** Never taken out, refunded or forfeited: the gross still withdrawable (contract `pool`, which has no getter). */
export function pool(campaign: { donated: bigint; withdrawn: bigint; refunded: bigint; forfeited: bigint }): bigint {
  return campaign.donated - campaign.withdrawn - campaign.refunded - campaign.forfeited;
}

/**
 * `gross` and `min`/`max` are GROSS stroops: what leaves the pool, what the attestation signs and what the contract
 * checks against the pool. They are not the arrival, because the arrival is not monotonic in gross and cannot
 * round-trip. The screen turns a typed arrival A into grossForArrival(A) and allows it when min <= gross <= max;
 * "withdraw all" is gross = pool. `arrive` is the real arrival of `gross`.
 * A take-out that leaves under 100 stroops (contract `DUST`) forfeits that dust to Salapi, by the contract's design.
 */
export type WithdrawRule =
  | { kind: "none" }
  /** A new exchange address: one fixed withdrawal that delivers $15.00, or the whole pool if it cannot. */
  | { kind: "test"; gross: bigint; arrive: bigint }
  /** A verified address: $15.00 or more arrives, up to the whole pool; min = max = pool when the pool cannot deliver $15.00. */
  | { kind: "range"; min: bigint; max: bigint };

export function withdrawRule(
  { pool, verified, organizerFeeBps }: { pool: bigint; verified: boolean; organizerFeeBps: number },
): WithdrawRule {
  if (pool <= 0n) return { kind: "none" };
  const fifteen = grossForArrival(MIN_WITHDRAW, organizerFeeBps);
  const min = fifteen <= pool ? fifteen : pool;
  if (!verified) return { kind: "test", gross: min, arrive: withdrawSplit(min, organizerFeeBps).toCause };
  return { kind: "range", min, max: pool };
}

/** The two balances of a cause its organizer sees on Your causes (CauseV5HomeMoney), as digit strings: after fees. */
export function homeMoney(campaign: { state: string; pool: bigint; withdrawn: bigint; feeBase: bigint; organizerFeeBps: number;
  incomeHeld: bigint; feeHeld: bigint; incomeClaimable: bigint; incomeClaimed: bigint }) {
  const { state, organizerFeeBps } = campaign, over = state === "Frozen" || state === "Closed";
  const pool = over || state === "Refunding" ? 0n : campaign.pool, rule = withdrawRule({ pool, verified: false, organizerFeeBps });
  // Fees round down per withdrawal, so the split of a sum may sit a few stroops under what arrived: a list shows the cent.
  const arrived = (gross: bigint) => withdrawSplit(gross, organizerFeeBps).toCause.toString();
  // On a stopped or closed cause what is still locked goes back to donors: it is no longer the organizer's to show.
  const locked = over ? 0n : campaign.incomeHeld;
  return {
    toWithdrawUnits: arrived(pool), firstUnits: (rule.kind === "test" ? rule.arrive : 0n).toString(),
    reachedUnits: arrived(campaign.withdrawn), unprovenUnits: arrived(campaign.feeBase),
    lockedUnits: locked.toString(), lockedFeeUnits: (campaign.feeHeld < locked ? campaign.feeHeld : locked).toString(),
    openUnits: campaign.incomeClaimable.toString(), movedUnits: campaign.incomeClaimed.toString(),
  };
}

export type ExchangeAddressClass = "empty" | "stellar" | "stellar_muxed" | "not_stellar";

/**
 * Format only (StrKey base32 and checksum), never whether the account exists or holds a trustline. Surrounding
 * whitespace from a paste is ignored, so the caller sends the trimmed value; blanks alone are `not_stellar`.
 */
export function classifyExchangeAddress(text: string): ExchangeAddressClass {
  if (text === "") return "empty";
  const value = text.trim();
  if (StrKey.isValidEd25519PublicKey(value)) return "stellar";
  if (StrKey.isValidMed25519PublicKey(value)) return "stellar_muxed";
  return "not_stellar";
}

export type ExchangeMemo =
  | { type: "none" }
  | { type: "id"; value: bigint }
  | { type: "text"; value: string }
  | { type: "invalid"; reason: "id_too_large" | "text_too_long" | "leading_zero" };

/**
 * An exchange deposit memo, trimmed. ASCII digits are a MEMO_ID (u64); digits past u64 are refused rather than sent
 * as text, since a digits-only memo that changes type would not match the exchange's account. So is a number with a
 * leading zero: MEMO_ID would drop it, and "007" and "7" may be two people. Anything else is MEMO_TEXT of at most
 * 28 UTF-8 bytes.
 */
export function parseExchangeMemo(text: string): ExchangeMemo {
  const value = text.trim();
  if (value === "") return { type: "none" };
  if (/^0[0-9]+$/.test(value)) return { type: "invalid", reason: "leading_zero" };
  if (/^[0-9]+$/.test(value)) {
    const id = BigInt(value);
    return id <= MAX_U64 ? { type: "id", value: id } : { type: "invalid", reason: "id_too_large" };
  }
  return new TextEncoder().encode(value).length <= MAX_MEMO_TEXT_BYTES
    ? { type: "text", value }
    : { type: "invalid", reason: "text_too_long" };
}
