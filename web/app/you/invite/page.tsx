import { redirect } from "next/navigation";
import PrototypeReferralsScreen from "@/components/screens/PrototypeReferralsScreen";
import { REFERRAL_HIDDEN } from "@/lib/referral";
import { readOwnReferral } from "@/lib/server/referrals";

export const metadata = { title: "Invite friends · Salapi" };

export default async function InvitePage() {
  if (REFERRAL_HIDDEN) redirect("/you");
  return <PrototypeReferralsScreen referral={await readOwnReferral()} />;
}
