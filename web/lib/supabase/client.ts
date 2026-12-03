import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_URL, SUPABASE_ANON } from "./env";

export type SupabaseBrowserConfig = { url: string; anonKey: string };

// Browser Supabase client for OAuth, Google ID-token and password sign-in, and sign-out. Cookie storage, so the
// session lands where the server reads it. `config` is only for the local/CI sign-in harness.
export function createSupabaseBrowser(config?: SupabaseBrowserConfig) {
  // The harness client never replaces the page's shared one.
  return config ? createBrowserClient(config.url, config.anonKey, { isSingleton: false }) : createBrowserClient(SUPABASE_URL, SUPABASE_ANON);
}
