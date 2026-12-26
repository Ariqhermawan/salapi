import { isLocalPreview } from "../local-preview.ts";

/** The tab bar's routing rules, ported from the v4.2 source `App.tsx` (`inFlow`, `active`, `rank`) and mapped to
 *  this app's paths. Pure, so the bar, the screen transition and the tests read the same rules. */

/** The one list of an organizer's causes: You's Your causes tab (owner pick A, 24 Dec 2026). `/manage` leads here too. */
export const YOUR_CAUSES_PATH = "/you?tab=causes";

export type AppTab = "/app" | "/causes" | "/create" | "/activity" | "/you";

/** A task flow (and a cause page) pins its own action bar where the tab bar sits, so the tab bar leaves
 *  (source `App.tsx`, `inFlow`). Live-only paths that are the same screens under another name sit beside them:
 *  `/arisan/new` and `/arisan/join` are the source's `/vaults/room` and `/vaults/join`, `/you/kyc-tier` is
 *  `/you/verify`, `/wallet/setup` and `/onboarding/username` are `/wallet-setup` and `/username`. */
const TASK_FLOW = new RegExp([
  // Source `inFlow`, first line. `/donate`, `/send`, `/topup`, `/withdraw` and `/receive` cover their steps and
  // success receipts too (`/donate/v2-4/review`, `/send/success/…`).
  String.raw`^\/(?:cause|create|donate|send|receive|topup|withdraw|username|you\/verify|you\/invite|you\/referrals|signin|wallet-setup|heard)(?:\/|$)`,
  String.raw`^\/vault\/(?:contribute|success)(?:\/|$)`,
  String.raw`^\/vaults\/(?:room|join)(?:\/|$)`,
  // Tipping an organizer is Send's amount, review and receipt under the organizer's path, with its own pinned bar
  // (owner report, 5 Dec 2026: the tab bar showed around "Review tip"). The profile itself keeps the bar.
  String.raw`^\/organizer\/[^/]+\/tip(?:\/|$)`,
  // Organizer editors and composers leave the bar too (`claim` is the same Claim screen as `release`, with its own pinned
  // Claim button); the manage hub and its lists keep it.
  String.raw`^\/manage\/[^/]+\/(?:edit|goal|settings|release|claim|proof|updates\/[^/]+)(?:\/|$)`,
  // A receipt pins "Done" and "Share" (source review of 2026-11-16, comments 35 to 37).
  String.raw`^\/(?:vaults\/sample\/(?:state\/[^/]+\/)?)?activity\/[^/]+$`,
  // Live names for the same screens, and the pre-auth and standalone pages that have no app nav.
  String.raw`^\/(?:onboarding|offline|docs|you\/kyc-tier|you\/heard|wallet\/setup|cause-v1|cause-v2|qa-cause-v1-detail|qa-cause-v1-donation|auth\/google|sprint-2|qa-settlement)(?:\/|$)`,
  String.raw`^\/arisan\/(?:new|join|funding)(?:\/|$)`,
  String.raw`^\/circles\/`,
].join("|"));

export function tabBarHidden(path: string, search: URLSearchParams | null = null, localPreview = isLocalPreview): boolean {
  if (TASK_FLOW.test(path)) return true;
  // The D4 archive's detail and its old create sheet are pages of their own.
  if (path === "/campaigns" && (search?.has("id") || search?.get("create") === "1")) return true;
  // The local preview's sample Arisan room pins its own bar.
  return localPreview && path.startsWith("/vaults/rooms/");
}

/** The web version on a computer draws a receipt as a card under the menu, its Share and Done inside the card, so there
 *  the menu stays (25 Dec 2026: a payment opened from Notifications read as leaving the app). */
export const webKeepsMenu = (path: string): boolean => /^\/activity\/[^/]+$/.test(path);

/** A pushed screen keeps its parent tab lit, as shipped apps do; no screen shows the bar with nothing selected
 *  (source `App.tsx`, `active`). Arisan and the Disaster Vault open from their Home tiles, so they light Home, and so
 *  do How Salapi works and Notifications. The organizer's side and the legal pages open from You. */
export function activeTab(path: string): AppTab {
  if (path === "/" || path === "/app") return "/app";
  if (/^\/(?:learn|docs|notifications|vault|vaults|arisan|paluwagan|savings|ngo|transparency)(?:\/|$)/.test(path)) return "/app";
  if (/^\/(?:causes|organizer|profiles)(?:\/|$)/.test(path)) return "/causes";
  if (/^\/(?:activity|tx)(?:\/|$)/.test(path)) return "/activity";
  if (/^\/(?:you|settings|manage|saved|terms|privacy|delete-account)(?:\/|$)/.test(path)) return "/you";
  if (path === "/create" || path === "/campaigns") return "/create";
  // Anything else that shows the bar (a referral link, a page that does not exist) lights Home, where it leads.
  return "/app";
}

/** Marks an in-app link that opens another tab's screen, as Home's "See all" opens Donate: the tab bar lights that tab
 *  as the link is tapped, as it does for a tap on the tab itself, so the move reads as a tab switch, not as being sent
 *  away from Home (tester D4, board farreledwin/salapi#18, 17 Dec 2026). */
export const TAB_LINK_ATTR = "data-tab-link";

/** The tab a marked link lights, and where it goes (path, query and hash), or null for a link off this site. */
export function tabLinkTarget(href: string, origin: string): { tab: AppTab; href: string } | null {
  let url: URL;
  try { url = new URL(href, origin); } catch { return null; }
  if (url.origin !== origin) return null;
  return { tab: activeTab(url.pathname), href: url.pathname + url.search + url.hash };
}

/** Until the app's code has arrived (seconds on a slow line) a tap on a tab is the browser's own: the link opens its address
 *  as a page. This lights the tapped tab meanwhile and lets a tap on the open tab do nothing, as BottomNav does once awake:
 *  from then on it takes the click first, so this sees it prevented. The light goes back as the page is left, for a Back that
 *  shows it again from memory. */
export const TAB_BOOT_SCRIPT = `(function(){addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a.sl-tabbar-tab');` +
  `if(!a||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;if(a.href===location.href){e.preventDefault();return}` +
  `var light=function(t){var on=a.parentNode.querySelector('[aria-current]');if(on)on.removeAttribute('aria-current');if(t)t.setAttribute('aria-current','page');return on};` +
  `var was=light(a);addEventListener('pagehide',function(){light(was)},{once:true})})})()`;

/** The tab screens whose server part carries no account or Testnet data (each reads its own data on the client), so a
 *  full prefetch can be kept and reused: a tap on one of them switches at once. Create is left out: its server part
 *  checks the session (a guest is sent to sign in). */
export const WARM_TABS: readonly AppTab[] = ["/app", "/causes", "/activity", "/you"];

/** The tab screens to warm from `path`: every warm tab but the one on screen. */
export function tabsToWarm(path: string): AppTab[] {
  const current = path === "/" ? "/app" : path;
  return WARM_TABS.filter(tab => tab !== current);
}

export type ConnectionHint = { saveData?: boolean; effectiveType?: string } | null | undefined;

/** Warming the tabs downloads their screens' scripts (150–250 KB), so it is skipped with Data Saver on and on a
 *  2G/3G-class connection, where those bytes would compete with what the person is looking at. A browser that does
 *  not report its connection (Safari, Firefox) warms. */
export function canWarmTabs(connection: ConnectionHint): boolean {
  if (!connection) return true;
  if (connection.saveData === true) return false;
  return !["slow-2g", "2g", "3g"].includes(connection.effectiveType ?? "");
}

/** A screen's own data has settled once the page has loaded, none of its sections is still marked busy (each loading
 *  section carries `aria-busy="true"`) and no response has arrived for `quietMs`. */
export function screenSettled(input: { loaded: boolean; busySections: number; msSinceLastResponse: number }, quietMs = 1_000): boolean {
  return input.loaded && input.busySections === 0 && input.msSinceLastResponse >= quietMs;
}

const TAB_ROOTS = new Set(["/", "/app", "/causes", "/create", "/activity", "/you", "/settings"]);

/** How deep a screen sits, so a move can slide forward, slide back, or just fade between tabs (source `rank`). */
export function routeRank(path: string): number {
  if (TAB_ROOTS.has(path)) return 0;
  const parts = path.split("/").filter(Boolean);
  return parts.length
    + (path.startsWith("/donate") || path.startsWith("/manage") ? 1 : 0)
    + (parts.some(part => part === "success" || part === "live" || part === "ready") ? 1 : 0);
}

/** Which way a screen comes in: deeper slides from the right, shallower from the left, a sideways move fades. */
export function routeEnter(from: string, to: string): "forward" | "back" | "fade" {
  const a = routeRank(from), b = routeRank(to);
  return b > a ? "forward" : b < a ? "back" : "fade";
}
