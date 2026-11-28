import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";
import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { prepareAuthenticatedWallet } from "@/lib/server/userWallet";
import { hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { prepareSignupSource } from "@/lib/server/referrals";
import { signupReturnPath } from "@/lib/referral";

// OAuth redirect target: exchange the ?code for a session, then go to the app.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Open-redirect guard: only accept a same-origin relative path. Reject
  // protocol-relative ("//evil.com") and backslash ("/\evil.com") forms that
  // browsers resolve to an external host once concatenated onto `origin`.
  const cookieNext = request.headers.get("cookie")
    ?.match(/(?:^|;\s*)salapi_auth_next=([^;]*)/)?.[1];
  let storedNext: string | null = null;
  if (cookieNext) {
    try {
      storedNext = decodeURIComponent(cookieNext);
    } catch {
      storedNext = null;
    }
  }
  const adminHost = isAdminHost(hostHeaderName(request.headers.get("host")));
  const rawNext = authRedirectPath(storedNext ?? searchParams.get("next"));
  const returnsToLandingRoot = !adminHost && (storedNext === "/" || (!storedNext && searchParams.get("next") === "/"));
  const next = adminHost ? rawNext : returnsToLandingRoot ? "/" : safeAppFallback(rawNext);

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
    // The admin host needs only the session. Wallet setup, and its /wallet/setup
    // recovery page, belong to the app host (that page is a 404 on admin.*).
    if (adminHost) return redirect(next);
    const destination = await prepareSignupSource(next).catch(() => null) ?? (returnsToLandingRoot ? "/" : signupReturnPath(next));
    // The session is valid even if wallet setup is temporarily unavailable.
    // Keep its cookies and original destination; never silently use demo keys.
    try {
      await prepareAuthenticatedWallet();
    } catch {
      return redirect(`/wallet/setup?next=${encodeURIComponent(destination)}`);
    }
    return redirect(destination);
  }

  return redirect(next);
}
