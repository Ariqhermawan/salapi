// You as a profile (owner decision 14 Dec 2026, board Y1v2): the account's own gifts and tips, and what its public
// profile may show. Pure, shared by the server read (lib/server/youProfile.ts) and the screen.
import type { OrganizerSocials } from "./organizer-socials";
import type { CauseRouteKey } from "./cause-deployment";

export type GiftAsset = "XLM" | "USDC";
/** One confirmed Cause donation of this account (cause_campaign_v2_operations). `route` is the cause's id in /cause/<route>. */
export type YouGift = { route: string; asset: GiftAsset; units: string; at: string };
export type YouTip = { asset: GiftAsset; units: string; at: string };
export type YouProfile = {
  ownerId: string;
  socials: OrganizerSocials;
  /** Auth app_metadata `salapi_show_giving`: off until the account turns it on. */
  showGiving: boolean;
  /** Auth app_metadata `salapi_shown_causes` (lib/you-causes.ts): the supported causes its public profile names. */
  shownCauses: string[];
  followers: number | null;
  following: number | null;
  /** Null when they could not be read in full: never a wrong total. */
  gifts: YouGift[] | null;
  tips: YouTip[] | null;
};
/** Totals in the asset's smallest unit (7 decimals for both), as strings so they survive JSON. */
export type GivingSummary = {
  usdcUnits: string; xlmStroops: string; causes: number; since: string | null; monthUsdcUnits: string; tipsUsdcUnits: string;
};

const UNITS = /^[1-9]\d{0,38}$/;

/** One stored donate row → a gift, or null when anything about it does not check out. `routeOf` maps a contract to its
 *  asset and route key (lib/server/causeDeployments.ts). The receipt's gross amount wins over the column, as Trending. */
export function storedGift(row: unknown, routeOf: (contractId: string) => { asset: GiftAsset; key: CauseRouteKey } | null): YouGift | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  const receipt = value.receipt && typeof value.receipt === "object" ? value.receipt as Record<string, unknown> : {};
  const units = typeof receipt.grossStroops === "string" ? receipt.grossStroops : value.amount_stroops;
  const deployment = typeof value.contract_id === "string" ? routeOf(value.contract_id) : null;
  const at = typeof value.confirmed_at === "string" && !Number.isNaN(Date.parse(value.confirmed_at)) ? value.confirmed_at : null;
  const campaign = typeof value.campaign_id === "string" && /^\d{1,20}$/.test(value.campaign_id) ? value.campaign_id : null;
  if (!deployment || !at || !campaign || typeof units !== "string" || !UNITS.test(units)) return null;
  // The route id of lib/cause-deployment.ts causeRouteId, written out so node tests load this module without its import.
  return { route: `${deployment.key}-${campaign}`, asset: deployment.asset, units, at };
}

/** The tip inside a Cause v5 donation: it is part of the donate payment, so it is saved only in that row's receipt. */
export function storedGiftTip(row: unknown, routeOf: Parameters<typeof storedGift>[1]): YouTip | null {
  const gift = storedGift(row, routeOf);
  const units = gift && (row as { receipt?: { tipStroops?: unknown } | null }).receipt?.tipStroops;
  return gift && typeof units === "string" && UNITS.test(units) ? { asset: gift.asset, units, at: gift.at } : null;
}

export function storedTip(row: unknown): YouTip | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  if ((value.asset !== "XLM" && value.asset !== "USDC") || typeof value.amount_units !== "string" || !UNITS.test(value.amount_units) ||
    typeof value.confirmed_at !== "string" || Number.isNaN(Date.parse(value.confirmed_at))) return null;
  return { asset: value.asset, units: value.amount_units, at: value.confirmed_at };
}

/** All-time and this-month totals. "This month" is the calendar month of `now` in the reader's own time zone; a caller
 *  that is not the reader (the server) names the month itself with `monthOf`. */
export function givingSummary(gifts: readonly YouGift[], tips: readonly YouTip[], now: Date,
  monthOf: (iso: string) => string = iso => `${new Date(iso).getFullYear()}-${new Date(iso).getMonth()}`): GivingSummary {
  const thisMonth = monthOf(now.toISOString());
  let usdc = 0n, xlm = 0n, month = 0n, tipped = 0n;
  let since: string | null = null;
  for (const gift of gifts) {
    const units = BigInt(gift.units);
    if (gift.asset === "USDC") usdc += units; else xlm += units;
    if (gift.asset === "USDC" && monthOf(gift.at) === thisMonth) month += units;
    if (since === null || gift.at < since) since = gift.at;
  }
  for (const tip of tips) if (tip.asset === "USDC") tipped += BigInt(tip.units);
  return { usdcUnits: usdc.toString(), xlmStroops: xlm.toString(), causes: new Set(gifts.map(gift => gift.route)).size, since,
    monthUsdcUnits: month.toString(), tipsUsdcUnits: tipped.toString() };
}
