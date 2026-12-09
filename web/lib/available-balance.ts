import { nativeBalanceToStroops } from "./money";

export type AvailableBalance = {
  nativeStroops: string; reserveStroops: string; liabilitiesStroops: string;
  availableStroops: string; checkedAt: string;
};
const decimal = (value: unknown): bigint | null => typeof value === "string"
  && /^(?:0|[1-9]\d{0,12})(?:\.\d{1,7})?$/.test(value) ? nativeBalanceToStroops(value) : null;
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** The account's native figures as the ledger holds them, in stroops, whichever API read them. */
export type NativeAccountFigures = {
  nativeStroops: bigint; liabilitiesStroops: bigint; subentries: number; sponsoring: number; sponsored: number;
  baseReserveStroops: bigint;
};

/** Available before fees, not a fiat estimate: the native balance less (2 + subentries + sponsoring − sponsored) base
 * reserves and selling liabilities. Sponsorship and liabilities affect spendability; the total alone is not enough. */
export function availableFromLedger(figures: NativeAccountFigures): AvailableBalance | null {
  const { nativeStroops, liabilitiesStroops, subentries, sponsoring, sponsored, baseReserveStroops } = figures;
  if (![subentries, sponsoring, sponsored].every(count) || baseReserveStroops <= 0n || nativeStroops < 0n || liabilitiesStroops < 0n)
    return null;
  const units = 2 + subentries + sponsoring - sponsored;
  if (!count(units)) return null;
  const reserve = BigInt(units) * baseReserveStroops;
  const remaining = nativeStroops - reserve - liabilitiesStroops;
  return { nativeStroops: nativeStroops.toString(), reserveStroops: reserve.toString(), liabilitiesStroops: liabilitiesStroops.toString(),
    availableStroops: (remaining > 0n ? remaining : 0n).toString(), checkedAt: new Date().toISOString() };
}

/** availableFromLedger for a Horizon account record and ledger record. */
export function availableBalanceFromHorizon(account: unknown, ledger: unknown, address: string): AvailableBalance | null {
  if (!account || typeof account !== "object" || !ledger || typeof ledger !== "object") return null;
  const a = account as Record<string, unknown>, l = ledger as Record<string, unknown>;
  if (a.account_id !== address || !Array.isArray(a.balances) || !count(a.subentry_count)
    || !count(a.num_sponsoring) || !count(a.num_sponsored) || !count(l.base_reserve_in_stroops)) return null;
  const native = a.balances.filter(b => b?.asset_type === "native");
  if (native.length !== 1) return null;
  const balance = decimal(native[0].balance), liabilities = decimal(native[0].selling_liabilities);
  if (balance === null || liabilities === null) return null;
  return availableFromLedger({ nativeStroops: balance, liabilitiesStroops: liabilities, subentries: a.subentry_count,
    sponsoring: a.num_sponsoring, sponsored: a.num_sponsored, baseReserveStroops: BigInt(l.base_reserve_in_stroops) });
}
