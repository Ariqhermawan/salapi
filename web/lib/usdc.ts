import { USDC_TESTNET_ISSUER } from "./wallet-activity";

/** Circle Testnet USDC's Stellar Asset Contract, Asset("USDC", issuer).contractId(Networks.TESTNET). One literal, in
 *  lib/wallet-activity.ts; server code reads it as CONTRACTS.tokenUsdcSac. */
export { USDC_TESTNET_SAC } from "./wallet-activity";

export const USDC_DECIMALS = 7;
export const USDC_UNITS_PER_TOKEN = 10_000_000n;
export const STELLAR_TESTNET_USDC = {
  code: "USDC",
  issuer: USDC_TESTNET_ISSUER,
  decimals: USDC_DECIMALS,
  network: "Stellar Testnet",
} as const;
/** Salapi's main fee wallet (Testnet): the prototype's 0.25 USDC withdrawal fee, and half of the 2% of a tip. */
export const USDC_WITHDRAWAL_FEE_WALLET = "GAGOVWZZN24VU4UIGJ5KSKMGYPORXKND7IWVP7L6Y6Z5RFLSNJJXNV3F";
/** The main fee wallet until 25 Dec 2026, a person's own wallet (Ariq replaced it). Withdrawals and tips before that day
 *  paid it, and Cause v2 to v5 still do: their contracts cannot be changed. */
export const SALAPI_FORMER_FEE_WALLET = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
/** Whether a USDC payment beside a withdrawal is its fee, today's or an older one's. A person may withdraw to the former
 *  wallet, so there only the fee's own 0.25 USDC counts. */
export const isWithdrawalFee = (to: string | null | undefined, units: string) =>
  to === USDC_WITHDRAWAL_FEE_WALLET || to === SALAPI_FORMER_FEE_WALLET && units === "2500000";
/** Salapi's second fee wallet: Cause v5 and the tip router split Salapi's 2% over two wallets, which must differ. */
export const SALAPI_SECOND_FEE_WALLET = "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA";

/** Parse an actual USDC amount without float rounding. */
export function usdcToUnitsExact(input: unknown): bigint | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!/^(?:0|[1-9]\d{0,15})(?:\.\d{1,7})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const units = BigInt(whole) * USDC_UNITS_PER_TOKEN + BigInt((fraction + "0000000").slice(0, 7));
  return units <= 9_223_372_036_854_775_807n ? units : null;
}

export function usdcUnitsToAmount(value: bigint | string): string {
  const units = typeof value === "bigint" ? value : /^\d+$/.test(value) ? BigInt(value) : -1n;
  if (units < 0n || units > 9_223_372_036_854_775_807n) throw new Error("Invalid USDC units");
  const whole = (units / USDC_UNITS_PER_TOKEN).toString();
  const fraction = (units % USDC_UNITS_PER_TOKEN).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/** SEP-0007 payment request scoped to the Circle-issued Testnet asset. */
export function usdcPaymentRequestUri(destination: string): string {
  if (!/^G[A-Z2-7]{55}$/.test(destination)) throw new Error("Invalid Stellar destination");
  const params = new URLSearchParams({
    destination,
    asset_code: STELLAR_TESTNET_USDC.code,
    asset_issuer: STELLAR_TESTNET_USDC.issuer,
    network_passphrase: "Test SDF Network ; September 2015",
  });
  return `web+stellar:pay?${params.toString()}`;
}
