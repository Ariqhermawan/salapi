"use client";

import { createContext, useContext, type ReactNode } from "react";

/*
 * [C25] Whether a guest's Sign in offers the 100 Testnet USDC (USDC migration PR-12). The root layout decides it on the
 * server for every request (lib/server/homeUsdcBalance.ts guestUsdcGrantOffer: the rollout phase is not `off` AND the
 * grant is on), so Home's first render already carries the right words and the pill never changes after it loads.
 * False everywhere by default.
 */
const UsdcSignInOfferContext = createContext(false);

export function UsdcSignInOfferProvider({ offer, children }: { offer: boolean; children: ReactNode }) {
  return <UsdcSignInOfferContext.Provider value={offer === true}>{children}</UsdcSignInOfferContext.Provider>;
}

export function useUsdcSignInOffer(): boolean {
  return useContext(UsdcSignInOfferContext);
}
