import "server-only";

import { causeV5RouteId } from "@/lib/cause-deployment";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import type { CauseV5OrganizerView, CauseV5PublicView } from "@/lib/cause-v5-view";
import { causeV5OrganizerView, causeV5PublicView } from "@/lib/cause-v5-view-model";
import { CauseV5Refusal, type CauseV5WithdrawalRow } from "@/lib/cause-v5-withdrawal";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { practiceExchange } from "@/lib/server/causeV5Destination";
import { publicCauseV5Gifts } from "@/lib/server/causeV5Gifts";
import { causeV5Pages } from "@/lib/server/causeV5Pages";
import { publicCauseV5Proofs } from "@/lib/server/causeV5Proofs";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { publicCauseV5Withdrawals, readOrganizerWithdrawals } from "@/lib/server/causeV5Withdrawals";
import { getConfirmationWallet, type ConfirmationWallet } from "@/lib/server/confirmationIntent";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/* A Cause v5 cause with everything a page needs beside the contract record: the saved withdrawals, and who is asking. */

/** The donor-facing view of `v5-<id>`, or null (switch off, no such cause, or Stellar unreadable). */
export async function publicCauseV5(id: bigint): Promise<CauseV5PublicView | null> {
  try {
    const read = await readCauseV5(id);
    if (!read) return null;
    const [withdrawals, proofs, pages, gifts] = await Promise.all([publicCauseV5Withdrawals(read.contractId, read.campaign), publicCauseV5Proofs(read.contractId, read.campaign),
      causeV5Pages(read.contractId, [read.campaign]), publicCauseV5Gifts(read.contractId, id)]);
    return causeV5PublicView(read.campaign, { page: pages.get(id) ?? null, withdrawals, proofs, gifts });
  } catch { return null; }
}

export type OrganizerCause = {
  wallet: ConfirmationWallet;
  contractId: string;
  campaign: CauseV5Campaign;
  /** The organizer's saved withdrawals on every cause of theirs, newest first; null when they could not be read. */
  rows: CauseV5WithdrawalRow[] | null;
  passkey: boolean;
  /** Somebody reported this cause and the team has not closed the report; null when that could not be read. */
  openReport: boolean | null;
  photoUrl: string | null;
};

/** The wallet's key is on the owner's passkey, so the server cannot sign for it. */
async function passkeyWallet(ownerId: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdmin().from("wallets").select("custody").eq("user_id", ownerId).maybeSingle();
  if (error || !data) throw new CauseV5Refusal("unavailable");
  return data.custody === "turnkey";
}

async function reportOpen(routeId: string): Promise<boolean | null> {
  const { data, error } = await createSupabaseAdmin().from("cause_reports").select("id").eq("cause_id", routeId)
    .in("status", ["received", "under_review"]).limit(1).abortSignal(AbortSignal.timeout(4_000));
  return error || !Array.isArray(data) ? null : data.length > 0;
}

/** The signed-in organizer's own cause, read fresh. Throws a CauseV5Refusal for anyone else, and while the switch is off. */
export async function readOrganizerCause(routeId: unknown): Promise<OrganizerCause> {
  const route = causeV5RouteId(routeId);
  if (!route || causeV5Phase() === "off") throw new CauseV5Refusal("not_found");
  const wallet = await getConfirmationWallet();
  const read = await readCauseV5(route.id);
  if (!read) throw new CauseV5Refusal("unavailable");
  if (read.campaign.creator !== wallet.address) throw new CauseV5Refusal("not_owner");
  const [rows, passkey, openReport, pages] = await Promise.all([readOrganizerWithdrawals(wallet.ownerId, read.contractId).catch(() => null),
    passkeyWallet(wallet.ownerId), reportOpen(`v5-${route.id}`).catch(() => null), causeV5Pages(read.contractId, [read.campaign])]);
  return { wallet, ...read, rows, passkey, openReport, photoUrl: pages.get(route.id)?.photos[0] ?? null };
}

export const nowSeconds = (): bigint => BigInt(Date.now()) / 1000n;

export function organizerCauseV5View({ wallet, campaign, rows, passkey, openReport, photoUrl }: OrganizerCause): CauseV5OrganizerView {
  return causeV5OrganizerView(campaign, { photoUrl, rows, passkey, openReport,
    practiceDestination: practiceExchange(wallet.ownerId), nowSeconds: nowSeconds() });
}
