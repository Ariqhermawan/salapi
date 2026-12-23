import { withdrawClosesAt, type CauseV5Campaign } from "./cause-campaign-v5.ts";
import { withdrawRule, type WithdrawRule } from "./cause-v5-money.ts";
import type {
  CauseV5BlockReason, CauseV5Capability, CauseV5OrganizerView, CauseV5Page, CauseV5PublicGift, CauseV5PublicProof, CauseV5PublicView, CauseV5PublicWithdrawal, CauseV5Withdrawal, CauseV5WithdrawRule,
} from "./cause-v5-view.ts";
import { destinationKey, withdrawalInFlight, withdrawalState, type CauseV5WithdrawalRow } from "./cause-v5-withdrawal.ts";
import { ledgerMs } from "./ledger-time.ts";

// Turns a parsed Cause v5 record into what the screens read (lib/cause-v5-view.ts). Amounts only ever change from bigint
// to a digit string here.

/** The cause as anyone may see it. A null list could not be read; a cause that has none says so either way. */
export function causeV5PublicView(campaign: CauseV5Campaign,
  { page, withdrawals, proofs, gifts }: { page: CauseV5Page | null; withdrawals: CauseV5PublicWithdrawal[] | null; proofs: CauseV5PublicProof[] | null;
    gifts: CauseV5PublicGift[] | null }): CauseV5PublicView {
  return {
    routeId: `v5-${campaign.id}`, title: campaign.title, category: campaign.category, summary: campaign.summary, photoUrl: page?.photos[0] ?? null, page,
    network: "testnet", state: campaign.state, unlisted: campaign.unlisted, kycWaived: campaign.kycWaived,
    creator: campaign.creator, createdAt: ledgerMs(campaign.createdAt), deadlineAt: ledgerMs(campaign.deadline),
    goalUnits: campaign.goal.toString(), donatedUnits: campaign.donated.toString(), donorCount: campaign.donorCount,
    withdrawnUnits: campaign.withdrawn.toString(), poolUnits: campaign.pool.toString(),
    organizerFeeBps: campaign.organizerFeeBps, proofCount: campaign.proofCount,
    lastProofAt: campaign.lastProofAt === null ? null : ledgerMs(campaign.lastProofAt),
    withdrawals: campaign.withdrawalCount === 0 ? [] : withdrawals,
    proofs: campaign.proofCount === 0 ? [] : proofs,
    gifts: campaign.donorCount === 0 ? [] : gifts,
  };
}

/** What the organizer screen needs beside the contract record. Null `rows` or `openReport`: they could not be read. */
export type CauseV5OrganizerInput = {
  photoUrl: string | null;
  /** All of this organizer's saved withdrawals on the contract, newest first: an address is verified across causes. */
  rows: CauseV5WithdrawalRow[] | null;
  /** The wallet is signed by a passkey, so the server cannot sign a withdrawal for it. */
  passkey: boolean;
  openReport: boolean | null;
  practiceDestination: { address: string; memo: string } | null;
  nowSeconds: bigint;
};

const ALLOWED: CauseV5Capability = { allowed: true };
const blocked = (reason: CauseV5BlockReason): CauseV5Capability => ({ allowed: false, reason });

function ruleView(rule: WithdrawRule): CauseV5WithdrawRule {
  if (rule.kind === "test") return { kind: "first", grossUnits: rule.gross.toString(), arriveUnits: rule.arrive.toString() };
  return rule.kind === "none" ? rule : { kind: "range", minUnits: rule.min.toString(), maxUnits: rule.max.toString() };
}

/** Addresses (with their memo) this organizer has seen money arrive at. */
export function verifiedDestinations(rows: CauseV5WithdrawalRow[]): Set<string> {
  return new Set(rows.filter(row => row.status === "forwarded" && row.seen).map(row => destinationKey(row.destination, row.memo)));
}

/**
 * Why this cause cannot be withdrawn from now, for one destination (null: none saved yet). Prepare and Confirm ask it
 * again on fresh reads, so a stale screen can never take a step the server would refuse.
 */
/** Its money goes back to donors from here on: the contract takes no more withdrawals, whatever is left. */
export const withdrawalsOver = ({ state }: Pick<CauseV5Campaign, "state">): boolean =>
  state === "Frozen" || state === "Refunding" || state === "Closed";

export function withdrawBlock(campaign: CauseV5Campaign, { rows, passkey, nowSeconds }: Pick<CauseV5OrganizerInput, "rows" | "passkey" | "nowSeconds">,
  destination: { address: string; memo: string } | null): CauseV5BlockReason | null {
  if (rows === null) return "unavailable";
  if (campaign.state === "Frozen") return "frozen";
  if (withdrawalsOver(campaign) || nowSeconds >= withdrawClosesAt(campaign)) return "withdrawals_closed";
  if (passkey) return "passkey_wallet";
  if (rows.some(row => row.campaignId === campaign.id && withdrawalInFlight(row))) return "withdrawal_in_flight";
  if (campaign.pool <= 0n) return "nothing_to_withdraw";
  const key = destination && destinationKey(destination.address, destination.memo);
  // On any of their causes: a second small payment to an address nobody has confirmed proves nothing new, and a wrong
  // address then costs one small payment, not one per cause. One still on its way counts too.
  return rows.some(row => row.status !== "not_withdrawn" && row.first && !row.seen && destinationKey(row.destination, row.memo) === key)
    && !verifiedDestinations(rows).has(key ?? "") ? "arrival_not_confirmed" : null;
}

/** The contract refuses a proof on a frozen or a closed cause: the held fee and tips are no longer the organizer's. */
export const takesProofs = (campaign: CauseV5Campaign) => campaign.state !== "Frozen" && campaign.state !== "Closed";

/** Why no proof can be posted now, and `claimBlock` why nothing can be claimed: asked again on fresh reads by every step. */
export function proofBlock(campaign: CauseV5Campaign, { rows, openReport, passkey }: Pick<CauseV5OrganizerInput, "rows" | "openReport" | "passkey">): CauseV5BlockReason | null {
  if (passkey) return "passkey_wallet";
  if (rows === null || openReport === null) return "unavailable";
  if (campaign.state === "Frozen") return "frozen";
  if (campaign.state === "Closed") return "withdrawals_closed";
  if (campaign.withdrawn === 0n) return "nothing_withdrawn";
  if (campaign.feeBase === 0n && campaign.incomeHeld === 0n) return "nothing_new_to_prove";
  return openReport ? "open_report" : null;
}

export function claimBlock(campaign: CauseV5Campaign, { rows, passkey }: Pick<CauseV5OrganizerInput, "rows" | "passkey">): CauseV5BlockReason | null {
  if (passkey) return "passkey_wallet";
  if (rows === null) return "unavailable";
  if (campaign.incomeClaimable > 0n) return null;
  return campaign.incomeHeld > 0n && takesProofs(campaign) ? "proof_needed" : "nothing_to_claim";
}

function stepStates(campaign: CauseV5Campaign): CauseV5OrganizerView["steps"] {
  const closed = campaign.state === "Frozen" || campaign.state === "Refunding" || campaign.state === "Closed";
  // Tips that came in after the last withdrawal still need a proof once nothing is left to withdraw.
  const toProve = campaign.feeBase > 0n || campaign.pool === 0n && campaign.incomeHeld > 0n;
  return {
    withdraw: campaign.pool === 0n && campaign.withdrawn > 0n ? "done" : closed ? "locked" : "open",
    proof: campaign.withdrawalCount === 0 || !takesProofs(campaign) ? "locked" : toProve ? "open" : "done",
    share: campaign.incomeClaimable > 0n ? "open" : campaign.incomeClaimed > 0n && !toProve ? "done" : "locked",
  };
}

function withdrawalView(row: CauseV5WithdrawalRow): CauseV5Withdrawal {
  return { id: row.id, state: withdrawalState(row), first: row.first, arriveUnits: row.arrive.toString(), grossUnits: row.gross.toString(),
    note: row.note, at: row.at, exchange: row.exchange, practice: row.practice, address: row.destination, memo: row.memo,
    hash: row.status === "forwarded" ? row.forwardHash : null };
}

/** The organizer's page: contract figures, their own saved withdrawals, and what they may do now. */
export function causeV5OrganizerView(campaign: CauseV5Campaign, input: CauseV5OrganizerInput): CauseV5OrganizerView {
  const rows = input.rows ?? [];
  const own = rows.filter(row => row.campaignId === campaign.id);
  const verified = verifiedDestinations(rows);
  const last = rows[0];
  const destination = last ? { exchange: last.exchange, address: last.destination, memo: last.memo, practice: last.practice,
    verified: verified.has(destinationKey(last.destination, last.memo)) } : null;
  const rule = (isVerified: boolean) => ruleView(withdrawRule({ pool: campaign.pool, verified: isVerified, organizerFeeBps: campaign.organizerFeeBps }));
  const capability = (reason: CauseV5BlockReason | null) => reason === null ? ALLOWED : blocked(reason);
  return {
    routeId: `v5-${campaign.id}`, title: campaign.title, photoUrl: input.photoUrl, network: "testnet", state: campaign.state,
    kycWaived: campaign.kycWaived, organizerFeeBps: campaign.organizerFeeBps, donatedUnits: campaign.donated.toString(),
    goalUnits: campaign.goal.toString(), poolUnits: campaign.pool.toString(), withdrawnUnits: campaign.withdrawn.toString(),
    withdrawClosesAt: ledgerMs(withdrawClosesAt(campaign)), steps: stepStates(campaign),
    can: { withdraw: capability(withdrawBlock(campaign, input, destination)), proof: capability(proofBlock(campaign, input)),
      claim: capability(claimBlock(campaign, input)) },
    rule: rule(destination?.verified ?? false), firstRule: rule(false), destination, practiceDestination: input.practiceDestination,
    // A withdrawal that never left the cause is worth a word only while it is the latest thing that happened.
    withdrawals: own.filter((row, at) => row.status !== "not_withdrawn" || at === 0).map(withdrawalView),
    share: { heldUnits: campaign.incomeHeld.toString(),
      // After a freeze the contract's fee figure is only its cap on fee refunds and may pass what is held.
      feeHeldUnits: (campaign.feeHeld < campaign.incomeHeld ? campaign.feeHeld : campaign.incomeHeld).toString(),
      claimableUnits: campaign.incomeClaimable.toString(), claimedUnits: campaign.incomeClaimed.toString() },
    proofCount: campaign.proofCount, lastProofAt: campaign.lastProofAt === null ? null : ledgerMs(campaign.lastProofAt),
    recordsAvailable: input.rows !== null,
  };
}
