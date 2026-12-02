/** Rounded display formatting only. Keep this module free of ledger/SDK imports.
 *
 * This is the browse-surface sibling of `formatStroops` in ./format-stroops.ts,
 * and the two are deliberately separate. Do not merge them.
 *
 * - `formatStroops` prints every significant stroop. It belongs wherever the
 *   exact amount is the thing the reader is checking: receipts, activity and
 *   ledger rows, transaction reviews, escrow and refund figures, available
 *   balance limits, and anywhere someone is confirming a specific amount to send.
 * - `formatXlmDisplay` rounds and groups. It belongs on catalog, profile and
 *   summary surfaces. The v4.2 source never prints more than two XLM decimals to
 *   a person: every call site is `xlm(cents, 2)`, except the Vault pool headline
 *   at `xlm(cents, 0)`. A seven-decimal figure on a browse screen is a defect,
 *   not extra accuracy.
 *
 * Merging the two would either put seven decimals back on the browse screens or
 * silently round a receipt.
 *
 * Rounding is half-up and stays in BigInt the whole way: a stroop amount is
 * never turned into a JavaScript number here, only into the rendered string.
 */

// 10^0 … 10^7, indexed by exponent. Stroops hold seven decimals of XLM.
const POWERS_OF_TEN = [1n, 10n, 100n, 1_000n, 10_000n, 100_000n, 1_000_000n, 10_000_000n];
const MAX_DIGITS = POWERS_OF_TEN.length - 1;

function separator(locale: string, kind: "decimal" | "minusSign", fallback: string): string {
  const parts = new Intl.NumberFormat(locale, kind === "decimal" ? { minimumFractionDigits: 1 } : undefined)
    .formatToParts(kind === "decimal" ? 1n : -1n);
  return parts.find(part => part.type === kind)?.value ?? fallback;
}

/**
 * Format integer stroops as an XLM figure with `digits` decimals and grouped
 * thousands, for display to a person. Never use the result as an input to
 * another calculation, a comparison, or anything sent to a contract.
 */
export function formatXlmDisplay(amount: string | bigint, digits = 2, locale = "en-US"): string {
  if (!Number.isInteger(digits) || digits < 0 || digits > MAX_DIGITS)
    throw new RangeError(`XLM display digits must be an integer from 0 to ${MAX_DIGITS}`);
  const stroops = BigInt(amount);
  const magnitude = stroops < 0n ? -stroops : stroops;
  // Stroops per displayed unit. Round half-up while the value is still an exact
  // integer count of stroops, then split it into whole and fractional digits.
  const perUnit = POWERS_OF_TEN[MAX_DIGITS - digits];
  const units = (magnitude + perUnit / 2n) / perUnit;
  const scale = POWERS_OF_TEN[digits];
  const whole = new Intl.NumberFormat(locale).format(units / scale);
  const fraction = digits === 0 ? "" : (units % scale).toString().padStart(digits, "0");
  const sign = stroops < 0n && units > 0n ? separator(locale, "minusSign", "-") : "";
  return `${sign}${whole}${fraction ? `${separator(locale, "decimal", ".")}${fraction}` : ""}`;
}
