import type { CauseV5Campaign } from "./cause-campaign-v5.ts";
import { CAUSE_V2_EDIT_WINDOW_SECONDS } from "./cause-v2-edit.ts";
import type { CauseV5BlockReason, CauseV5State } from "./cause-v5-view.ts";

// What an organizer can change about a Cause v5 after launch, for the server and the settings sheet. Client-safe.

/** Each change, and the contract call it is. `end` is for good; the others can be turned back. */
export const CAUSE_V5_SETTINGS = {
  pause: { method: "set_paused", value: true }, resume: { method: "set_paused", value: false },
  hide: { method: "set_unlisted", value: true }, show: { method: "set_unlisted", value: false },
  end: { method: "end", value: null },
} as const;
export type CauseV5SettingChange = keyof typeof CAUSE_V5_SETTINGS;

/** Gifts still come in, or can again. */
export const donationsOpen = (state: CauseV5State): boolean => state === "Open" || state === "Paused";

/** Why a setting cannot be changed now, as the contract refuses it: `donations` (pause, resume, end) only until the
 *  deadline, and `listing` (hide, show) on any cause but one Salapi stopped, so a stopped cause stays where donors find it. */
export function settingBlock({ state, frozenAt }: Pick<CauseV5Campaign, "state" | "frozenAt">, setting: "donations" | "listing", passkey: boolean): CauseV5BlockReason | null {
  if (frozenAt !== null) return "frozen";
  if (setting === "donations" && !donationsOpen(state)) return "ended";
  return passkey ? "passkey_wallet" : null;
}

/** When the title, goal, story and cover close, in the ledger's seconds: 15 minutes after launch, as on the older causes
 *  (docs/product/plan-v42.md). The app's own rule, and this is its one place: the contract takes an edit until the cause ends. */
export const editClosesAt = ({ createdAt }: Pick<CauseV5Campaign, "createdAt">): bigint => createdAt + CAUSE_V2_EDIT_WINDOW_SECONDS;

/** Why the words, the goal and the cover cannot be changed now. A paused or hidden cause can still be edited. */
export function editBlock(campaign: Pick<CauseV5Campaign, "state" | "frozenAt" | "createdAt">, nowSeconds: bigint, passkey: boolean): CauseV5BlockReason | null {
  const block = settingBlock(campaign, "donations", passkey);
  return (block === null || block === "passkey_wallet") && nowSeconds >= editClosesAt(campaign) ? "edit_closed" : block;
}

/** Whether the cause already stands as this change would leave it. */
export function settingHolds({ state, unlisted }: Pick<CauseV5Campaign, "state" | "unlisted">, change: CauseV5SettingChange): boolean {
  switch (change) {
    case "pause": return state === "Paused";
    case "resume": return state === "Open";
    case "end": return !donationsOpen(state);
    default: return unlisted === CAUSE_V5_SETTINGS[change].value;
  }
}
