/**
 * A Cause v5 cause as the row every cause card already draws. While SALAPI_CAUSE_V5 is `preview` no catalog lists one (and
 * one hidden from the lists never is in them), so a saved cause, the web Donate popup and the web Activity read it by its
 * id from the public API, which is open to anyone with its link.
 */
import { causeV5RouteId } from "./cause-deployment.ts";
import type { CauseV2Activity } from "./cause-v2-activity.ts";
import type { CauseV2CatalogCause } from "./cause-v2-catalog.ts";
import type { CauseV5PublicView, CauseV5State } from "./cause-v5-view.ts";

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** `v5-N` as donors see it, or null: the switch is off, there is no such cause, or it could not be read. */
export async function fetchCauseV5(routeId: string, signal: AbortSignal): Promise<CauseV5PublicView | null> {
  const route = causeV5RouteId(routeId);
  if (!route) return null;
  try {
    const response = await fetch(`/api/public/cause-campaign-v5/${route.id}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
    });
    const body: unknown = response.ok ? await response.json() : null;
    return object(body) && body.ok === true && object(body.cause) && body.cause.routeId === route.routeId ? body.cause as CauseV5PublicView : null;
  } catch { return null; }
}

/** Its state in the words the cards know: donors can take back what is left once refunds opened, until nothing is. */
export const causeV5CardState = (state: CauseV5State, pool: bigint): CauseV2CatalogCause["state"] =>
  state === "Open" || state === "Paused" ? "Funding" : state === "Refunding" && pool > 0n ? "Refundable" : "Closed";

/** The catalog row, as the server's own v5 catalog writes it (lib/server/causeV5Lists.ts): raised is what donors gave, its
 *  fees come off later. `id` is the bare campaign id. Null when the cause's page or its cover could not be read. */
export function causeV5CatalogCause(view: CauseV5PublicView): CauseV2CatalogCause | null {
  const route = causeV5RouteId(view.routeId), { page } = view;
  if (!route || !page?.photos.length) return null;
  const seconds = (ms: number) => String(Math.floor(ms / 1000));
  return { id: route.id.toString(), title: view.title, category: view.category, summary: view.summary, creatorWallet: view.creator, creatorUsername: page.organizer,
    location: page.location, coverSrc: page.photos[0], media: page.photos.map((url, index) => ({ url, type: "image", sha256: "", cover: index === 0 })),
    createdAt: seconds(view.createdAt), fundingDeadline: seconds(view.deadlineAt), goal: view.goalUnits, goalUsdCents: null,
    total: view.donatedUnits, netTotal: view.donatedUnits, state: causeV5CardState(view.state, BigInt(view.poolUnits)),
    paused: view.state === "Paused", donorCount: view.donorCount, recentDonorCount: null, recurring: false };
}

/** Its gifts as a cause's Activity lists them (components/cause/CauseActivityFeed.tsx). An organizer writes no updates on a
 *  Cause v5: its withdrawals and photos are its news (components/cause-v5/MoneyWent.tsx). */
export function causeV5Activity({ gifts }: CauseV5PublicView): CauseV2Activity {
  return { donations: (gifts ?? []).map(gift => ({ id: gift.hash, donor: gift.donor, donorPhotoUrl: gift.donorPhotoUrl ?? undefined, grossStroops: gift.amountUnits,
    amountUsd: null, confirmedAt: new Date(gift.at).toISOString(), transactionHash: gift.hash })), donationsAvailable: gifts !== null, updates: [], updatesAvailable: true };
}
