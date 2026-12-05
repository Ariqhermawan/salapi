import "server-only";

import { availableBalanceFromHorizon } from "@/lib/available-balance";
import { harnessRolloutPhase, harnessUsdcGrantMode } from "@/lib/server/e2eHarness";
import { usdcForUser, usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { readTestnetFeeParameters, testnetUsdcBalance, type TestnetAccount, type TestnetFeeParameters } from "@/lib/server/usdcWallet";

/*
 * Home's USDC balance (DESIGN.md §2 PR-12), read from the Horizon account JSON the wallet's readiness read already
 * fetched (Horizon returns every balance in one answer), so the `off` path makes no request beyond what Home made
 * before. The rollout switch is server-only; walletState returns what to show, never the switch itself.
 *
 * - A guest (the shared demo signer) gets nothing: never a USDC figure, whatever the demo account holds [C25].
 * - A USDC user (usdcForUser: a preview owner, or everyone in `default`) gets `asset: "USDC"`, the USDC units, and,
 *   when Home asks for it, the XLM available for network fees (the base reserve comes from a cached ledger read).
 * - Anyone else gets `usdcUnits` only while that wallet holds USDC (> 0), in every phase, so a rollback to `off`
 *   never hides USDC someone holds [C10]. A wallet without USDC gets nothing, and its Home is unchanged.
 *
 * `usdcUnits` is the USDC the line holds (its raw balance): Home shows it whether or not Circle has authorized the line
 * or part of it sits in an offer, so a held balance is never hidden. What can be spent stays the spend paths' own read
 * (usdcSpendCheck, walletUsdcState), which use the spendable amount.
 */

export type HomeUsdcFields = {
  /** Present when this signed-in user's money is USDC (usdcForUser): Home shows USDC first. */
  asset?: "USDC";
  /** The Circle USDC units the line holds (its balance, authorized or not, before liabilities), as digits. */
  usdcUnits?: string;
  /** XLM available for network fees (native − reserve − liabilities, in stroops), for a USDC user on Home only. */
  xlmAvailableStroops?: string;
};

type AccountJson = Readonly<Record<string, unknown>>;

/** The phase for this request: the server's switch, or on dev/CI servers the E2E harness cookie ([C21]). */
export async function viewerUsdcPhase(): Promise<UsdcRolloutPhase> {
  return (await harnessRolloutPhase()) ?? usdcRolloutPhase();
}

/**
 * [C25] Whether a guest's Sign in may offer the 100 Testnet USDC: only while the phase is not `off` AND the grant is
 * on (USDC_GRANT_MODE=signup, never on a Vercel Preview or Development deployment). Preview acceptance runs with grants
 * off (runbook §3.7), and then no guest is promised a grant that would not come. Settings and the dev/CI harness
 * cookies only: no request. The grant module is loaded only once the phase is not `off`, so `off` costs nothing.
 */
export async function guestUsdcGrantOffer(): Promise<boolean> {
  try {
    if (await viewerUsdcPhase() === "off") return false;
    if (await harnessUsdcGrantMode() === "signup") return true;
    const { usdcGrantMode } = await import("@/lib/server/usdcGrants");
    return usdcGrantMode() === "signup";
  } catch { return false; }
}

/** The Circle USDC units an account JSON already read holds: 0n with no trustline, null when the line cannot be read. */
export function accountUsdcUnits(account: AccountJson | null): bigint | null {
  const balances = account?.balances;
  if (!Array.isArray(balances) || balances.length > 1_000
    || !balances.every(balance => !!balance && typeof balance === "object" && !Array.isArray(balance))) return null;
  try { return BigInt(testnetUsdcBalance({ balances } as TestnetAccount).heldUnits); }
  catch { return null; }
}

/** How long one ledger's base reserve is reused: a network parameter that changes only by a validator vote. */
export const BASE_RESERVE_TTL_MS = 60 * 60 * 1000;
let baseReserveCache: { stroops: bigint; until: number } | null = null;
let baseReserveRead: Promise<bigint | null> | null = null;

/**
 * Stellar Testnet's base reserve in stroops, from the latest ledger, kept for BASE_RESERVE_TTL_MS per server instance.
 * Concurrent callers share one read; a failed read is not kept, and answers null (the XLM figure is then left out).
 * Never rejects, so a caller can start it early and await it later.
 */
export function networkBaseReserve(readFees: () => Promise<TestnetFeeParameters> = readTestnetFeeParameters, nowMs = Date.now()): Promise<bigint | null> {
  if (baseReserveCache && baseReserveCache.until > nowMs) return Promise.resolve(baseReserveCache.stroops);
  baseReserveRead ??= readFees().then(fees => {
    baseReserveCache = { stroops: fees.baseReserveStroops, until: nowMs + BASE_RESERVE_TTL_MS };
    return fees.baseReserveStroops;
  }, () => null).finally(() => { baseReserveRead = null; });
  return baseReserveRead;
}

/**
 * What Home adds to the wallet state. `baseReserve` is the network's base reserve (networkBaseReserve), or null when
 * the caller does not show the network-fee balance (Settings): then no XLM figure is computed or read. A USDC line or
 * a reserve that cannot be read leaves its field out rather than guessing it. Never throws for those.
 */
export async function homeUsdcFields(
  snapshot: { publicKey: string; ownerId: string | null; account: AccountJson | null },
  phase: UsdcRolloutPhase,
  baseReserve: Promise<bigint | null> | null,
): Promise<HomeUsdcFields> {
  if (!snapshot.ownerId || !snapshot.account) return {};
  const units = accountUsdcUnits(snapshot.account);
  if (!usdcForUser(snapshot.ownerId, phase)) return units !== null && units > 0n ? { usdcUnits: units.toString() } : {};
  const reserve = baseReserve === null ? null : await baseReserve;
  // The base reserve is a few million stroops (0.5 XLM on Testnet), validated by readTestnetFeeParameters.
  const xlm = reserve === null ? null
    : availableBalanceFromHorizon(snapshot.account, { base_reserve_in_stroops: Number(reserve) }, snapshot.publicKey);
  return {
    asset: "USDC",
    ...(units !== null ? { usdcUnits: units.toString() } : {}),
    ...(xlm ? { xlmAvailableStroops: xlm.availableStroops } : {}),
  };
}
