"use client";

import { createContext, useContext, type ReactNode } from "react";

/*
 * Whether this screen may show an XLM amount (owner decision, Farrel, 7 Dec 2026; lib/server/xlmDisplay.ts). The root
 * layout decides it on the server for every request, so the first render is already right:
 * - `useXlmDollarsOnly()`: the viewer's money is USDC (a preview owner, or everyone once the phase is `default`). An
 *   earlier XLM figure then reads in dollars only; XLM is left only as the network fee.
 * - `useCatalogDollarsOnly()`: the phase alone ([C8]) for public, CDN-shared lists; true only in `default`.
 * Both false by default (no provider), which is today's display.
 */
type Flags = { viewer: boolean; catalog: boolean };
const XlmDisplayContext = createContext<Flags>({ viewer: false, catalog: false });

export function XlmDisplayProvider({ viewer, catalog, children }: { viewer: boolean; catalog: boolean; children: ReactNode }) {
  return <XlmDisplayContext.Provider value={{ viewer: viewer === true, catalog: catalog === true }}>{children}</XlmDisplayContext.Provider>;
}

/** True when this viewer's money is USDC: no XLM amount on screen except the network fee. */
export function useXlmDollarsOnly(): boolean {
  return useContext(XlmDisplayContext).viewer;
}

/** True once the phase is `default`: public lists read in dollars. Never per viewer [C8]. */
export function useCatalogDollarsOnly(): boolean {
  return useContext(XlmDisplayContext).catalog;
}
