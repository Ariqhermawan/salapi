import { causeHeldFeeStroops, causeRaisedUnits } from "./cause-deployment.ts";
import type { CauseV2Campaign } from "./cause-campaign-v2.ts";
import type { PrototypeCause } from "./prototype-causes.ts";
import { causeBrowseStatus } from "./donate-catalog.ts";
import { CAUSE_DATE_LOCALES } from "./cause-date.ts";
import type { Locale } from "./i18n/config.ts";
import { causeUnitsPercent } from "./cause-trending.ts";
import { causeV1DonationSplit } from "./cause-v1-money.ts";

/**
 * What the v4.2 cause page (prototype `Campaign27`, `CauseParts`, `lib/causeStatus.ts`) reads from a Cause v2
 * record. Pure and network free: every figure comes from the verified on-chain campaign and the server clock the
 * route passes in, so the page never invents a donor, a review or a status.
 */

export type CauseStatusWord = PrototypeCause["status"];
export type ChipTone = "info" | "success" | "warning" | "faded";

/** One set of status words for the card and the page: the catalog's own `causeBrowseStatus`. */
export function causeV2StatusWord(campaign: Pick<CauseV2Campaign, "state" | "paused" | "config">, now: string): CauseStatusWord {
  return causeBrowseStatus({ state: campaign.state === "TestnetWaived" ? "Approved" : campaign.state,
    fundingDeadline: campaign.config.fundingDeadline, paused: campaign.paused }, now);
}

/** Prototype `STATUS_TONE`, with the two v2-only words placed beside their nearest source tone. */
export const CAUSE_STATUS_TONE: Record<CauseStatusWord, ChipTone> = {
  Funding: "info", Paused: "faded", Scheduled: "info", "Awaiting proof": "warning", "In review": "info",
  "Proof approved": "success", "Refunds open": "warning", Released: "success", Closed: "faded",
};

/** The cause still takes donations: funding is open, the deadline has not passed and the organizer has not paused it. */
export function causeV2FundingOpen(campaign: Pick<CauseV2Campaign, "state" | "config">, now: string) {
  return campaign.state === "Funding" && BigInt(campaign.config.fundingDeadline) > BigInt(now);
}

/** Reached its goal, as the contract closes it (after the fees), or its deadline (prototype `causeFinished`): the switch adds Reviews. */
export function causeV2Finished(campaign: Pick<CauseV2Campaign, "state" | "config" | "netTotal" | "goal">, now: string) {
  if (!causeV2FundingOpen(campaign, now)) return true;
  return BigInt(campaign.goal) > 0n && BigInt(campaign.netTotal) >= BigInt(campaign.goal);
}

export type CauseReach = { daysLeft: number | null; lastDaySeconds: number | null; closedAt: string | null; donors: number };

/** Whole days left, rounded down, as the Causes list counts (prototype mock: 7.7 hours left is `daysLeft: 0`, its
 *  "Last day"). The cause page and the Home peek count the same way, so one cause never reads 20 days here and 21 there. */
export function causeDaysLeft(fundingDeadline: string, now: string): number {
  const remaining = BigInt(fundingDeadline) - BigInt(now);
  return remaining > 0n ? Number(remaining / 86_400n) : 0;
}

/** The line under the bar (prototype `causeReachParts`): days left, a last-day clock, or the day funding closed. */
export function causeV2Reach(campaign: Pick<CauseV2Campaign, "state" | "config" | "fundingClosedAt" | "donorCount">, now: string): CauseReach {
  const deadline = BigInt(campaign.config.fundingDeadline);
  const open = causeV2FundingOpen(campaign, now);
  const remaining = deadline - BigInt(now);
  if (!open) return { daysLeft: null, lastDaySeconds: null, donors: campaign.donorCount,
    closedAt: campaign.fundingClosedAt && campaign.fundingClosedAt !== "0" ? campaign.fundingClosedAt : campaign.config.fundingDeadline };
  if (remaining < 86_400n) return { daysLeft: 0, lastDaySeconds: Number(remaining), closedAt: null, donors: campaign.donorCount };
  return { daysLeft: causeDaysLeft(campaign.config.fundingDeadline, now), lastDaySeconds: null, closedAt: null, donors: campaign.donorCount };
}

export function causeV2ProgressPercent(campaign: Pick<CauseV2Campaign, "total" | "goal">) {
  return causeUnitsPercent(causeRaisedUnits(campaign), campaign.goal);
}

/** Gross released to the payout wallet so far, across the stages already paid. */
export function causeV2ReleasedStroops(campaign: Pick<CauseV2Campaign, "stages">) {
  return campaign.stages.reduce((sum, stage) => sum + (stage.released ? BigInt(stage.funded) : 0n), 0n).toString();
}

/** The contract's proof and rating windows, and how long an approved stage waits for its identity check or waiver. */
const PROOF_WINDOW_SECONDS = 7n * 86_400n;
const REVIEW_WINDOW_SECONDS = 7n * 86_400n;
/** The app takes a payout no earlier than this after the third rating (lib/cause-v2-manage.ts). */
const PAYOUT_WAIT_SECONDS = 86_400n;
export const KYC_WINDOW_SECONDS = 30n * 86_400n;
type StageClock = Pick<CauseV2Campaign, "state" | "escrow" | "currentStage" | "fundingClosedAt" | "lastReleaseAt" | "stages" | "config">;
const later = (a: bigint, b: bigint) => a > b ? a : b;

/** When refunds open if the stage in turn gets no proof: 7 days after funding ended, or after that stage opened (the
 *  contract's `no_proof_deadline`). */
export function proofDeadline(campaign: Pick<StageClock, "currentStage" | "fundingClosedAt" | "lastReleaseAt"> & { stages: { dueDate: string }[]; config: { fundingDeadline: string; recurring: boolean } }): bigint {
  const stageDue = BigInt(campaign.stages[campaign.currentStage]?.dueDate ?? "0");
  const start = campaign.currentStage > 0 ? later(BigInt(campaign.lastReleaseAt ?? campaign.config.fundingDeadline), stageDue)
    : campaign.config.recurring ? later(BigInt(campaign.fundingClosedAt ?? campaign.config.fundingDeadline), stageDue)
      : BigInt(campaign.fundingClosedAt ?? campaign.config.fundingDeadline);
  return start + PROOF_WINDOW_SECONDS;
}

/** The last day to post proof (ledger seconds) while a cause waits for it with money in escrow, else null. */
export function causeV2ProofDue(campaign: StageClock): string | null {
  if (campaign.state !== "AwaitingProof" || campaign.stages[campaign.currentStage]?.proofHash || BigInt(campaign.escrow) <= 0n) return null;
  return proofDeadline(campaign).toString();
}

/** When refunds opened (ledger seconds): no proof in time, fewer than three ratings in time, or an approved stage whose
 *  payout wallet had no identity check or waiver in time. Null while refunds are closed. */
export function causeV2RefundsOpenedAt(campaign: StageClock): string | null {
  if (campaign.state !== "Refundable") return null;
  const stage = campaign.stages[campaign.currentStage];
  if (!stage?.proofHash) return proofDeadline(campaign).toString();
  return stage.approvedAt ? (BigInt(stage.approvedAt) + KYC_WINDOW_SECONDS).toString() : stage.reviewDeadline;
}

export type StatusLine =
  | { key: "Funding closed {date}. {amount} is held until donors rate the photo." | "Funding closed {date}. {amount} is held. Each stage is paid after donors rate its photo."; date: string; amount: string }
  | { key: "{paid} of {total} stages paid. The next one is paid after donors rate its photo."; paid: number; total: number }
  | { key: "The organizer sent proof. Donors are rating it." }
  | { key: "The organizer sent proof for stage {stage}. Donors are rating it."; stage: number }
  | { key: "Donors rated the proof. The organizer can release the funds no earlier than 24 hours after the third rating." }
  | { key: "Donors rated the proof for stage {stage}. The organizer can release it no earlier than 24 hours after the third rating."; stage: number }
  | { key: "{amount} was released to the payout wallet after donors rated the proof."; amount: string }
  | { key: "Refunds are open. Donors can claim what is still held, including fees." }
  | { key: "Funding closed {date}. The next payout stage is scheduled."; date: string }
  | { key: "If no photo is posted by {date}, refunds open."; date: string }
  | { key: "This cause has ended." };

/** One sentence under the figures of a cause that is not simply taking donations (prototype `statusLine`).
 *  `amount` arguments are display strings the caller already converted; dates stay ledger seconds. */
export function causeV2StatusLine(campaign: CauseV2Campaign, now: string, amounts: { escrow: string; released: string }): StatusLine | null {
  const word = causeV2StatusWord(campaign, now);
  const reach = causeV2Reach(campaign, now);
  const date = reach.closedAt ?? campaign.config.fundingDeadline;
  const staged = campaign.config.recurring && campaign.stages.length > 1;
  const paid = campaign.stages.filter(stage => stage.released).length;
  const stage = Math.min(campaign.currentStage, campaign.stages.length - 1) + 1;
  switch (word) {
    case "Awaiting proof":
      if (!staged) return { key: "Funding closed {date}. {amount} is held until donors rate the photo.", date, amount: amounts.escrow };
      return paid > 0
        ? { key: "{paid} of {total} stages paid. The next one is paid after donors rate its photo.", paid, total: campaign.stages.length }
        : { key: "Funding closed {date}. {amount} is held. Each stage is paid after donors rate its photo.", date, amount: amounts.escrow };
    case "In review":
      return staged ? { key: "The organizer sent proof for stage {stage}. Donors are rating it.", stage }
        : { key: "The organizer sent proof. Donors are rating it." };
    case "Proof approved":
      return staged ? { key: "Donors rated the proof for stage {stage}. The organizer can release it no earlier than 24 hours after the third rating.", stage }
        : { key: "Donors rated the proof. The organizer can release the funds no earlier than 24 hours after the third rating." };
    case "Released": return { key: "{amount} was released to the payout wallet after donors rated the proof.", amount: amounts.released };
    case "Refunds open": return { key: "Refunds are open. Donors can claim what is still held, including fees." };
    case "Scheduled": return { key: "Funding closed {date}. The next payout stage is scheduled.", date };
    case "Closed": return { key: "This cause has ended." };
    default: return null;
  }
}

/**
 * Where every unit given to a cause is now, for its Proof tab. `held`: not paid to anyone; `fee`: the part of it that is
 * the organizer's own fee for a paid stage, which they have not taken yet (K14); `paid`: gone out with the paid stages,
 * fees included; `returned`: taken back by donors. Held, paid and returned add up to the total. Null when the record
 * contradicts itself, so nothing is guessed.
 */
export function causeV2Money(campaign: Pick<CauseV2Campaign, "total" | "escrow" | "stages" | "feeClaims">) {
  const fee = causeHeldFeeStroops(campaign), held = BigInt(campaign.escrow) + fee;
  const paid = campaign.stages.reduce((sum, stage) => stage.released ? sum + BigInt(stage.grossFunded) : sum, 0n) - fee;
  const returned = BigInt(campaign.total) - held - paid;
  return returned < 0n ? null : { held, fee, paid, returned };
}

/** What happens next on a cause's Proof tab, and what if it does not. Dates stay ledger seconds. `back`: what donors can
 *  take back then, or now that refunds are open: all they gave, or their part of the stages not paid yet. */
export type CauseNext = {
  next: { key: "The organizer posts a photo of the work by {date}. After 3 donors rate it, the money can be paid out."; date: string }
    | { key: "The organizer posts a photo for stage {n} ({stage}) by {date}. After 3 donors rate it, that stage can be paid out."; n: number; stage: string; date: string }
    | { key: "Donors are rating the photo, {n} of 3 so far. After the third rating, the payout can follow."; n: number }
    | { key: "3 donors rated the photo. The organizer can take the payout no earlier than {date}."; date: string }
    | { key: "A payout needs ratings from 3 donors, and only {n} gave. Refunds open by {date}."; n: number; date: string }
    | { key: "3 donors rated the photo. The organizer can take the payout next." | "Refunds are open now." | "Nothing more. All the money was paid out."
      | "All the money was paid out except the organizer's own fee, which they have not taken yet." | "Nothing more. All refunds are done."
      | "All refunds are done. The organizer has not taken their own fee yet." };
  otherwise?: { key: "If no photo comes by then, refunds open." }
    | { key: "If 3 donors have not rated it by {date}, refunds open." | "If their identity check is not done by {date}, refunds open."; date: string };
  back?: "Donors can take their money back, fees included." | "Donors can take back the money for the unpaid stages, fees included.";
};

/** Null once a cause nobody gave to has ended: nothing happens next. */
export function causeV2Next(campaign: CauseV2Campaign, now: string): CauseNext | null {
  const stage = campaign.stages[campaign.currentStage];
  const back = campaign.stages.some(item => item.released) ? "Donors can take back the money for the unpaid stages, fees included." : "Donors can take their money back, fees included.";
  const ended = BigInt(campaign.total) === 0n && !causeV2FundingOpen(campaign, now);
  if (ended) return null;
  // Three ratings from three donors: once no more can come, fewer than that is a refund, photo or not.
  if (campaign.donorCount < 3 && ["AwaitingProof", "Scheduled", "InReview"].includes(campaign.state)) return { next: { key: "A payout needs ratings from 3 donors, and only {n} gave. Refunds open by {date}.", n: campaign.donorCount,
    date: campaign.state === "InReview" && stage?.reviewDeadline || (proofDeadline(campaign) + REVIEW_WINDOW_SECONDS).toString() }, back };
  switch (campaign.state) {
    case "InReview": return { next: { key: "Donors are rating the photo, {n} of 3 so far. After the third rating, the payout can follow.", n: Math.min(stage?.ratingsCount ?? 0, 3) },
      otherwise: { key: "If 3 donors have not rated it by {date}, refunds open.", date: stage?.reviewDeadline ?? "0" }, back };
    case "Approved": case "TestnetWaived": {
      const from = BigInt(stage?.approvedAt ?? "0") + PAYOUT_WAIT_SECONDS, checkBy = BigInt(stage?.approvedAt ?? "0") + KYC_WINDOW_SECONDS;
      return { next: from > BigInt(now) ? { key: "3 donors rated the photo. The organizer can take the payout no earlier than {date}.", date: from.toString() }
        : { key: "3 donors rated the photo. The organizer can take the payout next." },
      // Only a payout wallet known to have no check yet can still miss it: one still approved after the last day had it in time.
      ...(campaign.state === "Approved" && campaign.identityPassed === false && checkBy > BigInt(now)
        ? { otherwise: { key: "If their identity check is not done by {date}, refunds open." as const, date: checkBy.toString() }, back } : {}) };
    }
    case "Refundable": return { next: { key: "Refunds are open now." }, back };
    case "Released": return { next: { key: causeHeldFeeStroops(campaign) > 0n ? "All the money was paid out except the organizer's own fee, which they have not taken yet." : "Nothing more. All the money was paid out." } };
    case "Closed": return { next: { key: causeHeldFeeStroops(campaign) > 0n ? "All refunds are done. The organizer has not taken their own fee yet." : "Nothing more. All refunds are done." } };
    default: {
      const date = proofDeadline(campaign).toString();
      return { next: campaign.config.recurring && campaign.stages.length > 1 && stage
        ? { key: "The organizer posts a photo for stage {n} ({stage}) by {date}. After 3 donors rate it, that stage can be paid out.", n: campaign.currentStage + 1, stage: stage.title, date }
        : { key: "The organizer posts a photo of the work by {date}. After 3 donors rate it, the money can be paid out.", date },
      otherwise: { key: "If no photo comes by then, refunds open." }, back };
    }
  }
}

export type StageView = { index: number; title: string; /** Everything given to it, fees included. */ gross: string; /** The part of a paid stage its organizer has not taken yet (K14). */ fee: bigint;
  /** The first day its photo can come (ledger seconds), while that day is known and still ahead. */ opensAt: string | null;
  state: "Paid" | "Proof approved" | "In review" | "Awaiting proof" | "Refunds open" | "No money given" | "Waiting"; tone: ChipTone };

/** Each payout stage of a recurring cause with where it stands (prototype `stageViews` and `StageRow`). */
export function causeV2StageViews(campaign: CauseV2Campaign, now: string): StageView[] {
  // Gifts fill the stages in order, so one still empty once donations close stays empty: no photo, no payout and no refund.
  const closed = !causeV2FundingOpen(campaign, now), opens = proofDeadline(campaign) - PROOF_WINDOW_SECONDS;
  return campaign.stages.map((stage, index) => {
    const current = campaign.currentStage === index && !stage.released, refunds = campaign.state === "Refundable", none = closed && !stage.released && stage.grossFunded === "0";
    // Refunds open for every stage not paid yet, not only for the one that missed its photo.
    const state: StageView["state"] = stage.released ? "Paid" : none ? "No money given"
      : refunds ? "Refunds open"
        : current && (stage.approved || campaign.state === "Approved" || campaign.state === "TestnetWaived") ? "Proof approved"
          : current && stage.proofHash ? "In review"
            : current && campaign.state === "AwaitingProof" ? "Awaiting proof" : "Waiting";
    const tone: ChipTone = state === "Paid" || state === "Proof approved" ? "success"
      : state === "In review" ? "info" : state === "Awaiting proof" || state === "Refunds open" ? "warning" : "faded";
    // A later stage also waits for the payout before it, so its own day is only said while it is the later of the two.
    const from = current ? opens : BigInt(stage.dueDate) > opens ? BigInt(stage.dueDate) : 0n;
    return { index, title: stage.title, gross: stage.grossFunded, fee: causeHeldFeeStroops({ stages: [stage], feeClaims: campaign.feeClaims && [campaign.feeClaims[index]] }),
      opensAt: stage.released || stage.proofHash || refunds || none || from <= BigInt(now) ? null : from.toString(), state, tone };
  });
}

/**
 * A donation's parts in USD cents, for the Review step. The chain split is exact in stroops; the person typed an exact
 * USD amount, so each part is that amount times its share of the gross stroops, rounded to the cent, and "Cause
 * receives" is what is left, so the four lines always add up to what the person pays (prototype `splitDonation`).
 */
export function causeDonationCents(amountCents: number, split: { gross: string; vault: string; salapi: string; organizer: string }) {
  const gross = BigInt(split.gross);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || gross <= 0n)
    return { youPay: 0, vault: 0, salapi: 0, organizerFee: 0, campaignReceives: 0 };
  const part = (stroops: string) => Number((BigInt(amountCents) * BigInt(stroops) * 2n + gross) / (gross * 2n));
  const vault = part(split.vault);
  const salapi = part(split.salapi);
  const organizerFee = part(split.organizer);
  return { youPay: amountCents, vault, salapi, organizerFee, campaignReceives: amountCents - vault - salapi - organizerFee };
}

/** A cause's split shown on the one Donate screen before anything is prepared (K2, Ariq 19 Dec 2026), as string units. */
export type CauseDonateSplit = { gross: string; vault: string; salapi: string; organizer: string; net: string };

/**
 * The split the one Donate screen shows while the donor types (K2, Ariq 19 Dec 2026), before anything is prepared: the
 * typed cents as USDC units (cents × 100,000) split by the contract's rule (causeV1DonationSplit) at the cause's own
 * organizer fee. Exact for a USDC cause; an XLM cause's rows are the same shares (its units come at the quote). Null for
 * an amount or fee the contract would refuse.
 */
export function causeDonateScreenSplit(cents: number, organizerFeeBps: number): CauseDonateSplit | null {
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  try {
    const split = causeV1DonationSplit(BigInt(cents) * 100_000n, organizerFeeBps);
    return { gross: split.gross.toString(), vault: split.vault.toString(), salapi: split.salapi.toString(),
      organizer: split.organizer.toString(), net: split.net.toString() };
  } catch { return null; }
}

/**
 * Whether a prepared donation is the one the Donate screen showed, so Donate confirms nothing else: the same dollars,
 * and for a USDC cause the same units in every part; an XLM cause (units at the server's quote) the same share of each
 * part, read as whole basis points the way the receipt prints them.
 */
export function preparedDonationMatches(prepared: { amountUsd: string; amountStroops: string; vaultFeeStroops: string;
  salapiFeeStroops: string; organizerFeeStroops: string; netStroops: string }, shown: { cents: number; organizerFeeBps: number; usdc: boolean }): boolean {
  const split = causeDonateScreenSplit(shown.cents, shown.organizerFeeBps);
  if (!split || !/^\d{1,9}\.\d{2}$/.test(prepared.amountUsd) || Math.round(Number(prepared.amountUsd) * 100) !== shown.cents) return false;
  const parts = [prepared.amountStroops, prepared.vaultFeeStroops, prepared.salapiFeeStroops, prepared.organizerFeeStroops, prepared.netStroops];
  if (!parts.every(part => /^\d{1,20}$/.test(part))) return false;
  const [gross, vault, salapi, organizer, net] = parts.map(BigInt);
  if (gross <= 0n || vault + salapi + organizer + net !== gross) return false;
  if (shown.usdc) return prepared.amountStroops === split.gross && prepared.vaultFeeStroops === split.vault
    && prepared.salapiFeeStroops === split.salapi && prepared.organizerFeeStroops === split.organizer && prepared.netStroops === split.net;
  const bps = (units: bigint) => (units * 20_000n + gross) / (gross * 2n);
  return bps(vault) === 100n && bps(salapi) === 100n && bps(organizer) === BigInt(shown.organizerFeeBps);
}

/**
 * Each part's share of the donation, printed under its amount on Review and the receipt (prototype comment 55). Read
 * from the chain split's exact units as whole basis points, never from rounded cents: $17 at a 2.5% organizer fee is
 * 95.5% to the cause, not the 95% that 1623 of 1700 cents rounds to. A decimal shows only when needed, with the app
 * language's decimal mark, and the cause gets what the fees leave, so the four always add up to 100%.
 */
export function causeDonationShares(split: { gross: bigint | string; vault: bigint | string; salapi: bigint | string; organizer: bigint | string },
  locale: Locale) {
  const gross = BigInt(split.gross);
  const bps = (units: bigint | string) => gross > 0n ? Number((BigInt(units) * 20_000n + gross) / (gross * 2n)) : 0;
  const organizer = bps(split.organizer), vault = bps(split.vault), salapi = bps(split.salapi);
  const percent = new Intl.NumberFormat(CAUSE_DATE_LOCALES[locale], { style: "percent", maximumFractionDigits: 2 });
  const label = (part: number) => percent.format(part / 10_000);
  return { organizer: label(organizer), vault: label(vault), salapi: label(salapi), cause: label(10_000 - organizer - vault - salapi) };
}

/**
 * Salapi's one fee (Ariq, 24 and 25 Dec 2026: "Salapi's fee is 2%"). Every cause contract and the tip router take it as two
 * parts of 1%, `vault` and `salapi`: added in units before a cent or a percent is made of it, so the row says what the two
 * really pay, never two roundings and never 2% worked out again. Pass the result to causeDonationCents and causeDonationShares.
 */
export const oneSalapiFee = <Split extends { vault: bigint | string; salapi: bigint | string }>(split: Split | null) =>
  split && { ...split, vault: "0", salapi: String(BigInt(split.vault) + BigInt(split.salapi)) };

/** The contract's cap on a cause summary, in UTF-8 bytes; Create fills it with the start of the story. */
const CAUSE_SUMMARY_MAX_BYTES = 280;
// The cut drops a split character (up to 3 bytes) and trailing space, so a cut summary lands just under the cap.
const CAUSE_SUMMARY_CUT_BYTES = CAUSE_SUMMARY_MAX_BYTES - 3;
const SENTENCE_END = /[.!?…](?:["'”’»)\]]*)$/u;
const SENTENCE_BREAK = /[.!?…](?:["'”’»)\]]*)(?=\s)/gu;

/**
 * The text of the cause page's Story card. Prototype `CauseStory` sets a summary line above the story only for a
 * hand-written summary, and a cause made in Create has none (`launchCause`: `summary: ''`). Cause v2's on-chain summary
 * is not written by anyone: it is the story's first 280 bytes, cut for the contract. So the card shows the published
 * story alone, and the summary stands in only when that story can't be read, ending on a whole word or sentence.
 */
export function causeV2StoryText(story: string | null | undefined, summary: string) {
  return story?.trim() || causeSummaryExcerpt(summary);
}

/** What the Story card shows of a long story before "Read more", ending on a whole word; null for a story shown whole,
 *  also one with only a few words left to open. */
export function causeStoryStart(story: string): string | null {
  if (story.length <= 440) return null;
  return `${story.slice(0, 361).replace(/\s+\S*$/, "").slice(0, 360)}…`;
}

export type CauseBeneficiaryProof = { url: string; mimeType: string };

/**
 * The beneficiary proof (Create step 2) a donor may see: each file the chain-bound metadata lists that is also a
 * published public copy (same URL, type and hash), in the metadata's order. Only the public URL and type leave.
 */
export function causeV2BeneficiaryProofs(manifest: unknown,
  published: ReadonlyArray<{ url: string; mimeType: string; sha256: string }>): CauseBeneficiaryProof[] {
  if (!Array.isArray(manifest)) return [];
  return manifest.flatMap(item => {
    const proof = item && typeof item === "object" ? published.find(file => file.url === (item as Record<string, unknown>).url
      && file.mimeType === (item as Record<string, unknown>).mimeType && file.sha256 === (item as Record<string, unknown>).sha256) : undefined;
    return proof ? [{ url: proof.url, mimeType: proof.mimeType }] : [];
  });
}

/**
 * An on-chain summary as readable text. One cut at the byte cap ends mid-sentence, often mid-word ("…and go back"), so
 * it is ended at the last sentence when that is near the end, or else at the last whole word with an ellipsis. Every
 * app language (EN, TL, ID, VI) puts spaces between words, so the last space is the last word boundary.
 */
export function causeSummaryExcerpt(summary: string) {
  const text = summary.trim();
  if (new TextEncoder().encode(text).length < CAUSE_SUMMARY_CUT_BYTES || SENTENCE_END.test(text)) return text;
  const sentence = [...text.matchAll(SENTENCE_BREAK)].at(-1);
  if (sentence?.index !== undefined && sentence.index + sentence[0].length >= text.length * 0.75)
    return text.slice(0, sentence.index + sentence[0].length);
  const space = text.search(/\s\S*$/u);
  const words = space > 0 ? text.slice(0, space).replace(/[\s,;:–—-]+$/u, "") : text;
  return `${words}…`;
}
