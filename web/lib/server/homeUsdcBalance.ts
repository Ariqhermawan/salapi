import "server-only";

import { availableBalanceFromHorizon } from "@/lib/available-balance";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { usdcForUser, usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { readTestnetFeeParameters, testnetUsdcBalance, type TestnetAccount, type TestnetFeeParameters } from "@/lib/server/usdcWallet";

/*
 * Home's USDC balance (DESIGN.md §2 PR-12), read from the Horizon account JSON the wallet's readiness read already
 * fetched (Horizon returns every balance in one answer), so the `off` path makes no request beyond what Home made
 * before. The rollout switch is server-only; walletState returns what to show, never the switch itself.
 *
 * - A guest (the shared demo signer) gets nothing: never a USDC figure, whatever the demo account holds [C25].
 * - A USDC user (usdcForUser: a preview owner, or everyone in `default`) gets `asset: "USDC"`, the USDC units and the
 *   XLM available for network fees. Only this case reads anything more: the latest ledger's base reserve.
 * - Anyone else gets `usdcUnits` only while that wallet holds USDC (> 0), in every phase, so a rollback to `off`
 *   never hides USDC someone holds [C10]. A wallet without USDC gets nothing, and its Home is unchanged.
 */

export type HomeUsdcFields = {
  /** Present when this signed-in user's money is USDC (usdcForUser): Home shows USDC first. */
  asset?: "USDC";
  /** Spendable Circle USDC units (balance − selling liabilities; 0 unless Circle authorized the line), as digits. */
  usdcUnits?: string;
  /** XLM available for network fees (native − reserve − liabilities, in stroops), for a USDC user only. */
  xlmAvailableStroops?: string;
};

type AccountJson = Readonly<Record<string, unknown>>;

/** The phase for this request: the server's switch, or on dev/CI servers the E2E harness cookie ([C21]). */
export async function viewerUsdcPhase(): Promise<UsdcRolloutPhase> {
  return (await harnessRolloutPhase()) ?? usdcRolloutPhase();
}

/** Spendable Circle USDC units in an account JSON already read: 0n with no trustline, null when the line cannot be read. */
export function accountUsdcUnits(account: AccountJson | null): bigint | null {
  const balances = account?.balances;
  if (!Array.isArray(balances) || balances.length > 1_000
    || !balances.every(balance => !!balance && typeof balance === "object" && !Array.isArray(balance))) return null;
  try { return BigInt(testnetUsdcBalance({ balances } as TestnetAccount).balanceUnits); }
  catch { return null; }
}

/**
 * What Home adds to the wallet state. `readFees` (the latest ledger) is called only for a USDC user; when it fails,
 * the XLM figure is left out rather than guessed. Never throws for an unreadable USDC line: that field is left out.
 */
export async function homeUsdcFields(
  snapshot: { publicKey: string; ownerId: string | null; account: AccountJson | null },
  phase: UsdcRolloutPhase,
  readFees: () => Promise<TestnetFeeParameters> = readTestnetFeeParameters,
): Promise<HomeUsdcFields> {
  if (!snapshot.ownerId || !snapshot.account) return {};
  const units = accountUsdcUnits(snapshot.account);
  if (!usdcForUser(snapshot.ownerId, phase)) return units !== null && units > 0n ? { usdcUnits: units.toString() } : {};
  const fees = await readFees().catch(() => null);
  // The base reserve is validated by readTestnetFeeParameters (a safe integer number of stroops on Horizon).
  const xlm = fees ? availableBalanceFromHorizon(snapshot.account, { base_reserve_in_stroops: Number(fees.baseReserveStroops) }, snapshot.publicKey) : null;
  return {
    asset: "USDC",
    ...(units !== null ? { usdcUnits: units.toString() } : {}),
    ...(xlm ? { xlmAvailableStroops: xlm.availableStroops } : {}),
  };
}
