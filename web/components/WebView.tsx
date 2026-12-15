"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Whether this browser asked for the web version (lib/web-view.ts), from the request's cookie in the root layout.
 *  Screens that have a web layout draw it beside their phone one; CSS shows it only on a computer (globals.css). */
const WebViewContext = createContext(false);

export function WebViewProvider({ web, children }: { web: boolean; children: ReactNode }) {
  return <WebViewContext.Provider value={web}>{children}</WebViewContext.Provider>;
}

export function useWebView(): boolean {
  return useContext(WebViewContext);
}
