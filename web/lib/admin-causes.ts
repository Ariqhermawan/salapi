// The admin panel's list of causes: what lib/server/adminCauses.ts reads and lib/admin-causes-view.ts draws.
import type { CauseControl, ControlRow } from "./cause-controls.ts";

export type AdminCauseState = "funding" | "paused" | "ended" | "paid" | "refunding" | "frozen";
/** One cause as it stands on Stellar, with what Salapi knows beside it. Amounts are base units (7 decimals) of `asset`. */
export type AdminCause = {
  /** The address in the app: /cause/<routeId>, like "v5-3". */
  routeId: string; contractId: string; campaignId: string; title: string; category: string; photo: string | null; asset: "USDC" | "XLM";
  state: AdminCauseState; unlisted: boolean;
  goal: bigint; raised: bigint; withdrawn: bigint; donors: number; organizerFeeBps: number;
  /** ISO times. */
  createdAt: string; deadline: string | null;
  organizer: { wallet: string; username: string | null; userId: string | null };
  /** Reports the team has not closed. */
  reports: number;
  control: CauseControl;
};
/** `problem`: what could not be read, in words for the page. A part that failed never reads as "none". */
export type AdminCausesData = { causes: readonly AdminCause[] | null; log: readonly (ControlRow & { actor: string | null })[]; problems: readonly string[]; now: Date };
