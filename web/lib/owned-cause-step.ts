import type { CauseV1Campaign } from "./cause-campaign-v1.ts";
import type { CauseV2Campaign } from "./cause-campaign-v2.ts";
import { CAUSE_HELD } from "./cause-controls.ts";
import { causeRouteId, isUsdcCauseRouteKey, type CauseRouteKey } from "./cause-deployment.ts";
import { causeV2Claimable, causeV2ClaimHold, causeV2FeeStage, causeV2ProofOpen, type CauseV2ClaimHold } from "./cause-v2-manage.ts";
import { causeV2ProofDue } from "./cause-v2-view.ts";
import type { CauseV5HomeRow } from "./cause-v5-view.ts";
import type { YouPhrase } from "./i18n/you-profile.ts";

/*
 * The one next step of a cause its organizer sees on Your causes (canvas "Your causes di Profile", option A, 24 Dec
 * 2026), for every contract and every state. Pure: the tab only words it, so what to do next is decided nowhere else.
 */

/** What a step does. Each has its own icon and, but for `share`, its own Manage page. */
export type OwnedCauseAction = "check" | "photos" | "withdraw" | "move" | "proof" | "claim" | "update" | "share";

export type OwnedCauseStep = {
  /** The button; null when nothing is the organizer's to do now. A null `href` shares the cause's page. */
  action: { kind: OwnedCauseAction; label: YouPhrase; href: string | null } | null;
  /** The sentence beside it, and the few words that stand in for both where there is no button. */
  why: YouPhrase; short: YouPhrase;
  /** The holes of the phrases: 7-decimal digit strings of the cause's asset, and ledger seconds. */
  amount?: string; fee?: string; date?: string;
  /** The date is a wait of hours, so its clock counts. */
  clock?: true;
  /** Money or donors wait for the organizer: first on the list, and counted on the tab. */
  need: boolean;
  /** Over, with nothing left to do: under Done. */
  done: boolean;
};

type Told = Pick<OwnedCauseStep, "amount" | "fee" | "date" | "clock"> & { why: YouPhrase };
const REST = { need: false, done: false };
const act = (kind: OwnedCauseAction, label: YouPhrase, href: string | null, told: Told, need = false): OwnedCauseStep =>
  ({ ...REST, ...told, action: { kind, label, href }, short: told.why, need });
const wait = (short: YouPhrase, told: Told): OwnedCauseStep => ({ ...REST, ...told, action: null, short });
const over = (short: YouPhrase, why: YouPhrase): OwnedCauseStep => ({ ...REST, action: null, why, short, done: true });

const ENDED = over("This cause has ended", "This cause has ended.");
const share = (donors: number) => act("share", "Share your cause", null,
  { why: donors ? "Send the link to more people." : "No donors yet. Send the link to people you know." });

/** The contract takes no photos of this cause any more, so a fee or tip still locked never opens: it was stopped or closed,
 *  or its refunds opened before anything was withdrawn (photos show what a withdrawal bought). */
export const causeV5PhotosOver = ({ state, withdrawnUnits }: Pick<CauseV5HomeRow, "state" | "withdrawnUnits">): boolean =>
  state === "Frozen" || state === "Closed" || state === "Refunding" && withdrawnUnits === "0";

/** Money that left the cause and is not settled at the exchange. Its page says what to do, so one button fits all three. */
const UNSETTLED = {
  not_sent: "{amount} has not reached your exchange yet. It is safe in this cause's wallet.",
  sent: "{amount} was sent to your exchange. Check that it arrived.",
  checking: "Your last withdrawal is still being checked with Stellar.",
} as const satisfies Record<string, YouPhrase>;
const UNREAD = "Your withdrawals can't be loaded right now.";

const NOT_HELD = { withdraw: false, proof: false };
/** What a report on the cause, or an admin, holds back, as far as it is known. */
export const causeV5Held = ({ held }: Pick<CauseV5HomeRow, "held">): Exclude<NonNullable<CauseV5HomeRow["held"]>, "unread"> => held && held !== "unread" ? held : NOT_HELD;
/** The few words of a step a report holds back. No chip of the card says it, so the card tells its sentence too. */
export const REPORT_WAIT = "Salapi is checking a report" satisfies YouPhrase;
/** The same of a cause an admin holds: no gift, no withdrawal, no fee. Photos of what was withdrawn stay the next step. */
export const HOLD_WAIT = "Salapi paused this cause" satisfies YouPhrase;

/** A Cause v5: a withdrawal that has not settled comes first, as its money has bought nothing yet and the next one waits
 *  for it. Then photos of what was withdrawn, the next withdrawal, and moving the fee and tips the photos opened. A step
 *  that a report holds back is not offered: an open report holds the photos, one under review the withdrawals.
 *  `first`: this organizer has never withdrawn, so the first withdrawal only checks their exchange address. */
export function causeV5Step(row: Pick<CauseV5HomeRow, "routeId" | "state" | "donorCount" | "donatedUnits" | "withdrawnUnits" | "poolUnits" | "unsettled" | "money" | "held">, first: boolean): OwnedCauseStep {
  const { routeId, state, money, unsettled } = row, manage = `/manage/${routeId}`;
  const locked = money.lockedUnits !== "0", unproven = money.unprovenUnits !== "0", held = causeV5Held(row);
  // On a stopped cause nothing can be sent on, and it says so below.
  if (unsettled && state !== "Frozen") {
    if (unsettled.state !== "unread") return act("check", "Check it", manage, { why: UNSETTLED[unsettled.state], amount: unsettled.units }, true);
    // Whether what was withdrawn arrived is unknown, so nothing says that it bought something.
    if (row.withdrawnUnits !== "0") return wait(UNREAD, { why: UNREAD });
  }
  const photos = !causeV5PhotosOver(row) && row.withdrawnUnits !== "0" && (unproven || locked && row.poolUnits === "0");
  if (photos && !held.proof)
    return act("photos", "Add photos", manage, { amount: money.unprovenUnits, fee: money.lockedUnits,
      why: !unproven ? "Show donors what their money bought. This opens your {fee}." : locked ? "Show donors what their {amount} bought. This opens your {fee}." : "Show donors what their {amount} bought." }, true);
  if (held.paused && (state === "Open" || state === "Paused" || money.toWithdrawUnits !== "0" || money.openUnits !== "0")) return wait(HOLD_WAIT, { why: CAUSE_HELD });
  // A review never holds what photos have opened, so that is offered while the withdrawals wait.
  if (money.toWithdrawUnits !== "0" && !(held.withdraw && money.openUnits !== "0")) return held.withdraw ? wait(REPORT_WAIT, { why: "Salapi is checking a report. Withdrawals wait until this is done." })
    : act("withdraw", "Withdraw", `${manage}/withdraw`, row.held === "unread" ? { why: "{amount} is still in this cause.", amount: money.toWithdrawUnits }
    : first && BigInt(money.firstUnits) < BigInt(money.toWithdrawUnits) ? { why: "Ready to withdraw. The first {amount} checks your address.", amount: money.firstUnits }
      : { why: "{amount} is ready to withdraw.", amount: money.toWithdrawUnits }, true);
  if (money.openUnits !== "0") return act("move", "Move {amount}", manage, { why: row.held === "unread" ? "Donors can see the photos." : "Donors can see the photos. Your fee and tips are open.", amount: money.openUnits });
  if (photos) return wait(REPORT_WAIT, { why: "Someone reported this cause. You can add photos once Salapi has checked it, or after 23 days at the latest." });
  if (state === "Frozen") return wait("Salapi is checking this cause", { why: "Salapi stopped this cause and is checking it." });
  if (state === "Refunding" && row.poolUnits !== "0") return wait("Refunds are open", { why: "Refunds are open. Donors can take back what is left." });
  if (state === "Paused") return wait("Donations are off", { why: "Donations are off." });
  if (state === "Open") return share(row.donorCount);
  // Under 100 stroops is dust to the contract, which counts such a withdrawal as all of it.
  return row.withdrawnUnits !== "0" && !unproven && BigInt(row.donatedUnits) - BigInt(row.withdrawnUnits) < 100n
    ? over("All money is out", "All money is out and donors saw the photos.") : ENDED;
}

const held = ({ reason, until }: CauseV2ClaimHold): OwnedCauseStep => reason === "report"
  ? wait(REPORT_WAIT, { why: "Salapi is checking a report about this cause. The payout opens by {date}.", date: until })
  : wait("The payout opens {date}", { why: "Donors checked your proof. The payout opens {date}.", date: until, clock: true });

/** The earlier contracts pay out in stages: proof, three ratings, a day's wait, then the claim. `reported`: a report about
 *  the cause is open, which holds its payouts as the server does (claimHold, app/cause-v2-actions.ts); null when unread.
 *  `paused`: an admin holds the cause, so nothing is claimed and no gift comes in. */
export function earlierCauseStep(key: Exclude<CauseRouteKey, "v5">, campaign: CauseV1Campaign | CauseV2Campaign, nowSeconds: bigint, reported: boolean | null, paused = false): OwnedCauseStep {
  const manage = `/manage/${causeRouteId(key, campaign.id)}`, { state } = campaign, stage = campaign.stages[campaign.currentStage];
  if (key !== "v1") {
    const cause = campaign as CauseV2Campaign;
    if (paused && !causeV2ProofOpen(cause) && (state === "Funding" || causeV2Claimable(cause) || causeV2FeeStage(cause) >= 0)) return wait(HOLD_WAIT, { why: CAUSE_HELD });
    const holdOf = (index: number) => causeV2ClaimHold(cause.stages[index].approvedAt, nowSeconds, reported === true);
    const hold = causeV2Claimable(cause) ? holdOf(cause.currentStage) : null;
    if (causeV2Claimable(cause) && !hold) return act("claim", "Claim", `${manage}/claim`,
      { why: reported === null ? "Donors checked your proof." : "Donors checked your proof. The money is ready to claim." }, true);
    if (causeV2ProofOpen(cause)) {
      const due = causeV2ProofDue(cause);
      return act("proof", "Upload proof", `${manage}/proof`, due ? { why: "Show donors what their money bought by {date}. After that, refunds open.", date: due }
        : { why: "Show donors what their money bought." }, true);
    }
    // Cause v4 holds the organizer's fee apart until it is claimed on its own.
    const fee = causeV2FeeStage(cause), feeHold = fee >= 0 ? holdOf(fee) : null;
    if (fee >= 0 && !feeHold) return act("claim", "Claim {amount}", `${manage}/payout`, { why: "Your fee is still in escrow.", amount: cause.stages[fee].organizerFee });
    const waits = hold ?? feeHold;
    if (waits) return held(waits);
  } else if (state === "AwaitingProof" || state === "Approved") return wait("Nothing to do in the app", { why: "Proof and payouts for this older cause aren't in the app." });
  if (state === "Released") return over("All money is released", "All money is released. Nothing left to do.");
  if (state === "Refundable" && campaign.escrow !== "0") return wait("Refunds are open", { why: "Refunds are open. Donors can take back what is left." });
  if (state === "InReview") return wait("Donors are checking your proof", { why: "Donors are checking your proof." });
  if (state === "Scheduled" && stage) return wait("The next stage opens {date}", { why: "The next stage opens {date}.", date: stage.dueDate });
  if (state !== "Funding") return ENDED;
  const usdc = isUsdcCauseRouteKey(key);
  if (usdc && campaign.paused) return wait("Donations are off", { why: "Donations are off. Turn them on in Manage." });
  if (key !== "v1" && campaign.donorCount) return act("update", "Post an update", `${manage}/updates/new`,
    { why: campaign.donorCount === 1 ? "Tell your donor how it is going." : "Tell your donors how it is going." });
  // Causes in Testnet XLM are archived: their page takes no new donation, so sharing it would lead nowhere.
  return usdc ? share(campaign.donorCount) : wait("No new donations", { why: "This older cause takes no new donations." });
}
