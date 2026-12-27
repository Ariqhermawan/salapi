import "server-only";

import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { causeV5CancelRefund, causeV5CheckRefund, causeV5ConfirmRefund, causeV5PrepareRefund, causeV5RefundStatus, causeV5TakeReturn } from "@/app/cause-v5-refund-actions";
import { CauseUnread } from "@/components/CauseMissing";
import { CauseV5DetailScreen, CauseV5GivePreview } from "@/components/cause/CauseScreens";
import { causeV5RouteId } from "@/lib/cause-deployment";
import type { CauseV5RefundActions } from "@/lib/cause-v5-view";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { causeV5ToShow } from "@/lib/server/causeV5Views";
import { currentWalletPublicKey } from "@/lib/server/userWallet";

const REFUND: CauseV5RefundActions = { refundStatus: causeV5RefundStatus, prepareRefund: causeV5PrepareRefund, confirmRefund: causeV5ConfirmRefund,
  checkRefund: causeV5CheckRefund, cancelRefund: causeV5CancelRefund, takeReturn: causeV5TakeReturn };

/** One read per request, shared by the page and its preview. Null while SALAPI_CAUSE_V5 is off: nothing is read then. */
const readCause = cache(async (id: string) => {
  const route = causeV5RouteId(id);
  return route ? causeV5ToShow(route.id) : null;
});

/** The server's clock, so the first client frame matches the markup. */
const serverNow = (): number => Date.now();

/** What the browser tab and a shared link say about `v5-<id>`. */
export async function causeV5Card(id: string): Promise<{ title: string; description: string | undefined; cover: string | null } | null> {
  const view = await readCause(id);
  return view && view !== "unread" ? { title: view.title, description: view.summary || undefined, cover: view.photoUrl } : null;
}

/** `/cause/v5-<id>`: the cause as donors see it. Its own organizer is offered the way to manage it. */
export default async function CauseV5Detail({ id, donate }: { id: string; donate: boolean }) {
  const route = causeV5RouteId(id);
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1" && route) return <CauseV5GivePreview />;
  // An old link to Donate: that page reads the cause itself, so nothing is read here first.
  if (donate && route && causeV5Phase() !== "off") redirect(`/donate/${route.routeId}`);
  // The reader's own wallet is asked for beside the cause, not after it.
  const viewerRead = currentWalletPublicKey().catch(() => null), view = await readCause(id);
  if (!view) notFound();
  if (view === "unread") return <CauseUnread />;
  // The contract closes a year after a stop. A withdrawal that was stopped waits for its donors longer than that.
  const refunding = view.state === "Refunding" || view.state === "Frozen" || !!view.withdrawals?.some(out => out.stopped);
  const [viewer, status] = await Promise.all([viewerRead, refunding ? causeV5RefundStatus(view.routeId) : null]);
  return <CauseV5DetailScreen key={view.routeId} view={view} isOwner={viewer === view.creator} now={serverNow()} refund={status ? { status, actions: REFUND } : undefined} />;
}
