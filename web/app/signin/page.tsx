import { Suspense } from "react";
import SignInScreen from "@/components/screens/SignInScreen";
import { referralCodeFromNext } from "@/lib/referral";
import { readReferralInviter } from "@/lib/server/referrals";

export const metadata = { title: "Sign in · Salapi" };

// SignInScreen uses useSearchParams() to read ?error=oauth from the
// auth/callback bounce. Next 16 requires a Suspense boundary around any
// client component that reads search params during prerender.
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  // A referral link (`/r/CODE`) opened Sign in: it says who invited the person (source 01b). Read only.
  const code = typeof next === "string" ? referralCodeFromNext(next) : null;
  const inviter = code ? await readReferralInviter(code) : null;
  const invitedBy = inviter?.status === "found" ? inviter.username : null;
  return (
    <Suspense fallback={null}>
      <SignInScreen invitedBy={invitedBy} />
    </Suspense>
  );
}
