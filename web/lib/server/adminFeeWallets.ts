import "server-only";
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { FEE_WALLETS, type FeeArrival, type FeeWalletFees, type FeeWalletRow, type FeeWalletsData } from "@/lib/admin-fee-wallets";
import { horizon } from "@/lib/server/adminGasFee";
import { feeWalletKeyState, listFeeWalletMoves } from "@/lib/server/feeWalletMoves";
import { CONTRACTS, networkFeeSponsor } from "@/lib/server/stellar";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact } from "@/lib/usdc";

// Loads the admin "Wallet fee" section (lib/admin-fee-wallets.ts): each fee wallet's USDC balance and every transfer it was
// part of, read live from Horizon, and which of them were Salapi's fees. No key is read from the wallets table anywhere in
// this feature: a fee wallet moves only with a key of its own in the server's settings (lib/server/feeWalletMoves.ts).

const PAGE = 200;
// ponytail: at most 10 Horizon pages (2,000 transfers) a wallet and view, flagged as partial past that. Store what was counted
// (cron) once a wallet has more.
const MAX_PAGES = 10;

/** The contracts that pay Salapi's fees. A new Cause contract or tip router in CONTRACTS counts by its name; the two retired
 *  Cause v5 deployments (docs/operations/deployments.md) are in no constant any more. */
const PAYERS: ReadonlyMap<string, "cause" | "tip"> = new Map([
  ...Object.entries(CONTRACTS).filter(([name]) => /^(?:causeCampaign|tipRouter)/.test(name)).map(([name, id]): [string, "cause" | "tip"] => [id, name.startsWith("tip") ? "tip" : "cause"]),
  ["CBQENVQPWXVRQNVJMGW7LBJ7FDG2XOZYEYJBEJCU5AAFOEON252TL7OK", "cause"], ["CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2", "cause"],
]);
/** The fee of one USDC withdrawal (WITHDRAWAL_FEE_UNITS in app/usdc-wallet-actions.ts, which can only export actions). */
const WITHDRAWAL_FEE_UNITS = 2_500_000n;
const HASH = /^[a-f0-9]{64}$/;

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);
const isUsdc = (value: Json) => value.asset_code === STELLAR_TESTNET_USDC.code && value.asset_issuer === STELLAR_TESTNET_USDC.issuer;

function calledContract(operation: Json): string | null {
  const first: unknown = Array.isArray(operation.parameters) ? operation.parameters[0] : null;
  if (!object(first) || first.type !== "Address" || typeof first.value !== "string") return null;
  try { return String(scValToNative(xdr.ScVal.fromXDR(first.value, "base64"))); } catch { return null; }
}

/**
 * The fee one Horizon operation paid this wallet, or null for any other transfer: a personal one, a refund, an organizer's
 * own money.
 * - Cause and tip: a call to one of Salapi's contracts. Each of them pays its fee in two equal parts from one payer to two
 *   wallets, so only a part with its equal beside it is a fee. What the wallet's owner gets as an organizer or donor has none.
 * - Withdrawal: exactly 0.25 USDC as the second operation of its transaction, right after the withdrawal itself.
 */
export function feeArrival(operation: unknown, wallet: string): FeeArrival | null {
  if (!object(operation) || operation.transaction_successful !== true || typeof operation.transaction_hash !== "string"
    || !HASH.test(operation.transaction_hash) || typeof operation.created_at !== "string") return null;
  const arrival = (units: bigint, source: FeeArrival["source"]) => ({ hash: operation.transaction_hash as string, at: operation.created_at as string, units, source });
  if (operation.type === "payment") {
    const second = typeof operation.id === "string" && /^\d{1,20}$/.test(operation.id) && (BigInt(operation.id) & 0xfffn) === 2n;
    return second && isUsdc(operation) && operation.to === wallet && operation.from !== wallet && usdcToUnitsExact(operation.amount) === WITHDRAWAL_FEE_UNITS
      ? arrival(WITHDRAWAL_FEE_UNITS, "withdrawal") : null;
  }
  const source = operation.type === "invoke_host_function" ? PAYERS.get(calledContract(operation) ?? "") : undefined;
  if (!source || !Array.isArray(operation.asset_balance_changes)) return null;
  const transfers = operation.asset_balance_changes.filter((change): change is Json => object(change) && change.type === "transfer" && isUsdc(change));
  const part = transfers.find(change => change.to === wallet && change.from !== wallet
    && transfers.some(other => other.to !== wallet && other.from === change.from && other.amount === change.amount));
  const units = part ? usdcToUnitsExact(part.amount) : null;
  return units ? arrival(units, source) : null;
}

/** Every fee this wallet ever received, newest first; null when Horizon cannot be read. */
async function readFees(wallet: string): Promise<FeeWalletFees | null> {
  const arrivals: FeeArrival[] = [];
  let next = `accounts/${wallet}/payments?order=desc&limit=${PAGE}`, read = 0;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await horizon(next);
      // An account Horizon does not know received nothing.
      if (body === null && page === 0) return { arrivals, truncated: false, read };
      const { _embedded: embedded, _links: links } = object(body) ? body : {};
      const records = object(embedded) ? embedded.records : null;
      if (!Array.isArray(records)) return null;
      read += records.length;
      for (const record of records) { const fee = feeArrival(record, wallet); if (fee) arrivals.push(fee); }
      if (records.length < PAGE) return { arrivals, truncated: false, read };
      const href = object(links) && object(links.next) ? links.next.href : null;
      if (typeof href !== "string") return { arrivals, truncated: true, read };
      next = href;
    }
    return { arrivals, truncated: true, read };
  } catch { return null; }
}

async function readBalance(wallet: string): Promise<FeeWalletRow["balance"]> {
  try {
    const account = await readTestnetAccount(wallet);
    if (!account) return null;
    const line = testnetUsdcBalance(account);
    return { heldUnits: BigInt(line.heldUnits), spendableUnits: BigInt(line.balanceUnits) };
  } catch { return null; }
}

export async function loadFeeWallets(now = new Date()): Promise<FeeWalletsData> {
  // First: a move still under way is settled before the balances it changes are read.
  const moves = await listFeeWalletMoves();
  const wallets = await Promise.all(FEE_WALLETS.map(async wallet => {
    const [balance, fees] = await Promise.all([readBalance(wallet.address), readFees(wallet.address)]);
    return { wallet, key: feeWalletKeyState(wallet), balance, fees };
  }));
  return { wallets, moves, sponsored: networkFeeSponsor().state === "on", now };
}
