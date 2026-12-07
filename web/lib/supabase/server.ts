import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { SUPABASE_URL, SUPABASE_ANON } from "./env";

type CookieStore = Awaited<ReturnType<typeof cookies>>;
type ServerClient = ReturnType<typeof newServerClient>;
type CookieRead = { name: string; value: string }[];
type GetUser = ServerClient["auth"]["getUser"];
type UserRead = Awaited<ReturnType<GetUser>>;

/** One client per request: `cookies()` is the same object for the whole request (Next caches it on the request store),
 *  so it keys a WeakMap that lives exactly as long as that request. Never shared between requests or users. */
const requestClients = new WeakMap<object, ServerClient>();

/** The request's Supabase session cookies (the `sb-*` auth token and its chunks): the identity a getUser answers for. */
export function sessionCookieKey(all: CookieRead): string {
  return all.filter(cookie => cookie.name.startsWith("sb-")).map(cookie => `${cookie.name}=${cookie.value}`).sort().join(";");
}

/**
 * Perf round 3: a signed-in page's one request used to call `auth.getUser()` once per helper (You: 7 times, two of
 * them one after another), and each is a round trip to Supabase Auth. Every caller in this request now shares ONE
 * getUser for the same session cookies. The answer is still Supabase's own verification of this request's session,
 * read fresh on every request: nothing is kept after the request, and if the session cookies change during the
 * request (sign-in, sign-out, refresh) the next call reads again. A failed or errored read is never shared, so a later
 * caller retries. getUser(jwt) for an explicit token is not shared.
 */
export function shareSessionUser(client: ServerClient, readCookies: () => CookieRead): ServerClient {
  const getUser = client.auth.getUser.bind(client.auth) as GetUser;
  let last: { key: string; read: ReturnType<GetUser> } | null = null;
  const shared = ((jwt?: string) => {
    if (jwt) return getUser(jwt);
    const key = sessionCookieKey(readCookies());
    if (last && last.key === key) return last.read;
    const entry = { key, read: getUser() };
    last = entry;
    const forget = () => { if (last === entry) last = null; };
    entry.read.then((result: UserRead) => { if (result.error) forget(); }, forget);
    return entry.read;
  }) as GetUser;
  client.auth.getUser = shared;
  return client;
}

// Server-side Supabase client bound to the request cookies (Next 16: cookies()
// is async). Setting cookies during a Server Component render throws, Supabase
// swallows that; the root proxy.ts is what actually refreshes the session.
function newServerClient(cookieStore: CookieStore) {
  return createServerClient(SUPABASE_URL, SUPABASE_ANON, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          /* called from a Server Component, proxy.ts handles refresh */
        }
      },
    },
  });
}

export async function createSupabaseServer() {
  const cookieStore = await cookies();
  const existing = requestClients.get(cookieStore);
  if (existing) return existing;
  const client = shareSessionUser(newServerClient(cookieStore), () => cookieStore.getAll());
  requestClients.set(cookieStore, client);
  return client;
}
