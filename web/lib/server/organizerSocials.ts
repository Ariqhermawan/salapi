import "server-only";

import { isLocalPreview } from "@/lib/local-preview";
import { parseOrganizerSocials, type OrganizerSocials } from "@/lib/organizer-socials";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

const DEADLINE_MS = 4_000;

/** The social usernames of the account that owns this wallet (public.wallets → Auth app_metadata `salapi_socials`,
 *  lib/organizer-socials.ts): {} when there are none, null when they could not be read in time. */
export async function readOrganizerSocials(wallet: string): Promise<OrganizerSocials | null> {
  if (isLocalPreview || !supabaseAdminConfigured()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = (async () => {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.from("wallets").select("user_id").eq("public_key", wallet).limit(2)
      .abortSignal(AbortSignal.timeout(DEADLINE_MS));
    if (error || !Array.isArray(data)) return null;
    const owner = data.length === 1 ? (data[0] as { user_id?: unknown }).user_id : null;
    if (typeof owner !== "string") return {};
    const { data: found, error: userError } = await admin.auth.admin.getUserById(owner);
    if (userError) return null;
    return parseOrganizerSocials(found.user?.app_metadata?.salapi_socials);
  })().catch(() => null);
  // ponytail: Auth reads take no abort signal, so the deadline races them; a 30 s per-wallet cache if profiles get busy.
  try { return await Promise.race([read, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), DEADLINE_MS); })]); }
  finally { if (timer) clearTimeout(timer); }
}
