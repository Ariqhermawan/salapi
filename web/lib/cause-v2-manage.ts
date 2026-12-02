import type { CauseV2Campaign } from "./cause-campaign-v2";

/**
 * The organizer settings a deployed Cause v2 campaign already exposes. The
 * guards here mirror the contract's own checks so a call is refused before it
 * is prepared, and again before it is signed, rather than failing on-chain.
 */
export type CauseV2ManageAction = "pause" | "unlist" | "end";
export type CauseV2ManageMethod = "set_paused" | "set_unlisted" | "end";

export const CAUSE_V2_MANAGE_OPERATION: Record<CauseV2ManageAction, {
  action: CauseV2ManageMethod;
  intent: "cause_v2_set_paused" | "cause_v2_set_unlisted" | "cause_v2_end";
  method: CauseV2ManageMethod;
}> = {
  pause: { action: "set_paused", intent: "cause_v2_set_paused", method: "set_paused" },
  unlist: { action: "set_unlisted", intent: "cause_v2_set_unlisted", method: "set_unlisted" },
  end: { action: "end", intent: "cause_v2_end", method: "end" },
};

export const CAUSE_V2_MANAGE_METHODS: readonly CauseV2ManageMethod[] = ["set_paused", "set_unlisted", "end"];

/** Only the campaign fields a setting depends on, so a stale review is always caught. */
export type CauseV2ManageCampaign = Pick<CauseV2Campaign, "id" | "state" | "paused" | "unlisted" | "goal" | "total">
  & { config: Pick<CauseV2Campaign["config"], "creator"> };

export function parseCauseV2ManageAction(value: unknown): CauseV2ManageAction {
  if (value === "pause" || value === "unlist" || value === "end") return value;
  throw new Error("This cause setting is unavailable.");
}

/**
 * Throws unless this wallet may run this setting on this campaign right now.
 * Returns the boolean argument the contract takes (`null` for `end`, which takes
 * none) and the value the campaign holds today, so the confirm step can refuse a
 * review that was prepared against a different state.
 */
export function checkCauseV2ManageAction(campaign: CauseV2ManageCampaign, walletAddress: string,
  action: CauseV2ManageAction, value: unknown): { value: boolean | null; before: boolean | null } {
  if (campaign.config.creator !== walletAddress)
    throw new Error("Only the verified cause organizer can change these settings.");
  if (action === "pause") {
    if (campaign.state !== "Funding" || typeof value !== "boolean")
      throw new Error("Donations can only be paused while funding is open.");
    return { value, before: campaign.paused };
  }
  if (action === "unlist") {
    if (campaign.state === "Released" || campaign.state === "Closed" || typeof value !== "boolean")
      throw new Error("Search visibility can no longer be changed for this cause.");
    return { value, before: campaign.unlisted };
  }
  if (campaign.state !== "Funding" || value !== null) throw new Error("Only an open cause can be ended.");
  return { value: null, before: null };
}

/** The exact campaign state a review was prepared against. A mismatch voids the review. */
export function causeV2ManageSnapshot(campaign: CauseV2ManageCampaign) {
  return { id: campaign.id, creator: campaign.config.creator, state: campaign.state,
    paused: campaign.paused, unlisted: campaign.unlisted, goal: campaign.goal, total: campaign.total };
}

/** Only the ledger decides a setting took effect; no confirmed receipt is written before this passes. */
export function causeV2ManageApplied(campaign: CauseV2ManageCampaign, action: CauseV2ManageAction, value: unknown) {
  if (action === "pause") return campaign.paused === value;
  if (action === "unlist") return campaign.unlisted === value;
  return campaign.state !== "Funding";
}
