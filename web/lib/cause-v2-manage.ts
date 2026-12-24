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

/**
 * The identity check as the v4.2 source names it (`lib/kyc.ts`): five states read from the
 * server-verified Didit status route, never from client state. Where Didit runs in its Sandbox, the
 * approved label says a sandbox check passed, not that a real identity was verified.
 */
export type CauseKyc = "none" | "pending" | "approved" | "retry" | "rejected";
/** `loading` and `unavailable` are this app's honest adapter states; the source has none. */
export type CauseKycView = CauseKyc | "loading" | "unavailable";

const KYC_RANK = { not_started: 0, rejected: 1, retry: 2, pending: 3, approved: 4 } as const;
export type IdentityStatus = keyof typeof KYC_RANK;
const STATUS_TO_KYC: Record<IdentityStatus, CauseKyc> = {
  not_started: "none", rejected: "rejected", retry: "retry", pending: "pending", approved: "approved",
};
export const CAUSE_KYC_APPLICANT_TYPES = ["individual", "company"] as const;
export type IdentityApplicant = (typeof CAUSE_KYC_APPLICANT_TYPES)[number];

/** The furthest-along check an account holds, across both applicant types; null if any status is unreadable. */
export function causeKycFromStatuses(statuses: readonly unknown[]): CauseKyc | null {
  if (!statuses.length || statuses.some(status => typeof status !== "string" || !Object.hasOwn(KYC_RANK, status))) return null;
  const best = (statuses as IdentityStatus[]).reduce((top, status) => KYC_RANK[status] > KYC_RANK[top] ? status : top, "not_started");
  return STATUS_TO_KYC[best];
}

/** The check that is furthest along, by the same ranking, so Verify identity opens on the one Limits, Create and Manage show.
 *  Of two alike the one already begun, else the first. One without an answer wins: nothing is known to be further. */
export function furthestIdentityCheck<T extends { status: IdentityStatus | "guest" | "unavailable"; canContinue?: boolean }>(checks: readonly T[]): T {
  const rank = ({ status, canContinue }: T) => status === "guest" || status === "unavailable" ? Infinity : KYC_RANK[status] + (canContinue ? 0.5 : 0);
  return checks.reduce((top, check) => rank(check) > rank(top) ? check : top);
}

/** One applicant type's check. `saved` answers from Salapi's own record at once; without it the server asks Didit first.
 *  `canContinue`: begun and not finished, so the same link goes on with it. */
export async function readIdentityCheck(type: IdentityApplicant, { fetcher = fetch, signal, saved = false }:
  { fetcher?: typeof fetch; signal?: AbortSignal; saved?: boolean } = {}): Promise<{ status: IdentityStatus | "guest" | "unavailable"; canContinue?: boolean }> {
  try {
    const response = await fetcher(`/api/verification/didit/status?applicantType=${type}${saved ? "&saved=1" : ""}`, { cache: "no-store", signal });
    if (response.status === 401) return { status: "guest" };
    const body = await response.json().catch(() => null) as { ok?: unknown; status?: unknown; canContinue?: unknown } | null;
    if (!response.ok || body?.ok !== true || typeof body.status !== "string" || !Object.hasOwn(KYC_RANK, body.status)) return { status: "unavailable" };
    return { status: body.status as IdentityStatus, canContinue: body.canContinue === true };
  } catch {
    return { status: "unavailable" };
  }
}

/** Reads both applicant types, for Limits, Create and Manage. A 401 is a guest, anything unreadable is `unavailable`. */
export async function readCauseKyc(fetcher: typeof fetch, signal?: AbortSignal, saved = false): Promise<CauseKycView | "guest"> {
  const statuses = (await Promise.all(CAUSE_KYC_APPLICANT_TYPES.map(type => readIdentityCheck(type, { fetcher, signal, saved })))).map(check => check.status);
  return statuses.includes("guest") ? "guest" : causeKycFromStatuses(statuses) ?? "unavailable";
}

/** Didit live (`NEXT_PUBLIC_DIDIT_ENVIRONMENT=live`, as in Production): the pass is a real ID check, not a sandbox one. */
function diditLiveKyc(): boolean {
  try { return process.env.NEXT_PUBLIC_DIDIT_ENVIRONMENT === "live"; } catch { return false; }
}
export const KYC_LIVE = diditLiveKyc();

/** Source `KYC_LABEL`, with the approved label kept sandbox-honest (a live Didit pass says so instead). */
export const CAUSE_KYC_LABEL = {
  none: "Not verified", pending: "Under review", approved: KYC_LIVE ? "Identity check passed" : "Sandbox check passed", retry: "More info needed",
  rejected: "Not approved", loading: "Checking…", unavailable: "Unavailable",
} as const satisfies Record<CauseKycView, string>;
/** Source `KYC_NOTE`. */
export const CAUSE_KYC_NOTE = {
  none: "Needed before the first payout. It takes a few minutes.",
  pending: "Under review. We tell you when it is done.",
  approved: KYC_LIVE ? "Identity check passed. Testnet payouts are open for this account." : "Sandbox check passed. Testnet payouts are open for this account.",
  retry: "More information is needed before a payout.",
  rejected: "Not approved. Payouts stay closed for this account.",
  loading: "Checking your identity check…",
  unavailable: "Your identity check could not be read. Try again in a moment.",
} as const satisfies Record<CauseKycView, string>;
/** Source `KYC_ACTION`; approved shows a check in place of a button. */
export const CAUSE_KYC_ACTION = {
  none: "Verify", pending: "View", approved: "View", retry: "Try again", rejected: "View", loading: "Verify", unavailable: "Verify",
} as const satisfies Record<CauseKycView, string>;
/** Source `KYC_TONE`. */
export const CAUSE_KYC_TONE = {
  none: "faded", pending: "warning", approved: "success", retry: "warning", rejected: "faded", loading: "faded", unavailable: "faded",
} as const satisfies Record<CauseKycView, "faded" | "warning" | "success">;
/**
 * Before the identity provider is connected (`providerReady` is the server's kycReady()) no check can start (owner
 * decision 13 Dec 2026, #405): Create's step 2 and Manage's payout both say it opens soon and keep Verify off.
 */
export function causeKycSoon(kyc: CauseKycView, providerReady: boolean) {
  return !providerReady && (kyc === "none" || kyc === "retry" || kyc === "unavailable");
}
export const CAUSE_KYC_SOON_NOTE = "Identity checks open soon. You can continue for now.";
/** The same, where the Testnet-only waiver already opens the claim (CAUSE_V2_TESTNET_KYC_WAIVER; tester #21, 19 Dec 2026). */
export const CAUSE_KYC_SOON_WAIVER_NOTE = "Identity checks open soon. Testnet payouts are open without the check.";
/** Manage, where the waiver is off or the viewer is not the organizer: nothing there to "continue". */
export const CAUSE_KYC_SOON_MANAGE_NOTE = "Identity checks open soon.";
/**
 * Manage's Payout and Claim note while no check can start: Checking… until the payout read answers (it tells whether
 * the waiver is on), then whether the Testnet waiver opens the claim.
 */
export function causeKycSoonNote(view: { testnetKycWaiverEnabled: boolean } | null, loaded: boolean) {
  if (!view) return loaded ? CAUSE_KYC_SOON_MANAGE_NOTE : CAUSE_KYC_NOTE.loading;
  return view.testnetKycWaiverEnabled ? CAUSE_KYC_SOON_WAIVER_NOTE : CAUSE_KYC_SOON_MANAGE_NOTE;
}

/** The fields the organizer's payout screens read. */
export type CauseV2PayoutCampaign = Pick<CauseV2Campaign, "state" | "escrow" | "currentStage" | "total"> & {
  config: Pick<CauseV2Campaign["config"], "recurring">;
  stages: Array<Pick<CauseV2Campaign["stages"][number], "amount" | "dueDate" | "title" | "grossFunded" | "proofHash" | "ratingsCount" | "approved" | "released">>;
};

/** Where the stage in turn stands, in the source's four proof states (`Campaign['proof']`). */
export type CauseV2Proof = "none" | "review" | "approved" | "released";
export const CAUSE_V2_RATINGS_NEEDED = 3;

export function causeV2Proof(campaign: CauseV2PayoutCampaign): CauseV2Proof {
  if (campaign.state === "Released") return "released";
  if (campaign.state === "Approved" || campaign.state === "TestnetWaived") return "approved";
  if (campaign.state === "InReview") return "review";
  const stage = campaign.stages[campaign.currentStage];
  return stage?.proofHash ? stage.approved ? "approved" : "review" : "none";
}

/** Proof, ratings and claim act on money in escrow; the source's `empty`. */
export function causeV2EscrowEmpty(campaign: CauseV2PayoutCampaign) {
  return BigInt(campaign.escrow) === 0n && campaign.state !== "Released";
}

/** The stage the payout is on, or -1 once every stage is paid (source `currentStage`). */
export function causeV2Turn(campaign: CauseV2PayoutCampaign) {
  if (campaign.state === "Released") return -1;
  return campaign.currentStage >= 0 && campaign.currentStage < campaign.stages.length
    && !campaign.stages[campaign.currentStage].released ? campaign.currentStage : -1;
}

/** Proof can be sent for the stage in turn: funding is over, its day has come, and it has none yet. */
export function causeV2ProofOpen(campaign: CauseV2PayoutCampaign) {
  return campaign.state === "AwaitingProof" && !campaign.stages[campaign.currentStage]?.proofHash && !causeV2EscrowEmpty(campaign);
}

/** The stage in turn can be claimed: three donors rated its proof and escrow still holds it. */
export function causeV2Claimable(campaign: CauseV2PayoutCampaign) {
  const stage = campaign.stages[campaign.currentStage];
  return (campaign.state === "Approved" || campaign.state === "TestnetWaived") && !!stage && stage.approved
    && !stage.released && BigInt(stage.grossFunded) > 0n && !causeV2EscrowEmpty(campaign);
}

/** A rated stage opens for the claim a day after its third rating, so a donor who sees a problem has time to report it.
 *  An open report holds the claim until a moderator closes it, but never past day 23: the contract opens refunds on day
 *  30, and a report nobody answered must not cost an honest recipient the payout (owner decision, 22 Dec 2026).
 *  Cause v5 holds a proof for as many days, from the oldest open report (lib/cause-v5-view-model.ts). */
const CLAIM_WAIT_SECONDS = 86_400n;
export const REPORT_HOLD_SECONDS = 23n * 86_400n;
export type CauseV2ClaimHold = { reason: "wait" | "report"; until: string };

/** Why an approved stage cannot be claimed yet and until when (ledger seconds), or null when nothing holds it. */
export function causeV2ClaimHold(approvedAt: string | null, now: bigint, reported: boolean): CauseV2ClaimHold | null {
  if (approvedAt === null) return null;
  const until = BigInt(approvedAt) + (reported ? REPORT_HOLD_SECONDS : CLAIM_WAIT_SECONDS);
  return now < until ? { reason: reported ? "report" : "wait", until: until.toString() } : null;
}

/** K14: the first released stage whose organizer fee is still unclaimed; -1 when there is none (or the fee is not apart). */
export function causeV2FeeStage(campaign: Pick<CauseV2Campaign, "stages" | "feeClaims">): number {
  return campaign.feeClaims ? campaign.stages.findIndex((stage, index) =>
    stage.released && BigInt(stage.organizerFee) > 0n && campaign.feeClaims?.[index] === null) : -1;
}

/** Whole days until an open report stops holding this cause's payout or separate organizer fee, whichever comes first: below
 *  zero once day 23 has passed, null when there is nothing to claim. For the team's digest. */
export function causeV2ReportHoldDays(campaign: CauseV2PayoutCampaign & Pick<CauseV2Campaign, "feeClaims" | "stages">, now: bigint): number | null {
  const days = [causeV2Claimable(campaign) ? campaign.currentStage : -1, causeV2FeeStage(campaign)]
    .map(index => campaign.stages[index]?.approvedAt ?? null).filter(approvedAt => approvedAt !== null)
    .map(approvedAt => Math.floor(Number(BigInt(approvedAt) + REPORT_HOLD_SECONDS - now) / 86_400));
  return days.length ? Math.min(...days) : null;
}

export type CauseV2StageState = "Paid" | "Proof approved" | "In review" | "Awaiting proof" | "Waiting" | "Not funded" | "Refunds open";
export type CauseV2StageView = {
  index: number; state: CauseV2StageState; tone: "success" | "info" | "warning" | "faded"; current: boolean; ratings?: number;
};

/** Source `stageViews`: each stage, where it stands, and whether it is the one in turn. */
export function causeV2StageViews(campaign: CauseV2PayoutCampaign): CauseV2StageView[] {
  const turn = causeV2Turn(campaign);
  const dry = campaign.state === "Released";
  return campaign.stages.map((stage, index): CauseV2StageView => {
    if (stage.released) return { index, state: "Paid", tone: "success", current: false };
    if (dry) return { index, state: "Not funded", tone: "faded", current: false };
    if (index !== turn) return { index, state: "Waiting", tone: "faded", current: false };
    if (campaign.state === "Refundable") return { index, state: "Refunds open", tone: "warning", current: true };
    if (campaign.state === "Approved" || campaign.state === "TestnetWaived") return { index, state: "Proof approved", tone: "success", current: true };
    if (campaign.state === "InReview") return { index, state: "In review", tone: "info", current: true,
      ratings: Math.min(stage.ratingsCount, CAUSE_V2_RATINGS_NEEDED) };
    const open = campaign.state === "AwaitingProof" && BigInt(campaign.escrow) > 0n;
    return { index, state: open ? "Awaiting proof" : "Waiting", tone: open ? "warning" : "faded", current: open };
  });
}

/** The one line under the claim button that says what is still missing (source Manage33 `missing`). */
export type CauseV2Missing =
  | { key: "Proof opens after the goal is reached or the deadline passes." }
  | { key: "Proof for stage {n} opens on {date}."; stage: number; due: string }
  | { key: "Upload your proof for stage {n} first."; stage: number }
  | { key: "Upload your proof of delivery first." }
  | { key: "Waiting for donor ratings: {rated} of {needed}."; rated: number }
  | { key: "Nothing is in escrow yet. Donations land there first." }
  | { key: "Refunds are open. Donors can claim back what is still in escrow." }
  | { key: "Pass the identity check to claim." };

export function causeV2ClaimMissing(campaign: CauseV2PayoutCampaign, kycOpen: boolean): CauseV2Missing | null {
  const proof = causeV2Proof(campaign);
  if (proof === "released") return null;
  if (campaign.state === "Refundable") return { key: "Refunds are open. Donors can claim back what is still in escrow." };
  const empty = causeV2EscrowEmpty(campaign);
  const turn = causeV2Turn(campaign);
  const staged = campaign.config.recurring && turn >= 0;
  if (proof === "none" && campaign.state === "Funding" && !empty) return { key: "Proof opens after the goal is reached or the deadline passes." };
  if (proof === "none" && campaign.state === "Scheduled" && staged)
    return { key: "Proof for stage {n} opens on {date}.", stage: turn + 1, due: campaign.stages[turn].dueDate };
  if (proof === "none" && !empty) return staged ? { key: "Upload your proof for stage {n} first.", stage: turn + 1 } : { key: "Upload your proof of delivery first." };
  if (proof === "review") return { key: "Waiting for donor ratings: {rated} of {needed}.",
    rated: Math.min(campaign.stages[campaign.currentStage]?.ratingsCount ?? 0, CAUSE_V2_RATINGS_NEEDED) };
  if (empty) return { key: "Nothing is in escrow yet. Donations land there first." };
  if (!kycOpen) return { key: "Pass the identity check to claim." };
  return null;
}
