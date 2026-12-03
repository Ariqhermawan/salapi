import ReceivePageClient from "@/components/screens/ReceivePageClient";
import { requireWalletSession } from "@/lib/server/walletGate";

export const metadata = { title: "Receive · Salapi" };

export default async function ReceivePage() {
  // A guest gets the sign-in screen first (App.tsx: <Gated><Receive49 /></Gated>).
  await requireWalletSession("/receive");
  return <ReceivePageClient />;
}
