import type { Metadata } from "next";
import LegalScreen from "@/components/screens/LegalScreen";

export const metadata: Metadata = {
  title: "Privacy · Salapi",
  description: "An informational draft describing account data, managed wallets, public receipts and browser storage in Salapi.",
};

export default function PrivacyPage() {
  return <LegalScreen doc="privacy" />;
}
