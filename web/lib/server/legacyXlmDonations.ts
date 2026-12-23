import "server-only";

import { usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { VAULT_HIDDEN } from "@/lib/vault-key";

/*
 * [C17] The earlier Testnet XLM donation flows close to new gifts at the flip (DESIGN.md PR-17b, owner Q10 "close"),
 * the way Cause v1 closed on 2 Dec 2026: the server refuses a new donation, and the pages show a closed state instead
 * of a Donate button. The flows are D4 `campaignDonate` (app/campaign-actions.ts), D5 `recurringCampaignDonate`
 * (app/recurring-campaign-actions.ts) and Circles `donateCircleTestnet` (app/circle-donation-actions.ts). Creating a new
 * D4 or D5 cause closes with them: such a cause could never receive a donation. So does a contribution to the original D3
 * Disaster Vault (`disasterContribute`, app/disaster-actions.ts), which has no screen left but is still a Server Action. Their contracts are immutable, so the
 * block is in the app only.
 *
 * - Only `default` closes them. In `off` and `preview` nothing changes, so merging this is inert until the flip.
 * - Refund, release, proof, approval, close-empty and history stay open in every phase.
 * - Phase only, never per user: these are shared archives, and the D4 read is a public route [C8].
 */

export const LEGACY_XLM_DONATIONS_CLOSED =
  "New donations to earlier Testnet XLM causes are closed. Refunds, payouts and history stay available.";
export const LEGACY_XLM_VAULT_CLOSED =
  "Contributions to the original Testnet XLM Disaster Vault are closed. Its proposals and history stay available.";
export const LEGACY_XLM_CREATE_CLOSED =
  "Earlier Testnet XLM causes are closed to new causes. New causes are created on Salapi Causes.";

/** Whether the earlier XLM flows take a new donation: true in `off` and `preview`, false once USDC is the default. */
export function legacyXlmDonationsOpen(phase: UsdcRolloutPhase = usdcRolloutPhase()): boolean {
  return phase !== "default";
}

/** Throws LEGACY_XLM_DONATIONS_CLOSED in `default`, before anything is read or signed; a no-op in `off` and `preview`. */
export function refuseLegacyXlmDonation(phase: UsdcRolloutPhase = usdcRolloutPhase()): void {
  if (!legacyXlmDonationsOpen(phase)) throw new Error(LEGACY_XLM_DONATIONS_CLOSED);
}

/** Throws LEGACY_XLM_VAULT_CLOSED (the original D3 vault's contribute) in `default`, and in every phase while the Vault is hidden. */
export function refuseLegacyXlmVaultContribution(phase: UsdcRolloutPhase = usdcRolloutPhase(), hidden = VAULT_HIDDEN): void {
  if (hidden || !legacyXlmDonationsOpen(phase)) throw new Error(LEGACY_XLM_VAULT_CLOSED);
}

/** Throws LEGACY_XLM_CREATE_CLOSED in `default`, before anything is read or signed; a no-op in `off` and `preview`. */
export function refuseLegacyXlmCreate(phase: UsdcRolloutPhase = usdcRolloutPhase()): void {
  if (!legacyXlmDonationsOpen(phase)) throw new Error(LEGACY_XLM_CREATE_CLOSED);
}
