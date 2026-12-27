import "server-only";

import type { CauseV5HomeRow } from "@/lib/cause-v5-view";
import type { HomeCauseCatalog } from "@/lib/home-campaigns";
import type { MarketPriceResult } from "@/lib/market-prices";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { firstHomeCauses } from "@/lib/server/causePublicRoutes";
import { homeListsOwnCauses } from "@/lib/server/causeV5Launch";
import { ownedCausesV5 } from "@/lib/server/causeV5Lists";
import { inTime } from "@/lib/server/early-read";
import { homeUsdcFields, networkBaseReserve, viewerUsdcPhase, type HomeUsdcFields } from "@/lib/server/homeUsdcBalance";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { networkFeeSponsored, stroopsToPesos } from "@/lib/server/stellar";
import { walletHandle } from "@/lib/server/walletUsername";
import { accountRead } from "@/lib/server/walletReadiness";

type HomeBalance = { ownerId: string; wallet: { address: string; pesos: number; nativeStroops: string } & HomeUsdcFields };
/** `organizer`: the account again when Home lists its own causes (null when not, or not known). Null: Home's own reads say it. */
export type HomeFirstReads = {
  wallet: Promise<HomeBalance & { organizer: string | null } | null>;
  causes: Promise<{ first: HomeCauseCatalog | null; organizer: string | null } | null>;
  /** An organizer's own causes, as app/api/account/causes answers them: on a cold start they were the last thing to come (27 Dec
   *  2026: a second after the balance), as Home asked for them only once it knew who it was for. */
  own: Promise<{ ownerId: string; rows: CauseV5HomeRow[] } | null>;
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

/** Home's whole wallet card (app/home-read-actions.ts homeWalletOverview) for the read behind another screen, read-only as
 *  above. Null: an account without an active wallet, which Home itself sets up. Throws when a part cannot be read. */
export async function homeCard(fresh: boolean) {
  const account = readAccountWallet(), read = await account;
  if (!read.ok) return null;
  const [balance, handle, organizer] = await Promise.all([homeBalance(account), walletHandle(read.address, fresh), homeListsOwnCauses(read.ownerId)]);
  return balance && { ownerId: read.ownerId, wallet: balance.wallet, handle, ...(organizer ? { organizer: true as const } : {}) };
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
    own: answered(Promise.all([account, organizer]).then(async ([read, own]) =>
      read.ok && own ? { ownerId: read.ownerId, rows: await ownedCausesV5(read.ownerId, read.address) } : null)),
    prices: answered(getMarketPrices()),
  };
}
