import { campaignQuery } from "./analytics.ts";

/** The web version on a computer (owner decision 16 Dec 2026, plan-v42 "Versi web di komputer"): the landing's
 *  "Web version" link, and on a computer its Try the App too (18 Dec 2026), opens /web, which keeps this cookie and
 *  opens Home. A computer (from 1024 px, mouse or
 *  trackpad) then draws the app across the window instead of the phone picture; a phone or tablet keeps the app as
 *  it is. "Phone version" (/web?version=phone) forgets it. Only the look depends on it, never a read or a write. */
export const WEB_VIEW_COOKIE = "salapi_view";
export const WEB_VIEW_MAX_AGE = 60 * 60 * 24 * 365;

export function isWebView(value: string | undefined | null): boolean {
  return value === "web";
}

/** The screens the landing's own links open (Give with clarity, Send by @username, Start a cause, Docs). On a computer the landing sends
 *  Try the App and these links to the web version (Farrel, 18 Dec 2026, farreledwin/salapi#24), so /web opens one of
 *  them with `?screen=`. Only these: any other value opens Home, so /web never redirects to a path from the address. */
export const WEB_VIEW_SCREENS: readonly string[] = ["/causes", "/send", "/create", "/docs"];

/** Where /web goes on: Home (/app) or one of WEB_VIEW_SCREENS, or for "Phone version" the landing's Try the App page with
 *  the phone picture (owner, 16 Dec 2026), with only the link's ad and campaign keys (lib/analytics.ts). */
export function webViewTarget(search: string): string {
  const { query } = campaignQuery(search);
  const params = new URLSearchParams(search);
  if (params.get("version") === "phone") return `/landing?view=app${query.replace("?", "&")}`;
  const screen = params.get("screen") ?? "";
  return `${WEB_VIEW_SCREENS.includes(screen) ? screen : "/app"}${query}`;
}

export type QuickDonateStep = "amount" | "success";

/** "View your comment" on Thank you, in Quick donate's frame: the popup turns to its story at that gift. */
export const DONATE_COMMENT_OPEN = "salapi:donate-comment";

/** Which donate step a path inside Quick donate's frame is on; null once it has left the donation (Back, Done, Sign in).
 *  An old Review link redirects to Donate (K2, 19 Dec 2026), so it reads as Donate while it does. */
export function quickDonateStep(path: string, donatePath: string): QuickDonateStep | null {
  const base = donatePath.split("?")[0];
  if (path === base || path === `${base}/review`) return "amount";
  if (path === `${base}/success`) return "success";
  return null;
}

/** A gift is on its way from a popup's donation frame, read from what the frame shows for the whole send. Until then
 *  nothing has been sent, so the popup closes from Donate like from any step (owner, 16 Dec 2026, 21:30 WIB: "saya klik
 *  back tapi gabisa saya klik X").
 *  - Cause: Donate is busy while it prepares (K2, one tap prepares and confirms), then gives way to the Sending screen
 *    (CauseV2DonationScreen `showSending`, and Cause v5's own, whose tip is in the same payment), which stays until Thank you or an error (owner's QA, 16 Dec 2026, 23:49 WIB: a
 *    $2 Quick donate closed mid-send). The extra tip that follows (K1) is its own send, marked on Thank you's tip line.
 *  - Vault: its Confirm stays on screen, busy while the contribution is sent, in PinnedBar's portal outside its Review
 *    screen, so the rule names the button itself (owner's QA, 16 Dec 2026, 22:42 WIB).
 *  - Send marks its screen while the transfer is sent; Add money and Withdraw mark an approval on its way (a partner order
 *    that runs closes: it goes on by itself). */
export const FRAME_SENDING = '[data-testid="cause-v2-donate-sending"], [data-testid="cause-v2-confirm-donation"][aria-busy="true"], [data-tip-sending], [data-testid="cause-v5-donate-sending"], [data-testid="cause-v5-confirm-donation"][aria-busy="true"], [data-testid="vault-contribute-confirm"][aria-busy="true"], [data-send-pending], [data-money-sending]';

/** Read at the moment of a close, so a click on Confirm a moment ago counts; a frame this page cannot read is not sending. */
export function frameSending(frame: { contentDocument: { querySelector(selector: string): unknown } | null } | null | undefined): boolean {
  try { return Boolean(frame?.contentDocument?.querySelector(FRAME_SENDING)); } catch { return false; }
}

/** A popup's frame shows its flow: the donate screen on any step (archived and closed included), or Contribute's Amount,
 *  Review or Thank you. Until then the popup draws the form's shape where the frame goes (owner, 17 Dec 2026: "buka
 *  donasi itu ada jeda yg terlihat seperti website murahan"), so neither the frame's own blank start nor its route
 *  skeleton ever shows. */
export const FRAME_READY = '[data-testid^="cause-v2-donate-"], [data-testid^="cause-v5-donate-"], [data-testid^="vault-contribute-"], [data-send-screen], [data-topup-screen], [data-withdraw-screen], [data-receive-screen="true"], [data-faucet-screen], [data-ramp-order], [data-testid="cause-unread"]';

/** How long a popup waits for its frame's form (FRAME_READY) before it shows the frame as it is: an error page, or a
 *  state the rule does not name, is never kept behind the form's shape. */
export const FRAME_READY_LIMIT_MS = 8000;

/** The frame shows its form, styled (every stylesheet of its document loaded, so it never fades in unstyled or blank).
 *  Read while the frame loads, not at its load event, which waits for every image. A frame this page cannot read never
 *  shows it here: the popup's time limit shows the frame then. A form still streaming in React's hidden holder
 *  (`<div hidden id="S:0">`) is not shown yet: the route's Loading screen stands until React swaps it in. */
export function frameShowsForm(frame: { contentDocument: Pick<Document, "querySelector" | "querySelectorAll"> | null } | null | undefined): boolean {
  try {
    const doc = frame?.contentDocument;
    if (!doc || ![...doc.querySelectorAll(FRAME_READY)].some(form => !form.closest("[hidden]"))) return false;
    return [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].every(link => link.sheet);
  } catch { return false; }
}

/** Esc pressed inside the frame (after typing an amount) closes the popup too: the frame's keydown never reaches the
 *  popup's dialog. A sheet open inside the frame (a dialog of its own) takes its Esc first. Call it on each frame load; it returns how to stop. */
export function forwardFrameEscape(
  frame: { contentDocument: Pick<Document, "addEventListener" | "removeEventListener" | "querySelector"> | null } | null | undefined,
  close: () => void,
): () => void {
  let doc: Pick<Document, "addEventListener" | "removeEventListener" | "querySelector"> | null | undefined;
  try { doc = frame?.contentDocument; } catch { return () => {}; }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || doc?.querySelector('dialog[open], [aria-modal="true"]')) return;
    close();
  };
  doc?.addEventListener("keydown", onKey);
  return () => doc?.removeEventListener("keydown", onKey);
}

/** The cause a link opens (`/cause/v3-11`), when it is another page of this site; otherwise null. With `donate`
 *  (a link marked data-quick-donate: the cause page's own Donate) its Donate route (`/donate/v3-11`) counts too. */
export function quickDonateCauseId(href: string, here: string, donate = false): string | null {
  let url: URL;
  try { url = new URL(href, here); } catch { return null; }
  const at = new URL(here);
  if (url.origin !== at.origin || url.pathname === at.pathname) return null;
  return (donate ? /^\/(?:cause|donate)\/(v[2-5]-[^/]+)\/?$/ : /^\/cause\/(v[2-5]-[^/]+)\/?$/).exec(url.pathname)?.[1] ?? null;
}

/** The money screens that open in a popup (owner, 25 Dec 2026: "the system should just be a popup, don't move to a page"). */
const MONEY_SCREEN = /^\/(?:send|topup|withdraw|receive)$/;

/** Where the money popup goes for a link (`/send?to=rina`), when it opens another screen of this site; otherwise null. A
 *  link with `next` belongs to another flow (Donate, Tip), which it comes back to on its own page. */
export function moneyPopupPath(href: string, here: string): string | null {
  let url: URL;
  try { url = new URL(href, here); } catch { return null; }
  const at = new URL(here);
  return url.origin === at.origin && url.pathname !== at.pathname && MONEY_SCREEN.test(url.pathname) && !url.searchParams.has("next")
    ? url.pathname + url.search : null;
}

/** Where a flow in the money popup is now: on one of its own screens ("stay"; Send opens Add money and comes back), back
 *  where it came from, which is the page behind ("close"), or on another page, which the window opens ("leave"). */
export function moneyPopupStep(path: string): "stay" | "close" | "leave" {
  return /^\/(?:send|topup|withdraw|receive)(?:\/|$)/.test(path) ? "stay" : path === "/" || path === "/app" ? "close" : "leave";
}

/** What moved in a money popup's frame, so the page behind reads its balance again: a receipt, a partner order's stage (a
 *  withdrawal leaves the balance before it is paid out), or a withdrawal that may have left. Null while nothing did. */
export function frameMoneyMoved(frame: { contentDocument: Pick<Document, "querySelector"> | null } | null | undefined): string | null {
  try {
    const doc = frame?.contentDocument;
    if (doc?.querySelector('[data-wallet-receipt="success"]')) return "receipt";
    if (doc?.querySelector("[data-withdraw-unknown]")) return "unknown";
    const stage = doc?.querySelector("[data-ramp-order]")?.getAttribute("data-ramp-order") ?? "";
    return ["sending", "sent", "done"].includes(stage) ? stage : null;
  } catch { return null; }
}

/** A computer that comes from the landing page to the web version's Home sees it settle into place once (owner, 23 Dec
 *  2026): the photo from a little larger, the wallet and the week from the right, 0.9 s at most
 *  (PrototypeHomeScreen.module.css [data-enter]). Set before the first paint, so nothing is drawn twice. Only a page load
 *  that follows the landing's own link: never a direct visit, a reload, Back or a tab. */
export const WEB_ENTER_BOOT_SCRIPT = `(function(){try{var l=location,d=document,r=d.referrer&&new URL(d.referrer);` +
  `if(l.pathname!=="/app"||!r||r.origin!==l.origin||!/^\\/(landing(\\/.*)?)?$/.test(r.pathname)||performance.getEntriesByType("navigation")[0].type!=="navigate")return;` +
  `d.documentElement.setAttribute("data-enter","landing");setTimeout(function(){d.documentElement.removeAttribute("data-enter")},2000)}catch(e){}})()`;
