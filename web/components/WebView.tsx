"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { hasAuthCookie } from "@/lib/supabase/client";
import { orReload } from "@/lib/ui/or-reload";
import { whenScreenSettled } from "@/lib/ui/screen-settled";

/** Whether this browser asked for the web version (lib/web-view.ts), from the request's cookie in the root layout.
 *  Screens that have a web layout draw it beside their phone one; CSS shows it only on a computer (globals.css). */
const WebViewContext = createContext(false);
/** Quick donate from any cause link: loaded only for the web version, never for the phone app. */
const WebCauseLinks = dynamic(() => import("@/components/web/WebCauseLinks"), { ssr: false });
/** Contribute over the Vault (components/web/WebContribute): web version only. */
const WebContributeHost = dynamic(() => import("@/components/web/WebContribute").then(mod => mod.WebContributeHost), { ssr: false });
/** Send, Add money, Withdraw and Receive over the screen (components/web/WebMoneyPopup): web version only. */
const WebMoneyPopupHost = dynamic(() => import("@/components/web/WebMoneyPopup"), { ssr: false });
/** The computer's Home and Donate, for app/page.tsx and CauseV1CausesScreen. The warm-up below calls the import each `dynamic`
 *  itself holds: the build gives an import written anywhere else files of its own, and the first tap on Home waited for 35 KB
 *  of those (2 Jan 2027). */
let home: () => Promise<typeof import("@/components/web/WebHome")>, donate: () => Promise<typeof import("@/components/web/WebCauses")>;
export const WebHome = dynamic((home = () => import("@/components/web/WebHome"), () => orReload(home())));
export const WebCauses = dynamic((donate = () => import("@/components/web/WebCauses"), () => orReload(donate())));

export function WebViewProvider({ web, children }: { web: boolean; children: ReactNode }) {
  useComputerViewTransitions(web);
  // Home, Donate and the welcome have a computer layout in its own file (app/page.tsx). Fetched once this screen has
  // settled, so a tap on a tab or on Sign in never waits for it.
  useEffect(() => web ? whenScreenSettled(() => {
    void Promise.allSettled([home(), donate(), hasAuthCookie() ? null : import("@/components/welcome/Welcome")]);
  }) : undefined, [web]);
  return <WebViewContext.Provider value={web}>{children}{web ? <WebCauseLinks /> : null}{web ? <WebContributeHost /> : null}{web ? <WebMoneyPopupHost /> : null}</WebViewContext.Provider>;
}

/** Off a computer (Try the App's 390 px frame on the landing, a narrow window) the web version moves between screens as the
 *  phone app does: React finds no view transition to start, as in a browser without them, and draws the next screen at
 *  once. There a view transition first painted the screen under the closing sheet, then cross-faded it into the next
 *  screen's loading (owner, 18 Dec 2026: Try the App on a computer flickered, the phone app did not). */
function useComputerViewTransitions(web: boolean) {
  useEffect(() => {
    const native = Document.prototype.startViewTransition;
    if (!web || !native) return;
    Object.defineProperty(document, "startViewTransition", { configurable: true, get: () => (matchMedia(COMPUTER).matches ? native : undefined) });
    return () => { delete (document as { startViewTransition?: unknown }).startViewTransition; };
  }, [web]);
}

export function useWebView(): boolean {
  return useContext(WebViewContext);
}

export const COMPUTER = "(min-width:1024px) and (pointer:fine)";
function watchComputer(onChange: () => void) {
  const query = matchMedia(COMPUTER);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the web layout is the one on screen: the web version on a computer. The server cannot see the window, so it
 *  takes the web version's cookie for a computer (/web is opened from one): a hard load draws the web layout at once
 *  instead of the phone frame first (Activity jumped 0.33 CLS when its JS came, 17 Dec 2026). A narrow window or a touch
 *  screen with the cookie draws the phone layout once it hydrates; without the cookie nothing changes. */
export function useWebLayoutShown(): boolean {
  const computer = useSyncExternalStore(watchComputer, () => matchMedia(COMPUTER).matches, () => true);
  return useWebView() && computer;
}

/** A column of a screen's web layout: its own box in the web version on a computer, and no box anywhere else (`display:
 *  contents`, globals.css), so the phone layout lays its children out exactly as before. */
export function WebColumn({ className, children }: { className?: string; children: ReactNode }) {
  return useWebView() ? <div className={className} data-web-column="">{children}</div> : <>{children}</>;
}
