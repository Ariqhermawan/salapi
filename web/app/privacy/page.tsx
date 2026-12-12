import type { Metadata } from "next";
import LegalScreen from "@/components/screens/LegalScreen";

export const metadata: Metadata = {
  title: "Privacy · Salapi",
  description: "How Salapi handles account data, managed wallets, public receipts, analytics and account deletion.",
};

export default function PrivacyPage() {
  return <LegalScreen doc="privacy" />;
}
