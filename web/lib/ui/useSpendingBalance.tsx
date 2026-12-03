"use client";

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

/**
 * The signed-in owner's spendable Testnet XLM (`/api/account/spending`): the native balance less Stellar's minimum
 * reserve and selling liabilities. Every money flow reads it through here, so they all compare against the same figure.
 * `harness` is the dev/CI E2E balance (lib/server/e2eHarness `harnessSpendingBalance`); routes pass null in production.
 */
export function useSpendingBalance(path: string | null = "/api/account/spending", harness: AvailableBalance | null = null) {
  const live = useOwnedAccountRead(harness ? null : path, validSpendingResponse);
  if (harness && path) return { status: "ready" as const, value: { ok: true as const, ownerId: "e2e-harness", balance: harness }, refresh: live.refresh };
  return live;
}
