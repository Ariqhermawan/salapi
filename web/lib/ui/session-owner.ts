import { stringFromBase64URL } from "@supabase/ssr";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/env";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const signedInId = (user: unknown): string | null => {
  const { id, is_anonymous: anonymous } = (user && typeof user === "object" ? user : {}) as { id?: unknown; is_anonymous?: unknown };
  return typeof id === "string" && anonymous !== true && UUID.test(id) ? id : null;
};

/**
 * The signed-in account's id from this browser's own session (no network): null without Supabase, for a guest or an
 * anonymous session, or when it cannot be read. For keeping a per-account convenience in this tab (the donation just
 * made, lib/cause-v2-just-donated.ts), never as proof of identity: the server checks the account on every write.
 */
export async function sessionOwnerId(): Promise<string | null> {
  if (!supabaseConfigured()) return null;
  try {
    const { data } = await createSupabaseBrowser().auth.getSession();
    return signedInId(data.session?.user);
  } catch { return null; }
}

/**
 * The same account, read at once from the session cookie getSession() reads (@supabase/ssr: `sb-<ref>-auth-token`,
 * maybe split into `.0`, `.1`…, holding "base64-" + base64url JSON). No SDK lock and no token refresh, so a cold start
 * can draw the account's kept answers (lib/ui/private-cache.ts) before getSession() settles. An expired token still
 * names the same account; a refresh that then fails signs out, which clears them. Never proof of identity either.
 */
export function sessionCookieOwner(cookies = typeof document === "undefined" ? "" : document.cookie): string | null {
  if (!supabaseConfigured()) return null;
  try {
    const name = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
    const jar = new Map(cookies.split(/;\s*/).map(pair => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
    let value = jar.has(name) ? decodeURIComponent(jar.get(name)!) : "";
    for (let part = 0; !jar.has(name) && jar.has(`${name}.${part}`); part += 1) value += decodeURIComponent(jar.get(`${name}.${part}`)!);
    if (!value) return null;
    const session: unknown = JSON.parse(value.startsWith("base64-") ? stringFromBase64URL(value.slice("base64-".length)) : value);
    return signedInId((session as { user?: unknown } | null)?.user);
  } catch { return null; }
}
