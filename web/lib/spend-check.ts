// One balance rule for every XLM money flow (Send, Disaster Vault contribute, Cause v2 donate), used by the screens before
// Review and by the server actions before anything is signed. Amounts are integer stroops; nothing here is a float.
// A USDC amount draws on another asset than its XLM network fee, so USDC flows use lib/usdc-spend-check.ts instead.
import type { AvailableBalance } from "./available-balance";
import { parseUsdPerXlm } from "./market-price-history.ts";

export const INSUFFICIENT_BALANCE = "insufficient_balance" as const;
export const BALANCE_UNAVAILABLE = "balance_unavailable" as const;

/** What a screen leaves for the network fee before it knows the exact one: a ceiling for these Soroban calls (0.1 XLM).
 *  Review prepares the real transaction and the server checks its exact fee. */
export const NETWORK_FEE_ESTIMATE_STROOPS = 1_000_000n;

/**
 * Why an amount cannot be spent:
 * - "balance": the wallet holds too little;
 * - "reserve": it holds enough, but Stellar's minimum reserve (and any selling liabilities) keeps part out of reach;
 * - "fee": the amount alone fits, but not with the network fee the person pays on top.
 */
export type ShortfallReason = "balance" | "reserve" | "fee";
export type SpendShortfall = {
  reason: ShortfallReason;
  /** Spendable now: native balance less the reserve and liabilities. */
  spendableStroops: string;
  /** The largest amount that fits with the fee (spendable less the fee), or null when the fee is not known. */
  limitStroops: string | null;
  reserveStroops: string;
  feeStroops: string | null;
};

type BalanceParts = Pick<AvailableBalance, "availableStroops" | "nativeStroops" | "reserveStroops" | "liabilitiesStroops">;
type BalanceRead = Partial<BalanceParts> & Pick<BalanceParts, "availableStroops">;
const STROOPS = /^(?:0|[1-9]\d{0,19})$/;
const valid = (value: unknown): value is string => typeof value === "string" && STROOPS.test(value);

/** What can be typed as the amount once the fee is set aside: spendable less the fee, never below zero. */
export function spendLimit(balance: BalanceRead, feeStroops: bigint = 0n): bigint {
  if (!valid(balance.availableStroops)) throw new Error("Invalid balance");
  const available = BigInt(balance.availableStroops);
  return available > feeStroops ? available - feeStroops : 0n;
}

/** The shortfall for an amount plus the network fee the person pays (exact, or an estimate), or null when it fits. */
export function spendShortfall(amountStroops: bigint, balance: BalanceRead, feeStroops: bigint = 0n): SpendShortfall | null {
  if (!valid(balance.availableStroops) || feeStroops < 0n) throw new Error("Invalid balance");
  const available = BigInt(balance.availableStroops);
  const needed = amountStroops + feeStroops;
  if (needed <= available) return null;
  const reserveStroops = valid(balance.reserveStroops) ? balance.reserveStroops : "0";
  const base = { spendableStroops: available.toString(), limitStroops: spendLimit(balance, feeStroops).toString(), reserveStroops,
    feeStroops: feeStroops > 0n ? feeStroops.toString() : null };
  // The amount itself fits: it is the fee that does not.
  if (feeStroops > 0n && amountStroops <= available) return { reason: "fee", ...base };
  // The total would cover it, but the reserve is not spendable: say so instead of "more than your balance".
  const reserve = valid(balance.nativeStroops) && valid(balance.liabilitiesStroops) && BigInt(reserveStroops) > 0n
    && needed <= BigInt(balance.nativeStroops) - BigInt(balance.liabilitiesStroops);
  return { reason: reserve ? "reserve" : "balance", ...base };
}

/** A simulation that fails on the balance after the amount alone fitted: the fee is what is short, and the exact limit is
 *  not known, so no "up to" figure is given (it would be at or above the amount just refused). */
export function unknownFeeShortfall(balance: BalanceRead): SpendShortfall {
  return { reason: "fee", spendableStroops: spendLimit(balance).toString(), limitStroops: null,
    reserveStroops: valid(balance.reserveStroops) ? balance.reserveStroops : "0", feeStroops: null };
}

/** What the server actions return instead of a generic failure when the balance is short. `error` is the English
 *  fallback; screens render their own localized line from `reason` and the figures. */
export type InsufficientBalanceResult = {
  ok: false; code: typeof INSUFFICIENT_BALANCE; reason: ShortfallReason;
  spendableStroops: string | null; limitStroops: string | null; reserveStroops: string | null; feeStroops: string | null; error: string;
};
export type BalanceUnavailableResult = { ok: false; code: typeof BALANCE_UNAVAILABLE; error: string };

export const BALANCE_MESSAGES = {
  balance: "Your balance is too low for this amount and the Stellar network fee. Nothing was submitted.",
  reserve: "Stellar keeps a minimum reserve in your wallet, so this amount is more than you can use. Nothing was submitted.",
  feeShort: "Your balance does not cover the Stellar network fee for this amount. Nothing was submitted.",
  submitted: "Your balance was too low when this was submitted. Nothing was moved.",
  feeTooLow: "The Stellar network fee was too low. Nothing was moved; review it again.",
  rejected: "Stellar Testnet did not accept this transaction. Review it and try again.",
  unavailable: "Your available balance could not be confirmed. No transfer was prepared.",
  trustline: "A USDC trustline this transfer needs is missing or not authorized. Nothing was moved.",
  usdcBalance: "Your USDC balance was too low when this was submitted. Nothing was moved.",
  usdcFee: "Network fees were running low when this was submitted. Nothing was moved. Contact Salapi support.",
  connection: "The connection failed. Nothing was sent. Try again.",
  connectionLost: "The connection failed. Check Activity before you try again.",
} as const;
const REASON_MESSAGE: Record<ShortfallReason, string> = { balance: BALANCE_MESSAGES.balance, reserve: BALANCE_MESSAGES.reserve, fee: BALANCE_MESSAGES.feeShort };

export function insufficientBalanceResult(shortfall: SpendShortfall | null, reason: ShortfallReason = "balance", message?: string): InsufficientBalanceResult {
  const why = shortfall?.reason ?? reason;
  return { ok: false, code: INSUFFICIENT_BALANCE, reason: why, spendableStroops: shortfall?.spendableStroops ?? null,
    limitStroops: shortfall?.limitStroops ?? null, reserveStroops: shortfall?.reserveStroops ?? null, feeStroops: shortfall?.feeStroops ?? null,
    error: message ?? REASON_MESSAGE[why] };
}

export function balanceUnavailableResult(): BalanceUnavailableResult {
  return { ok: false, code: BALANCE_UNAVAILABLE, error: BALANCE_MESSAGES.unavailable };
}

export type StellarBalanceFailure = "insufficient_balance" | "low_reserve" | "insufficient_fee" | "trustline_missing" | "trustline_unauthorized";

export const USDC_TRUSTLINE_REFUSED = "usdc_trustline_refused" as const;
/** A direct Stellar Asset Contract call (USDC Send) refused for a trustline: #13 (missing) or #11 (not authorized). Its
 *  own code, so no XLM screen reads it as a balance answer. The code does not say whose line it is: USDC Send reads both
 *  lines again (lib/usdc-spend-check.ts `usdcSubmitFailure`) and names it; this is the answer when it cannot. */
export type UsdcTrustlineRefusedResult = { ok: false; code: typeof USDC_TRUSTLINE_REFUSED; asset: "USDC";
  reason: "trustline_missing" | "trustline_unauthorized"; error: string };

export function isUsdcTrustlineRefused(value: unknown): value is UsdcTrustlineRefusedResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === USDC_TRUSTLINE_REFUSED
    && (value as { asset?: unknown }).asset === "USDC";
}

export const USDC_BALANCE_REFUSED = "usdc_balance_refused" as const;
/**
 * A direct Stellar Asset Contract call (USDC Send) refused for a balance, read from the result codes alone (the wallet
 * could not be read again, or the read did not explain it). Its own code, never the XLM `insufficient_balance`, so a
 * USDC screen never says "Your balance was too low" when the shortage is the XLM fee. `reason` names the asset short:
 * - "fee": the XLM side. The transaction could not pay its fee (tx_insufficient_balance) or a reserve (low reserve).
 * - "balance": the USDC amount. The SAC's own balance error (#10), an underfunded operation, or the host's balance text.
 */
export type UsdcBalanceRefusedResult = { ok: false; code: typeof USDC_BALANCE_REFUSED; asset: "USDC"; reason: "balance" | "fee"; error: string };

export function isUsdcBalanceRefused(value: unknown): value is UsdcBalanceRefusedResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === USDC_BALANCE_REFUSED
    && (value as { asset?: unknown }).asset === "USDC";
}
/** `true`: a call made on the native XLM Stellar Asset Contract itself. `"direct"`: a call made on any Stellar Asset
 *  Contract itself (the USDC SAC in Send), whose #11 and #13 also mean something. */
export type SacCall = boolean | "direct";

/**
 * Reads a Stellar failure (result-code names from a decoded TransactionResult, Horizon codes, Soroban simulation text)
 * for the balance cases the person can act on. `sac` marks a call made on a Stellar Asset Contract itself, whose error
 * #10 is its balance error. With `"direct"`, #13 is a missing trustline (sender or recipient) and #11 a deauthorized
 * balance. Other contracts number their errors differently (Cause v2 #10 NotDonor and #13 BelowThreshold, Vault v4
 * guardian errors), so for a donate or a contribute, which reach the SAC through that contract, these numbers mean
 * nothing and those flows check the trustline through Horizon instead.
 */
export function stellarBalanceFailure(text: unknown, options: { sac?: SacCall } = {}): StellarBalanceFailure | null {
  if (typeof text !== "string" || !text) return null;
  // Horizon spells operation codes op_underfunded / op_low_reserve; a decoded result names them per operation
  // (paymentUnderfunded, createAccountLowReserve…), which is what lib/stellar-result-codes returns.
  if (/\b(?:op_low_reserve|[a-z]+LowReserve)\b/.test(text)) return "low_reserve";
  if (/\b(?:tx_insufficient_balance|txInsufficientBalance|op_underfunded|[a-z]+Underfunded)\b/.test(text)
    || /resulting balance is not within the allowed range|balance is not sufficient/i.test(text)) return "insufficient_balance";
  if (options.sac && /Error\(Contract, #10\)/.test(text)) return "insufficient_balance";
  if (options.sac === "direct" && /Error\(Contract, #13\)/.test(text)) return "trustline_missing";
  if (options.sac === "direct" && /Error\(Contract, #11\)/.test(text)) return "trustline_unauthorized";
  if (/\b(?:tx_insufficient_fee|txInsufficientFee|invokeHostFunctionInsufficientRefundableFee)\b/.test(text)) return "insufficient_fee";
  return null;
}

/** Raw network text (XDR, JSON, host errors, result codes) that must never reach a person. */
export function rawStellarText(text: unknown): boolean {
  return typeof text === "string" && /resultXdr|errorResult|HostError|Error\(Contract|\b(?:tx|op)_[a-z_]+\b|\b(?:tx|op|invokeHostFunction)[A-Z][A-Za-z]+\b|^\s*[[{]|\bat .+\(.+:\d+:\d+\)/.test(text);
}

/** What fetch, axios, a timeout, a rate limit or an error page read as JSON says when a service did not answer: technical
 *  English in every language, never a sentence for people. "Account not found: G…" is Stellar's SDK for any account read that
 *  failed; the actions that prepare a payment have read the balance by then, so the account is there. The last four are a browser's own
 *  words for no connection, and Next's when an action did not answer or is from before a new release. */
const CONNECTION_FAILED = /account not found: G|request failed with status code|timeout of \d+ ?ms|due to timeout|timed out|operation was aborted|(?:fetch|load) failed|failed to fetch|network ?error|socket hang up|\b(?:ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN)|too many requests|is not valid JSON|end of JSON input|network connection was lost|appears to be offline|unexpected response was received|Server (?:Components render|Action .+ was not found)/i;

/**
 * The failure a person sees for a prepared or simulated transaction: a typed shortfall for balance cases, the English
 * fallback for any other raw network text, or the message as written when it is already a sentence for people.
 * `preparing` is for a step before Confirm, where nothing can have been sent, so a lost connection may say so.
 */
export function stellarFailure(text: unknown, options: { sac?: SacCall; preparing?: boolean } = {}):
  InsufficientBalanceResult | UsdcBalanceRefusedResult | UsdcTrustlineRefusedResult | { ok: false; error: string } {
  if (options.sac === "direct") return directSacFailure(text, options.preparing);
  const failure = stellarBalanceFailure(text, options);
  if (failure === "insufficient_balance" || failure === "low_reserve")
    return insufficientBalanceResult(null, failure === "low_reserve" ? "reserve" : "balance", BALANCE_MESSAGES.submitted);
  if (failure === "insufficient_fee") return { ok: false, error: BALANCE_MESSAGES.feeTooLow };
  return peopleFailure(text, options.preparing);
}

/** Any other failure: the English fallback for raw network text, or the message as written when it is a sentence. */
export function peopleFailure(text: unknown, preparing = false): { ok: false; error: string } {
  if (typeof text === "string" && CONNECTION_FAILED.test(text))
    return { ok: false, error: preparing ? BALANCE_MESSAGES.connection : BALANCE_MESSAGES.connectionLost };
  if (typeof text !== "string" || !text || rawStellarText(text)) return { ok: false, error: BALANCE_MESSAGES.rejected };
  return { ok: false, error: text };
}

/** What a person reads after a caught error: its message when that is a sentence for people, `fallback` after network or chain text. */
export function failureSentence(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message : "";
  return text && peopleFailure(text).error === text ? text : fallback;
}

/**
 * The failure of a direct Stellar Asset Contract call (USDC Send), from its result codes alone. The amount is USDC and
 * the fee is XLM, so a balance case is never the XLM `insufficient_balance` answer: it is `usdc_balance_refused`, naming
 * the asset that was short. SAC #13 and #11 are `usdc_trustline_refused`, never the generic "did not accept" line; the
 * code does not say whose line it is, so USDC Send reads both lines again (lib/usdc-spend-check.ts usdcSubmitFailure).
 */
export function directSacFailure(text: unknown, preparing = false): UsdcBalanceRefusedResult | UsdcTrustlineRefusedResult | { ok: false; error: string } {
  const failure = stellarBalanceFailure(text, { sac: "direct" });
  if (failure === "insufficient_balance" || failure === "low_reserve") {
    // The transaction could not pay its fee, or a reserve, before anything moved: the XLM side, whatever else it says.
    const fee = failure === "low_reserve" || /\b(?:tx_insufficient_balance|txInsufficientBalance)\b/.test(String(text));
    return { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: fee ? "fee" : "balance",
      error: fee ? BALANCE_MESSAGES.usdcFee : BALANCE_MESSAGES.usdcBalance };
  }
  if (failure === "insufficient_fee") return { ok: false, error: BALANCE_MESSAGES.feeTooLow };
  if (failure === "trustline_missing" || failure === "trustline_unauthorized")
    return { ok: false, code: USDC_TRUSTLINE_REFUSED, asset: "USDC", reason: failure, error: BALANCE_MESSAGES.trustline };
  return peopleFailure(text, preparing);
}

/**
 * A submission Stellar rejected or failed (not pending). Soroban balance failures usually arrive as a trapped host
 * function, not a balance code, so the wallet is read again: if the reviewed amount and fee no longer fit what is
 * spendable now, that is the answer, with today's limit. Otherwise the result codes decide, and raw text never passes.
 * A direct SAC call (`sac: "direct"`, USDC Send) moves another asset than its XLM fee, so the one-balance XLM rule is
 * never applied to it: only the result codes decide here, and USDC Send uses `usdcSubmitFailure`, which rereads both.
 */
export function submitFailure(text: unknown, options: { sac?: SacCall; amountStroops: bigint; feeStroops: bigint; balance: BalanceRead | null }):
  InsufficientBalanceResult | UsdcBalanceRefusedResult | UsdcTrustlineRefusedResult | { ok: false; error: string } {
  const fresh = options.sac !== "direct" && options.balance && valid(options.balance.availableStroops) ? options.balance : null;
  const now = fresh ? spendShortfall(options.amountStroops, fresh, options.feeStroops) : null;
  if (now) return insufficientBalanceResult(now, now.reason, BALANCE_MESSAGES.submitted);
  return stellarFailure(text, options);
}

export function isInsufficientBalance(value: unknown): value is InsufficientBalanceResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === INSUFFICIENT_BALANCE;
}
export function isBalanceUnavailable(value: unknown): value is BalanceUnavailableResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === BALANCE_UNAVAILABLE;
}

const groupedWhole = (value: bigint) => value.toLocaleString("en-US");

/** Whole cents of the dollar value of `stroops` at `usdPerXlm`, floored, from the quote's exact digits: the feed sends up
 *  to 17 decimals, and a quote rounded up to 8 could name a cent more than the balance pays for (marketUsdToStroops). */
export function usdCentsFloor(stroops: bigint, usdPerXlm: number): bigint | null {
  const price = parseUsdPerXlm(usdPerXlm);
  return price && stroops >= 0n ? stroops * price.numerator / (price.denominator * 100_000n) : null;
}

/** XLM to two decimals, truncated toward zero (a limit never reads higher than it is): 199_999_999 -> "19.99". */
export function xlmFloor2(stroops: bigint): string {
  const hundredths = (stroops < 0n ? 0n : stroops) / 100_000n;
  return `${groupedWhole(hundredths / 100n)}.${(hundredths % 100n).toString().padStart(2, "0")}`;
}

/** XLM to two decimals, rounded up (a fee never reads lower than it is): 120_000 -> "0.02". */
export function xlmCeil2(stroops: bigint): string {
  const hundredths = ((stroops < 0n ? 0n : stroops) + 99_999n) / 100_000n;
  return `${groupedWhole(hundredths / 100n)}.${(hundredths % 100n).toString().padStart(2, "0")}`;
}

/** "$4.97", or "19.90 XLM" without a quote: one floored figure, as an "Available" line shows it. */
export function limitAmount(stroops: string | bigint, usdPerXlm: number | null): string {
  const value = BigInt(stroops);
  const cents = usdPerXlm ? usdCentsFloor(value, usdPerXlm) : null;
  return cents === null ? `${xlmFloor2(value)} XLM` : `$${groupedWhole(cents / 100n)}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/** "$4.97 (≈ 19.90 XLM)": a limit in dollars and XLM, both floored, so "up to" never names an amount that is refused. */
export function limitLabel(stroops: string | bigint, usdPerXlm: number | null): string {
  const value = BigInt(stroops);
  return usdPerXlm && usdCentsFloor(value, usdPerXlm) !== null ? `${limitAmount(value, usdPerXlm)} (≈ ${xlmFloor2(value)} XLM)` : `${xlmFloor2(value)} XLM`;
}
