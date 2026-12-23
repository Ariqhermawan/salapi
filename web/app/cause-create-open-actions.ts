"use server";

import { causeV1ReadDraft, causeV1ReadLatestDraft, causeV1SaveDraft, causeV1Session,
  causeV2ReadDraft, causeV2ReadLatestDraft, causeV2SaveDraft } from "./cause-v1-actions";
import { currentUserId } from "@/lib/server/userWallet";
import { causeDeploymentByContract } from "@/lib/server/causeDeployments";
import { readCauseCreateDrafts } from "@/lib/server/causeV1Drafts";
import { onlyOwnKey } from "@/lib/server/causeV5Launch";
import { causeCampaignV2Id } from "@/lib/server/stellar";

type Session = Awaited<ReturnType<typeof causeV1Session>>;
type OneDraft = Awaited<ReturnType<typeof causeV1ReadDraft>>;
type LatestDraft = Awaited<ReturnType<typeof causeV1ReadLatestDraft>>;
type Created = Awaited<ReturnType<typeof causeV1SaveDraft>>;
/** The account's newest started draft, offered on the empty form as "Continue". */
export type CauseCreateUnfinished = { draftId: string; title: string };

export type CauseCreateOpen =
  | { session: Extract<Session, { ok: false }> }
  | { session: Extract<Session, { ok: true }>; requested: OneDraft }
  | { session: Extract<Session, { ok: true }>; latest: LatestDraft; created: Created | null; unfinished?: CauseCreateUnfinished | null };

/**
 * Everything Create reads on open, in ONE Server Action (perf round 4). Server Actions run one at a time on the client,
 * so the session, the draft read and the first empty draft were three round trips one after another. The same calls
 * run here, with their own guards: the session (wallet and @username on Testnet) and the draft read start together
 * once the signed-in account is known.
 *
 * Without a draft link Create opens on an empty form (owner decision 9 Dec 2026, option A). Only a launch in flight
 * (status submitted, also a v2 one) still opens by itself, so its transaction is reconciled before anything else. The
 * empty form is written into the account's newest draft nobody has started, or a new one when there is none, and the
 * newest started draft is offered as "Continue".
 *
 * Cause v5 runs a cause with the wallet's own key, so a wallet that also signs with a passkey or another key hears it
 * here, before anything is typed, and not at the launch. A launch in flight or a launched cause still opens.
 */
export async function causeCreateOpen(versionValue: unknown, contractIdValue: unknown, draftIdValue: unknown,
  recurringValue: unknown): Promise<CauseCreateOpen> {
  const v2 = versionValue === 2;
  const contractId = typeof contractIdValue === "string" ? contractIdValue : undefined;
  const draftId = typeof draftIdValue === "string" && draftIdValue ? draftIdValue : null;
  const readOne = (ownerId: string) => v2 ? causeV2ReadDraft(ownerId, draftId, contractId) : causeV1ReadDraft(ownerId, draftId, contractId);
  const readLatest = (ownerId: string) => v2 ? causeV2ReadLatestDraft(ownerId, contractId) : causeV1ReadLatestDraft(ownerId, contractId);

  const sessionRead = causeV1Session();
  const ownerId = await currentUserId().catch(() => null);
  const early = ownerId ? (draftId ? readOne(ownerId) : readLatest(ownerId)) : null;
  early?.catch(() => {});
  const session = await sessionRead;
  if (!session.ok) return { session };
  // The draft read is used only for the account the session verified; another owner (a session that changed between
  // the two reads) is read again for the session's own account.
  const sameOwner = early && session.ownerId === ownerId;
  // Null (Horizon could not say) lets the organizer go on: the launch asks again before it signs anything.
  const ownKey = causeDeploymentByContract(contractId)?.wasm === 5 ? onlyOwnKey(session.walletAddress) : null;
  const refused = { session: { ok: false as const, error: "This wallet signs with a passkey or another key, so it can't run a cause yet." } };
  if (draftId) {
    const requested = sameOwner ? await early as OneDraft : await readOne(session.ownerId);
    const sent = requested.ok && (requested.status === "submitted" || requested.status === "published");
    return !sent && await ownKey === false ? refused : { session, requested };
  }
  const latest = sameOwner ? await early as LatestDraft : await readLatest(session.ownerId);
  if (!latest.ok || latest.draft?.status === "submitted") return { session, latest, created: null };
  if (await ownKey === false) return refused;
  // The latest-draft read above also copies a v2 draft into this deployment, so the scan below can offer that copy.
  const drafts = await readCauseCreateDrafts(session.ownerId, contractId ?? (v2 ? causeCampaignV2Id() : undefined));
  if (!drafts.ok) return { session, latest: drafts, created: null };
  const emptyForm = { title: "", story: "", category: "", beneficiaryKind: "", beneficiaryName: "",
    location: "", about: "", links: "", payout: session.username ?? "", goalCents: 0, fundingDeadline: "",
    organizerFeeBps: 0, recurring: recurringValue === true, stages: [] };
  const created = await (v2 ? causeV2SaveDraft(session.ownerId, drafts.emptyDraftId, emptyForm, contractId)
    : causeV1SaveDraft(session.ownerId, drafts.emptyDraftId, emptyForm, contractId));
  return { session, latest: { ok: true as const, draft: null }, created, unfinished: drafts.unfinished };
}
