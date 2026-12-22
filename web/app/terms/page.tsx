import type { Metadata } from "next";
import LegalScreen from "@/components/screens/LegalScreen";
import { causeV5ShownTo } from "@/lib/server/causeV5Rollout";
import { currentUserId } from "@/lib/server/userWallet";

export const metadata: Metadata = {
  title: "Terms · Salapi",
  description: "An informational draft of the rules for causes, pools, wallets and receipts in Salapi.",
};

export default async function TermsPage() {
  return <LegalScreen doc="terms" causeV5={await causeV5ShownTo(currentUserId)} />;
}
