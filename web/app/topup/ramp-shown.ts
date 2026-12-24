import "server-only";

import { causeV2HarnessEnabled } from "@/lib/server/e2eHarness";
import { rampShownTo } from "@/lib/server/rampRollout";
import { currentUserId } from "@/lib/server/userWallet";
import { isLocalPreview } from "@/lib/local-preview";

/** Whether Add money and Withdraw offer local money to who is asking (the actions check again). A spec on the dev and CI
 *  E2E servers sets the `salapi_e2e_ramp=1` cookie; Production never reads it. */
export async function rampShown(): Promise<boolean> {
  if (isLocalPreview) return false;
  if (causeV2HarnessEnabled()) {
    const { cookies } = await import("next/headers");
    if ((await cookies()).get("salapi_e2e_ramp")?.value === "1") return true;
  }
  return rampShownTo(await currentUserId());
}
