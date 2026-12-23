/**
 * You's News, Supported and Saved tabs (owner pick, board Y1v3, 14 Dec 2026). Pure and network free, so node tests load
 * it: which causes the tabs ask for, and how a news card writes its time.
 */
import type { OrganizerCause } from "./cause-organizer.ts";
import type { CauseV5HomeRow } from "./cause-v5-view.ts";
import type { Locale } from "./i18n/config.ts";
import type { OrganizerActivityItem } from "./organizer-activity.ts";
import type { YouGift } from "./you-profile.ts";

/** At most this many causes per tab are read: the newest supported, the newest saved. */
export const YOU_TAB_CAUSES = 12;
const SUPPORTED_ROUTE = /^v[2345]-[1-9]\d{0,19}$/;
// Saved keeps a Cause v1 cause by its bare id (lib/saved-causes.ts), never as "v1-N".
const SAVED_ROUTE = /^(?:[1-9]\d{0,19}|v[2345]-[1-9]\d{0,19})$/;

/** `units`: the account's confirmed gifts to it, added up in its asset's seven-decimal units; only its owner sees it
 *  (owner, 14 Dec 2026: "so they are aware"). A public profile names the cause and month, never the amount. */
export type SupportedCause = { route: string; firstAt: string; asset: YouGift["asset"]; units: string };
/** `done`: the cause is finished (causeDone, the organizer page's Completed rule); You's Ongoing and Done
 *  filter reads it (owner, 14 Dec 2026). Absent in an older answer, read as ongoing. */
export type YouCause = { route: string; title: string; coverSrc: string | null; organizer: { wallet: string; handle: string | null }; done?: boolean };
/** A finished cause by its on-chain state: paid out or closed, and a Cause v5 that will never take a gift again. */
const DONE = new Set(["Released", "Closed", "Ended", "Refunding", "Frozen"]);
export const causeDone = (state: string) => DONE.has(state);
/** `causes`: the supported and saved causes that verified. `news` and `saved` (ids, newest first) are null when unread.
 *  `kept`: what You last showed this account, drawn while the tabs are read again (it may lack a cause given to since). */
export type YouTabsResult = ({ ok: true; causes: YouCause[]; news: OrganizerActivityItem[] | null; saved: string[] | null; kept?: true } | { ok: false })
  & { organized?: YouOrganizedCause[] | null };
/** A cause the account started, for You's "Your causes" tab (owner, 20 Dec 2026: an organizer's causes show on the
 *  profile, as everyone already sees them on the public one). `raised`: its net total in its asset's seven-decimal
 *  units. `manage`: its Manage page. `offProfile`: the account's public profile does not list it. `organized` is [] for
 *  an account that started none, null when unread, and absent from an older server. */
export type YouOrganizedCause = YouCause & { asset: "XLM" | "USDC"; raised: string; manage: string; offProfile?: true };

/** The rows of "Your causes", newest first as the public profile lists them; a Cause v1 cause keeps its bare route
 *  (`causeHref`), while every Manage page is `/manage/<version>-<id>`. */
export function organizedCauses(causes: readonly OrganizerCause[], wallet: string, handle: string | null): YouOrganizedCause[] {
  return causes.map(cause => ({
    route: cause.version === "v1" ? cause.id : `${cause.version}-${cause.id}`, title: cause.title, coverSrc: cause.coverSrc,
    organizer: { wallet, handle }, done: causeDone(cause.state), asset: cause.asset ?? "XLM", raised: cause.netTotal,
    manage: `/manage/${cause.version}-${cause.id}`,
  }));
}

/** The Cause v5 rows of "Your causes", from the organizer's own list: a cause hidden from the lists, stopped, or opened
 *  while v5 is only a preview is still theirs, so the tab holds as many as its count. `listed`: what the public profile
 *  lists, the one answer to whether a cause is public. */
export function organizedCausesV5(rows: readonly CauseV5HomeRow[], wallet: string, handle: string | null, listed: readonly OrganizerCause[]): YouOrganizedCause[] {
  const onProfile = new Set(listed.map(cause => `${cause.version}-${cause.id}`));
  return rows.map(row => ({ route: row.routeId, title: row.title, coverSrc: row.photoUrl, organizer: { wallet, handle }, done: causeDone(row.state),
    asset: "USDC", raised: row.donatedUnits, manage: `/manage/${row.routeId}`, ...(onProfile.has(row.routeId) ? {} : { offProfile: true as const }) }));
}

/** One row per cause the account gave to, the newest gift first; `firstAt` is its first gift. */
export function supportedCauses(gifts: readonly YouGift[]): SupportedCause[] {
  const byRoute = new Map<string, SupportedCause>();
  for (const gift of [...gifts].sort((a, b) => b.at.localeCompare(a.at))) {
    const seen = byRoute.get(gift.route);
    if (!seen) byRoute.set(gift.route, { route: gift.route, firstAt: gift.at, asset: gift.asset, units: gift.units });
    // A cause takes one asset (v2 XLM, v3 USDC), so units of another are never added to it.
    else if (gift.asset === seen.asset) byRoute.set(gift.route, { ...seen, firstAt: gift.at < seen.firstAt ? gift.at : seen.firstAt,
      units: String(BigInt(seen.units) + BigInt(gift.units)) });
  }
  return [...byRoute.values()];
}

/** The server action's input, checked: unique valid routes, at most YOU_TAB_CAUSES of each list; anything else is null. */
export function youCauseRoutes(input: unknown): { supported: string[]; saved: string[] } | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { supported, saved } = input as Record<string, unknown>;
  const list = (value: unknown, pattern: RegExp) => Array.isArray(value) && value.length <= YOU_TAB_CAUSES
    && value.every(item => typeof item === "string" && pattern.test(item)) && new Set(value).size === value.length ? value as string[] : null;
  const a = list(supported, SUPPORTED_ROUTE), b = list(saved, SAVED_ROUTE);
  return a && b ? { supported: a, saved: b } : null;
}

const LOCALE_TAG: Record<Locale, string> = { en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" };
const DAY = 86_400_000;
const capital = (value: string) => value.charAt(0).toLocaleUpperCase() + value.slice(1);

/**
 * A news card's time (board Y1v3): the exact local day and clock, then how long ago while it is fresh.
 * "Today, 07:12 · 2 hours ago", "Yesterday, 19:40", "11 Dec, 16:05 · 3 days ago", "2 Nov, 08:00".
 * `timeZone` exists for tests; the page leaves it unset so the phone's zone applies.
 */
export function newsTime(iso: string, nowMs: number, locale: Locale, timeZone?: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at) || !Number.isFinite(nowMs)) return "";
  const tag = LOCALE_TAG[locale];
  const zone = timeZone ? { timeZone } : {};
  const dayKey = (ms: number) => new Date(ms).toLocaleDateString("en-CA", zone);
  const days = Math.round((Date.parse(dayKey(nowMs)) - Date.parse(dayKey(at))) / DAY);
  const words = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  const day = days === 0 || days === 1 ? capital(words.format(-days, "day"))
    : new Date(at).toLocaleDateString(tag, { day: "numeric", month: "short", ...(days > 300 ? { year: "numeric" } : {}), ...zone });
  const clock = new Date(at).toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit", hour12: false, ...zone });
  const minutes = Math.max(0, Math.floor((nowMs - at) / 60_000));
  const ago = days === 0 ? (minutes < 60 ? words.format(-Math.max(1, minutes), "minute") : words.format(-Math.floor(minutes / 60), "hour"))
    : days >= 2 && days <= 7 ? words.format(-days, "day") : "";
  return ago ? `${day}, ${clock} · ${ago}` : `${day}, ${clock}`;
}

/** Auth app_metadata `salapi_shown_causes`: the supported causes (Cause v2/v3 routes) an account switched on for its
 *  public profile (board Y2), at most YOU_TAB_CAUSES. Off unless switched on; anything else is dropped. */
export function shownCauseRoutes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const routes: string[] = [];
  for (const item of value) if (typeof item === "string" && SUPPORTED_ROUTE.test(item) && !routes.includes(item) && routes.length < YOU_TAB_CAUSES) routes.push(item);
  return routes;
}

/** The shown list once `routes` are switched on or off (board Y2; "Show all" sends every row the tab lists): off needs
 *  no read, on only for causes the account gave to (`gifts` its confirmed gifts), kept among the YOU_TAB_CAUSES the tab
 *  lists so the cap never strands a switch, newest gift first. null when a route to switch on is not one it gave to. */
export function nextShownCauses(current: readonly string[], routes: readonly string[], on: boolean, gifts: readonly YouGift[] | null): string[] | null {
  if (!on) return current.filter(route => !routes.includes(route));
  if (!gifts) return null;
  const supported = supportedCauses(gifts).map(cause => cause.route);
  if (routes.some(route => !supported.includes(route))) return null;
  const wanted = new Set([...current, ...routes]);
  return supported.slice(0, YOU_TAB_CAUSES).filter(route => wanted.has(route));
}

/** What a public profile names of the shown causes: those the account really gave to, newest gift first, with the
 *  UTC month of the first gift ("2026-12"). Never an amount or an exact time. */
export function publicSupports(gifts: YouGift[], shown: string[]): Array<{ route: string; month: string }> {
  const on = new Set(shown);
  return supportedCauses(gifts).filter(cause => on.has(cause.route)).map(cause => ({ route: cause.route, month: new Date(cause.firstAt).toISOString().slice(0, 7) }));
}
