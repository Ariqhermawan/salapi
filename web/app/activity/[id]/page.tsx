import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { isPreviewReceiptId } from "@/lib/local-preview-history";
import TransferActivityDetail from "@/components/screens/TransferActivityDetail";
import { currentWalletActivity } from "@/lib/server/walletActivity";
import { giftTip, parseWalletActivityDetailId } from "@/lib/wallet-activity";
import { TIME_ZONE_COOKIE, viewerTimeZone } from "@/lib/time-zone";
import PrototypeActivityDetailScreen from "@/components/screens/PrototypeActivityDetailScreen";

export const metadata = { title: "Receipt · Salapi" };

export default async function ActivityReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tip?: string | string[] }> }) {
  const { id } = await params;
  // Sample receipts (a1–a5, the referral reward) and browser-demo transfers belong to the local
  // design preview only. In production they are not receipts, so they answer 404.
  if (isLocalPreview && isPreviewReceiptId(id))
    return <PrototypeActivityDetailScreen id={id} />;
  const detail = parseWalletActivityDetailId(id);
  // layout.tsx already answered an id that is not a receipt (404, or the old hash redirect); kept for the type.
  if (!detail) notFound();
  // A gift opened from the row that holds its tip names the tip in its address: that movement is read beside the gift.
  const { tip: tipId } = await searchParams;
  const tipDetail = typeof tipId === "string" ? parseWalletActivityDetailId(tipId) : null;
  const [result, tipRead] = await Promise.all([currentWalletActivity(null, detail), tipDetail ? currentWalletActivity(null, tipDetail) : null]);
  if (!result.ok && result.code === "unauthenticated") {
    const next = `/activity/${encodeURIComponent(id)}`;
    redirect(`/signin?${new URLSearchParams({ next })}`);
  }
  const receipt = result.ok ? result.items.at(0) : undefined;
  const tipItem = tipRead?.ok ? tipRead.items.at(0) : undefined;
  return <TransferActivityDetail
    receipt={receipt ?? null}
    address={result.ok ? result.address : null}
    identities={result.ok ? result.identities ?? [] : []}
    unavailable={!result.ok}
    tip={tipRead?.ok && !tipItem ? null : giftTip(tipId, receipt, tipItem)}
    timeZone={viewerTimeZone((await cookies()).get(TIME_ZONE_COOKIE)?.value)}
  />;
}
