import "server-only";
import { redirect } from "next/navigation";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * The source's `Gated` (src/screens/Arrive.tsx, App.tsx): a route that moves money opens the sign-in screen first
 * for a guest, and comes back to `next` once signed in. Only a confirmed missing session counts as a guest; an
 * auth outage leaves the screen to say so itself. Environments without Supabase (local review, isolated E2E)
 * have no session to read and keep their existing guest states.
 */
export async function requireWalletSession(next: string): Promise<void> {
  if (isLocalPreview || !supabaseConfigured()) return;
  let guest = false;
  try {
    const { data: { user }, error } = await (await createSupabaseServer()).auth.getUser();
    guest = error ? user === null && isAuthSessionMissingError(error) : user === null;
  } catch (error) { guest = isAuthSessionMissingError(error); }
  if (guest) redirect(`/signin?${new URLSearchParams({ next })}`);
}
