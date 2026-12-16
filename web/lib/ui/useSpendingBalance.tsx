"use client";

import type { AvailableBalance } from "@/lib/available-balance";
import { usdcSpendingFromResponse, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { useOwnedAccountRead } from "./useOwnedAccountRead";

/** `usdc` is the design's non-null `{ trustline, authorized, availableUnits }`, left out by the server when the line
 *  could not be read (lib/server/accountSpending.ts). It is unchecked here: read it through `spendingUsdc`, so a missing
 *  or malformed USDC line never fails the XLM read the legacy flows depend on. */
export type SpendingResponse = { ok: true; ownerId: string; balance: AvailableBalance; usdc?: unknown;
  /** `true` only while Salapi pays the network fee (NETWORK_FEE_SPONSOR_MODE=on, FEE-SPONSORSHIP.md); left out otherwise.
   *  Compare it with `=== true`: the fee is then not checked against XLM and the fee row reads "Paid by Salapi". */
  networkFeeSponsored?: unknown };

export function validSpendingResponse(value: unknown): value is SpendingResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as SpendingResponse;
  return response.ok === true && typeof response.ownerId === "string" && !!response.balance
    && [response.balance.availableStroops, response.balance.nativeStroops, response.balance.reserveStroops, response.balance.liabilitiesStroops]
      .every(amount => typeof amount === "string" && /^\d{1,20}$/.test(amount));
}

/** The Circle USDC line of a spending read (trustline, authorization, available units). Null when the field is left out
 *  (the server could not read the line), null or malformed: a USDC flow then says the balance could not be confirmed,
 *  never "Enable USDC first". `{ trustline: false }` is the only "no trustline". */
export function spendingUsdc(response: SpendingResponse | null | undefined): UsdcSpendingBalance | null {
  return usdcSpendingFromResponse(response);
}

/**
 * The signed-in owner's spendable Testnet XLM (`/api/account/spending`): the native balance less Stellar's minimum
 * reserve and selling liabilities. Every money flow reads it through here, so they all compare against the same figure.
 * The same read carries the USDC line (`spendingUsdc`); XLM stays the network-fee balance of every flow.
 * `harness` is the dev/CI E2E balance (lib/server/e2eHarness `harnessSpendingBalance`); routes pass null in production.
 */
export function useSpendingBalance(path: string | null = "/api/account/spending", harness: AvailableBalance | null = null,
  initial: Promise<unknown> | null = null) {
  const live = useOwnedAccountRead(harness ? null : path, validSpendingResponse, initial);
  if (harness && path) return { status: "ready" as const, value: { ok: true as const, ownerId: "e2e-harness", balance: harness } as SpendingResponse, checking: null, refresh: live.refresh };
  return live;
}
