import { readOwnedCausePages } from "@/app/owned-causes-actions";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { causeGoalMetStillOpen, causeRaisedUnits, causeRouteId, isUsdcCauseRouteKey, type CauseRouteKey } from "@/lib/cause-deployment";
import { causeV2FundingOpen } from "@/lib/cause-v2-view";
import type { CauseV5HomeMoney, CauseV5HomeRow, CauseV5OwnedResult, CauseV5State } from "@/lib/cause-v5-view";
import type { CauseStatusPhrase } from "@/lib/i18n/cause-status";
import { seedCauseCover } from "@/lib/i18n/cause-seed-content";
import type { YouPhrase } from "@/lib/i18n/you-profile";
import { ledgerMs } from "@/lib/ledger-time";
import { causeV5Held, causeV5PhotosOver, causeV5Step, earlierCauseStep, type OwnedCauseStep } from "@/lib/owned-cause-step";

/*
 * "Your causes": every cause an account launched, whichever contract holds it, as one list any screen can draw. What each
 * status is called, which money a figure is in and what could not be read are decided here; the next step of each is
 * decided in lib/owned-cause-step.ts.
 */

/** Where a cause stands. */
export type OwnedCauseStatus = CauseStatusPhrase;
/** How a status reads on a chip: still taking gifts, a proof step, money going back to donors, or at rest. */
export type OwnedCauseTone = "live" | "proof" | "refund" | "quiet";

const TONE: Record<OwnedCauseStatus, OwnedCauseTone> = {
  "Live": "live", "Proof approved": "live", "Awaiting proof": "proof", "In review": "proof", "Next stage scheduled": "proof",
  "Refunds open": "refund", "Stopped": "refund", "Paused": "quiet", "Hidden from search": "quiet", "Released": "quiet", "Ended": "quiet", "Closed": "quiet",
};

/** One cause. `...Units` are 7-decimal digit strings of `asset`: arithmetic in BigInt, never Number. */
export type OwnedCause = {
  /** `v5-12`: its Manage page is `/manage/v5-12`. */
  routeId: string;
  title: string; category: string;
  /** Null when it could not be read: a list never waits for, or fails over, a photo. */
  photoUrl: string | null;
  /** Milliseconds. */
  createdAt: number;
  donorCount: number; status: OwnedCauseStatus; tone: OwnedCauseTone;
  asset: "USDC" | "XLM";
  /** What donors gave, in full, on every kind (lib/cause-deployment.ts causeRaisedUnits). */
  raisedUnits: string; goalUnits: string;
  /** Donors gave the whole goal and it still takes gifts, so its full bar says so. */ goalMet: boolean;
  /** The two balances of a Cause v5 (`feePercent`: the organizer's fee; `photosOver`: nothing locked opens any more;
   *  `onHold`: why the withdrawals wait, for a report under review or an admin's hold). Null for the earlier kinds, which pay
   *  out in stages. */
  money: CauseV5HomeMoney & { feePercent: number; photosOver: boolean; onHold: YouPhrase | null } | null;
  /** Whether money left it or photos were added, so that its history holds something. Null for a Cause v1: its own page
   *  tells its history. */
  past: boolean | null;
  /** Whether the organizer's public profile lists it; null when that could not be read. People with its link open it either way. */
  onProfile: boolean | null;
  step: OwnedCauseStep;
};

/** The status of a Cause v1 to v4 cause, in the source's words (Manage32 `standing`), for every chain state. */
export function earlierCauseStatus(campaign: Pick<CauseV1Campaign | CauseV2Campaign, "state" | "paused" | "unlisted">): OwnedCauseStatus {
  if (campaign.state === "TestnetWaived" || campaign.state === "Approved") return "Proof approved";
  if (campaign.state === "AwaitingProof") return "Awaiting proof";
  if (campaign.state === "InReview") return "In review";
  if (campaign.state === "Scheduled") return "Next stage scheduled";
  if (campaign.state === "Refundable") return "Refunds open";
  if (campaign.state === "Released") return "Released";
  if (campaign.state === "Closed") return "Ended";
  if (campaign.paused) return "Paused";
  return campaign.unlisted ? "Hidden from search" : "Live";
}

const V5_STATUS: Record<CauseV5State, OwnedCauseStatus> = {
  Open: "Live", Paused: "Paused", Ended: "Ended", Refunding: "Refunds open", Closed: "Closed", Frozen: "Stopped",
};
/** The status of a Cause v5 cause. "Ended" can still be withdrawn from; "Refunds open" only while something is left to give back. */
export function causeV5Status({ state, unlisted, poolUnits }: Pick<CauseV5HomeRow, "state" | "unlisted" | "poolUnits">): OwnedCauseStatus {
  if (state === "Open" && unlisted) return "Hidden from search";
  return state === "Refunding" && poolUnits === "0" ? "Closed" : V5_STATUS[state];
}

type EarlierKey = Exclude<CauseRouteKey, "v5">;
type EarlierPage<Campaign> = { ok: true; causes: Campaign[]; nextBefore: string | null } | { ok: false; error: string; guest: boolean };
/** What readOwnedCausePages answers: one result per contract, null for one that was not asked. */
export type OwnedCauseReads = { [Key in EarlierKey]: EarlierPage<Key extends "v1" ? CauseV1Campaign : CauseV2Campaign> | null }
  & { v5: CauseV5OwnedResult | null; /** Cover photos of the earlier kinds, by route id. */ photos: Record<string, string>;
    /** The earlier causes with money to claim that a report still open holds back; null when that could not be read. */ reported: string[] | null;
    /** The earlier causes an admin holds, or keeps out of the lists; nothing when that could not be read. */ controls?: { held: string[]; hidden: string[] } };

export type OwnedCauses = {
  /** Newest first. */
  causes: OwnedCause[];
  /** Where to read each contract on from: null once it is read to its end. A read that failed keeps its place. */
  next: Record<CauseRouteKey, string | null>;
  /** Something could not be read: with no causes this is a failure, never "no causes yet". */
  problem: boolean;
};

const EARLIER: readonly EarlierKey[] = ["v1", "v2", "v3", "v4"];
const NONE: OwnedCauses = { causes: [], next: { v1: null, v2: null, v3: null, v4: null, v5: null }, problem: false };
/** Cause v5 answers with every cause at once, so it is read once. */
const START: OwnedCauses = { causes: [], next: { v1: "0", v2: "0", v3: "0", v4: "0", v5: "0" }, problem: false };
/** Nothing of the list could be read. */
export const UNREAD_OWNED_CAUSES: OwnedCauses = { ...START, problem: true };

function earlierCause(key: EarlierKey, campaign: CauseV1Campaign | CauseV2Campaign, { photos, reported, controls }: OwnedCauseReads, nowMs: number): OwnedCause {
  const routeId = causeRouteId(key, campaign.id);
  const step = earlierCauseStep(key, campaign, BigInt(Math.floor(nowMs / 1000)), reported ? reported.includes(routeId) : null, controls?.held.includes(routeId));
  // The contract still says "Awaiting proof", then "Refundable", of a cause nobody gave to or that is emptied: it is over.
  const status = step.done && campaign.state !== "Released" ? "Ended" : earlierCauseStatus(campaign);
  const held = controls?.held.includes(routeId) === true;
  const goalMet = !campaign.paused && !held && causeGoalMetStillOpen({ ...campaign, id: routeId }) && causeV2FundingOpen(campaign, String(Math.floor(nowMs / 1000)));
  return { routeId, title: campaign.title, category: campaign.category, photoUrl: seedCauseCover({ routeId }, campaign.title, photos?.[routeId] ?? null), createdAt: ledgerMs(BigInt(campaign.createdAt)),
    donorCount: campaign.donorCount, status, tone: TONE[status], asset: isUsdcCauseRouteKey(key) ? "USDC" : "XLM",
    raisedUnits: causeRaisedUnits(campaign), goalUnits: campaign.goal, goalMet, money: null,
    past: key === "v1" ? null : (campaign as CauseV2Campaign).stages.some(stage => stage.released || stage.proofHash !== null),
    // As the profile leaves them out (lib/server/causeOrganizer.ts): hidden, or closed before anyone gave.
    onProfile: campaign.unlisted || (campaign.state === "Closed" && campaign.total === "0") ? false : controls ? !controls.hidden.includes(routeId) : null, step };
}

function v5Cause(row: CauseV5HomeRow, first: boolean): OwnedCause {
  const status = causeV5Status(row), held = causeV5Held(row);
  return { routeId: row.routeId, title: row.title, category: row.category, photoUrl: row.photoUrl, createdAt: row.createdAt, donorCount: row.donorCount,
    status, tone: TONE[status], asset: "USDC", raisedUnits: row.donatedUnits, goalUnits: row.goalUnits,
    goalMet: row.state === "Open" && !held.paused && BigInt(row.goalUnits) > 0n && BigInt(row.donatedUnits) >= BigInt(row.goalUnits),
    money: { ...row.money, feePercent: row.organizerFeeBps / 100, photosOver: causeV5PhotosOver(row),
      onHold: held.paused ? CAUSE_HELD : held.withdraw ? "Salapi is checking a report. Withdrawals wait until this is done." : null }, past: row.withdrawnUnits !== "0", onProfile: row.onProfile, step: causeV5Step(row, first) };
}

/** What waits for the organizer first, then what goes on, then what is over; each as the list has it (newest first). */
export const byNextStep = (causes: readonly OwnedCause[]): OwnedCause[] =>
  [...causes].sort((a, b) => Number(b.step.need) - Number(a.step.need) || Number(a.step.done) - Number(b.step.done));

/** The list with one more answer in it. `held` is null for the first. */
export function addOwnedCauses(held: OwnedCauses | null, reads: OwnedCauseReads, nowMs = Date.now()): OwnedCauses {
  const { causes: before, next: asked } = held ?? START, { v5 } = reads;
  const pages = EARLIER.flatMap(key => { const page = reads[key]; return page ? [{ key, page }] : []; });
  const causes = [...before, ...pages.flatMap(({ key, page }) => page.ok ? page.causes.map(campaign => earlierCause(key, campaign, reads, nowMs)) : []),
    ...(v5?.ok ? v5.rows.map(row => v5Cause(row, v5.rows.every(({ withdrawnUnits }) => withdrawnUnits === "0"))) : [])].sort((a, b) => b.createdAt - a.createdAt);
  const next = { ...asked };
  for (const { key, page } of pages) if (page.ok) next[key] = page.nextBefore;
  if (v5?.ok) next.v5 = null;
  return { causes, next, problem: pages.some(({ page }) => !page.ok) || v5?.ok === false };
}

/** Some contract is not read to its end: with no causes this is a list not finished, never "no causes yet". */
export const hasOlderCauses = ({ next }: OwnedCauses): boolean => Object.values(next).some(Boolean);

/** Reads the signed-in organizer's causes: the first page with null, then on from `held`, which also asks again for whatever
 *  failed before. Never throws: an answer that never came is a problem on the list. */
export async function loadOwnedCauses(held: OwnedCauses | null): Promise<OwnedCauses> {
  const { next } = held ?? START;
  try { return addOwnedCauses(held, await readOwnedCausePages(next.v1, next.v2, next.v3, next.v4, next.v5)); }
  catch { return { ...(held ?? START), problem: true }; }
}

/** Reads on from `held`: an account's causes sit among everyone's on their contract, so its own may be some pages back.
 *  Until the list holds the `count` causes it launched, by its launch rows; with that unknown (null), until one more. */
export async function loadMoreOwnedCauses(held: OwnedCauses | null, count: number | null): Promise<OwnedCauses> {
  const enough = count ?? (held?.causes.length ?? 0) + 1;
  let list = await loadOwnedCauses(held);
  // ponytail: 12 pages of 20 campaigns per contract; past that the tab offers "Load older causes". Read by organizer once
  // a contract holds more than 240 campaigns.
  for (let page = 1; page < 12 && list.causes.length < enough && !list.problem && hasOlderCauses(list); page += 1)
    list = await loadOwnedCauses(list);
  // All of theirs are here: the older pages hold only other people's causes, so none is offered.
  return count !== null && !list.problem && list.causes.length >= count ? { ...list, next: NONE.next } : list;
}

/** The whole list, for the server. An account that launched none costs no read on Stellar. */
export const loadEveryOwnedCause = async (count: number | null): Promise<OwnedCauses> => count === 0 ? NONE : loadMoreOwnedCauses(null, count);
