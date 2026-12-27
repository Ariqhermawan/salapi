import "server-only";

import type { HomeCauseCatalog } from "@/lib/home-campaigns";
import type { MarketPriceResult } from "@/lib/market-prices";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { firstHomeCauses } from "@/lib/server/causePublicRoutes";
import { homeListsOwnCauses } from "@/lib/server/causeV5Launch";
import { inTime } from "@/lib/server/early-read";
import { homeUsdcFields, networkBaseReserve, viewerUsdcPhase, type HomeUsdcFields } from "@/lib/server/homeUsdcBalance";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { networkFeeSponsored, stroopsToPesos } from "@/lib/server/stellar";
import { accountRead } from "@/lib/server/walletReadiness";

type HomeBalance = { ownerId: string; wallet: { address: string; pesos: number; nativeStroops: string } & HomeUsdcFields };
/** `organizer`: the account again when Home lists its own causes (null when not, or not known). Null: Home's own reads say it. */
export type HomeFirstReads = {
  wallet: Promise<HomeBalance & { organizer: string | null } | null>;
  causes: Promise<{ first: HomeCauseCatalog | null; organizer: string | null } | null>;
  prices: Promise<MarketPriceResult | null>;
};

/** The figures walletState answers (app/actions.ts), from the same readers, but read-only: a wallet that does not exist
 *  or is not active yet is null here, never created or funded. */
async function homeBalance(account: ReturnType<typeof readAccountWallet>): Promise<HomeBalance | null> {
  const [read, phase] = await Promise.all([account, viewerUsdcPhase()]);
  if (!read.ok) return null;
  const baseReserve = phase !== "off" && !networkFeeSponsored() ? networkBaseReserve() : null;
  const held = await accountRead(read.address);
  if (!held) return null;
  const usdc = await homeUsdcFields({ publicKey: read.address, ownerId: read.ownerId, account: held.account }, phase, baseReserve);
  return { ownerId: read.ownerId, wallet: { address: read.address, pesos: stroopsToPesos(held.nativeStroops), nativeStroops: held.nativeStroops.toString(), ...usdc } };
}

/** The page's answer stays open until these are in, so none may hang: Auth has no time limit of its own. */
const PAGE_READS_MS = 5_000;
const answered = async <T,>(read: Promise<T | null>): Promise<T | null> => { try { return await inTime(read, PAGE_READS_MS) ?? null; } catch { return null; } };

/**
 * What a signed-in Home shows first, read while the phone still loads the app's code: on a cold start these reads used to
 * begin only after it (27 Dec 2026: balance at 5.8 s, first paint at 4.0 s). Nothing waits for them: the page hands the
 * promises on (app/app/page.tsx) and each answer follows it. Never rejects; a failed or slow read is null, and Home's own reads,
 * which always run, show the failure.
 */
export function homeFirstReads(): HomeFirstReads {
  const account = readAccountWallet();
  const organizer = account.then(async read => "ownerId" in read && read.ownerId && await homeListsOwnCauses(read.ownerId) ? read.ownerId : null);
  return {
    // With the organizer's answer: their card is not called "Total balance", and their own causes come before the picks.
    wallet: answered(Promise.all([homeBalance(account), organizer]).then(([balance, own]) => balance && { ...balance, organizer: own })),
    causes: answered(Promise.all([firstHomeCauses(), organizer]).then(([first, own]) => ({ first, organizer: own }))),
    prices: answered(getMarketPrices()),
  };
}
