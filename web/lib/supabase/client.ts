import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON } from "./env";
import { AUTH_HOLD_EVENT } from "@/lib/client-errors";

export type SupabaseBrowserConfig = { url: string; anonKey: string };
const held = new WeakSet<object>();

/** Whether this browser still holds a Supabase auth cookie (`sb-<ref>-auth-token`, or its first chunk `.0`). An empty one
 *  is none: proxy.ts empties it in the request it forwards when the session refresh is refused (the root layout). */
export function hasAuthCookie(cookies = typeof document === "undefined" ? "" : document.cookie, url = SUPABASE_URL): boolean {
  try {
    const name = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
    return cookies.split(/;\s*/).some(pair => [`${name}=`, `${name}.0=`].some(start => pair.startsWith(start) && pair.length > start.length));
  } catch { return false; }
}

/**
 * supabase-js (2.106 `_emitInitialSession`) answers INITIAL_SESSION with null whenever the start's token refresh fails,
 * a phone network that is still waking up included. A refresh the Auth server refuses deletes the auth cookie (and sends
 * SIGNED_OUT) before that null. So a null INITIAL_SESSION while the cookie is still here is no verdict, not a guest:
 * listeners keep their loading state until the SDK's own retry sends TOKEN_REFRESHED, or SIGNED_OUT. Catatu showed its
 * sign-in screen to signed-in people this way (Catatu PR #481, 11 Dec 2026). Servers still verify every read and write.
 */
export function holdUnsettledStart<C extends Pick<SupabaseClient, "auth">>(client: C, cookieHeld: () => boolean = hasAuthCookie): C {
  if (held.has(client)) return client;
  held.add(client);
  const subscribe = client.auth.onAuthStateChange.bind(client.auth);
  client.auth.onAuthStateChange = ((callback: Parameters<typeof subscribe>[0]) => subscribe((event, session) => {
    if (event === "INITIAL_SESSION" && !session && cookieHeld()) {
      if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_HOLD_EVENT));
      return;
    }
    return callback(event, session);
  })) as typeof client.auth.onAuthStateChange;
  return client;
}

// Browser Supabase client for OAuth, Google ID-token and password sign-in, and sign-out. Cookie storage, so the
// session lands where the server reads it. `config` is only for the local/CI sign-in harness.
export function createSupabaseBrowser(config?: SupabaseBrowserConfig) {
  // The harness client never replaces the page's shared one.
  return holdUnsettledStart(config ? createBrowserClient(config.url, config.anonKey, { isSingleton: false }) : createBrowserClient(SUPABASE_URL, SUPABASE_ANON));
}
