import "server-only";

import { causeV5RouteId, isMissingCause } from "@/lib/cause-deployment";
import type { CauseReportStatus } from "@/lib/cause-reports";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { causeV5IncomeView, type CauseV5IncomeRecords } from "@/lib/cause-v5-income";
import type { CauseV5Failure, CauseV5OrganizerView, CauseV5PublicView, CauseV5ViewResult } from "@/lib/cause-v5-view";
import { causeV5OrganizerView, causeV5PublicView, type CauseV5Reports } from "@/lib/cause-v5-view-model";
import { CauseV5Refusal, type CauseV5WithdrawalRow } from "@/lib/cause-v5-withdrawal";
import { ledgerMs } from "@/lib/ledger-time";
import { CAUSE_V5_UNAVAILABLE, readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeHeld } from "@/lib/server/causeControls";
import { practiceExchange } from "@/lib/server/causeV5Destination";
import { publicCauseV5Gifts } from "@/lib/server/causeV5Gifts";
import { readIncomeSends } from "@/lib/server/causeV5Income";
import { causeV5Pages } from "@/lib/server/causeV5Pages";
import { publicCauseV5Proofs } from "@/lib/server/causeV5Proofs";
import { causeV5Failure } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { publicCauseV5Withdrawals, readOrganizerWithdrawals } from "@/lib/server/causeV5Withdrawals";
import { getConfirmationWallet, type ConfirmationWallet } from "@/lib/server/confirmationIntent";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/* A Cause v5 cause with everything a page needs beside the contract record: the saved withdrawals, and who is asking. */

/** What a page is told about a cause: null when there is none to show (no such cause, or the switch is off), "unread" when
 *  Stellar or the database did not answer: it may well exist. */
type CauseV5ForPage = CauseV5PublicView | "unread" | null;
const whyNot = (error: unknown) => isMissingCause(error) || error instanceof Error && error.message === CAUSE_V5_UNAVAILABLE ? null : "unread";

/** The donor-facing view of `v5-<id>`, or null (switch off, no such cause, or Stellar unreadable). */
export async function publicCauseV5(id: bigint): Promise<CauseV5PublicView | null> {
  const view = await causeV5ToShow(id);
  return view === "unread" ? null : view;
}

/** The same for the cause's own page. */
export async function causeV5ToShow(id: bigint): Promise<CauseV5ForPage> {
  try {
    const read = await readCauseV5(id);
    if (!read) return null;
    const [withdrawals, proofs, pages, gifts, held] = await Promise.all([publicCauseV5Withdrawals(read.contractId, read.campaign), publicCauseV5Proofs(read.contractId, read.campaign),
      causeV5Pages(read.contractId, [read.campaign]), publicCauseV5Gifts(read.contractId, id), causeHeld(read.contractId, id).catch(() => false)]);
    return causeV5PublicView(read.campaign, { page: pages.get(id) ?? null, withdrawals, proofs, gifts, held, contractId: read.contractId });
  } catch (error) { return whyNot(error); }
}

/** The same view for Donate, which shows none of the cause's withdrawals, proofs or gifts: they are not read (null). */
export async function causeV5ToDonate(id: bigint): Promise<CauseV5ForPage> {
  try {
    const read = await readCauseV5(id);
    if (!read) return null;
    const [pages, held] = await Promise.all([causeV5Pages(read.contractId, [read.campaign]), causeHeld(read.contractId, id).catch(() => false)]);
    return causeV5PublicView(read.campaign, { page: pages.get(id) ?? null, withdrawals: null, proofs: null, gifts: null, held, contractId: read.contractId });
  } catch (error) { return whyNot(error); }
}

export type OrganizerCause = {
  wallet: ConfirmationWallet;
  contractId: string;
  campaign: CauseV5Campaign;
  /** The organizer's saved withdrawals on every cause of theirs, newest first; null when they could not be read. */
  rows: CauseV5WithdrawalRow[] | null;
  /** This cause's fee and tips sent to an exchange. */
  income: CauseV5IncomeRecords;
  passkey: boolean;
  /** The reports on this cause the team has not closed; null when they could not be read. */
  reports: CauseV5Reports | null;
  /** An admin holds this cause; null when that could not be read. */
  held: boolean | null;
  photoUrl: string | null;
  story: string | null;
};

/** The wallet's key is on the owner's passkey, so the server cannot sign for it. */
async function passkeyWallet(ownerId: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdmin().from("wallets").select("custody").eq("user_id", ownerId).maybeSingle();
  if (error || !data) throw new CauseV5Refusal("unavailable");
  return data.custody === "turnkey";
}

/** The open reports on this cause, read now, or null when they cannot be read: then no money moves and no proof is posted.
 *  Two reads of one row each, so any number of reports on one cause can hide neither answer. A report names only the
 *  cause's number, and every deployment counts from 1 again, so one from before this cause's launch is about another. */
export async function readCauseV5Reports({ id, createdAt }: Pick<CauseV5Campaign, "id" | "createdAt">): Promise<CauseV5Reports | null> {
  const oldest = async (...statuses: CauseReportStatus[]) => {
    const { data, error } = await createSupabaseAdmin().from("cause_reports").select("created_at").eq("cause_id", `v5-${id}`)
      .gte("created_at", new Date(ledgerMs(createdAt)).toISOString()).in("status", statuses)
      .order("created_at", { ascending: true }).limit(1).abortSignal(AbortSignal.timeout(4_000));
    if (error || !Array.isArray(data)) throw new Error("Cause reports are unavailable.");
    // A day nobody can read is a RangeError here, so it is never taken for "no report".
    return data.length ? BigInt(Date.parse(String(data[0].created_at))) / 1000n : null;
  };
  try {
    const [open, underReview] = await Promise.all([oldest("received", "under_review"), oldest("under_review")]);
    return { oldest: open, underReview: underReview !== null };
  } catch { return null; }
}

/** What may keep this cause's money from its organizer beside the contract, read now: the reports on it, and an admin's hold. */
export async function readCauseV5Stops({ contractId, campaign }: { contractId: string; campaign: Pick<CauseV5Campaign, "id" | "createdAt"> }): Promise<Pick<OrganizerCause, "reports" | "held">> {
  const [reports, held] = await Promise.all([readCauseV5Reports(campaign), causeHeld(contractId, campaign.id).catch(() => null)]);
  return { reports, held };
}

/** The rows, with money that waits for a cause Salapi stopped as its donors' (`returning`), also before the first of them came
 *  and that was saved: it never reaches the exchange, so nobody can confirm it did, and it must not hold another cause back. */
async function withStopped(rows: CauseV5WithdrawalRow[]): Promise<CauseV5WithdrawalRow[]> {
  const frozen = (row: CauseV5WithdrawalRow) => row.status === "held" ? readCauseV5(row.campaignId).then(cause => !!cause && cause.campaign.frozenAt !== null, () => false) : false;
  const stopped = await Promise.all(rows.map(frozen));
  return rows.map((row, at) => stopped[at] ? { ...row, status: "returning" } : row);
}

/** The signed-in organizer's own cause, read fresh. Throws a CauseV5Refusal for anyone else, and while the switch is off. */
export async function readOrganizerCause(routeId: unknown): Promise<OrganizerCause> {
  const route = causeV5RouteId(routeId);
  if (!route || causeV5Phase() === "off") throw new CauseV5Refusal("not_found");
  const wallet = await getConfirmationWallet();
  const read = await readCauseV5(route.id);
  if (!read) throw new CauseV5Refusal("unavailable");
  if (read.campaign.creator !== wallet.address) throw new CauseV5Refusal("not_owner");
  const [rows, income, passkey, stops, pages] = await Promise.all([readOrganizerWithdrawals(wallet.ownerId, read.contractId).then(withStopped).catch(() => null),
    readIncomeSends(wallet.ownerId, read.contractId, route.id).catch(() => null), passkeyWallet(wallet.ownerId), readCauseV5Stops(read), causeV5Pages(read.contractId, [read.campaign])]);
  const page = pages.get(route.id);
  return { wallet, ...read, rows, income, passkey, ...stops, photoUrl: page?.photos[0] ?? null, story: page?.story ?? null };
}

export const nowSeconds = (): bigint => BigInt(Date.now()) / 1000n;

export function organizerCauseV5View({ wallet, campaign, rows, income, passkey, reports, held, photoUrl, story }: OrganizerCause): CauseV5OrganizerView {
  return { ...causeV5OrganizerView(campaign, { photoUrl, story, rows, passkey, reports, held,
    practiceDestination: practiceExchange(wallet.ownerId), nowSeconds: nowSeconds() }),
  income: causeV5IncomeView(campaign, { rows, income, passkey, reports, held }) };
}

/** The same refusal with the cause as it is now, so a stale screen catches up. */
export async function failureOn(routeId: unknown, error: unknown): Promise<CauseV5Failure> {
  const failed = causeV5Failure(error);
  const view = await readOrganizerCause(routeId).then(organizerCauseV5View, () => null);
  return view ? { ...failed, view } : failed;
}

export async function latest(routeId: string): Promise<CauseV5ViewResult> {
  return { ok: true, view: organizerCauseV5View(await readOrganizerCause(routeId)) };
}
