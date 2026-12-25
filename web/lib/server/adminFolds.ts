import "server-only";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

// Which cards of the panel an admin minimised, kept on the admin's own account (app_metadata.admin_folds), so it holds on
// every device and the page is drawn that way from the start.

const ID = /^[a-z0-9-]{1,40}$/, MOST = 40;

export function foldsOf(metadata: unknown): ReadonlySet<string> {
  const list = metadata && typeof metadata === "object" && "admin_folds" in metadata ? metadata.admin_folds : null;
  return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === "string" && ID.test(id)).slice(0, MOST) : []);
}

/** The two fields the panel's script sends, each exactly once and nothing else. */
export function parseFold(fields: URLSearchParams): { id: string; open: boolean } | null {
  const id = fields.get("id") ?? "", open = fields.get("open");
  return ID.test(id) && (open === "1" || open === "0") && [...fields.keys()].sort().join() === "id,open" ? { id, open: open === "1" } : null;
}

/** `folded` is what the gate just read of this admin (lib/server/adminAccess.ts).
 *  ponytail: two clicks in the same instant can lose one of them; the next click says it again. */
export async function setAdminFold(userId: string, folded: ReadonlySet<string>, { id, open }: { id: string; open: boolean }): Promise<boolean> {
  if (isLocalPreview || !supabaseAdminConfigured()) return false;
  if (folded.has(id) !== open) return true;
  const next = new Set(folded);
  if (open) next.delete(id); else next.add(id);
  // GoTrue merges app_metadata by key, so provider and the rest stay.
  try { return !(await createSupabaseAdmin().auth.admin.updateUserById(userId, { app_metadata: { admin_folds: [...next].slice(-MOST) } })).error; }
  catch { return false; }
}
