import "server-only";

import type { ConfirmationIntentAction } from "@/lib/confirmation-intent";
import type { CauseV5Failure } from "@/lib/cause-v5-view";
import { CauseV5Refusal } from "@/lib/cause-v5-withdrawal";
import { consumeConfirmationIntent, readConsumedConfirmationIntent, type StoredConfirmationIntent } from "@/lib/server/confirmationIntent";
import { NETWORK_FEE_SPONSOR_DAILY_LIMIT, NETWORK_FEE_SPONSOR_FEE_CAP, NETWORK_FEE_SPONSOR_UNAVAILABLE } from "@/lib/server/stellar";

/* What every Cause v5 action needs: reading a payload, using a review once, and turning an error into a code. */

const NETWORK_FEE: readonly string[] = [NETWORK_FEE_SPONSOR_UNAVAILABLE, NETWORK_FEE_SPONSOR_DAILY_LIMIT, NETWORK_FEE_SPONSOR_FEE_CAP];

/** Salapi could not pay the network fee, so nothing was sent. */
export const networkFeeRefused = (message: string): boolean => NETWORK_FEE.includes(message);

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function causeV5Failure(error: unknown): CauseV5Failure {
  if (error instanceof CauseV5Refusal) return { ok: false, code: error.code };
  const code = record(error) ? error.code : null;
  if (code === "guest") return { ok: false, code: "signed_out" };
  if (code === "no_wallet") return { ok: false, code: "not_owner" };
  const message = error instanceof Error ? error.message : "";
  if (networkFeeRefused(message)) return { ok: false, code: "network_fee" };
  // The screen only learns "unavailable"; what went wrong is for the log. None of these messages carries a key.
  console.error("[cause-v5]", message || "unknown error");
  return { ok: false, code: "unavailable" };
}

/** The saved review. An expired or foreign one is "expired"; a signed-out viewer stays signed out. One this wallet
 *  already confirmed comes back with `used` (Confirm sent again, or its answer lost): only to say what it did. */
export async function consumedReview(intentId: string, action: ConfirmationIntentAction): Promise<StoredConfirmationIntent & { used: boolean }> {
  try { return { ...await consumeConfirmationIntent(intentId, action), used: false }; }
  catch (error) {
    if (record(error) && error.code === "guest") throw error;
    const earlier = await readConsumedConfirmationIntent(intentId, action);
    if (!earlier) throw new CauseV5Refusal("expired");
    return { ...earlier, used: true };
  }
}
