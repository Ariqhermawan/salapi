// The admin panel's list of causes: what lib/server/adminCauses.ts reads and lib/admin-causes-view.ts draws.
import type { Segment } from "./admin-money.ts";
import type { CauseGifts } from "./admin-overview.ts";
import type { CauseControl, ControlRow } from "./cause-controls.ts";

/** `ended`: no new gifts, the money still has a way to go. `paid`: it went to the cause. `refunding`: donors can take it back.
 *  `archived`: its contract still collects, and the app sends no new gift there. */
export type AdminCauseState = "funding" | "paused" | "archived" | "ended" | "paid" | "refunding" | "frozen";
/** One cause as it stands on Stellar, with what Salapi knows beside it. Amounts are base units (7 decimals) of `asset`. */
export type AdminCause = {
  /** The address in the app: /cause/<routeId>, like "v5-3". */
  routeId: string; contractId: string; campaignId: string; title: string; category: string; photo: string | null; asset: "USDC" | "XLM";
  /** `unlisted`: the organizer's own setting. What Salapi did is in `control`. */
  state: AdminCauseState; unlisted: boolean;
  /** `raised` counts toward `goal` as the cause's page counts it: net of fees before Cause v5, whole in it. */
  goal: bigint; raised: bigint; withdrawn: bigint; donors: number; organizerFeeBps: number;
  /** ISO times. */
  createdAt: string; deadline: string | null;
  /** When the contract opens refunds of the money that waits in it, also while the cause is held: null when no such clock runs,
   *  never a time that has passed. On a contract before v5 it does not if `refundsUnless` is so by then. */
  refundsAt: string | null; refundsUnless?: string;
  /** `segment` is null when the accounts could not be read: then nobody can say whose cause it is. */
  organizer: { wallet: string; username: string | null; userId: string | null; segment: Segment | null };
  /** The ids of the reports the team has not closed, oldest first. null: not read. */
  reports: readonly string[] | null;
  /** null: not read, so nobody can say whether it is held. */
  control: CauseControl | null;
};
/** What the contracts say, before anything of Salapi's is put beside it. */
export type ChainCause = Omit<AdminCause, "photo" | "organizer" | "reports" | "control"> & { creator: string };
export type AdminCausesData = {
  /** Newest first. null: no contract answered. */
  causes: readonly AdminCause[] | null;
  /** The list is short: a contract did not answer, or a cause on it could not be read. */
  partial: boolean;
  /** How many causes an admin holds now, also on a contract that did not answer. null: not read. */
  held: number | null;
  /** Every open report in the queue, also one about an NGO or an earlier cause with the same number. null: not read. */
  reports: { open: number; review: number } | null;
  /** What real people gave, by controlKey(), as the ledger had it at `readAt`; `since`: its first day. null: not read. */
  gifts: { byCause: ReadonlyMap<string, CauseGifts>; since: string | null; readAt: string } | null;
  /** The last steps, newest first. null: not read. */
  log: readonly ControlRow[] | null;
  /** The usernames of the admins behind the steps, by lowercase account id. */
  admins: ReadonlyMap<string, string>;
  /** What could not be read, in words for the page. A part that failed never reads as "none". */
  problems: readonly string[]; now: Date;
};
