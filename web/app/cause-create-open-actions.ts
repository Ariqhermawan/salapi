"use server";

import { causeV1ReadDraft, causeV1ReadLatestDraft, causeV1SaveDraft, causeV1Session,
  causeV2ReadDraft, causeV2ReadLatestDraft, causeV2SaveDraft } from "./cause-v1-actions";
import { currentUserId } from "@/lib/server/userWallet";

type Session = Awaited<ReturnType<typeof causeV1Session>>;
type OneDraft = Awaited<ReturnType<typeof causeV1ReadDraft>>;
type LatestDraft = Awaited<ReturnType<typeof causeV1ReadLatestDraft>>;
type Created = Awaited<ReturnType<typeof causeV1SaveDraft>>;

export type CauseCreateOpen =
  | { session: Extract<Session, { ok: false }> }
  | { session: Extract<Session, { ok: true }>; requested: OneDraft }
  | { session: Extract<Session, { ok: true }>; latest: LatestDraft; created: Created | null };

/**
 * Everything Create reads on open, in ONE Server Action (perf round 4). Server Actions run one at a time on the client,
 * so the session, the draft read and the first empty draft were three round trips one after another. The same calls
 * run here, with their own guards: the session (wallet and @username on Testnet) and the draft read start together
 * once the signed-in account is known, and a new empty draft is saved only when the account has none, as before.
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
  if (draftId) return { session, requested: sameOwner ? await early as OneDraft : await readOne(session.ownerId) };
  const latest = sameOwner ? await early as LatestDraft : await readLatest(session.ownerId);
  if (!latest.ok || latest.draft) return { session, latest, created: null };
  const emptyForm = { title: "", story: "", category: "", beneficiaryKind: "", beneficiaryName: "",
    location: "", about: "", links: "", payout: session.username ?? "", goalCents: 0, fundingDeadline: "",
    organizerFeeBps: 0, recurring: recurringValue === true, stages: [] };
  const created = await (v2 ? causeV2SaveDraft(session.ownerId, null, emptyForm, contractId)
    : causeV1SaveDraft(session.ownerId, null, emptyForm, contractId));
  return { session, latest, created };
}
