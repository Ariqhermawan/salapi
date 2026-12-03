"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { AvailableBalance } from "@/lib/available-balance";
import { useOwnedAccountRead } from "./useOwnedAccountRead";

export type SpendingResponse = { ok: true; ownerId: string; balance: AvailableBalance };

export function validSpendingResponse(value: unknown): value is SpendingResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as SpendingResponse;
  return response.ok === true && typeof response.ownerId === "string" && !!response.balance
    && [response.balance.availableStroops, response.balance.nativeStroops, response.balance.reserveStroops, response.balance.liabilitiesStroops]
      .every(amount => typeof amount === "string" && /^\d{1,20}$/.test(amount));
}

/** A fixed balance for the development and E2E harness (`/qa-balance`). Nothing in production provides one. */
const Fixture = createContext<AvailableBalance | null>(null);

export function SpendingBalanceFixture({ balance, children }: { balance: AvailableBalance; children: ReactNode }) {
  return <Fixture.Provider value={balance}>{children}</Fixture.Provider>;
}

const noRefresh = () => {};

/** The harness balance when one is provided, else null (always null in production). */
export function useSpendingFixture(): AvailableBalance | null {
  return useContext(Fixture);
}

/**
 * The signed-in owner's spendable Testnet XLM (`/api/account/spending`): the native balance less Stellar's minimum
 * reserve and selling liabilities. Every money flow reads it through here, so they all compare against the same figure.
 */
export function useSpendingBalance(path: string | null = "/api/account/spending") {
  const fixture = useContext(Fixture);
  const live = useOwnedAccountRead(fixture ? null : path, validSpendingResponse);
  if (fixture && path) return { status: "ready" as const, value: { ok: true as const, ownerId: "fixture", balance: fixture }, refresh: noRefresh };
  return live;
}
