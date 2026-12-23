import "server-only";

import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { causeV5CancelRefund, causeV5CheckRefund, causeV5ConfirmRefund, causeV5PrepareRefund, causeV5RefundStatus, causeV5TakeReturn } from "@/app/cause-v5-refund-actions";
import DonorScreen from "@/components/cause-v5/DonorScreen";
import { causeV5RouteId } from "@/lib/cause-deployment";
import type { CauseV5PublicView, CauseV5RefundActions } from "@/lib/cause-v5-view";
import { publicCauseV5 } from "@/lib/server/causeV5Views";
import { currentWalletPublicKey } from "@/lib/server/userWallet";

const REFUND: CauseV5RefundActions = { refundStatus: causeV5RefundStatus, prepareRefund: causeV5PrepareRefund, confirmRefund: causeV5ConfirmRefund,
  checkRefund: causeV5CheckRefund, cancelRefund: causeV5CancelRefund, takeReturn: causeV5TakeReturn };

/** One read per request, shared by the page and its preview. Null while SALAPI_CAUSE_V5 is off: nothing is read then. */
const readCause = cache(async (id: string): Promise<CauseV5PublicView | null> => {
  const route = causeV5RouteId(id);
  return route ? publicCauseV5(route.id) : null;
});

/** The server's clock, so the first client frame matches the markup. */
const serverNow = (): number => Date.now();

/** What the browser tab and a shared link say about `v5-<id>`. */
export async function causeV5Card(id: string): Promise<{ title: string; description: string | undefined; cover: string | null } | null> {
  const view = await readCause(id);
  return view && { title: view.title, description: view.summary || undefined, cover: view.photoUrl };
}

/** `/cause/v5-<id>`: the cause as donors see it. Its own organizer is offered the way to manage it. */
export default async function CauseV5Detail({ id, donate }: { id: string; donate: boolean }) {
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1" && causeV5RouteId(id)) {
    const { default: Preview } = await import("@/components/cause-v5/GivePreview");
    return <Preview />;
  }
  const view = await readCause(id);
  if (!view) notFound();
  if (donate) redirect(`/donate/${view.routeId}`);
  // The contract closes a year after a stop. A withdrawal that was stopped waits for its donors longer than that.
  const refunding = view.state === "Refunding" || view.state === "Frozen" || !!view.withdrawals?.some(out => out.stopped);
  const [viewer, status] = await Promise.all([currentWalletPublicKey().catch(() => null), refunding ? causeV5RefundStatus(view.routeId) : null]);
  return <DonorScreen key={view.routeId} view={view} isOwner={viewer === view.creator} now={serverNow()} refund={status ? { status, actions: REFUND } : undefined} />;
}
