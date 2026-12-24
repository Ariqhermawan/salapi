import "server-only";

import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { withdrawalStands } from "@/lib/cause-v5-view";
import { takesProofs } from "@/lib/cause-v5-view-model";
import type { CauseNotice } from "@/lib/inbox";
import { ledgerMs } from "@/lib/ledger-time";
import { causeV5ActivityItems, ORGANIZER_ACTIVITY_LIMIT, type OrganizerActivityItem } from "@/lib/organizer-activity";
import { donorTotal, settledInTurn, type GiftOwner, type GivenCause } from "@/lib/server/causeV5Gifts";
import { ownedCampaignsV5 } from "@/lib/server/causeV5Lists";
import { publicCauseV5Proofs } from "@/lib/server/causeV5Proofs";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { publicCauseV5Withdrawals } from "@/lib/server/causeV5Withdrawals";

/*
 * What happened in a Cause v5, for the Inbox and the feeds. It is made only of the withdrawals and proofs its own page
 * already shows, so where the money went (the exchange, its address, its memo) is never in it.
 */

type Read = { contractId: string; campaign: CauseV5Campaign };
/** `complete`: false when a read failed, so a notice may be missing. */
type News = { notices: CauseNotice[]; complete: boolean };

const about = ({ id, title }: CauseV5Campaign) => ({ deployment: "v5" as const, campaignId: id.toString(), title });
const iso = (ms: number) => new Date(ms).toISOString();

/** Throws when either list could not be read: a shorter one would leave money out. */
export async function causeV5Events({ contractId, campaign }: Read) {
  const [withdrawals, proofs] = await Promise.all([publicCauseV5Withdrawals(contractId, campaign), publicCauseV5Proofs(contractId, campaign)]);
  if (!withdrawals || !proofs) throw new Error("The cause's withdrawals and proofs could not be read.");
  return { withdrawals, proofs };
}

/** One cause's withdrawals and proofs, for its organizer's Activity and its donors' News. Throws when they could not be read. */
export async function causeV5Activity(read: Read | null): Promise<OrganizerActivityItem[]> {
  if (!read) throw new Error("The cause could not be read.");
  return causeV5ActivityItems({ id: read.campaign.id.toString(), title: read.campaign.title }, await causeV5Events(read));
}

/** Every withdrawal and proof in the causes this wallet gave to, from its first gift on. The contract says it gave: a saved
 *  gift may never have landed. ponytail: the newest 20 of them; the older ones are on each cause's page. */
export async function givenCauseNotices(donor: string, given: Promise<{ causes: GivenCause[]; complete: boolean }>): Promise<News> {
  const { causes, complete } = await given;
  const read = await settledInTurn(causes.filter(({ campaign }) => campaign.withdrawalCount > 0 || campaign.proofCount > 0), async (cause): Promise<CauseNotice[]> => {
    const [{ withdrawals, proofs }, gave] = await Promise.all([causeV5Events(cause), donorTotal(cause.contractId, cause.campaign.id, donor)]);
    const named = about(cause.campaign);
    return gave === 0n ? [] : [
      ...withdrawals.filter(out => out.at >= cause.since).map(out => ({ kind: "withdrawal" as const, ...named, at: iso(out.at), index: out.index,
        amountUnits: out.arriveUnits, note: out.note, underway: false, ...withdrawalStands(out) })),
      ...proofs.filter(proof => proof.at >= cause.since).map(proof => ({ kind: "proved" as const, ...named, at: iso(proof.at), index: proof.index })),
    ];
  });
  return { notices: read.values.flat().sort((a, b) => b.at.localeCompare(a.at)).slice(0, ORGANIZER_ACTIVITY_LIMIT), complete: complete && read.complete };
}

/** An organizer's own causes: each one that went live and was not hidden or stopped since, and the photos still owed since a withdrawal, which also keep the fee
 *  and tips locked. There is no date to post them by. Nothing is read while the switch is off. */
export async function ownCauseNotices({ ownerId, address }: GiftOwner): Promise<News> {
  if (causeV5Phase() === "off") return { notices: [], complete: true };
  const mine = await ownedCampaignsV5(ownerId, address).catch(() => null);
  const read = await settledInTurn(mine ?? [], async ({ contractId, campaign }): Promise<CauseNotice[]> => {
    const live: CauseNotice[] = campaign.unlisted || campaign.state === "Frozen" ? [] : [{ kind: "live", ...about(campaign), at: iso(ledgerMs(campaign.createdAt)) }];
    if (campaign.feeBase === 0n || !takesProofs(campaign)) return live;
    const [latest] = await publicCauseV5Withdrawals(contractId, campaign) ?? [];
    if (!latest) throw new Error("The cause's withdrawals could not be read.");
    return [...live, { kind: "proof", ...about(campaign), at: iso(latest.at), stage: campaign.proofCount + 1, due: null }];
  });
  return { notices: read.values.flat(), complete: mine !== null && read.complete };
}
