import type { Locale } from "@/lib/i18n/config";
import { balanceMessage, balanceText } from "@/lib/i18n/insufficient-balance";
import { limitLabel, xlmCeil2, xlmFloor2, type ShortfallReason } from "@/lib/spend-check";
import { formatUsdcAvailable } from "@/lib/usdc-money";
import { usdcShortfallCopy, type UsdcShortfall } from "@/lib/usdc-spend-check";

export type ShortfallFigures = { reason: ShortfallReason; spendableStroops: string | null; limitStroops: string | null;
  reserveStroops: string | null; feeStroops: string | null };

/**
 * The one line every money flow shows when an amount does not fit. `balanceLine` is the screen's own prototype wording
 * for "more than your balance" (Send46, Vault44, DonateAmount31), given the floored limit. The reserve and the fee get
 * their own lines; a limit is never named when it is not known, so "up to" never names an amount that is refused.
 */
export function shortfallLine(locale: Locale | undefined, gap: ShortfallFigures, usdPerXlm: number | null, balanceLine: (limit: string) => string): string {
  const limit = gap.limitStroops ?? gap.spendableStroops;
  if (gap.reason === "fee") return gap.limitStroops !== null && gap.feeStroops !== null
    ? balanceText(locale, "With the Stellar network fee of up to {fee} XLM, you can use up to {limit}.",
      { fee: xlmCeil2(BigInt(gap.feeStroops)), limit: limitLabel(gap.limitStroops, usdPerXlm) })
    : balanceText(locale, "This amount leaves too little for the Stellar network fee. Try a smaller amount.");
  if (limit === null) return balanceMessage(locale, "Your balance was too low when this was submitted. Nothing was moved.");
  if (gap.reason === "reserve") return balanceText(locale, "Stellar keeps {reserve} XLM in your wallet as a minimum reserve, so you can use up to {limit}.",
    { reserve: xlmFloor2(BigInt(gap.reserveStroops ?? "0")), limit: limitLabel(limit, usdPerXlm) });
  return balanceLine(limitLabel(limit, usdPerXlm));
}

export type UsdcShortfallFigures = Pick<UsdcShortfall, "reason" | "availableUnits" | "xlmAvailableStroops" | "feeStroops">;

/**
 * The USDC variant: the limit is in exact dollars (floored, "$12.49"), with no "≈ XLM", and the fee has its own line that
 * sends the user to Salapi support with no XLM figure, never "try a smaller amount" (a smaller USDC amount frees no XLM). `balanceLine` is
 * the screen's own prototype wording for "more than your balance", given the floored dollar limit; without it the line
 * is "That is more than your USDC balance of {balance}." `recipient` is the username a recipient reason names.
 */
export function usdcShortfallLine(locale: Locale | undefined, gap: UsdcShortfallFigures,
  options: { recipient?: string; balanceLine?: (limit: string) => string } = {}): string {
  if (gap.reason === "balance" && options.balanceLine) return options.balanceLine(formatUsdcAvailable(gap.availableUnits));
  const { key, vars } = usdcShortfallCopy(gap, options.recipient);
  return balanceText(locale, key, vars);
}
