import "server-only";

import { usdcRolloutOwners } from "@/lib/server/usdcRollout";

/*
 * SALAPI_CAUSE_V5, the Cause v5 switch (withdraw anytime), server-only. It never selects a contract id: the v5
 * deployment is pinned in code (lib/server/causeDeployments.ts).
 *
 * - `off` (default, and any unknown value): Cause v5 does not exist. Its links are "not found", its actions refuse,
 *   nothing lists it and no v5 table is read.
 * - `preview`: a v5 cause opens and takes gifts by link, and its organizer can withdraw. Only the user ids in
 *   SALAPI_USDC_ROLLOUT_OWNERS create new ones, and no list shows them. An empty owners list creates none.
 * - `default`: everyone's new causes are v5, and lists show them.
 *
 * To roll back once a v5 cause holds money, use `preview`, never `off`: `off` would also hide that money from the
 * organizer who may withdraw it.
 *
 * [C8] An answer under app/api/public/** depends only on causeV5Phase(), never on the viewer.
 */
export type CauseV5Phase = "off" | "preview" | "default";

export function causeV5Phase(): CauseV5Phase {
  const setting = process.env.SALAPI_CAUSE_V5?.trim();
  return setting === "default" || setting === "preview" ? setting : "off";
}

/** Whether Learn and Terms tell this viewer about Cause v5: everyone in `default`, only the owners in `preview` (the session is
 *  read only then), nobody while it is off. Per user: never under app/api/public/** [C8]. */
export async function causeV5ShownTo(readUserId: () => Promise<string | null>): Promise<boolean> {
  const phase = causeV5Phase();
  return phase === "default" || phase === "preview" && causeV5CreateFor(await readUserId().catch(() => null));
}

/** Whether this signed-in user's new causes are Cause v5. Per user: never under app/api/public/** [C8]. */
export function causeV5CreateFor(userId: string | null): boolean {
  const phase = causeV5Phase();
  return !!userId && (phase === "default" || phase === "preview" && usdcRolloutOwners().has(userId));
}
