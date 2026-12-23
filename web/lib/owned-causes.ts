import { readOwnedCausePages } from "@/app/owned-causes-actions";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeRouteId, isUsdcCauseRouteKey, type CauseRouteKey } from "@/lib/cause-deployment";
import type { CauseV5HomeRow, CauseV5OwnedResult, CauseV5State } from "@/lib/cause-v5-view";
import { isCauseOrganizerPhrase, type CauseOrganizerPhrase } from "@/lib/i18n/cause-organizer";
import { ledgerMs } from "@/lib/ledger-time";

/*
 * "Your causes": every cause an account launched, whichever contract holds it, as one list any screen can draw. What each
 * status is called, which money a figure is in, and what to say when a history could not be read are decided here.
 */

/** Where a cause stands. */
export type OwnedCauseStatus = Extract<CauseOrganizerPhrase, "Live" | "Paused" | "Hidden from search" | "Awaiting proof" | "In review"
  | "Proof approved" | "Next stage scheduled" | "Released" | "Ended" | "Closed" | "Refunds open" | "Stopped">;
/** How a status reads on a chip: still taking gifts, a proof step, money going back to donors, or at rest. */
export type OwnedCauseTone = "live" | "proof" | "refund" | "quiet";

const TONE: Record<OwnedCauseStatus, OwnedCauseTone> = {
  "Live": "live", "Proof approved": "live", "Released": "live", "Awaiting proof": "proof", "In review": "proof", "Next stage scheduled": "proof",
  "Refunds open": "refund", "Stopped": "refund", "Paused": "quiet", "Hidden from search": "quiet", "Ended": "quiet", "Closed": "quiet",
};

/** One cause. `...Units` are 7-decimal digit strings of `asset`: arithmetic in BigInt, never Number. */
export type OwnedCause = {
  /** `v5-12`: its Manage page is `/manage/v5-12`. */
  routeId: string;
  title: string; category: string;
  /** Null for the earlier kinds: their lists carry no photo. */
  photoUrl: string | null;
  /** Milliseconds. */
  createdAt: number;
  donorCount: number; status: OwnedCauseStatus; tone: OwnedCauseTone;
  asset: "USDC" | "XLM";
  /** What donors gave, on Cause v5 (fees come off when it is withdrawn); what is left after the fees, on the earlier kinds. */
  raisedUnits: string; goalUnits: string;
  /** What the organizer may still take out, before fees. Null for the earlier kinds, which pay out in stages. */
  withdrawableUnits: string | null;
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
export type OwnedCauseReads = { [Key in EarlierKey]: EarlierPage<Key extends "v1" ? CauseV1Campaign : CauseV2Campaign> | null } & { v5: CauseV5OwnedResult | null };

export type OwnedCauses = {
  /** Newest first. */
  causes: OwnedCause[];
  /** Where to read each contract on from: null once it is read to its end. A read that failed keeps its place. */
  next: Record<CauseRouteKey, string | null>;
  /** What to tell the organizer, or "": something could not be read. With no causes this is a failure, never "no causes yet". */
  problem: CauseOrganizerPhrase | "";
  signedOut: boolean;
};

const EARLIER: readonly EarlierKey[] = ["v1", "v2", "v3", "v4"];
const UNREAD = "Cause history is unavailable. Refresh and try again.";
/** Cause v5 answers with every cause at once, so it is read once. */
const START: OwnedCauses = { causes: [], next: { v1: "0", v2: "0", v3: "0", v4: "0", v5: "0" }, problem: "", signedOut: false };

function earlierCause(key: EarlierKey, campaign: CauseV1Campaign | CauseV2Campaign): OwnedCause {
  const status = earlierCauseStatus(campaign);
  return { routeId: causeRouteId(key, campaign.id), title: campaign.title, category: campaign.category, photoUrl: null, createdAt: ledgerMs(BigInt(campaign.createdAt)),
    donorCount: campaign.donorCount, status, tone: TONE[status], asset: isUsdcCauseRouteKey(key) ? "USDC" : "XLM",
    raisedUnits: campaign.netTotal, goalUnits: campaign.goal, withdrawableUnits: null };
}

function v5Cause(row: CauseV5HomeRow): OwnedCause {
  const status = causeV5Status(row);
  return { routeId: row.routeId, title: row.title, category: row.category, photoUrl: row.photoUrl, createdAt: row.createdAt, donorCount: row.donorCount,
    status, tone: TONE[status], asset: "USDC", raisedUnits: row.donatedUnits, goalUnits: row.goalUnits, withdrawableUnits: row.withdrawableUnits };
}

/** The list with one more answer in it. `held` is null for the first. */
export function addOwnedCauses(held: OwnedCauses | null, reads: OwnedCauseReads): OwnedCauses {
  const { causes: before, next: asked } = held ?? START, { v5 } = reads;
  const pages = EARLIER.flatMap(key => { const page = reads[key]; return page ? [{ key, page }] : []; });
  const causes = [...before, ...pages.flatMap(({ key, page }) => page.ok ? page.causes.map(campaign => earlierCause(key, campaign)) : []),
    ...(v5?.ok ? v5.rows.map(v5Cause) : [])].sort((a, b) => b.createdAt - a.createdAt);
  const next = { ...asked };
  for (const { key, page } of pages) if (page.ok) next[key] = page.nextBefore;
  if (v5?.ok) next.v5 = null;

  const failed = pages.flatMap(({ key, page }) => page.ok ? [] : [{ key, ...page }]);
  const failures = [...failed.map(({ key, guest }) => ({ key, guest })), ...(v5 && !v5.ok ? [{ key: "v5" as const, guest: v5.code === "signed_out" }] : [])];
  // An "ok" from Cause v5 says nothing about the session: while its switch is off it answers without asking who reads.
  const signedOut = !causes.length && failures.length > 0 && failed.length === pages.length && failures.every(({ guest }) => guest);
  // Nothing at all could be read: the server's reason, when it is one sentence this screen has in the reader's language.
  const [reason, ...others] = !causes.length && failed.length === EARLIER.length ? new Set(failed.map(({ error }) => error)) : [];
  const problem = !failures.length || signedOut ? ""
    : reason !== undefined ? !others.length && isCauseOrganizerPhrase(reason) ? reason : UNREAD
      : failures.some(({ key }) => asked[key] === "0") ? "Some cause history could not be loaded. Try again." : "Some older causes could not be loaded. Try again.";
  return { causes, next, problem, signedOut };
}

export const hasOlderCauses = ({ next }: OwnedCauses): boolean => Object.values(next).some(Boolean);

/** Reads the signed-in organizer's causes: the first page with null, then on from `held`, which also asks again for whatever
 *  failed before. Never throws: an answer that never came is a problem on the list. */
export async function loadOwnedCauses(held: OwnedCauses | null): Promise<OwnedCauses> {
  const { next } = held ?? START;
  try { return addOwnedCauses(held, await readOwnedCausePages(next.v1, next.v2, next.v3, next.v4, next.v5)); }
  catch { return { ...(held ?? START), signedOut: false, problem: UNREAD }; }
}
