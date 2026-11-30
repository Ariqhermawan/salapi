import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured, supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";

const USERNAME = /^[a-z0-9_]{3,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cache a username already confirmed by the registry for this user's wallet. */
export async function cacheVerifiedWalletUsername(wallet: unknown, username: unknown): Promise<void> {
  if (isLocalPreview || !supabaseConfigured() || !supabaseAdminConfigured()
    || typeof wallet !== "string" || !StrKey.isValidEd25519PublicKey(wallet)
    || typeof username !== "string" || !USERNAME.test(username)) return;
  try {
    const { data: auth, error: authError } = await (await createSupabaseServer()).auth.getUser();
    if (authError || !auth.user || auth.user.is_anonymous !== false || !UUID.test(auth.user.id)) return;
    const { data, error } = await createSupabaseAdmin().from("wallets").update({ username })
      .eq("user_id", auth.user.id).eq("public_key", wallet).select("user_id").maybeSingle();
    if (error || data?.user_id !== auth.user.id) return;
  } catch {
    // The registry remains authoritative; a cache write must not break a send or username claim.
  }
}
