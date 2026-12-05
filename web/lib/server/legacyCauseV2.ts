import "server-only";

import { causeDeploymentRole, type CauseDeployment } from "@/lib/server/causeDeployments";
import type { UsdcRolloutPhase } from "@/lib/server/usdcRollout";

/**
 * [C17] Whether a Cause v2-WASM detail page shows the closed state in place of Donate (DESIGN.md PR-17b). The rule is
 * the donate route's own (#212, CauseV2DonationRoute and `refuseArchivedGift`): an `archive` deployment takes no new
 * gift. Here it is asked only in `default` and with no session, so the page is the same for every viewer: the XLM
 * Cause v2 deployment (CABBME…) is closed, the USDC deployment (v3) keeps Donate. In `off` and `preview` the page is
 * unchanged; a preview owner still reaches the archived donate route from Donate, as before.
 */
export function causeV2DonationsClosed(deployment: CauseDeployment | null | undefined, phase: UsdcRolloutPhase): boolean {
  return phase === "default" && !!deployment && causeDeploymentRole(deployment, null, phase) === "archive";
}
