import { notFound, redirect } from "next/navigation";
import { myHandle } from "@/app/actions";
import { causeV5CancelGift, causeV5CheckGift, causeV5ConfirmGift, causeV5PendingGift, causeV5PrepareGift } from "@/app/cause-v5-gift-actions";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { causeV2DonateAmount, causeV2DonateAnonymous, causeV2DonatePath, causeV2DonateTyped } from "@/lib/cause-v2-route";
import type { CauseV5GiftActions, CauseV5PublicView } from "@/lib/cause-v5-view";
import { readAccountBalances } from "@/lib/server/accountSpending";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { causeV5ToDonate } from "@/lib/server/causeV5Views";
import { inTime } from "@/lib/server/early-read";
import { CauseUnread } from "@/components/CauseMissing";
import { CauseV5DonationScreen, CauseV5GivePreview } from "@/components/cause/CauseScreens";
import type { DonateCause } from "./DonateScreen";

const ACTIONS: CauseV5GiftActions = { prepareGift: causeV5PrepareGift, confirmGift: causeV5ConfirmGift, checkGift: causeV5CheckGift,
  pendingGift: causeV5PendingGift, cancelGift: causeV5CancelGift };
type Query = Record<string, string | string[] | undefined>;

const donateCauseOf = (view: CauseV5PublicView, now: number): DonateCause => ({
  routeId: view.routeId, title: view.title, photoUrl: view.photoUrl, creator: view.creator, organizer: view.page?.organizer ?? null, organizerFeeBps: view.organizerFeeBps,
  taking: view.state === "Paused" ? "paused" : view.state !== "Open" || view.deadlineAt <= now ? "closed" : view.held ? "held" : "open",
});

/** The server's clock. */
const serverNow = (): number => Date.now();

/** `/donate/v5-<n>` and its `/success`. Not found while SALAPI_CAUSE_V5 is off (causeV5ToDonate answers null). As on the
 *  live Donate, a guest signs in first and comes back, without waiting for the cause, and the screen's first reads start
 *  here beside the cause's. */
export default async function DonateRoute({ id, success = false, query }: { id: string; success?: boolean; query: Query }) {
  const route = causeV5RouteId(id);
  if (!route) notFound();
  const { routeId } = route;
  const amount = causeV2DonateAmount(typeof query.amount === "string" ? query.amount : undefined);
  const typed = causeV2DonateTyped(query.typed);
  const tx = typeof query.tx === "string" ? query.tx : "";
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") return <CauseV5GivePreview donate={{ amount, typed, tx }} />;
  const causeRead = causeV5ToDonate(route.id);
  const account = await readAccountWallet();
  if (!account.ok && account.code === "guest") {
    if (causeV5Phase() === "off") notFound();
    redirect(`/signin?${new URLSearchParams({ next: causeV2DonatePath(routeId, success ? "success" : "amount", { amount, typed, anonymous: causeV2DonateAnonymous(query.anon), tx }) })}`);
  }
  const initialReads = success ? null : { readAt: serverNow(), spending: readAccountBalances().catch(() => null), pending: account.ok ? causeV5PendingGift(routeId) : null,
    handle: account.ok ? myHandle().catch(() => null) : null };
  initialReads?.pending?.catch(() => {});
  const view = await causeRead;
  if (!view) notFound();
  if (view === "unread") return <CauseUnread readAt={serverNow()} />;
  // The donor's name is in the first paint when it is back in time (as on the live Donate, Ariq 22 Dec 2026).
  const donorHandle = await inTime(initialReads?.handle);
  return <CauseV5DonationScreen cause={donateCauseOf(view, serverNow())} actions={ACTIONS} initialAmount={amount} initialTyped={typed} transactionHash={tx}
    donor={account.ok ? account.address : ""} donorHandle={donorHandle} initialReads={initialReads} />;
}
