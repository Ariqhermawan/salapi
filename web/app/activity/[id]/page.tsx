import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { isPreviewTransferId } from "@/lib/local-preview-history";
import TransferActivityDetail from "@/components/screens/TransferActivityDetail";
import { currentWalletActivity } from "@/lib/server/walletActivity";
import { parseWalletActivityDetailId } from "@/lib/wallet-activity";
import PrototypeActivityDetailScreen from "@/components/screens/PrototypeActivityDetailScreen";

export default async function ActivityReceiptAliasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (/^a[1-5]$/.test(id) || id === "referral-reward" || (isLocalPreview && isPreviewTransferId(id)))
    return <PrototypeActivityDetailScreen id={id} />;
  const detail = parseWalletActivityDetailId(id);
  if (!detail) redirect(`/tx/${encodeURIComponent(id)}`);
  const result = await currentWalletActivity(null, detail);
  if (!result.ok && result.code === "unauthenticated") {
    const next = `/activity/${encodeURIComponent(id)}`;
    redirect(`/signin?${new URLSearchParams({ next })}`);
  }
  const receipt = result.ok ? result.items.at(0) : undefined;
  return <TransferActivityDetail
    receipt={receipt && !receipt.context ? receipt : null}
    address={result.ok ? result.address : null}
    identities={result.ok ? result.identities ?? [] : []}
    unavailable={!result.ok}
  />;
}
