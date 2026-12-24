import "server-only";

import { usdcRolloutOwners } from "@/lib/server/usdcRollout";

/*
 * SALAPI_RAMP, the switch for Add money and Withdraw with local money (lib/ramp.ts), server-only.
 *
 * - `off` (default, and any unknown value): /topup and /withdraw are as before and no order starts. The scheduled job still
 *   settles orders that were already open.
 * - `preview`: only the user ids in SALAPI_USDC_ROLLOUT_OWNERS. An empty list shows it to nobody.
 * - `default`: everyone.
 *
 * To close it while orders are open, use `preview`: `off` also hides them from the people they belong to.
 */
export type RampPhase = "off" | "preview" | "default";

export function rampPhase(): RampPhase {
  const setting = process.env.SALAPI_RAMP?.trim();
  return setting === "default" || setting === "preview" ? setting : "off";
}

/** Whether this signed-in user sees and uses it. Per user: never under app/api/public/**. */
export function rampShownTo(userId: string | null): boolean {
  const phase = rampPhase();
  return !!userId && (phase === "default" || phase === "preview" && usdcRolloutOwners().has(userId));
}
