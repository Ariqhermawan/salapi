import "server-only";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";
import type { AdminFeedbackRow, AdminFeedbackState } from "@/lib/admin-feedback-view";

// Feedback for the admin panel (20261211090000_app_feedback_status.sql): newest first, 50 a page, each with its account,
// its private report photos as short-lived signed links, and its handling state. Only the service role reads or
// changes it; the admin route checks the admin gate before calling anything here.

const TABLE = "app_feedback";
const BUCKET = "campaign-report-evidence";
const PAGE = 50;
const SIGNED_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHOTO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;
const timeout = () => AbortSignal.timeout(5_000);
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Signed links for report photos, only for paths under the reporter's own folder (as submitFeedback stored them). */
async function signedPhotos(rows: readonly Record<string, unknown>[]): Promise<Map<string, string>> {
  const paths = rows.flatMap(row => Array.isArray(row.evidence_paths) ? row.evidence_paths.filter((path): path is string =>
    typeof path === "string" && path.startsWith(`${row.user_id}/${row.campaign_id}/`) && PHOTO.test(path.slice(`${row.user_id}/${row.campaign_id}/`.length))) : []);
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  const { data, error } = await createSupabaseAdmin().storage.from(BUCKET).createSignedUrls(paths, SIGNED_SECONDS);
  if (error || !Array.isArray(data)) return urls;
  const origin = new URL(SUPABASE_URL).origin;
  for (const item of data) {
    if (typeof item?.path !== "string" || typeof item.signedUrl !== "string") continue;
    const signed = new URL(item.signedUrl, origin);
    if (signed.origin === origin && signed.pathname.includes(`/storage/v1/object/sign/${BUCKET}/`)) urls.set(item.path, signed.href);
  }
  return urls;
}

export async function listFeedbackForModerators(input: { state?: AdminFeedbackState; offset?: number } = {}):
  Promise<{ ok: true; rows: AdminFeedbackRow[]; more: boolean } | { ok: false }> {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  const offset = Number.isSafeInteger(input.offset) && (input.offset ?? 0) >= 0 ? input.offset ?? 0 : 0;
  try {
    const admin = createSupabaseAdmin();
    let query = admin.from(TABLE).select("id,user_id,kind,category,message,campaign_id,evidence_paths,created_at,status,handled_at");
    if (input.state) query = query.eq("status", input.state);
    const { data, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: true })
      .range(offset, offset + PAGE).abortSignal(timeout());
    if (error || !Array.isArray(data)) return { ok: false };
    const rows = (data as unknown[]).filter(record).slice(0, PAGE);
    const owners = [...new Set(rows.map(row => row.user_id).filter((id): id is string => typeof id === "string" && UUID.test(id)))];
    const [wallets, photos] = await Promise.all([
      owners.length ? admin.from("wallets").select("user_id,username").in("user_id", owners).abortSignal(timeout()) : Promise.resolve({ data: [], error: null }),
      signedPhotos(rows).catch(() => new Map<string, string>()),
    ]);
    const handles = new Map<string, string>();
    if (!wallets.error && Array.isArray(wallets.data))
      for (const wallet of wallets.data as unknown[]) if (record(wallet) && typeof wallet.username === "string" && wallet.username) handles.set(String(wallet.user_id), wallet.username);
    return { ok: true, more: data.length > PAGE, rows: rows.flatMap((row): AdminFeedbackRow[] => {
      if (typeof row.id !== "string" || typeof row.user_id !== "string" || typeof row.message !== "string" || typeof row.created_at !== "string"
        || (row.status !== "open" && row.status !== "handled")) return [];
      const evidence = Array.isArray(row.evidence_paths) ? row.evidence_paths.filter((path): path is string => typeof path === "string") : [];
      return [{ id: row.id, userId: row.user_id, username: handles.get(row.user_id) ?? null, kind: String(row.kind), category: String(row.category),
        message: row.message, campaignId: typeof row.campaign_id === "string" ? row.campaign_id : null, createdAt: row.created_at,
        status: row.status, handledAt: typeof row.handled_at === "string" ? row.handled_at : null,
        photos: evidence.map(path => photos.get(path) ?? null) }];
    }) };
  } catch { return { ok: false }; }
}

/** Marks one feedback handled (who and when) or open again. Only the three handling columns are written. */
export async function setFeedbackHandled(input: { id: string; handled: boolean; actorId: string }): Promise<{ ok: boolean }> {
  if (!UUID.test(input.id) || !UUID.test(input.actorId) || typeof input.handled !== "boolean") return { ok: false };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const { data, error } = await createSupabaseAdmin().from(TABLE).update(input.handled
      ? { status: "handled", handled_at: new Date().toISOString(), handled_by: input.actorId } : { status: "open", handled_at: null, handled_by: null })
      .eq("id", input.id).select("id").abortSignal(timeout()).maybeSingle();
    return { ok: !error && record(data) && data.id === input.id };
  } catch { return { ok: false }; }
}

/** Feedback not yet handled, all time, for the daily digest. Null when it cannot be read. */
export async function countOpenFeedback(): Promise<number | null> {
  const { count, error } = await createSupabaseAdmin().from(TABLE).select("id", { count: "exact", head: true }).eq("status", "open");
  return error || count === null ? null : count;
}
