import { redirect } from "next/navigation";
import HeardScreen from "@/components/screens/HeardScreen";
import { readSignupSource } from "@/lib/server/referrals";
import { signupReturnPath } from "@/lib/referral";

export const metadata = { title: "How did you hear about Salapi?" };

export default async function HeardPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  // "Continue" goes on to the screen the sign-in was for; with none, Home (source `comeBack(…, '/')`).
  const destination = signupReturnPath(typeof next === "string" ? next : "/app");
  const signup = await readSignupSource();
  // The question belongs to an account (source `Gated`): a guest signs in first and comes back here.
  if (signup.status === "guest") redirect(`/signin?next=${encodeURIComponent(`/you/heard?next=${encodeURIComponent(destination)}`)}`);
  return <HeardScreen signup={signup} destination={destination} />;
}
