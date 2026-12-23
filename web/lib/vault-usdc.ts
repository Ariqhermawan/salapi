// The USDC Disaster Vault's own answers (DESIGN.md PR-10, §1.5). Client-safe: the vault actions return these shapes and
// the screens localize them from `reason` (lib/i18n/disaster-vault.ts carries every English key below in tl/id/vi).
// Figures are integer units; nothing here is a float.

import type { AvailableBalance } from "./available-balance.ts";
import { BALANCE_MESSAGES, stellarBalanceFailure, stellarFailure, USDC_BALANCE_REFUSED, type UsdcBalanceRefusedResult } from "./spend-check.ts";
import { USDC_UNITS_PER_CENT } from "./usdc-money.ts";
import { usdcShortfallResult, usdcSpendCheck, validUsdcSpending, type UsdcShortfallResult, type UsdcSpendingBalance } from "./usdc-spend-check.ts";

/** Contributions take $1 to $100,000,000 (whole cents), the limits the XLM vault has always used. */
export const MIN_CONTRIBUTION_CENTS = 100n;
export const MAX_CONTRIBUTION_CENTS = 100_000_000_00n;
/** The USDC vault's largest contribution in units: exact, `MAX_CONTRIBUTION_CENTS × 100,000`, never a quote. */
export const MAX_USDC_CONTRIBUTION_UNITS = MAX_CONTRIBUTION_CENTS * USDC_UNITS_PER_CENT;

/**
 * [C9] Contribute signs in the same call that names the vault (there is no review step), so a page rendered for one
 * vault never sends money to the other after a deploy or a rollout change: it is refused, never converted.
 */
export const VAULT_CHANGED = "The Disaster Vault changed. Review again.";
/** The refusal while VAULT_HIDDEN (lib/vault-key.ts): for a page someone still had open. */
export const VAULT_CLOSED = "New contributions are closed for now. Nothing was sent.";

/** A partner payout on the USDC vault needs each partner wallet to hold an authorized Circle USDC trustline. */
export const VAULT_USDC_LINE_MESSAGES = {
  partner: "This partner wallet can't receive USDC yet: {wallet}.",
  partnerUnauthorized: "Circle has not authorized this partner wallet's USDC: {wallet}.",
  partnerFull: "This partner wallet's USDC trustline limit has no room for its share: {wallet}.",
  partnerUnavailable: "The partner wallets' USDC could not be checked. Nothing was submitted.",
  self: "This wallet can't receive USDC yet. Enable USDC before you accept, so the payout can reach it.",
  selfUnauthorized: "Circle has not authorized this wallet's USDC, so the payout could not reach it.",
} as const;
export type VaultUsdcLineMessage = (typeof VAULT_USDC_LINE_MESSAGES)[keyof typeof VAULT_USDC_LINE_MESSAGES];

export const VAULT_USDC_LINE = "usdc_partner_line" as const;
/** Why a USDC vault action was refused before anything was signed: whose line (`partner` or this wallet) and why. */
export type VaultUsdcLineRefusal = { ok: false; code: typeof VAULT_USDC_LINE; who: "partner" | "self";
  reason: "no_trustline" | "unauthorized" | "line_full" | "unavailable"; wallet: string | null; error: string };

const shortWallet = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;

export function vaultUsdcLineRefusal(who: "partner" | "self", reason: VaultUsdcLineRefusal["reason"], wallet: string | null): VaultUsdcLineRefusal {
  const key = vaultUsdcLineKey({ who, reason });
  return { ok: false, code: VAULT_USDC_LINE, who, reason, wallet, error: key.replace("{wallet}", wallet ? shortWallet(wallet) : "") };
}

export function vaultUsdcLineKey({ who, reason }: Pick<VaultUsdcLineRefusal, "who" | "reason">): VaultUsdcLineMessage {
  if (who === "self") return reason === "unauthorized" ? VAULT_USDC_LINE_MESSAGES.selfUnauthorized : VAULT_USDC_LINE_MESSAGES.self;
  return reason === "unavailable" ? VAULT_USDC_LINE_MESSAGES.partnerUnavailable
    : reason === "unauthorized" ? VAULT_USDC_LINE_MESSAGES.partnerUnauthorized
      : reason === "line_full" ? VAULT_USDC_LINE_MESSAGES.partnerFull : VAULT_USDC_LINE_MESSAGES.partner;
}

/**
 * A USDC pair payout that Stellar refused after the partner lines were checked again and still read fine. Its SAC
 * errors (#10 balance, #11 frozen, #13 no trustline) arrive nested in the vault's own numbers (#10 "two approvals", #11
 * "20-ledger wait", #13 "24-hour cap"), so they are never read as vault copy [R5].
 */
export const VAULT_USDC_PAYOUT_FAILED = "The USDC payout could not be completed. Nothing was paid; check both partner wallets, then try again.";

/**
 * The answer for a failed USDC payout execute when the partner lines read fine again: a vault error number that no
 * Stellar Asset Contract error shares (14 and above: insufficient funds, a stale proposal, …) keeps its vault copy
 * (`vaultCopy`, lib/disaster.ts disasterError); every number a SAC error could be (1–13), and anything unreadable, is
 * the generic payout answer, never the vault text.
 */
export function vaultUsdcPayoutFailure(text: unknown, vaultCopy: (message: string) => string): { ok: false; error: string } {
  const code = Number(/Error\(Contract,\s*#(\d+)\)/.exec(String(text))?.[1] ?? NaN);
  return { ok: false, error: Number.isInteger(code) && code >= 14 ? vaultCopy(String(text)) : VAULT_USDC_PAYOUT_FAILED };
}

export function isVaultUsdcLineRefusal(value: unknown): value is VaultUsdcLineRefusal {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === VAULT_USDC_LINE
    && ["partner", "self"].includes((value as { who?: unknown }).who as string);
}

/** The refusal in the reader's language: `copy` is lib/i18n/disaster-vault.ts `disasterVaultCopy(locale)`. */
export function vaultUsdcLineText(copy: (phrase: string) => string, refusal: VaultUsdcLineRefusal): string {
  return copy(vaultUsdcLineKey(refusal)).replace("{wallet}", refusal.wallet ? shortWallet(refusal.wallet) : "");
}

/**
 * A USDC contribution that Stellar refused at simulation or submission ([R5], DESIGN §1.5). Inside the vault the SAC's
 * #10, #11 and #13 collide with the vault's own error numbers (#10 "two approvals", #11 "20-ledger wait", #13 "24-hour
 * cap"), so they are never decoded and never reach the guardian copy (lib/disaster.ts `disasterError`). Both lines are
 * read again first: a reason that now blocks (no line, frozen, the USDC amount, the XLM fee) is the answer in the
 * design's words. Otherwise only transaction-level codes decide, naming the asset that was short (never the XLM
 * `insufficient_balance` answer), and raw network text never passes.
 */
export function vaultUsdcFailure(text: unknown, input: { amountUnits: bigint; feeStroops: bigint;
  usdc: UsdcSpendingBalance | null | undefined; xlm: Pick<AvailableBalance, "availableStroops"> | null | undefined }):
  UsdcShortfallResult | UsdcBalanceRefusedResult | { ok: false; error: string } {
  const { amountUnits, feeStroops, usdc, xlm } = input;
  if (validUsdcSpending(usdc) && xlm && /^\d{1,20}$/.test(xlm.availableStroops)) {
    let now: ReturnType<typeof usdcSpendCheck> | null = null;
    try { now = usdcSpendCheck({ amountUnits, usdc, xlm, feeStroops }); }
    catch { now = null; }
    if (now && !now.ok) return usdcShortfallResult(now);
  }
  // No `sac` option: contract-mediated, so #10/#11/#13 mean the vault's errors, not the token's.
  const failure = stellarBalanceFailure(text);
  if (failure === "insufficient_balance" || failure === "low_reserve") {
    // Before anything moved, the transaction could not pay its fee or a reserve: the XLM side, whatever else it says.
    const fee = failure === "low_reserve" || /\b(?:tx_insufficient_balance|txInsufficientBalance)\b/.test(String(text));
    return { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: fee ? "fee" : "balance",
      error: fee ? BALANCE_MESSAGES.usdcFee : BALANCE_MESSAGES.usdcBalance };
  }
  const answer = stellarFailure(text);
  return { ok: false, error: answer.error };
}
