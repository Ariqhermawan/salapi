/**
 * A Cause v5 in the web version's Donate popup and Activity panel. No catalog lists one while SALAPI_CAUSE_V5 is `preview`,
 * and one hidden from the lists never is there, so both read the cause, its story and its latest gifts by id, from the
 * public answer its own page is drawn from.
 */
import { causeV5CatalogCause, fetchCauseV5 } from "./cause-v5-card.ts";
import type { CauseV5PublicView } from "./cause-v5-view.ts";
import { homePageCauses, HOME_TICKER_PER_CAUSE, parseHomeRecentDonations, type HomeCause, type HomePublicDonation } from "./home-campaigns.ts";
import type { QuickStoryRead } from "./web-quick-story.ts";

/** The popup's cause, its gifts and its story are asked one after another as it opens: one read answers them all. */
const KEPT_MS = 10_000;
let kept: { key: string; until: number; view: Promise<CauseV5PublicView | null> } | null = null;

/** `at`: the moment of a new gift (lib/ui/useLiveGiftAt.ts), read again past the kept answer. */
export function readWebCauseV5View(routeId: string, at: string): Promise<CauseV5PublicView | null> {
  const key = `${routeId}:${at}`, now = Date.now();
  if (kept?.key === key && now < kept.until) return kept.view;
  const view = fetchCauseV5(routeId, AbortSignal.timeout(20_000));
  kept = { key, until: now + KEPT_MS, view };
  // A failed read is asked again.
  void view.then(found => { if (!found && kept?.view === view) kept = null; });
  return view;
}

/** This device's clock in whole seconds, never behind the gifts it dates. */
export const causeV5Now = (view: CauseV5PublicView): string => String(Math.ceil(Math.max(Date.now(), ...(view.gifts ?? []).map(gift => gift.at)) / 1000));

/** The cause as the popup draws it, or null when it takes no gifts now (its page then says why) or could not be read.
 *  Reaching the goal does not close a Cause v5. */
export async function readWebCauseV5(routeId: string, at = ""): Promise<HomeCause | null> {
  const view = await readWebCauseV5View(routeId, at);
  const row = view && causeV5CatalogCause(view);
  try { return row ? homePageCauses([row], causeV5Now(view), "v5")[0] ?? null : null; } catch { return null; }
}

/** Its newest gifts (`rows`), under the same rules as every other cause's. Throws when they could not be read. */
export async function readWebCauseV5Gifts(routeId: string, at = "", rows = HOME_TICKER_PER_CAUSE): Promise<HomePublicDonation[]> {
  const view = await readWebCauseV5View(routeId, at);
  if (!view?.gifts) throw new Error("Recent donations unavailable");
  const recentDonors = view.gifts.map(gift => ({ id: gift.hash, amountStroops: gift.amountUnits, createdAt: String(Math.floor(gift.at / 1000)),
    display: gift.donor ? { kind: "public_handle", handle: gift.donor.replace(/^@/, ""), photoUrl: gift.donorPhotoUrl } : { kind: "anonymous" } }));
  return parseHomeRecentDonations({ ok: true, page: { now: causeV5Now(view), causes: [{ id: routeId.slice(3), recentDonors }] } }, [routeId], "v5", rows).get(routeId) ?? [];
}

/** Its story as its page shows it, or null when the page could not be read. */
export async function readWebCauseV5Story(routeId: string): Promise<QuickStoryRead | null> {
  const view = await readWebCauseV5View(routeId, "");
  return view?.page ? { story: view.page.story, beneficiary: null, title: view.title, organizerFeeBps: view.organizerFeeBps } : null;
}
