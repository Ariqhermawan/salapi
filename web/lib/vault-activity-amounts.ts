import { formatXlmDisplay } from "./format-stroops-display.ts";
import { formatStroops } from "./format-stroops.ts";

// Disaster Vault list rows read like money, as the v4.2 source does: XLM with
// two decimals and grouped thousands (the browse rule since #148). The exact
// seven-decimal amount stays on the receipt, the guardian review and Stellar
// Expert. Stroops stay integer strings and BigInt the whole way.

const STROOPS = /^(?:0|[1-9]\d{0,38})$/;

/** "+205.23 XLM" or "−2.00 XLM" for an Activity row; null when the amount is not a stroop integer. */
export function vaultRowAmount(stroops: string | null | undefined, direction: "in" | "out"): string | null {
  if (typeof stroops !== "string" || !STROOPS.test(stroops)) return null;
  return `${direction === "in" ? "+" : "−"}${formatXlmDisplay(stroops)} XLM`;
}

/** The exact figure behind a rounded row, for its tooltip: "2.0000001 XLM". */
export function vaultExactAmount(stroops: string | null | undefined): string | null {
  return typeof stroops === "string" && STROOPS.test(stroops) ? `${formatStroops(stroops)} XLM` : null;
}

/** Sum of row amounts as stroops, skipping anything that is not a stroop integer. */
export function sumStroops(amounts: (string | null | undefined)[]): string {
  return amounts.reduce((sum, amount) => typeof amount === "string" && STROOPS.test(amount) ? sum + BigInt(amount) : sum, 0n).toString();
}

/** Source "Each of its two NGOs": one figure when both halves read the same, else "a and b". */
export function vaultShareLabel(first: bigint, second: bigint, and: string): string {
  const a = `${formatXlmDisplay(first)} XLM`;
  const b = `${formatXlmDisplay(second)} XLM`;
  return a === b ? a : `${a} ${and} ${b}`;
}
