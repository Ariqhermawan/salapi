// One balance rule for every money flow (Send, Disaster Vault contribute, Cause v2 donate), used by the screens before
// Review and by the server actions before anything is signed. Amounts are integer stroops; nothing here is a float.
import type { AvailableBalance } from "./available-balance";

export const INSUFFICIENT_BALANCE = "insufficient_balance" as const;

/** Why an amount cannot be spent: the wallet holds too little, or it holds enough but Stellar's minimum reserve
 *  (and any selling liabilities) keeps part of it out of reach. */
export type ShortfallReason = "balance" | "reserve";
export type SpendShortfall = { reason: ShortfallReason; spendableStroops: string; reserveStroops: string };

type BalanceParts = Pick<AvailableBalance, "availableStroops" | "nativeStroops" | "reserveStroops" | "liabilitiesStroops">;
const STROOPS = /^(?:0|[1-9]\d{0,19})$/;

/** The shortfall for spending `neededStroops` (amount plus any network fee the person pays), or null when it fits. */
export function spendShortfall(neededStroops: bigint, balance: Partial<BalanceParts> & Pick<BalanceParts, "availableStroops">): SpendShortfall | null {
  const valid = (value: unknown): value is string => typeof value === "string" && STROOPS.test(value);
  if (!valid(balance.availableStroops)) throw new Error("Invalid balance");
  const available = BigInt(balance.availableStroops);
  if (neededStroops <= available) return null;
  // The total would cover it, but the reserve is not spendable: say so instead of "more than your balance".
  const reserve = valid(balance.reserveStroops) && valid(balance.nativeStroops) && valid(balance.liabilitiesStroops)
    && BigInt(balance.reserveStroops) > 0n && neededStroops <= BigInt(balance.nativeStroops) - BigInt(balance.liabilitiesStroops);
  return { reason: reserve ? "reserve" : "balance", spendableStroops: available.toString(),
    reserveStroops: valid(balance.reserveStroops) ? balance.reserveStroops : "0" };
}

/** What the server actions return instead of a generic failure when the balance is short. `error` is the English
 *  fallback; screens render their own localized line from `reason` and `spendableStroops`. */
export type InsufficientBalanceResult = {
  ok: false; code: typeof INSUFFICIENT_BALANCE; reason: ShortfallReason; spendableStroops: string | null; reserveStroops: string | null; error: string;
};

export const BALANCE_MESSAGES = {
  balance: "Your balance is too low for this amount and the Stellar network fee. Nothing was submitted.",
  reserve: "Stellar keeps a minimum reserve in your wallet, so this amount is more than you can use. Nothing was submitted.",
  submitted: "Your balance was too low when this was submitted. Nothing was moved.",
  fee: "The Stellar network fee was too low. Nothing was moved; review it again.",
  rejected: "Stellar Testnet did not accept this transaction. Review it and try again.",
} as const;

export function insufficientBalanceResult(shortfall: SpendShortfall | null, reason: ShortfallReason = "balance", message?: string): InsufficientBalanceResult {
  const why = shortfall?.reason ?? reason;
  return { ok: false, code: INSUFFICIENT_BALANCE, reason: why, spendableStroops: shortfall?.spendableStroops ?? null,
    reserveStroops: shortfall?.reserveStroops ?? null, error: message ?? BALANCE_MESSAGES[why] };
}

export type StellarBalanceFailure = "insufficient_balance" | "low_reserve" | "insufficient_fee";

/**
 * Reads a Stellar failure (Horizon result codes, RPC result names, Soroban simulation text) for the balance cases
 * the person can act on. `sac` marks a call made on the native Stellar Asset Contract itself, whose error #10 is
 * its balance error; other contracts number their errors differently, so #10 means nothing for them.
 */
export function stellarBalanceFailure(text: unknown, options: { sac?: boolean } = {}): StellarBalanceFailure | null {
  if (typeof text !== "string" || !text) return null;
  if (/\b(?:op_low_reserve|opLowReserve)\b/.test(text)) return "low_reserve";
  if (/\b(?:tx_insufficient_balance|txInsufficientBalance|op_underfunded|opUnderfunded)\b/.test(text)
    || /resulting balance is not within the allowed range|balance is not sufficient/i.test(text)) return "insufficient_balance";
  if (options.sac && /Error\(Contract, #10\)/.test(text)) return "insufficient_balance";
  if (/\b(?:tx_insufficient_fee|txInsufficientFee)\b/.test(text)) return "insufficient_fee";
  return null;
}

/** Raw network text (XDR, JSON, host errors, result codes) that must never reach a person. */
export function rawStellarText(text: unknown): boolean {
  return typeof text === "string" && /resultXdr|errorResult|HostError|Error\(Contract|\b(?:tx|op)_[a-z_]+\b|\b(?:tx|op)[A-Z][A-Za-z]+\b|^\s*[[{]|\bat .+\(.+:\d+:\d+\)/.test(text);
}

/**
 * The failure a person sees for a submitted or prepared transaction: a typed shortfall for balance cases, the English
 * fallback for any other raw network text, or the message as written when it is already a sentence for people.
 */
export function stellarFailure(text: unknown, options: { sac?: boolean; balance?: BalanceParts | null } = {}):
  InsufficientBalanceResult | { ok: false; error: string } {
  const failure = stellarBalanceFailure(text, options);
  if (failure === "insufficient_balance" || failure === "low_reserve") {
    const reason: ShortfallReason = failure === "low_reserve" ? "reserve" : "balance";
    const balance = options.balance && STROOPS.test(options.balance.availableStroops) && STROOPS.test(options.balance.reserveStroops) ? options.balance : null;
    return insufficientBalanceResult(balance ? { reason, spendableStroops: balance.availableStroops, reserveStroops: balance.reserveStroops } : null,
      reason, BALANCE_MESSAGES.submitted);
  }
  if (failure === "insufficient_fee") return { ok: false, error: BALANCE_MESSAGES.fee };
  if (typeof text !== "string" || !text || rawStellarText(text)) return { ok: false, error: BALANCE_MESSAGES.rejected };
  return { ok: false, error: text };
}

export function isInsufficientBalance(value: unknown): value is InsufficientBalanceResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === INSUFFICIENT_BALANCE;
}
