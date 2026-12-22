/** Ledger seconds to the milliseconds screens use. Kept out of the money modules, which allow no Number() at all. */
export const ledgerMs = (seconds: bigint): number => Number(seconds) * 1000;
