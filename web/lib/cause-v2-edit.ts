import type { CauseV2Campaign } from "./cause-campaign-v2";

/**
 * Cause v2 "Edit cause" and "Edit goal" (v4.2 source Manage32 EditCause32b / EditGoal32c).
 *
 * The contract lets the organizer call `edit_metadata` and `update_goal` while funding is open. The source
 * narrows that to the first 15 minutes after launch, so the app refuses an edit outside that window before it
 * is prepared and again before it is signed, measured on the ledger clock. A recurring cause's goal is the sum
 * of its stages, so it is never edited (the contract refuses `update_goal` for it too).
 */
export const CAUSE_V2_EDIT_WINDOW_SECONDS = 15n * 60n;
export const CAUSE_V2_EDIT_METHODS = ["edit_metadata", "update_goal"] as const;
export type CauseV2EditMethod = typeof CAUSE_V2_EDIT_METHODS[number];
export const CAUSE_V2_TITLE_MAX = 90;
export const CAUSE_V2_STORY_MIN = 40;
export const CAUSE_V2_STORY_MAX = 1500;

export type CauseV2EditCampaign = Pick<CauseV2Campaign, "id" | "state" | "paused" | "unlisted" | "goal" | "total"
  | "netTotal" | "createdAt" | "fundingClosedAt" | "title" | "category" | "summary" | "metadataUri" | "metadataHash"
  | "photoCount"> & { config: Pick<CauseV2Campaign["config"], "creator" | "recurring" | "fundingDeadline"> };

/** Seconds of the edit window left at `now` (ledger seconds); 0 once it has closed or funding is no longer open. */
export function causeV2EditSecondsLeft(campaign: CauseV2EditCampaign, now: bigint): number {
  if (!causeV2FundingOpen(campaign, now)) return 0;
  const left = BigInt(campaign.createdAt) + CAUSE_V2_EDIT_WINDOW_SECONDS - now;
  return left > 0n ? Number(left) : 0;
}

/** The contract's `effective_state == Funding`: open, not closed early, goal not met, deadline not passed. */
export function causeV2FundingOpen(campaign: CauseV2EditCampaign, now: bigint) {
  return campaign.state === "Funding" && campaign.fundingClosedAt === null
    && BigInt(campaign.netTotal) < BigInt(campaign.goal) && now < BigInt(campaign.config.fundingDeadline);
}

/** Throws the sentence the organizer sees when this edit cannot be made now. */
export function checkCauseV2EditAllowed(campaign: CauseV2EditCampaign, walletAddress: string, now: bigint, kind: CauseV2EditMethod) {
  if (campaign.config.creator !== walletAddress) throw new Error("Only the verified cause organizer can edit this cause.");
  if (!causeV2FundingOpen(campaign, now)) throw new Error("This cause can no longer be edited.");
  if (kind === "update_goal" && campaign.config.recurring) throw new Error("A recurring cause's goal is fixed by its payout stages.");
  if (causeV2EditSecondsLeft(campaign, now) <= 0) throw new Error("This cause can only be edited for 15 minutes after launch.");
}

/** Every campaign field an edit depends on, so a review prepared against another state is refused. */
export function causeV2EditSnapshot(campaign: CauseV2EditCampaign) {
  return { id: campaign.id, creator: campaign.config.creator, state: campaign.state, paused: campaign.paused,
    unlisted: campaign.unlisted, goal: campaign.goal, total: campaign.total, createdAt: campaign.createdAt,
    title: campaign.title, category: campaign.category, summary: campaign.summary, metadataUri: campaign.metadataUri,
    metadataHash: campaign.metadataHash, photoCount: campaign.photoCount };
}

/** A USD goal as typed ("600" or "600.50") in whole cents, never through a float. */
export function causeV2GoalCents(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value.trim())) throw new Error("Enter a valid goal amount in USD.");
  const [whole, fraction = ""] = value.trim().split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (cents < 100n) throw new Error("Enter a goal of at least $1.");
  if (cents > 99_999_999_999n) throw new Error("The USD goal is outside the supported Testnet range.");
  return Number(cents);
}
