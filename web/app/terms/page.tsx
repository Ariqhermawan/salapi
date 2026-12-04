import type { Metadata } from "next";
import LegalScreen from "@/components/screens/LegalScreen";

export const metadata: Metadata = {
  title: "Terms · Salapi",
  description: "An informational draft of the rules for causes, pools, wallets and receipts in Salapi.",
};

export default function TermsPage() {
  return <LegalScreen doc="terms" />;
}
