// The asset a username Send moves, and the tagged amount the Send screen hands the server (DESIGN.md §2 PR-11, [C9]).
//
// While SALAPI_USDC_ROLLOUT is off, Send moves Testnet XLM exactly as before. A preview owner (and everyone once the
// phase is `default`) sends Circle Testnet USDC, where "$" is one USDC: dollars become USDC units exactly, with no market
// quote. The server never guesses which asset an amount is in. USD text is only read inside an explicit
// `{ asset: "USDC", usd }` tag, and an untagged amount is the legacy XLM tag (stroops), so a page rendered before the
// switch changed can never send stroops that are read as dollars, or dollars that are read as stroops: the server refuses
// a tag that differs from the user's current Send asset and prepares nothing.
// Figures are bigint or decimal strings; nothing here is a float (scripts/check-money-path.mjs).

import { MAX_USD_CENTS, USDC_UNITS_PER_CENT, USDC_UNITS_PER_DOLLAR, usdTextToUsdcUnits } from "./usdc-money.ts";

export type SendAsset = "XLM" | "USDC";

/**
 * The amount parameter of prepareUsernameSend. `stroops` is the exact XLM amount the screen quoted; `usd` is the typed
 * dollars, which the server converts to USDC units itself. A bare digit string is the legacy XLM form (stroops), which
 * the XLM screen still sends, so the XLM request is the same as before this change.
 */
export type SendAmountInput = { asset: "USDC"; usd: string } | { asset: "XLM"; stroops: string };

/** $1.00: USDC Send starts at a dollar, the floor XLM Send already has. */
export const USDC_SEND_MIN_UNITS = USDC_UNITS_PER_DOLLAR;
/** $1,000,000,000: an anti-abuse bound like XLM Send's, not a product limit. It also fits a Stellar i64 balance. */
export const USDC_SEND_MAX_UNITS = 1_000_000_000n * USDC_UNITS_PER_DOLLAR;

/** The tagged amount, or null. A bare string is the legacy XLM tag; anything else must be exactly one of the two tags. */
export function parseSendAmountInput(value: unknown): SendAmountInput | null {
  if (typeof value === "string") return { asset: "XLM", stroops: value };
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const keys = Object.keys(fields).sort().join(",");
  if (fields.asset === "USDC" && keys === "asset,usd" && typeof fields.usd === "string") return { asset: "USDC", usd: fields.usd };
  if (fields.asset === "XLM" && keys === "asset,stroops" && typeof fields.stroops === "string") return { asset: "XLM", stroops: fields.stroops };
  return null;
}

/** The server's conversion: typed dollars to exact USDC units within [$1, $1,000,000,000], or null (never rounded). */
export function usdcSendUnits(usd: unknown): bigint | null {
  const units = usdTextToUsdcUnits(usd);
  return units !== null && units >= USDC_SEND_MIN_UNITS && units <= USDC_SEND_MAX_UNITS ? units : null;
}

/**
 * The Send screen's amount field as exact USDC while it is being typed: "5", "5.", ".5" and "5.50" (two decimals at
 * most). `usd` is the canonical text the server reads ("5.00"); `units` may be 0 or below the minimum, which the screen
 * names ("Enter $1 or more.") instead of reviewing. Null for anything else.
 */
export function usdcSendDraft(text: string): { usd: string; units: bigint } | null {
  const value = text.trim();
  const match = value.length <= 48 ? /^(\d*)(?:\.(\d{0,2}))?$/.exec(value) : null;
  if (!match || (match[1] === "" && !match[2])) return null;
  const cents = BigInt(match[1] || "0") * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  if (cents > MAX_USD_CENTS) return null;
  return { usd: `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`, units: cents * USDC_UNITS_PER_CENT };
}

/** A tip's floor: $0.50, the smallest quick amount of the donor's extra tip on Donate (K1, Ariq 19 Dec 2026). The tip
 *  router splits it without a zero part (1% each is 50,000 units). A plain Send still starts at $1. */
export const USDC_TIP_MIN_UNITS = 50n * USDC_UNITS_PER_CENT;
/** The quick amounts of the donor's extra tip (mockup R8/R9), in USD. */
export const DONATE_TIP_PRESETS = ["0.50", "1", "2", "5"] as const;

/** A tip's USD from the server's side: exact USDC units within [$0.50, $1,000,000,000], or null. */
export function usdcTipUnits(usd: unknown): bigint | null {
  const units = usdTextToUsdcUnits(usd);
  return units !== null && units >= USDC_TIP_MIN_UNITS && units <= USDC_SEND_MAX_UNITS ? units : null;
}

/** The tip field while it is typed: its canonical USD and units once it is a tip the server takes, else null. */
export function donateTipDraft(text: string): { usd: string; units: bigint } | null {
  const draft = usdcSendDraft(text);
  return draft && draft.units >= USDC_TIP_MIN_UNITS && draft.units <= USDC_SEND_MAX_UNITS ? draft : null;
}

export const SEND_ASSET_CHANGED = "send_asset_changed" as const;
/** What the server says when a tag differs from the user's current Send asset (or a confirm from its saved review). */
export const SEND_ASSET_CHANGED_MESSAGES = {
  USDC: "Send now uses USDC. Review again.",
  XLM: "Send now uses Testnet XLM. Review again.",
} as const satisfies Record<SendAsset, string>;

/** `asset` is the asset Send uses now; nothing was prepared, signed or submitted. */
export type SendAssetChangedResult = { ok: false; code: typeof SEND_ASSET_CHANGED; asset: SendAsset; error: string };

export function sendAssetChangedResult(asset: SendAsset): SendAssetChangedResult {
  return { ok: false, code: SEND_ASSET_CHANGED, asset, error: SEND_ASSET_CHANGED_MESSAGES[asset] };
}

export function isSendAssetChanged(value: unknown): value is SendAssetChangedResult {
  return !!value && typeof value === "object" && (value as { code?: unknown }).code === SEND_ASSET_CHANGED
    && ((value as { asset?: unknown }).asset === "USDC" || (value as { asset?: unknown }).asset === "XLM");
}

// What a Send review is for besides the transfer (an organizer tip, lib/organizer-tip.ts). Read here, beside the
// amount tag, because the Send server path binds it into the saved intent payload and checks it on Confirm.
export { parseSendContext, sendContextMatches, tipRouterSplit, type TipContext } from "./organizer-tip.ts";
