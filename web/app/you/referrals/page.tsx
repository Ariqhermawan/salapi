import { redirect } from "next/navigation";
import { REFERRAL_HIDDEN } from "@/lib/referral";

export const dynamic = "force-dynamic";
export const metadata = { title: "Referrals · Salapi" };

export default function ReferralsPage() {
  redirect(REFERRAL_HIDDEN ? "/you" : "/you/invite");
}
