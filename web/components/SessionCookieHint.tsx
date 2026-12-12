"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

/*
 * Whether this browser holds no Supabase session cookie (`sb-<ref>-auth-token`, whole or in chunks): then it cannot be
 * signed in, and Home and You draw a guest's card. The root layout reads the request's cookies (it reads the theme's
 * already), so a guest's page load is drawn as a guest's in the server's HTML and nothing moves at hydration. After
 * that, and on a tab tap, the browser's own cookies decide. Never proof of identity: every read and write is checked
 * on the server. False without Supabase.
 */
const ServerSaysNoSession = createContext(false);

export function SessionCookieHint({ none, children }: { none: boolean; children: ReactNode }) {
  return <ServerSaysNoSession.Provider value={none}>{children}</ServerSaysNoSession.Provider>;
}

const subscribeNever = () => () => {};
export function useNoSessionCookie(): boolean {
  const server = useContext(ServerSaysNoSession);
  return useSyncExternalStore(subscribeNever, () => supabaseConfigured() && !hasAuthCookie(), () => server);
}
