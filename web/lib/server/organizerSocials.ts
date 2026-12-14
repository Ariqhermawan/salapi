import "server-only";

import { isLocalPreview } from "@/lib/local-preview";
import { parseOrganizerSocials, type OrganizerSocials } from "@/lib/organizer-socials";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readPublicGiving, readPublicSupports } from "@/lib/server/youProfile";
import type { GivingSummary } from "@/lib/you-profile";

const DEADLINE_MS = 4_000;

export type OrganizerAccount = { socials: OrganizerSocials; giving: GivingSummary | null;
  /** The supported causes its owner chose to show (route + UTC month); null when unread. */
  supports: Array<{ route: string; month: string }> | null;
  /** How many organizers its owner follows (a count only, never who; owner request 14 Dec 2026); null when unread. */
  following: number | null;
  /** The month its owner signed up (`YYYY-MM`, never the day; owner request 14 Dec 2026); null when unread. */
  joined: string | null };

/** The social usernames of the account that owns this wallet (public.wallets → Auth app_metadata `salapi_socials`,
 *  lib/organizer-socials.ts), {} when there are none, and its giving totals when its owner made them public
 *  (lib/server/youProfile.ts). Null when they could not be read in time. */
async function followingCount(admin: ReturnType<typeof createSupabaseAdmin>, owner: string): Promise<number | null> {
  try {
    const { count, error } = await admin.from("organizer_follows").select("organizer_wallet", { count: "exact", head: true })
      .eq("follower_id", owner).abortSignal(AbortSignal.timeout(DEADLINE_MS));
    return error || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 ? null : count;
  } catch { return null; }
}

export async function readOrganizerAccount(wallet: string): Promise<OrganizerAccount | null> {
  if (isLocalPreview || !supabaseAdminConfigured()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = (async () => {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.from("wallets").select("user_id").eq("public_key", wallet).limit(2)
      .abortSignal(AbortSignal.timeout(DEADLINE_MS));
    if (error || !Array.isArray(data)) return null;
    const owner = data.length === 1 ? (data[0] as { user_id?: unknown }).user_id : null;
    if (typeof owner !== "string") return { socials: {}, giving: null, supports: [], following: null, joined: null };
    const { data: found, error: userError } = await admin.auth.admin.getUserById(owner);
    if (userError) return null;
    const socials = parseOrganizerSocials(found.user?.app_metadata?.salapi_socials);
    if (!found.user) return { socials, giving: null, supports: [], following: null, joined: null };
    const joined = /^\d{4}-\d{2}-/.test(found.user.created_at ?? "") ? found.user.created_at.slice(0, 7) : null;
    const [giving, supports, following] = await Promise.all([readPublicGiving(admin, found.user).catch(() => null),
      readPublicSupports(admin, found.user).catch(() => null), followingCount(admin, owner)]);
    return { socials, giving, supports, following, joined };
  })().catch(() => null);
  // ponytail: Auth reads take no abort signal, so the deadline races them; a 30 s per-wallet cache if profiles get busy.
  try { return await Promise.race([read, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), DEADLINE_MS); })]); }
  finally { if (timer) clearTimeout(timer); }
}
