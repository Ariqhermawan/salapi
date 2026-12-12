import { formatXlmDisplay } from "./format-stroops-display.ts";
import { formatStroops } from "./format-stroops.ts";
import { formatUsdcExact, formatUsdcList } from "./usdc-money.ts";

// Disaster Vault list rows read like money, as the v4.2 source does: two decimals and grouped thousands (the browse
// rule since #148). The exact amount stays on the receipt, the guardian review and Stellar Expert. Amounts stay
// integer strings and BigInt the whole way.
//
// Every figure is written from the vault's own asset. XLM (the legacy vault, the default) reads "205.23 XLM" as it
// always has. USDC (the USDC vault) is dollars, exactly: "$205.23" on a row and a partner share, to the cent toward
// zero (never more than moved or held), every unit on the tooltip, with no "≈" and never an XLM figure or a market
// quote in its place ("$" is one Circle Testnet USDC, owner rule).

const STROOPS = /^(?:0|[1-9]\d{0,38})$/;

/** The token a vault's amounts are in. */
export type VaultAsset = "XLM" | "USDC";

/** A row figure without its sign: "205.23 XLM" or "$205.23". */
function rowFigure(amount: string | bigint, asset: VaultAsset): string {
  return asset === "USDC" ? formatUsdcList(amount) : `${formatXlmDisplay(amount)} XLM`;
}

/** "+205.23 XLM" or "−2.00 XLM" (USDC: "+$205.23", "−$2.00", and "< $0.01" with no sign below a cent) for an Activity
 *  row; null when the amount is not an integer amount of seven-decimal units. */
export function vaultRowAmount(stroops: string | null | undefined, direction: "in" | "out", asset: VaultAsset = "XLM"): string | null {
  if (typeof stroops !== "string" || !STROOPS.test(stroops)) return null;
  const figure = rowFigure(stroops, asset);
  return figure.startsWith("<") ? figure : `${direction === "in" ? "+" : "−"}${figure}`;
}

/** A row figure with no sign ("0.40 XLM", "$0.40"), for a row whose heading already says which way it went (Money
 *  sent); null when the amount is not an integer amount of seven-decimal units. */
export function vaultListAmount(stroops: string | null | undefined, asset: VaultAsset = "XLM"): string | null {
  return typeof stroops === "string" && STROOPS.test(stroops) ? rowFigure(stroops, asset) : null;
}

/** The exact figure behind a rounded row, for its tooltip: "2.0000001 XLM" (USDC: "$2.0000001"). */
export function vaultExactAmount(stroops: string | null | undefined, asset: VaultAsset = "XLM"): string | null {
  if (typeof stroops !== "string" || !STROOPS.test(stroops)) return null;
  return asset === "USDC" ? formatUsdcExact(stroops) : `${formatStroops(stroops)} XLM`;
}

/** Sum of row amounts in units (stroops or USDC units, one asset per vault), skipping anything that is not an integer. */
export function sumStroops(amounts: (string | null | undefined)[]): string {
  return amounts.reduce((sum, amount) => typeof amount === "string" && STROOPS.test(amount) ? sum + BigInt(amount) : sum, 0n).toString();
}

/** Source "Each of its two NGOs": one figure when both halves read the same, else "a and b". */
export function vaultShareLabel(first: bigint, second: bigint, and: string, asset: VaultAsset = "XLM"): string {
  const a = rowFigure(first, asset);
  const b = rowFigure(second, asset);
  return a === b ? a : `${a} ${and} ${b}`;
}

/**
 * An earlier XLM vault row for a viewer whose money is USDC (owner decision, 7 Dec 2026): its dollars at its own time
 * with the row's sign ("≈ +$1.23", "≈ −$2.00"; "< $0.01" takes no sign), never its XLM. `figure` is what
 * useXlmValuesAtTime gives ("≈ $1.23", "< $0.01", null when no price from then is known, undefined while it is read);
 * `unavailable` is "Value unavailable" in the viewer's language. Display only.
 */
export function vaultDollarRow(figure: string | null | undefined, direction: "in" | "out", unavailable: string): string {
  if (figure === undefined) return "…";
  if (figure === null) return unavailable;
  const sign = direction === "in" ? "+" : "−";
  return figure.startsWith("≈ ") ? `≈ ${sign}${figure.slice(2)}` : figure;
}
