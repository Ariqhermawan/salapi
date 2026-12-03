import type { AvailableBalance } from "./available-balance";

const XLM = 10_000_000n;

/** Spendable-balance fixtures for the development and E2E harnesses (/qa-balance, /qa-cause-v1-detail): 21 XLM held
 *  with a 1 XLM reserve (20 XLM spendable), 3 XLM held (2 spendable, under $1 at $0.25), or only the reserve (0). */
export function qaBalance(name: string | undefined): AvailableBalance {
  const native = name === "under" ? 3n * XLM : name === "empty" ? XLM : 21n * XLM;
  const reserve = XLM;
  return { nativeStroops: native.toString(), reserveStroops: reserve.toString(), liabilitiesStroops: "0",
    availableStroops: (native > reserve ? native - reserve : 0n).toString(), checkedAt: "2026-12-03T00:00:00.000Z" };
}
