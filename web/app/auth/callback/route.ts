import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { finishSignIn, postLoginTarget, storedAuthNext } from "@/lib/server/post-login";

// OAuth redirect target: exchange the ?code for a session, then go to the app.
// The Google ID-token path (completeGoogleSignIn) runs the same post-login steps.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const adminHost = isAdminHost(hostHeaderName(request.headers.get("host")));
  // The stored destination survives the external OAuth hop and wins over the query. Both pass the same
  // open-redirect guard (postLoginTarget).
  const target = postLoginTarget(storedAuthNext(request.headers.get("cookie")) ?? searchParams.get("next"), adminHost);
  const { next } = target;

  function redirect(path: string) {
    const response = NextResponse.redirect(`${origin}${path}`);
    response.cookies.delete("salapi_auth_next");
    return response;
  }

  // Supabase sends provider errors (including a user's cancellation) without
  // a code. Return a safe, actionable sign-in state instead of silently
  // redirecting away and making the failed login look like a no-op.
  if (searchParams.has("error")) {
    return redirect(`/signin?error=oauth&next=${encodeURIComponent(next)}`);
  }

  if (!isLocalPreview && code && supabaseConfigured()) {
    try {
      const supabase = await createSupabaseServer();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return redirect(`/signin?error=oauth&next=${encodeURIComponent(next)}`);
    } catch {
      // Provider/cookie failures must remain retryable without exposing codes.
      return redirect(`/signin?error=oauth&next=${encodeURIComponent(next)}`);
    }
    return redirect(await finishSignIn(target));
  }

  return redirect(next);
}
