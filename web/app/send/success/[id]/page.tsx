import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { isPreviewTransferId } from "@/lib/local-preview-history";
import WalletSuccessScreen from "@/components/screens/WalletSuccessScreen";
import { readWalletSuccessReceipt } from "@/lib/server/walletSuccessReceipt";

export const metadata = { title: "Sent · Salapi" };

// Figma 48b, Send success (src/screens/Receipts.tsx FlowSuccess): the v4.2 receipt of the signed-in wallet's own
// confirmed transfer, by its Activity ID or its transaction hash.
export default async function SendReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (isLocalPreview && id.startsWith("local-send-")) {
    if (isPreviewTransferId(id)) redirect(`/activity/${encodeURIComponent(id)}`);
    redirect("/activity");
  }
  const result = await readWalletSuccessReceipt(id, "send");
  if (result.status === "unauthenticated") redirect(`/signin?${new URLSearchParams({ next: `/send/success/${encodeURIComponent(id)}` })}`);
  return result.status === "ok" ? <WalletSuccessScreen kind="send" {...result} /> : <WalletSuccessScreen kind="send" status={result.status} />;
}
