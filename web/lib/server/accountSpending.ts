import "server-only";
import { availableBalanceFromHorizon } from "@/lib/available-balance";
import type { UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { networkFeeSponsored } from "@/lib/server/stellar";
import { readAccountWallet } from "./accountWallet";
import { testnetUsdcBalance, type TestnetAccount } from "./usdcWallet";
import { cachedRead, READ_TTL } from "./shortReadCache";

/** The Circle USDC line from the same Horizon account JSON, or null when it cannot be read (it never fails the XLM read). */
function usdcFromAccount(account: unknown): UsdcSpendingBalance | null {
  try {
    const balances = account && typeof account === "object" ? (account as { balances?: unknown }).balances : null;
    if (!Array.isArray(balances) || balances.length > 1_000
      || !balances.every(balance => !!balance && typeof balance === "object" && !Array.isArray(balance))) return null;
    const usdc = testnetUsdcBalance({ balances } as TestnetAccount);
    return { trustline: usdc.trustline, authorized: usdc.authorized, availableUnits: usdc.balanceUnits };
  } catch { return null; }
}

/**
 * The signed-in owner's balances from one Horizon account read: `balance` is spendable XLM (native less the reserve and
 * liabilities), which the legacy XLM flows spend and every flow pays its network fee from; `usdc` is the Circle USDC
 * line in the design's non-null shape `{ trustline, authorized, availableUnits }` (DESIGN §1.5). When that line cannot
 * be read, `usdc` is left out (never null and never a made-up "no trustline"), so a USDC flow reads a missing field as
 * "could not be confirmed" (usdcBalanceUnavailableResult). The XLM part and its failures are exactly what
 * `readAccountSpending` gave. `networkFeeSponsored: true` is added only while Salapi pays network fees.
 */
/** `display` is the private spending GET's only (app/api/account/spending): it reads the account and the latest ledger
 *  through the server's few-second copy (lib/server/shortReadCache.ts), the account never when `fresh`. Every money
 *  flow calls this without it and reads Horizon directly, as before. */
export async function readAccountBalances(expectedAddress?: string, display?: { fresh: boolean }) {
  const owner = await readAccountWallet();
  if (!owner.ok) return owner;
  if (expectedAddress && owner.address !== expectedAddress)
    return { ok: false as const, ownerId: owner.ownerId, code: "wallet-changed" };
  try {
    const read = async (path: string) => {
      const response = await fetch(`https://horizon-testnet.stellar.org/${path}`, {
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4_000),
      });
      if (!response.ok) throw Error("Balance unavailable");
      return response.json();
    };
    const [account, ledgers] = await Promise.all(display ? [
      cachedRead(`horizon-account:${owner.address}`, READ_TTL.account, () => read(`accounts/${owner.address}`), { fresh: display.fresh }),
      cachedRead("horizon-ledger:latest", READ_TTL.ledger, () => read("ledgers?order=desc&limit=1")),
    ] : [read(`accounts/${owner.address}`), read("ledgers?order=desc&limit=1")]);
    const balance = availableBalanceFromHorizon(account, ledgers?._embedded?.records?.[0], owner.address);
    if (!balance) throw Error("Invalid balance");
    const usdc = usdcFromAccount(account);
    // NETWORK_FEE_SPONSOR_MODE=on: Salapi pays the network fee (docs/usdc-migration/FEE-SPONSORSHIP.md), so no flow
    // checks it against this wallet's XLM and the fee rows read "Paid by Salapi". Left out entirely while it is off.
    const sponsored = networkFeeSponsored() ? { networkFeeSponsored: true as const } : {};
    return { ok: true as const, ownerId: owner.ownerId, balance, ...(usdc ? { usdc } : {}), ...sponsored } as
      { ok: true; ownerId: string; balance: NonNullable<typeof balance>; usdc?: UsdcSpendingBalance; networkFeeSponsored?: true };
  } catch { return { ok: false as const, ownerId: owner.ownerId, code: "unavailable" }; }
}

/** The legacy name: the XLM flows (Send, donate, contribute, Arisan) read `balance` and ignore `usdc`. */
export const readAccountSpending = readAccountBalances;
