import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { isPreviewTransferId } from "@/lib/local-preview-history";
import TransferActivityDetail from "@/components/screens/TransferActivityDetail";
import { currentWalletActivity } from "@/lib/server/walletActivity";
import { parseWalletActivityDetailId } from "@/lib/wallet-activity";
import PrototypeActivityDetailScreen from "@/components/screens/PrototypeActivityDetailScreen";

export const metadata = { title: "Receipt · Salapi" };

export default async function ActivityReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Sample receipts (a1–a5, the referral reward) and browser-demo transfers belong to the local
  // design preview only. In production they are not receipts, so they answer 404.
  if (isLocalPreview && (/^a[1-5]$/.test(id) || id === "referral-reward" || isPreviewTransferId(id)))
    return <PrototypeActivityDetailScreen id={id} />;
  const detail = parseWalletActivityDetailId(id);
  if (!detail) {
    // An older link that carries only a transaction hash still opens that transaction.
    if (/^[a-f0-9]{64}$/i.test(id)) redirect(`/tx/${id.toLowerCase()}`);
    notFound();
  }
  const result = await currentWalletActivity(null, detail);
  if (!result.ok && result.code === "unauthenticated") {
    const next = `/activity/${encodeURIComponent(id)}`;
    redirect(`/signin?${new URLSearchParams({ next })}`);
  }
  const receipt = result.ok ? result.items.at(0) : undefined;
  return <TransferActivityDetail
    receipt={receipt ?? null}
    address={result.ok ? result.address : null}
    identities={result.ok ? result.identities ?? [] : []}
    unavailable={!result.ok}
  />;
}
