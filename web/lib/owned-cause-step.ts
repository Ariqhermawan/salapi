import type { CauseV1Campaign } from "./cause-campaign-v1.ts";
import type { CauseV2Campaign } from "./cause-campaign-v2.ts";
import { causeRouteId, isUsdcCauseRouteKey, type CauseRouteKey } from "./cause-deployment.ts";
import { causeV2Claimable, causeV2ClaimHold, causeV2FeeStage, causeV2ProofOpen } from "./cause-v2-manage.ts";
import { causeV2ProofDue } from "./cause-v2-view.ts";
import type { CauseV5HomeRow } from "./cause-v5-view.ts";
import type { YouPhrase } from "./i18n/you-profile.ts";

/*
 * The one next step of a cause its organizer sees on Your causes (canvas "Your causes di Profile", option A, 24 Dec
 * 2026), for every contract and every state. Pure: the tab only words it, so what to do next is decided nowhere else.
 */

/** What a step does. Each has its own icon and, but for `share`, its own Manage page. */
export type OwnedCauseAction = "photos" | "withdraw" | "move" | "proof" | "claim" | "update" | "share";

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

/** A Cause v5: photos of what was withdrawn come before the next withdrawal, then moving the fee and tips they opened.
 *  `first`: this organizer has never withdrawn, so the first withdrawal only checks their exchange address. */
export function causeV5Step(row: Pick<CauseV5HomeRow, "routeId" | "state" | "donorCount" | "donatedUnits" | "withdrawnUnits" | "poolUnits" | "money">, first: boolean): OwnedCauseStep {
  const { routeId, state, money } = row, manage = `/manage/${routeId}`;
  const locked = money.lockedUnits !== "0", unproven = money.unprovenUnits !== "0";
  // The contract takes no proof on a stopped or a closed cause.
  if (state !== "Frozen" && state !== "Closed" && row.withdrawnUnits !== "0" && (unproven || locked && row.poolUnits === "0"))
    return act("photos", "Add photos", manage, { amount: money.unprovenUnits, fee: money.lockedUnits,
      why: !unproven ? "Show donors what their money bought. This opens your {fee}." : locked ? "Show donors what their {amount} bought. This opens your {fee}." : "Show donors what their {amount} bought." }, true);
  if (money.toWithdrawUnits !== "0") return act("withdraw", "Withdraw", `${manage}/withdraw`,
    first && BigInt(money.firstUnits) < BigInt(money.toWithdrawUnits) ? { why: "Ready to withdraw. The first {amount} checks your address.", amount: money.firstUnits }
      : { why: "{amount} is ready to withdraw.", amount: money.toWithdrawUnits }, true);
  if (money.openUnits !== "0") return act("move", "Move {amount}", manage, { why: "Donors can see the photos. Your fee and tips are open.", amount: money.openUnits });
  if (state === "Frozen") return wait("Salapi is checking this cause", { why: "Salapi stopped this cause and is checking it." });
  if (state === "Refunding" && row.poolUnits !== "0") return wait("Refunds are open", { why: "Refunds are open. Donors can take back what is left." });
  if (state === "Paused") return wait("Donations are off", { why: "Donations are off." });
  if (state === "Open") return share(row.donorCount);
  // Under 100 stroops is dust to the contract, which counts such a withdrawal as all of it.
  return row.withdrawnUnits !== "0" && !unproven && BigInt(row.donatedUnits) - BigInt(row.withdrawnUnits) < 100n
    ? over("All money is out", "All money is out and donors saw the photos.") : ENDED;
}

/** The earlier contracts pay out in stages: proof, three ratings, a day's wait, then the claim. */
export function earlierCauseStep(key: Exclude<CauseRouteKey, "v5">, campaign: CauseV1Campaign | CauseV2Campaign, nowSeconds: bigint): OwnedCauseStep {
  const manage = `/manage/${causeRouteId(key, campaign.id)}`, { state } = campaign, stage = campaign.stages[campaign.currentStage];
  if (key !== "v1") {
    const cause = campaign as CauseV2Campaign;
    const hold = causeV2Claimable(cause) ? causeV2ClaimHold(cause.stages[cause.currentStage].approvedAt, nowSeconds, false) : null;
    if (causeV2Claimable(cause) && !hold) return act("claim", "Claim", `${manage}/claim`, { why: "Donors checked your proof. The money is ready to claim." }, true);
    if (causeV2ProofOpen(cause)) {
      const due = causeV2ProofDue(cause);
      return act("proof", "Upload proof", `${manage}/proof`, due ? { why: "Show donors what their money bought by {date}. After that, refunds open.", date: due }
        : { why: "Show donors what their money bought." }, true);
    }
    // Cause v4 holds the organizer's fee apart until it is claimed on its own.
    const fee = causeV2FeeStage(cause);
    if (fee >= 0) return act("claim", "Claim {amount}", `${manage}/payout`, { why: "Your fee is still in escrow.", amount: cause.stages[fee].organizerFee });
    if (hold) return wait("The payout opens {date}", { why: "Donors checked your proof. The payout opens {date}.", date: hold.until, clock: true });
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
