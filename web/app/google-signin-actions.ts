"use server";

import { headers } from "next/headers";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";
import { hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { finishSignIn, postLoginTarget } from "@/lib/server/post-login";
import { recordSignInDevice } from "@/lib/server/userDevices";

/**
 * After Google's ID token became a session in the browser (signInWithIdToken on the cookie client), run the same
 * post-login steps as /auth/callback for the now-cookied session and say where to go. `next` comes from the page,
 * so it passes the callback's open-redirect guard. No token reaches this action; it reads only the session cookies.
 */
export async function completeGoogleSignIn(next: unknown): Promise<{ ok: true; destination: string } | { ok: false }> {
  if (isLocalPreview || !supabaseConfigured()) return { ok: false };
  try {
    const requestHeaders = await headers();
    const adminHost = isAdminHost(hostHeaderName(requestHeaders.get("host")));
    const { data, error } = await (await createSupabaseServer()).auth.getUser();
    // Never run sign-up or wallet steps for a guest.
    if (error || !data.user) return { ok: false };
    // The browser this sign-in came from, for the admin device report (after the response, never blocking).
    recordSignInDevice(data.user.id, requestHeaders.get("user-agent"));
    const requested = typeof next === "string" && next.length <= 2048 ? next : null;
    return { ok: true, destination: await finishSignIn(postLoginTarget(requested, adminHost), data.user) };
  } catch {
    // Provider and cookie failures stay retryable; their messages are never returned.
    return { ok: false };
  }
}
