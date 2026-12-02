import { redirect } from "next/navigation";
import WalletSuccessScreen from "@/components/screens/WalletSuccessScreen";
import { readWalletSuccessReceipt } from "@/lib/server/walletSuccessReceipt";

export const metadata = { title: "Top up · Salapi" };

// Figma 51d, Top up credited (src/screens/Receipts.tsx FlowSuccess): the v4.2 receipt of the signed-in wallet's own
// confirmed Stellar Testnet movement, by its Activity ID or its transaction hash.
export default async function TopupReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readWalletSuccessReceipt(id, "topup");
  if (result.status === "unauthenticated") redirect(`/signin?${new URLSearchParams({ next: `/topup/success/${encodeURIComponent(id)}` })}`);
  return result.status === "ok" ? <WalletSuccessScreen kind="topup" {...result} /> : <WalletSuccessScreen kind="topup" status={result.status} />;
}
