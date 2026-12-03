import { redirect } from "next/navigation";
import WalletSuccessScreen from "@/components/screens/WalletSuccessScreen";
import { readWalletSuccessReceipt } from "@/lib/server/walletSuccessReceipt";

export const metadata = { title: "Withdrawal · Salapi" };

// Figma 54b, Withdraw processing (src/screens/Receipts.tsx FlowSuccess): the v4.2 receipt of the signed-in wallet's own
// confirmed Stellar Testnet movement, by its Activity ID or its transaction hash.
export default async function WithdrawalReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readWalletSuccessReceipt(id, "withdraw");
  if (result.status === "unauthenticated") redirect(`/signin?${new URLSearchParams({ next: `/withdraw/success/${encodeURIComponent(id)}` })}`);
  return result.status === "ok" ? <WalletSuccessScreen kind="withdraw" {...result} /> : <WalletSuccessScreen kind="withdraw" status={result.status} />;
}
