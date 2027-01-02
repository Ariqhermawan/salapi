// Single source of truth for Supabase env presence. Everything Supabase-related
// guards on these so the app falls back to the shared demo signer (and the
// build stays green) until real credentials are set in Vercel / .env.local.

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const SUPABASE_SERVICE_ROLE =
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/** A Supabase on this computer has no https (README, "The full app, with your own services"). With `npm run dev` only. */
export function isLocalSupabase(url: URL): boolean {
  return process.env.NODE_ENV === "development" && url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
}

/** Where the server may send the secret key: the origin of an https address with nothing else in it. Null for any other. */
export function supabaseOrigin(address: string): string | null {
  try {
    const url = new URL(address);
    const bare = !url.username && !url.password && !url.search && !url.hash && url.pathname === "/";
    return bare && (url.protocol === "https:" || isLocalSupabase(url)) ? url.origin : null;
  } catch { return null; }
}

/** Browser/session auth usable (URL + anon key present). */
export function supabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON);
}

/** Server-side wallet custody usable (URL + service role present). */
export function supabaseAdminConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE);
}
