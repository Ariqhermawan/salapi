import "server-only";

import { Networks, StrKey } from "@stellar/stellar-sdk";
import { nativeBalanceToStroops } from "@/lib/money";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact } from "@/lib/usdc";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const REQUEST_TIMEOUT_MS = 4_000;
const MAX_RESPONSE_BYTES = 262_144;
const MAX_ACCOUNT_SUBENTRIES = 1_000_000;
const MAX_LEDGER_STROOPS = 1_000_000_000_000;

type HorizonBalance = {
  asset_type?: unknown;
  asset_code?: unknown;
  asset_issuer?: unknown;
  balance?: unknown;
  limit?: unknown;
  buying_liabilities?: unknown;
  selling_liabilities?: unknown;
  is_authorized?: unknown;
};
export type TestnetAccount = {
  account_id: string;
  sequence: string;
  subentry_count: number;
  num_sponsoring: number;
  num_sponsored: number;
  balances: HorizonBalance[];
  /** The account asks every sender for a memo (SEP-29: data entry config.memo_required = "1", base64 from Horizon). */
  memoRequired: boolean;
};

export type TestnetFeeParameters = { baseReserveStroops: bigint; baseFeeStroops: bigint };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validBalances(value: unknown): value is HorizonBalance[] {
  return Array.isArray(value) && value.length <= 1_000 && value.every(object);
}

function accountCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_ACCOUNT_SUBENTRIES;
}

/** Horizon reports ledger stroop amounts as JSON numbers, not strings. */
function ledgerStroops(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MAX_LEDGER_STROOPS;
}

/** Read only the fixed Stellar Testnet Horizon host; this never provisions a wallet. */
export async function readTestnetAccount(address: string): Promise<TestnetAccount | null> {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new Error("Invalid Stellar account");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${HORIZON_TESTNET}/accounts/${encodeURIComponent(address)}`, {
      cache: "no-store", redirect: "error", signal: controller.signal,
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Stellar Testnet account lookup failed");
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new Error("Stellar account response was too large");
    const value: unknown = await response.json();
    if (!object(value) || value.account_id !== address || typeof value.sequence !== "string"
      || !/^(?:0|[1-9]\d{0,19})$/.test(value.sequence) || !accountCount(value.subentry_count)
      || !accountCount(value.num_sponsoring) || !accountCount(value.num_sponsored) || !validBalances(value.balances))
      throw new Error("Invalid Stellar Testnet account response");
    return {
      account_id: address, sequence: value.sequence, subentry_count: value.subentry_count,
      num_sponsoring: value.num_sponsoring, num_sponsored: value.num_sponsored, balances: value.balances,
      memoRequired: object(value.data) && value.data["config.memo_required"] === "MQ==",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Latest Horizon ledger parameters make reserve and inclusion checks track Testnet. */
export async function readTestnetFeeParameters(): Promise<TestnetFeeParameters> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${HORIZON_TESTNET}/ledgers?order=desc&limit=1`, {
      cache: "no-store", redirect: "error", signal: controller.signal,
    });
    if (!response.ok) throw new Error("Stellar Testnet fee parameters are unavailable");
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new Error("Stellar ledger response was too large");
    const value: unknown = await response.json();
    if (!object(value) || !object(value._embedded) || !Array.isArray(value._embedded.records) || value._embedded.records.length !== 1)
      throw new Error("Invalid Stellar Testnet ledger response");
    const ledger = value._embedded.records[0];
    if (!object(ledger) || !ledgerStroops(ledger.base_reserve_in_stroops)
      || typeof ledger.base_fee_in_stroops !== "number" || !Number.isSafeInteger(ledger.base_fee_in_stroops)
      || ledger.base_fee_in_stroops < 1 || ledger.base_fee_in_stroops > 1_000_000)
      throw new Error("Invalid Stellar Testnet fee parameters");
    return { baseReserveStroops: BigInt(ledger.base_reserve_in_stroops), baseFeeStroops: BigInt(ledger.base_fee_in_stroops) };
  } finally {
    clearTimeout(timeout);
  }
}

export type TestnetUsdcBalance = {
  trustline: boolean;
  authorized: boolean;
  /** Spendable: balance less selling liabilities, and 0 unless Circle has authorized the line. */
  balanceUnits: string;
  /** The raw line balance, authorized or not and before liabilities: what counts against the limit. "0" with no line. */
  heldUnits: string;
  /** Units already promised to arrive by open offers, which also count against the limit. "0" with no line or none
   *  reported; null when Horizon reported an unreadable figure. */
  buyingLiabilitiesUnits: string | null;
  /** The trustline limit in units, or null when there is no line or Horizon reported no readable limit. */
  limitUnits: string | null;
};

export function testnetUsdcBalance(account: TestnetAccount): TestnetUsdcBalance {
  const trustlines = account.balances.filter(balance => balance.asset_type === "credit_alphanum4"
    && balance.asset_code === STELLAR_TESTNET_USDC.code && balance.asset_issuer === STELLAR_TESTNET_USDC.issuer);
  if (trustlines.length > 1) throw new Error("Duplicate Circle USDC trustline");
  if (!trustlines.length) return { trustline: false, authorized: false, balanceUnits: "0", heldUnits: "0", buyingLiabilitiesUnits: "0", limitUnits: null };
  const line = trustlines[0];
  if (typeof line.balance !== "string") throw new Error("Invalid Circle USDC balance");
  const balance = usdcToUnitsExact(line.balance);
  const sellingLiabilities = line.selling_liabilities === undefined ? 0n
    : typeof line.selling_liabilities === "string" ? usdcToUnitsExact(line.selling_liabilities) : null;
  if (balance === null || sellingLiabilities === null || sellingLiabilities > balance)
    throw new Error("Invalid Circle USDC available balance");
  const authorized = line.is_authorized === true;
  const available = authorized ? balance - sellingLiabilities : 0n;
  // The limit and the buying liabilities only inform headroom checks (the USDC grant); an unreadable one is reported as
  // unknown, never as a failure of the balance read the wallet screens depend on.
  const limit = typeof line.limit === "string" ? usdcToUnitsExact(line.limit) : null;
  const buying = line.buying_liabilities === undefined ? 0n
    : typeof line.buying_liabilities === "string" ? usdcToUnitsExact(line.buying_liabilities) : null;
  return { trustline: true, authorized, balanceUnits: available.toString(), heldUnits: balance.toString(),
    buyingLiabilitiesUnits: buying === null ? null : buying.toString(), limitUnits: limit === null ? null : limit.toString() };
}

/**
 * How much more this USDC line can receive: limit − balance − buying liabilities, the room Stellar checks before it
 * credits a payment. The raw balance counts, not what is spendable: selling liabilities and a missing authorization
 * lower what can be spent, never what the line holds. Null when there is no line or the limit or the buying liabilities
 * are unknown, so a headroom check (the grant's `≥ 100 USDC`, DESIGN §1.6 step 5) never passes on a guess.
 */
export function usdcLineHeadroomUnits(line: TestnetUsdcBalance): bigint | null {
  if (!line.trustline || line.limitUnits === null || line.buyingLiabilitiesUnits === null) return null;
  const room = BigInt(line.limitUnits) - BigInt(line.heldUnits) - BigInt(line.buyingLiabilitiesUnits);
  return room > 0n ? room : 0n;
}

/** Native balance, sponsored reserves, and operation fees are checked server-side only. */
export function hasNetworkFeeBalance(
  account: TestnetAccount,
  parameters: TestnetFeeParameters,
  operationCount: number,
  additionalSubentries = 0,
): boolean {
  if (!Number.isSafeInteger(operationCount) || operationCount < 1 || operationCount > 100
    || !Number.isSafeInteger(additionalSubentries) || additionalSubentries < 0 || additionalSubentries > 100)
    return false;
  const native = account.balances.filter(balance => balance.asset_type === "native");
  if (native.length !== 1 || typeof native[0].balance !== "string") return false;
  const amount = nativeBalanceToStroops(native[0].balance);
  if (amount === null || parameters.baseReserveStroops <= 0n || parameters.baseFeeStroops <= 0n) return false;
  const liabilities = native[0].selling_liabilities === undefined ? 0n
    : typeof native[0].selling_liabilities === "string" ? nativeBalanceToStroops(native[0].selling_liabilities) : null;
  if (liabilities === null || liabilities > amount) return false;
  const reserveUnits = 2n + BigInt(account.subentry_count) + BigInt(account.num_sponsoring)
    - BigInt(account.num_sponsored) + BigInt(additionalSubentries);
  const reserve = (reserveUnits > 0n ? reserveUnits : 0n) * parameters.baseReserveStroops;
  const operationFees = BigInt(operationCount) * parameters.baseFeeStroops;
  return amount - liabilities >= reserve + operationFees;
}

export async function assertStellarTestnet(): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${HORIZON_TESTNET}/`, { cache: "no-store", redirect: "error", signal: controller.signal });
    if (!response.ok) throw new Error("Stellar Testnet is unavailable");
    const root: unknown = await response.json();
    if (!object(root) || root.network_passphrase !== Networks.TESTNET)
      throw new Error("The configured network is not Stellar Testnet");
  } finally {
    clearTimeout(timeout);
  }
}
