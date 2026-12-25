import "server-only";

import type { ConfirmationIntentAction } from "@/lib/confirmation-intent";
import type { CauseV5Failure } from "@/lib/cause-v5-view";
import { CauseV5Refusal } from "@/lib/cause-v5-withdrawal";
import { isPasskeyRefusal } from "@/lib/passkey-wallet";
import { consumeConfirmationIntent, readConsumedConfirmationIntent, TOO_MANY_REVIEWS, type StoredConfirmationIntent } from "@/lib/server/confirmationIntent";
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
  if (isPasskeyRefusal(error)) return { ok: false, code: error.code };
  const message = error instanceof Error ? error.message : "";
  if (networkFeeRefused(message)) {
    // The screen has one sentence for all of them, so which one it was is for the log too.
    console.error("[cause-v5]", message);
    return { ok: false, code: "network_fee" };
  }
  if (message === TOO_MANY_REVIEWS) return { ok: false, code: "too_many_reviews" };
  // The screen only learns "unavailable"; what went wrong is for the log. None of these messages carries a key.
  console.error("[cause-v5]", message || "unknown error");
  return { ok: false, code: "unavailable" };
}

/** How long after a review expired its payment could still be landing: the two clocks may differ a little. */
const LANDING_GRACE_MS = 30_000;

/** The saved review. An expired or foreign one is "expired"; a signed-out viewer stays signed out. One this wallet
 *  already confirmed comes back with `used` (Confirm sent again, or its answer lost): only to say what it did.
 *  `running`: that first Confirm may still be on its way to saving and sending, so finding nothing saved proves nothing. */
export async function consumedReview(intentId: string, action: ConfirmationIntentAction): Promise<StoredConfirmationIntent & { used: boolean; running: boolean }> {
  try { return { ...await consumeConfirmationIntent(intentId, action), used: false, running: false }; }
  catch (error) {
    if ((record(error) && error.code === "guest") || isPasskeyRefusal(error)) throw error;
    const earlier = await readConsumedConfirmationIntent(intentId, action);
    if (!earlier) throw new CauseV5Refusal("expired");
    return { ...earlier, used: true, running: Date.parse(earlier.expiresAt) + LANDING_GRACE_MS > Date.now() };
  }
}
