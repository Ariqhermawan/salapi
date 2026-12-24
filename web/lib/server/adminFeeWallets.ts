import "server-only";
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { FEE_WALLETS, type FeeArrival, type FeeWalletsData } from "@/lib/admin-fee-wallets";
import { feeWalletKeyState, listFeeWalletMoves } from "@/lib/server/feeWalletMoves";
import { CONTRACTS, networkFeeSponsor } from "@/lib/server/stellar";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact } from "@/lib/usdc";

// What Fee masuk needs beside the ledger (lib/server/feeLedger.ts): which fee wallets the panel can move USDC from and what it
// moved, and the rule that says which transfer is a Salapi fee. No key is read from the wallets table anywhere in this
// feature: a fee wallet moves only with a key of its own in the server's settings (lib/server/feeWalletMoves.ts).

/**
 * The contracts that pay Salapi's fees. A new Cause contract or tip router in CONTRACTS counts by its name; the two retired
 * Cause v5 deployments (docs/operations/deployments.md) are in no constant any more.
 *
 * The ledger keeps what these rules said on the day a move was copied. A fee that came in before its contract was known here is
 * stored as "other", and the hourly cron answers 503 for it once the contract is known. The repair is the owner's, in the
 * database: `truncate public.fee_ledger;`. The next cron copies every move from Stellar again, by the rules as they are now.
 * The same after a change to feeArrival below, or to the names in ACT (lib/server/feeLedger.ts), which no check finds.
 */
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

/** Settles a move that is still under way before it lists them. */
export async function loadFeeWallets(now = new Date()): Promise<FeeWalletsData> {
  const moves = await listFeeWalletMoves();
  return { wallets: FEE_WALLETS.map(wallet => ({ wallet, key: feeWalletKeyState(wallet) })), moves, sponsored: networkFeeSponsor().state === "on", now };
}
