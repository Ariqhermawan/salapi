import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { isPreviewReceiptId } from "@/lib/local-preview-history";
import { parseWalletActivityDetailId } from "@/lib/wallet-activity";

// The receipt's frame (loading.tsx) starts the response, and with it a 200, before the page runs. A link that can
// never be a receipt is answered here, above that boundary, so it still gets a real 404 (app/activity/not-found.tsx)
// or, for an older hash-only link, its redirect to the transaction.
export default async function ActivityReceiptLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(isLocalPreview && isPreviewReceiptId(id)) && !parseWalletActivityDetailId(id)) {
    if (/^[a-f0-9]{64}$/i.test(id)) redirect(`/tx/${id.toLowerCase()}`);
    notFound();
  }
  return children;
}
