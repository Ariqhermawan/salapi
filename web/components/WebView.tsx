"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, type ReactNode } from "react";

/** Whether this browser asked for the web version (lib/web-view.ts), from the request's cookie in the root layout.
 *  Screens that have a web layout draw it beside their phone one; CSS shows it only on a computer (globals.css). */
const WebViewContext = createContext(false);
/** Quick donate from any cause link: loaded only for the web version, never for the phone app. */
const WebCauseLinks = dynamic(() => import("@/components/web/WebCauseLinks"), { ssr: false });

export function WebViewProvider({ web, children }: { web: boolean; children: ReactNode }) {
  return <WebViewContext.Provider value={web}>{children}{web ? <WebCauseLinks /> : null}</WebViewContext.Provider>;
}

export function useWebView(): boolean {
  return useContext(WebViewContext);
}

/** A column of a screen's web layout: its own box in the web version on a computer, and no box anywhere else (`display:
 *  contents`, globals.css), so the phone layout lays its children out exactly as before. */
export function WebColumn({ className, children }: { className?: string; children: ReactNode }) {
  return useWebView() ? <div className={className} data-web-column="">{children}</div> : <>{children}</>;
}
