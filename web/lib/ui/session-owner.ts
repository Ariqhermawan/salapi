import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The signed-in account's id from this browser's own session (no network): null without Supabase, for a guest or an
 * anonymous session, or when it cannot be read. For keeping a per-account convenience in this tab (the donation just
 * made, lib/cause-v2-just-donated.ts), never as proof of identity: the server checks the account on every write.
 */
export async function sessionOwnerId(): Promise<string | null> {
  if (!supabaseConfigured()) return null;
  try {
    const { data } = await createSupabaseBrowser().auth.getSession();
    const user = data.session?.user;
    return user && user.is_anonymous !== true && UUID.test(user.id) ? user.id : null;
  } catch { return null; }
}
