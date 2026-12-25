import { appUpdate } from "../app-update.ts";
import { isLocalPreview } from "../local-preview.ts";
import { tabBarHidden } from "./app-tabs.ts";

/** When a newer build is out, the app moves onto it by itself at a safe moment (owner report, 5 Dec 2026: a fix
 *  deployed in the morning was still missing on an iPhone that had kept the app open since before the deploy, because
 *  the client router keeps running the old bundle until a full page load). The Home strip still updates at once.
 *
 *  1. Route change: the next in-app move becomes a full page load of the destination, so nothing on screen is lost.
 *     A step inside a task flow (amount → review → confirm) stays a client move: the flow is never cut in two.
 *  2. Back to the front after at least `LONG_HIDE_MS` hidden: a check, and a reload in place when a newer build is out,
 *     except in a task flow, with typed input on screen, or with the update card's notes unfolded, where it waits for rule 1.
 *  Never during a pending action (a busy button, an unresolved submission), never with a sheet or dialog open, never
 *  in the local preview. The rules are pure, so the tests read the same decisions the app makes. */

export const LONG_HIDE_MS = 5 * 60_000;

export type UpdateGuards = {
  /** The local design preview never reloads by itself. */
  localPreview: boolean;
  /** A money action (prepare or confirm) is in flight or unresolved. */
  pendingAction: boolean;
  /** A sheet or dialog is open. */
  sheetOpen: boolean;
};

const blocked = (g: UpdateGuards) => g.localPreview || g.pendingAction || g.sheetOpen;

/** A task flow, as the tab bar reads it (`tabBarHidden`): donate, send, tip, top up, withdraw, their reviews and
 *  receipts, the editors, sign-in and set-up screens. */
export function inTaskFlow(path: string, search: URLSearchParams | null = null, localPreview = false): boolean {
  return tabBarHidden(path, search, localPreview);
}

/** Rule 1: what an in-app move from `from` to `to` does. "full" loads the destination as a new page (the newer build),
 *  "client" is the router's normal move. */
export function routeChangeUpdate(input: UpdateGuards & {
  ready: boolean; from: string; to: string; fromSearch?: URLSearchParams | null; toSearch?: URLSearchParams | null;
}): "full" | "client" {
  if (!input.ready || blocked(input)) return "client";
  // A filter or tab inside the same screen (`?cat=…`) is not a route change.
  if (input.from === input.to) return "client";
  // Between two steps of a flow, the flow's own state carries over on the client.
  if (inTaskFlow(input.from, input.fromSearch ?? null) && inTaskFlow(input.to, input.toSearch ?? null)) return "client";
  return "full";
}

/** Rule 2: what coming back to the front does. "reload" loads this page again on the newer build; "stay" leaves it
 *  (a newer build that is out is then picked up by the next route change). */
export function foregroundUpdate(input: UpdateGuards & {
  ready: boolean; hiddenMs: number; path: string; search?: URLSearchParams | null; unsavedInput: boolean;
}): "reload" | "stay" {
  if (!input.ready || blocked(input) || input.hiddenMs < LONG_HIDE_MS) return "stay";
  if (input.unsavedInput || inTaskFlow(input.path, input.search ?? null)) return "stay";
  return "reload";
}

const UNRESOLVED_PREFIX = "salapi:testnet:unresolved:v1:";
const SHEET = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
const TEXT_FIELD = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="tel"], input[type="url"], input[type="number"], input[type="password"], [contenteditable=""], [contenteditable="true"]';

type Probe = Pick<Document, "querySelectorAll" | "activeElement">;
type Store = Pick<Storage, "length" | "key"> | null;

const shown = (el: Element) => el.getClientRects().length > 0;

/** The guards as the page shows them now. A busy button is a prepare or confirm in flight (the kit's Button and the
 *  flows' own buttons carry `aria-busy` while they wait); a saved unresolved submission is a money action whose result
 *  is not known yet (`lib/ui/unresolved-submission.ts`). */
export function readGuards(doc: Probe, store: Store, localPreview = isLocalPreview): UpdateGuards {
  let unresolved = false;
  try {
    for (let i = 0; store && i < store.length; i++) if (store.key(i)?.startsWith(UNRESOLVED_PREFIX)) { unresolved = true; break; }
  } catch { unresolved = true; }
  const busy = [...doc.querySelectorAll('button[aria-busy="true"], form[aria-busy="true"]')].some(shown);
  const sheetOpen = [...doc.querySelectorAll(SHEET)].some(shown);
  return { localPreview, pendingAction: busy || unresolved, sheetOpen };
}

/** Typed input on screen: a field being edited, or a shown, editable text field that holds something. */
export function hasUnsavedInput(doc: Probe): boolean {
  const field = (el: Element | null) => !!el && el.matches(TEXT_FIELD)
    && !(el as HTMLInputElement).disabled && !(el as HTMLInputElement).readOnly;
  if (field(doc.activeElement)) return true;
  return [...doc.querySelectorAll(TEXT_FIELD)].some(el => field(el) && shown(el)
    && ((el as HTMLInputElement).value ?? el.textContent ?? "").trim() !== "");
}

/** The update card's notes are unfolded: someone is reading them, so coming back never swaps the page under them. */
export const readingUpdateNotes = (doc: Pick<Document, "querySelectorAll">): boolean =>
  [...doc.querySelectorAll('[data-testid="update-notes"]')].some(shown);

const storage = (): Store => { try { return window.sessionStorage; } catch { return null; } };

/** For a programmatic move (the tab bar): loads `to` as a full page when rule 1 says so. True when it did. */
export function navigateFreshIfReady(to: string): boolean {
  if (typeof window === "undefined") return false;
  let url: URL;
  try { url = new URL(to, window.location.href); } catch { return false; }
  if (url.origin !== window.location.origin) return false;
  const decision = routeChangeUpdate({
    ...readGuards(document, storage()), ready: appUpdate.autoReady(),
    from: window.location.pathname, fromSearch: new URLSearchParams(window.location.search),
    to: url.pathname, toSearch: url.searchParams,
  });
  if (decision !== "full") return false;
  appUpdate.autoApply(url.pathname + url.search + url.hash);
  return true;
}

/** The link a click would follow inside the app, or null (new tab, download, another site, a disabled link, or a tab of the
 *  tab bar, which lights at once and asks navigateFreshIfReady itself). */
export function appLinkTarget(event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented" | "target">,
  location: Pick<Location, "href" | "origin">): URL | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target as Element | null;
  const anchor = target && typeof target.closest === "function" ? target.closest("a[href]") as HTMLAnchorElement | null : null;
  if (!anchor || anchor.hasAttribute("download") || anchor.getAttribute("aria-disabled") === "true" || anchor.getAttribute("class") === "sl-tabbar-tab") return null;
  const frame = anchor.getAttribute("target");
  if (frame && frame !== "_self") return null;
  let url: URL;
  try { url = new URL(anchor.getAttribute("href") ?? "", location.href); } catch { return null; }
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return null;
  return url;
}

/** Wires rules 1 and 2 to the page. Returns the clean-up. */
export function watchAutoUpdate(): () => void {
  if (typeof window === "undefined" || isLocalPreview) return () => {};
  const onClick = (event: MouseEvent) => {
    const url = appLinkTarget(event, window.location);
    if (!url) return;
    const decision = routeChangeUpdate({
      ...readGuards(document, storage()), ready: appUpdate.autoReady(),
      from: window.location.pathname, fromSearch: new URLSearchParams(window.location.search),
      to: url.pathname, toSearch: url.searchParams,
    });
    if (decision !== "full") return;
    // Next's Link leaves a click whose default is prevented alone; the page loads the destination instead.
    event.preventDefault();
    appUpdate.autoApply(url.pathname + url.search + url.hash);
  };
  let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;
  const onVisibility = () => {
    if (document.visibilityState === "hidden") { hiddenAt ??= Date.now(); return; }
    const hiddenMs = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    // Asked before the hold below, which takes the card off the page.
    if (hiddenMs < LONG_HIDE_MS || readingUpdateNotes(document)) return;
    // The strip waits for the decision, so it never flashes for the moment before a reload; it shows if the app stays.
    appUpdate.hold(true);
    // Shares the watcher's own check on coming back (one request).
    void appUpdate.check().then(() => {
      const reload = document.visibilityState === "visible" && foregroundUpdate({
        ...readGuards(document, storage()), ready: appUpdate.autoReady(), hiddenMs,
        path: window.location.pathname, search: new URLSearchParams(window.location.search), unsavedInput: hasUnsavedInput(document),
      }) === "reload";
      if (reload) appUpdate.autoApply(); else appUpdate.hold(false);
    }).catch(() => appUpdate.hold(false));
  };
  document.addEventListener("click", onClick, true);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

/** Rule 1 for a move the click handler did not see (a button that calls the router, Back): once the new screen is
 *  there, it loads again on the newer build. True when it did. */
export function reloadAfterRouteChange(from: string, to: string): boolean {
  if (typeof window === "undefined" || from === to) return false;
  const decision = routeChangeUpdate({
    ...readGuards(document, storage()), ready: appUpdate.autoReady(), from, to,
    toSearch: new URLSearchParams(window.location.search),
  });
  if (decision !== "full") return false;
  appUpdate.autoApply();
  return true;
}
