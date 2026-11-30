import "server-only";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured, supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";

const PREFIX = /^[a-z0-9_]{2,32}$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SEND_RECIPIENT_SUGGESTION_LIMIT = 8;

export type SendRecipientSuggestion = { username: string; wallet: string };
export type SendRecipientSuggestionsResult =
  | { ok: true; suggestions: SendRecipientSuggestion[] }
  | { ok: false; code: "unauthenticated" | "unavailable" };

const unavailable = (): SendRecipientSuggestionsResult => ({ ok: false, code: "unavailable" });

/** Small, read-only autocomplete from the registry-verified username cache.
 * shortcut: off-app renames refresh when the owner next opens Salapi; use a registry event index if this is not fresh enough.
 */
export async function readSendRecipientSuggestions(input: unknown): Promise<SendRecipientSuggestionsResult> {
  const prefix = typeof input === "string" ? input.trim().replace(/^@/, "").toLowerCase() : "";
  if (!PREFIX.test(prefix) || isLocalPreview || !supabaseConfigured() || !supabaseAdminConfigured()) return unavailable();

  let userId: string;
  try {
    const { data, error } = await (await createSupabaseServer()).auth.getUser();
    if (error) return { ok: false, code: isAuthSessionMissingError(error) ? "unauthenticated" : "unavailable" };
    if (!data.user || data.user.is_anonymous !== false) return { ok: false, code: "unauthenticated" };
    if (!UUID.test(data.user.id)) return unavailable();
    userId = data.user.id;
  } catch (error) {
    return { ok: false, code: isAuthSessionMissingError(error) ? "unauthenticated" : "unavailable" };
  }

  try {
    // Escape LIKE metacharacters; underscores are valid username characters.
    const pattern = `${prefix.replace(/[\\%_]/g, "\\$&")}%`;
    const result = await createSupabaseAdmin().from("wallets").select("user_id, username, public_key")
      .neq("user_id", userId).not("username", "is", null).like("username", pattern)
      .order("username", { ascending: true }).limit(SEND_RECIPIENT_SUGGESTION_LIMIT)
      .abortSignal(AbortSignal.timeout(4_000));
    if (result.error || !Array.isArray(result.data)) return unavailable();

    const seen = new Set<string>();
    const suggestions: SendRecipientSuggestion[] = [];
    for (const row of result.data) {
      const username = typeof row.username === "string" ? row.username : "";
      const wallet = typeof row.public_key === "string" ? row.public_key : "";
      if (typeof row.user_id !== "string" || row.user_id === userId || !USERNAME.test(username)
        || !username.startsWith(prefix) || seen.has(username) || !StrKey.isValidEd25519PublicKey(wallet)) continue;
      seen.add(username);
      suggestions.push({ username, wallet });
      if (suggestions.length === SEND_RECIPIENT_SUGGESTION_LIMIT) break;
    }
    return { ok: true, suggestions };
  } catch { return unavailable(); }
}
