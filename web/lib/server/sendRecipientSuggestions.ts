import "server-only";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { StrKey } from "@stellar/stellar-sdk";
import { wibDay } from "@/lib/admin-users";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured, supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";

const TABLE = "admin_account_snapshots";
const PREFIX = /^[a-z0-9_]{2,32}$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SEND_RECIPIENT_SUGGESTION_LIMIT = 8;

export type SendRecipientSuggestion = { username: string; wallet: string };
export type SendRecipientSuggestionsResult =
  | { ok: true; suggestions: SendRecipientSuggestion[] }
  | { ok: false; code: "unauthenticated" | "unavailable" };

const unavailable = (): SendRecipientSuggestionsResult => ({ ok: false, code: "unavailable" });

/** Small, read-only autocomplete from today's verified on-chain account snapshot. */
export async function readSendRecipientSuggestions(input: unknown, now = new Date()): Promise<SendRecipientSuggestionsResult> {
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
    const day = wibDay(now.toISOString());
    const db = createSupabaseAdmin();
    const signal = AbortSignal.timeout(4_000);
    // Do not present an empty result as authoritative when today's snapshot is missing.
    const current = await db.from(TABLE).select("user_id").eq("day", day).not("username", "is", null)
      .not("wallet", "is", null).limit(1).abortSignal(signal).maybeSingle();
    if (current.error || !current.data) return unavailable();

    // Escape LIKE metacharacters; underscores are valid username characters.
    const pattern = `${prefix.replace(/[\\%_]/g, "\\$&")}%`;
    const result = await db.from(TABLE).select("user_id, username, wallet").eq("day", day).neq("user_id", userId)
      .not("username", "is", null).not("wallet", "is", null).like("username", pattern)
      .order("username", { ascending: true }).limit(SEND_RECIPIENT_SUGGESTION_LIMIT).abortSignal(signal);
    if (result.error || !Array.isArray(result.data)) return unavailable();

    const seen = new Set<string>();
    const suggestions: SendRecipientSuggestion[] = [];
    for (const row of result.data) {
      const username = typeof row.username === "string" ? row.username : "";
      const wallet = typeof row.wallet === "string" ? row.wallet : "";
      if (typeof row.user_id !== "string" || row.user_id === userId || !USERNAME.test(username)
        || !username.startsWith(prefix) || seen.has(username) || !StrKey.isValidEd25519PublicKey(wallet)) continue;
      seen.add(username);
      suggestions.push({ username, wallet });
      if (suggestions.length === SEND_RECIPIENT_SUGGESTION_LIMIT) break;
    }
    return { ok: true, suggestions };
  } catch { return unavailable(); }
}
