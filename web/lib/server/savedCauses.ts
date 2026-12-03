import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { verifiedAccountOwner, type AccountOwnerFailure } from "@/lib/server/verifiedAccountOwner";
import { MAX_SAVED_CAUSE_IMPORT, MAX_SAVED_CAUSES, savedCauseId, savedCauseIds } from "@/lib/saved-causes";

const TABLE = "saved_causes";
type Failure = { ok: false; code: AccountOwnerFailure["code"] | "invalid" | "limit" | "storage"; error: string };
export type SavedCausesResult = { ok: true; causeIds: string[] } | Failure;
export type SavedCauseResult = { ok: true; saved: boolean } | Failure;

const LOAD_ERROR = "Saved causes could not be loaded from your account.";
const SAVE_ERROR = "Saved causes could not be updated in your account.";

async function owner(expectedOwnerId: unknown): Promise<{ ok: true; userId: string } | Failure> {
  const who = await verifiedAccountOwner(expectedOwnerId);
  return who.ok ? who : { ok: false, code: who.code, error: who.error };
}

async function list(userId: string): Promise<SavedCausesResult> {
  try {
    const { data, error } = await createSupabaseAdmin().from(TABLE).select("cause_id")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(MAX_SAVED_CAUSES);
    if (error || !Array.isArray(data) || data.some(row => !savedCauseId(row.cause_id)))
      return { ok: false, code: "storage", error: LOAD_ERROR };
    return { ok: true, causeIds: data.map(row => row.cause_id as string) };
  } catch {
    return { ok: false, code: "storage", error: LOAD_ERROR };
  }
}

/** The signed-in account's saved causes, newest first. */
export async function readSavedCauses(expectedOwnerId: unknown): Promise<SavedCausesResult> {
  const who = await owner(expectedOwnerId);
  return who.ok ? list(who.userId) : who;
}

/** Save or remove one cause for the signed-in account. Idempotent. */
export async function setSavedCause(causeIdInput: unknown, save: unknown, expectedOwnerId: unknown): Promise<SavedCauseResult> {
  const id = savedCauseId(causeIdInput);
  if (!id || typeof save !== "boolean") return { ok: false, code: "invalid", error: "The saved cause could not be verified." };
  const who = await owner(expectedOwnerId);
  if (!who.ok) return who;
  try {
    const admin = createSupabaseAdmin();
    if (save) {
      const { count, error } = await admin.from(TABLE).select("cause_id", { count: "exact", head: true }).eq("user_id", who.userId);
      if (error || typeof count !== "number") return { ok: false, code: "storage", error: SAVE_ERROR };
      if (count >= MAX_SAVED_CAUSES) return { ok: false, code: "limit", error: `You can keep up to ${MAX_SAVED_CAUSES} saved causes.` };
    }
    const result = save
      ? await admin.from(TABLE).upsert({ user_id: who.userId, cause_id: id }, { onConflict: "user_id,cause_id", ignoreDuplicates: true })
      : await admin.from(TABLE).delete().eq("user_id", who.userId).eq("cause_id", id);
    if (result.error) return { ok: false, code: "storage", error: SAVE_ERROR };
    return { ok: true, saved: save };
  } catch {
    return { ok: false, code: "storage", error: SAVE_ERROR };
  }
}

/** Adds the causes this browser saved before Saved belonged to the account (newest first), keeps any already
 *  saved, and returns the account's list. Only adds: nothing in the account is removed by an import. */
export async function importSavedCauses(causeIdsInput: unknown, expectedOwnerId: unknown): Promise<SavedCausesResult> {
  if (!Array.isArray(causeIdsInput) || causeIdsInput.length > MAX_SAVED_CAUSE_IMPORT)
    return { ok: false, code: "invalid", error: "The saved causes could not be verified." };
  const ids = savedCauseIds(causeIdsInput, MAX_SAVED_CAUSE_IMPORT);
  const who = await owner(expectedOwnerId);
  if (!who.ok) return who;
  if (!ids.length) return list(who.userId);
  try {
    const current = await list(who.userId);
    if (!current.ok) return current;
    const room = Math.max(0, MAX_SAVED_CAUSES - current.causeIds.length);
    const fresh = ids.filter(id => !current.causeIds.includes(id)).slice(0, room);
    if (fresh.length) {
      // Keep the browser's order: the first id is the newest, so it gets the latest timestamp.
      const now = Date.now();
      const rows = fresh.map((cause_id, index) => ({ user_id: who.userId, cause_id, created_at: new Date(now - index).toISOString() }));
      const { error } = await createSupabaseAdmin().from(TABLE)
        .upsert(rows, { onConflict: "user_id,cause_id", ignoreDuplicates: true });
      if (error) return { ok: false, code: "storage", error: SAVE_ERROR };
    }
    return list(who.userId);
  } catch {
    return { ok: false, code: "storage", error: SAVE_ERROR };
  }
}
