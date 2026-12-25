// The USDC spend rule. The amount draws on the wallet's Circle USDC trustline and the Stellar network fee on its XLM.
// They are different assets, so each is checked on its own: the fee never lowers the USDC limit, and a smaller USDC
// amount never frees XLM for the fee. lib/spend-check.ts stays the one-balance rule for the legacy XLM flows.
// Figures are integer units (USDC units, XLM stroops); nothing here is a float (scripts/check-money-path.mjs).

import type { AvailableBalance } from "./available-balance.ts";
import { BALANCE_MESSAGES, directSacFailure, stellarBalanceFailure, stellarFailure, USDC_BALANCE_REFUSED,
  type InsufficientBalanceResult, type UsdcBalanceRefusedResult, type UsdcTrustlineRefusedResult } from "./spend-check.ts";
import { formatUsdcAvailable, MAX_I128_UNITS, MAX_I64_UNITS } from "./usdc-money.ts";

/** The signed-in wallet's USDC line: `availableUnits` is balance less selling liabilities, and 0 unless authorized. */
export type UsdcSpendingBalance = { trustline: boolean; authorized: boolean; availableUnits: string };
/**
 * A recipient's USDC line. `null` means Horizon answered 404: the account never existed on chain. `headroomUnits` is how
 * much more the line can receive (limit − balance − buying liabilities, lib/server/usdcWallet.ts usdcLineHeadroomUnits):
 * null or left out when it is not known, and an unknown limit is never refused on a guess.
 */
export type UsdcRecipientLine = { trustline: boolean; authorized: boolean; headroomUnits?: string | null } | null;

/**
 * Why a USDC amount cannot be spent, in the order they are checked:
 * - "no_trustline" / "unauthorized": this wallet has no USDC line, or Circle has not authorized (or has frozen) it;
 * - "recipient_trustline" / "recipient_unauthorized": the recipient cannot receive USDC (a missing account counts as
 *   no trustline);
 * - "recipient_line_full": the recipient's trustline limit has no room for the amount (Stellar would refuse to credit it);
 * - "balance": the amount is more than the USDC available;
 * - "fee": the network fee is more than the XLM available, whatever the amount.
 */
export type UsdcShortfallReason = "no_trustline" | "unauthorized" | "recipient_trustline" | "recipient_unauthorized" | "recipient_line_full"
  | "balance" | "fee";

/** The reasons that are about the recipient's line: they name the recipient's username, and Send shows them under it. */
export function isUsdcRecipientReason(reason: unknown): reason is "recipient_trustline" | "recipient_unauthorized" | "recipient_line_full" {
  return reason === "recipient_trustline" || reason === "recipient_unauthorized" || reason === "recipient_line_full";
}

export type UsdcSpendCheckInput = {
  /** Above zero: a USDC SAC transfer of 0 succeeds on chain and moves nothing, so it is refused, never "fits". */
  amountUnits: bigint;
  usdc: UsdcSpendingBalance;
  /** XLM available for the fee: native less the reserve (which counts the trustline unless it is sponsored) and liabilities. */
  xlm: Pick<AvailableBalance, "availableStroops">;
  /** The exact fee of a prepared transaction, or the screen's ceiling before Review (NETWORK_FEE_ESTIMATE_STROOPS). */
  feeStroops: bigint;
  /** Only for transfers to a person (Send). Leave it out for contracts, which need no trustline. */
  recipient?: UsdcRecipientLine;
};

export type UsdcShortfall = {
  ok: false; reason: UsdcShortfallReason;
  /** USDC available now; the limit for the amount, never less the fee. */
  availableUnits: string;
  xlmAvailableStroops: string;
  feeStroops: string;
};

const UNITS = /^(?:0|[1-9]\d{0,38})$/;
const amountString = (value: unknown, max: bigint): value is string => typeof value === "string" && UNITS.test(value) && BigInt(value) <= max;

/** The USDC spend check: `{ ok: true }` when the amount and the fee both fit, otherwise the first reason that blocks it. */
export function usdcSpendCheck(input: UsdcSpendCheckInput): { ok: true } | UsdcShortfall {
  const { amountUnits, usdc, xlm, feeStroops, recipient } = input;
  if (typeof amountUnits !== "bigint" || amountUnits <= 0n || amountUnits > MAX_I128_UNITS) throw new RangeError("Invalid USDC amount");
  if (typeof feeStroops !== "bigint" || feeStroops < 0n || feeStroops > MAX_I64_UNITS) throw new RangeError("Invalid network fee");
  if (!validUsdcSpending(usdc) || !amountString(xlm?.availableStroops, MAX_I64_UNITS)) throw new Error("Invalid balance");
  const available = BigInt(usdc.availableUnits), xlmAvailable = BigInt(xlm.availableStroops);
  const shortfall = (reason: UsdcShortfallReason): UsdcShortfall => ({ ok: false, reason, availableUnits: usdc.availableUnits,
    xlmAvailableStroops: xlm.availableStroops, feeStroops: feeStroops.toString() });
  if (!usdc.trustline) return shortfall("no_trustline");
  if (!usdc.authorized) return shortfall("unauthorized");
  if (recipient !== undefined) {
    if (recipient === null || recipient.trustline !== true) return shortfall("recipient_trustline");
    if (recipient.authorized !== true) return shortfall("recipient_unauthorized");
    const room = recipient.headroomUnits;
    if (room !== undefined && room !== null) {
      if (!amountString(room, MAX_I64_UNITS)) throw new Error("Invalid recipient line");
      if (BigInt(room) < amountUnits) return shortfall("recipient_line_full");
    }
  }
  if (amountUnits > available) return shortfall("balance");
  if (feeStroops > xlmAvailable) return shortfall("fee");
  return { ok: true };
}

/**
 * A USDC line as the server reports it. It fails closed: no line or no authorization must come with 0 available, so a
 * malformed or contradictory answer never becomes usable money.
 */
export function validUsdcSpending(value: unknown): value is UsdcSpendingBalance {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const line = value as Record<string, unknown>;
  if (typeof line.trustline !== "boolean" || typeof line.authorized !== "boolean" || !amountString(line.availableUnits, MAX_I64_UNITS)) return false;
  if (!line.trustline && line.authorized) return false;
  return line.trustline && line.authorized ? true : line.availableUnits === "0";
}

/** The optional `usdc` field of `/api/account/spending`, or null when it is absent or malformed. */
export function usdcSpendingFromResponse(response: unknown): UsdcSpendingBalance | null {
  if (!response || typeof response !== "object") return null;
  const usdc = (response as { usdc?: unknown }).usdc;
  return validUsdcSpending(usdc) ? { trustline: usdc.trustline, authorized: usdc.authorized, availableUnits: usdc.availableUnits } : null;
}

/** The English lines for the USDC answers. Each is a key of lib/i18n/insufficient-balance.ts (a test keeps them in step). */
export const USDC_BALANCE_MESSAGES = {
  balance: "That is more than your USDC balance of {balance}.",
  fee: "Network fees are running low. Contact Salapi support.",
  noTrustline: "Enable USDC for this wallet first.",
  unauthorized: "Circle has not authorized this wallet's USDC.",
  recipient: "@{user} can't receive USDC yet.",
  recipientFull: "@{user} can't receive that much USDC right now. Their USDC limit is full.",
  unavailable: "Your USDC balance could not be confirmed. Nothing was prepared.",
} as const;
export type UsdcBalanceMessage = (typeof USDC_BALANCE_MESSAGES)[keyof typeof USDC_BALANCE_MESSAGES];

/**
 * The line for a shortfall and its figures: the USDC limit floored to the cent, so "up to" never names an amount that is
 * refused. The fee line names no XLM figure (owner decision, 7 Dec 2026). A recipient reason needs the recipient's username.
 */
export function usdcShortfallCopy(shortfall: Pick<UsdcShortfall, "reason" | "availableUnits" | "xlmAvailableStroops" | "feeStroops">,
  recipient?: string): { key: UsdcBalanceMessage; vars: Record<string, string> } {
  switch (shortfall.reason) {
    case "no_trustline": return { key: USDC_BALANCE_MESSAGES.noTrustline, vars: {} };
    case "unauthorized": return { key: USDC_BALANCE_MESSAGES.unauthorized, vars: {} };
    case "recipient_trustline":
    case "recipient_unauthorized":
    case "recipient_line_full": {
      const user = typeof recipient === "string" ? recipient.trim().replace(/^@/, "") : "";
      if (!user) throw new Error("A recipient username is required for this line");
      return { key: shortfall.reason === "recipient_line_full" ? USDC_BALANCE_MESSAGES.recipientFull : USDC_BALANCE_MESSAGES.recipient, vars: { user } };
    }
    case "balance": return { key: USDC_BALANCE_MESSAGES.balance, vars: { balance: formatUsdcAvailable(shortfall.availableUnits) } };
    // A USDC user sees no XLM (owner decision, 7 Dec 2026): the fee line sends them to support, with no XLM figure.
    case "fee": return { key: USDC_BALANCE_MESSAGES.fee, vars: {} };
  }
  throw new Error("Unknown USDC shortfall reason");
}

const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, name: string) => Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : match);

export const USDC_SHORTFALL = "usdc_shortfall" as const;
/** Its own code: the XLM `balance_unavailable` guard (isBalanceUnavailable) on the XLM screens never catches it. */
export const USDC_BALANCE_UNAVAILABLE = "usdc_balance_unavailable" as const;

/** What a USDC server action returns instead of a generic failure. `error` is the English line; screens localize it from
 *  `reason` and the figures (lib/ui/shortfall-line.ts `usdcShortfallLine`). */
export type UsdcShortfallResult = Omit<UsdcShortfall, "ok"> & { ok: false; code: typeof USDC_SHORTFALL; asset: "USDC"; error: string };
export type UsdcBalanceUnavailableResult = { ok: false; code: typeof USDC_BALANCE_UNAVAILABLE; asset: "USDC"; error: string };

export function usdcShortfallResult(shortfall: UsdcShortfall, recipient?: string): UsdcShortfallResult {
  const { key, vars } = usdcShortfallCopy(shortfall, recipient);
  return { ok: false, code: USDC_SHORTFALL, asset: "USDC", reason: shortfall.reason, availableUnits: shortfall.availableUnits,
    xlmAvailableStroops: shortfall.xlmAvailableStroops, feeStroops: shortfall.feeStroops, error: fill(key, vars) };
}

export function usdcBalanceUnavailableResult(): UsdcBalanceUnavailableResult {
  return { ok: false, code: USDC_BALANCE_UNAVAILABLE, asset: "USDC", error: USDC_BALANCE_MESSAGES.unavailable };
}

export function isUsdcBalanceUnavailable(value: unknown): value is UsdcBalanceUnavailableResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === USDC_BALANCE_UNAVAILABLE
    && (value as { asset?: unknown }).asset === "USDC";
}

export type UsdcSubmitFailureInput = {
  /** The reviewed USDC amount (above zero) and the prepared transaction's exact fee. */
  amountUnits: bigint;
  feeStroops: bigint;
  /** This wallet's lines read again after the failure (readAccountBalances); null when they could not be read. */
  usdc: UsdcSpendingBalance | null;
  xlm: Pick<AvailableBalance, "availableStroops"> | null;
  /** The recipient's line read again (Send), and the username a recipient answer names. */
  recipient?: UsdcRecipientLine;
  recipientName?: string;
};

/**
 * A direct USDC SAC call (Send) that Stellar rejected or failed. The XLM one-balance rule (lib/spend-check.ts
 * `submitFailure`) does not apply: the amount is USDC and the fee is XLM. Both lines are read again, and if the reviewed
 * amount, the fee or a trustline no longer fits, that is the answer, in the design's words (`usdcShortfallResult`: whose
 * trustline, the USDC limit, or "contact Salapi support" for the fee). Otherwise the result codes decide (lib/spend-check.ts `directSacFailure`):
 * a balance code is `usdc_balance_refused` naming the USDC amount or the XLM fee, never the XLM `insufficient_balance`
 * answer; SAC #13 and #11 are `usdc_trustline_refused`, never the generic "did not accept" line; raw text never passes.
 * A recipient whose trustline limit is full trips the SAC's balance error (#10, "resulting balance is not within the
 * allowed range"), which the codes alone read as this wallet's USDC; the reread recipient headroom names it instead.
 */
export function usdcSubmitFailure(text: unknown, input: UsdcSubmitFailureInput):
  UsdcShortfallResult | UsdcBalanceRefusedResult | UsdcTrustlineRefusedResult | { ok: false; error: string } {
  const { amountUnits, feeStroops, usdc, xlm, recipient, recipientName } = input;
  const named = typeof recipientName === "string" && recipientName.trim().replace(/^@/, "") !== "";
  if (validUsdcSpending(usdc) && xlm && amountString(xlm.availableStroops, MAX_I64_UNITS)) {
    let now: ReturnType<typeof usdcSpendCheck> | null = null;
    try { now = usdcSpendCheck({ amountUnits, usdc, xlm, feeStroops, ...(recipient !== undefined ? { recipient } : {}) }); }
    catch { now = null; }
    // A recipient answer needs the username it names; without one, the result codes below still answer typed.
    if (now && !now.ok && (named || !isUsdcRecipientReason(now.reason)))
      return usdcShortfallResult(now, recipientName);
  }
  return directSacFailure(text);
}

/**
 * A USDC transfer made by a contract call (a Cause donate; the Vault contribute later) that Stellar rejected or failed.
 * The SAC's #10, #11 and #13 reach it nested inside the contract's own error numbers (Cause v2 #10 NotDonor, #13
 * BelowThreshold), so they are never decoded: both lines are read again first, and a reason that no longer fits (no
 * line, frozen, the USDC amount, the XLM fee) is the answer in the design's words. Otherwise only transaction-level
 * codes decide, always naming the asset that was short (never the XLM `insufficient_balance` answer), and raw network
 * text never passes. There is no recipient: the contract needs no trustline. `preparing` as in `stellarFailure`: nothing
 * was sent yet.
 */
export function usdcContractSubmitFailure(text: unknown, input: Omit<UsdcSubmitFailureInput, "recipient" | "recipientName"> & { preparing?: boolean }):
  UsdcShortfallResult | UsdcBalanceRefusedResult | Exclude<ReturnType<typeof stellarFailure>, InsufficientBalanceResult> {
  const { amountUnits, feeStroops, usdc, xlm } = input;
  if (validUsdcSpending(usdc) && xlm && amountString(xlm.availableStroops, MAX_I64_UNITS)) {
    let now: ReturnType<typeof usdcSpendCheck> | null = null;
    try { now = usdcSpendCheck({ amountUnits, usdc, xlm, feeStroops }); }
    catch { now = null; }
    if (now && !now.ok) return usdcShortfallResult(now);
  }
  const failure = stellarBalanceFailure(text);
  if (failure === "insufficient_balance" || failure === "low_reserve") {
    // Before anything moved, the transaction could not pay its fee or a reserve: the XLM side, whatever else it says.
    const fee = failure === "low_reserve" || /\b(?:tx_insufficient_balance|txInsufficientBalance)\b/.test(String(text));
    return { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: fee ? "fee" : "balance",
      error: fee ? BALANCE_MESSAGES.usdcFee : BALANCE_MESSAGES.usdcBalance };
  }
  return stellarFailure(text, { preparing: input.preparing }) as Exclude<ReturnType<typeof stellarFailure>, InsufficientBalanceResult>;
}

export function isUsdcShortfall(value: unknown): value is UsdcShortfallResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === USDC_SHORTFALL
    && (value as { asset?: unknown }).asset === "USDC";
}
