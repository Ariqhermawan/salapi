import "server-only";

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
