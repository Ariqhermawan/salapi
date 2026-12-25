import type { Metadata, ResolvingMetadata } from "next";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { resolveCampaignRouteId } from "@/lib/prototype-campaign-route";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import { causeV1DetailTab, type CauseV1DetailQuery } from "@/lib/cause-v1-route";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { publicCauseV1PublishedDetail } from "@/lib/server/causeCampaignV1";
import { publicCauseV2Detail, publicCauseV2Display } from "@/lib/server/causeCampaignV2";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { publicCauseV2Activity } from "@/lib/server/causeV2Activity";
import { CAUSE_V2_ACTIVITY_EMPTY } from "@/lib/cause-v2-activity";
import { publicCauseV2Reviews } from "@/lib/server/causeV2Reviews";
import { CAUSE_V2_REVIEWS_UNAVAILABLE } from "@/lib/cause-v2-reviews";
import { causeV2HarnessDetail, harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { causeDeployment, causeV2Route } from "@/lib/server/causeDeployments";
import { causeV2DonationsClosed } from "@/lib/server/legacyCauseV2";
import { usdcForUser, usdcRolloutPhase } from "@/lib/server/usdcRollout";
import { currentUserId } from "@/lib/server/userWallet";
import { causeV2LinkId, causeV2RouteId, isUsdcCauseRouteKey } from "@/lib/cause-deployment";
import { seedCauseText } from "@/lib/i18n/cause-seed-content";
import { LOCALE_COOKIE } from "@/lib/i18n/config";
import { isOptimizableMedia, optimizedMediaUrl } from "@/lib/ui/optimized-media";
import { CauseUnread } from "@/components/CauseMissing";
import { CauseV1DetailScreen, CauseV2DetailScreen, PrototypeCauseDetailScreen } from "@/components/cause/CauseScreens";

/**
 * One verified read per request, shared by the page and its title, keyed by the full route id [C2] so `v2-5` and `v3-5`
 * are never one entry. The dev/CI harness record (null in production) answers first, before the registry pin check
 * [C21]; every other `v2-N` / `v3-N` reads its own pinned deployment on Stellar, and an unpinned one is not found.
 */
const readCauseV2 = cache(async (routeId: string) => {
  const harness = causeV2HarnessDetail(routeId);
  if (harness) return harness;
  const route = causeV2Route(routeId);
  return route ? publicCauseV2Detail(route.id, { allowUnlisted: true, deployment: route.deployment })
    : { ok: false as const, error: "Cause v2 is not available." };
});

/** The cause's verified publication (photo, place, story): one read per request, shared by the page and its preview. */
const readCauseDisplay = cache(async (routeId: string, campaign: CauseV2Campaign, contractId: string) => {
  const harness = causeV2HarnessDetail(routeId);
  return harness ? harness.display : publicCauseV2Display(campaign, contractId);
});

/**
 * The tab and share preview name the cause as its page does (`Title · Salapi`): a seeded or illustrated cause in the
 * viewer's language (lib/i18n/cause-seed-content.ts, the overlay CauseV2DetailScreen draws), any other as on chain.
 * The preview shows the page's own photo: an illustrated disaster's cover, else the verified cover, small enough for a
 * chat (the optimizer's 1080 px copy). openGraph and twitter replace the layout's whole objects, so their site fields
 * are restated, and without a photo the logo cards (app/opengraph-image.png, app/twitter-image.png) carry over.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }, parent?: ResolvingMetadata): Promise<Metadata> {
  const { id } = await params;
  if (id.startsWith("v5-")) {
    const card = await (await import("@/app/cause/_lib/cause-v5-detail")).causeV5Card(id);
    return card ? shareCard(card, parent) : {};
  }
  const route = causeV2RouteId(id);
  if (!route) return {};
  const result = await readCauseV2(route.routeId).catch(() => null);
  if (!result?.ok) return {};
  const locale = (await cookies()).get(LOCALE_COOKIE)?.value;
  const text = seedCauseText({ routeId: causeV2LinkId(route.routeId) }, result.campaign.title, locale);
  const display = text?.cover ? undefined : await readCauseDisplay(route.routeId, result.campaign, result.contractId).catch(() => undefined);
  // A cause published without a summary is introduced by its story's first paragraph.
  const description = (text?.summary ?? result.campaign.summary) || display?.story?.split("\n")[0] || undefined;
  return shareCard({ title: text?.title ?? result.campaign.title, description, cover: text?.cover ?? display?.coverSrc }, parent);
}

async function shareCard({ title: name, description, cover }: { title: string; description?: string; cover?: string | null }, parent?: ResolvingMetadata): Promise<Metadata> {
  const title = `${name} · Salapi`;
  const shared = cover ? null : await parent;
  const photo = cover ? [{ url: isOptimizableMedia(cover) ? optimizedMediaUrl(cover, 1080) : cover, alt: name }] : null;
  return { title, description, openGraph: { type: "website", siteName: "Salapi", title, description, images: photo ?? shared?.openGraph?.images },
    twitter: { card: "summary_large_image", title, description, images: photo ?? shared?.twitter?.images } };
}

/** The server's clock in ledger seconds, so the first client frame of a countdown matches the markup. */
function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

export default async function CauseAliasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<CauseV1DetailQuery> }) {
  const { id } = await params;
  const { tab, donate, rate, report } = await searchParams;
  // Sample causes are a local-preview fixture: production shows no illustrative figures, rating or report as fact.
  if (isLocalPreview && (PROTOTYPE_CAUSES.some(cause => cause.id === id) || /^local-[0-9a-z-]+$/.test(id)))
    return <PrototypeCauseDetailScreen id={id} initialTab={tab === "proof" ? "Proof" : "Story"} />;
  // Cause v5 has a page of its own (_lib/cause-v5-detail.tsx).
  if (id.startsWith("v5-")) {
    const { default: CauseV5Detail } = await import("@/app/cause/_lib/cause-v5-detail");
    return <CauseV5Detail id={id} donate={donate === "1"} />;
  }
  const route = causeV2RouteId(id);
  if (route) {
    // Donate is its own route (Amount → Review → Success); the old deep link keeps working for Home and profiles.
    if (donate === "1") redirect(`/donate/${id}`);
    // The market quote does not depend on the cause: it is read beside the cause's Stellar record, not after it. It is
    // the same getMarketPrices() read (its own freshness rules), only started sooner; a not-found page just drops it.
    const marketRead = getMarketPrices();
    marketRead.catch(() => {});
    const result = await readCauseV2(route.routeId);
    if (!result.ok) return "unread" in result ? <CauseUnread /> : notFound();
    // Activity (donations and organizer updates) streams in after the page: its section shimmers meanwhile, and the
    // cover, story and figures do not wait for it.
    const activity = publicCauseV2Activity(result.contractId, result.campaign).catch(() => CAUSE_V2_ACTIVITY_EMPTY);
    // Donor reviews stream the same way (read only for a cause with on-chain ratings).
    const reviews = publicCauseV2Reviews(result.contractId, result.campaign).catch(() => CAUSE_V2_REVIEWS_UNAVAILABLE);
    const [display, market] = await Promise.all([readCauseDisplay(route.routeId, result.campaign, result.contractId), marketRead]);
    const initialTab = tab === "proof" ? "Proof" : tab === "activity" || tab === "comments" ? "Activity" : tab === "reviews" ? "Reviews" : "Story";
    // The cause's asset is its deployment's (`v3-` and `v4-` are USDC, also for the dev/CI harness twin): exact figures.
    const usdcCause = isUsdcCauseRouteKey(route.key);
    // [C17] Once USDC is the default an XLM Cause v2 cause shows the closed state in place of Donate, by the donate
    // route's own archive rule (lib/server/legacyCauseV2.ts); the harness cookie drives it in E2E [C21].
    const phase = (await harnessRolloutPhase()) ?? usdcRolloutPhase();
    const donationsClosed = causeV2DonationsClosed(causeV2Route(route.routeId)?.deployment ?? causeDeployment(route.key), phase);
    // Owner decision (7 Dec 2026): a viewer whose money is USDC sees an XLM cause's figures in dollars only, never XLM.
    // Per viewer, so this page stays dynamic [C8]; the session is read only in `preview`, where the owners list decides.
    const dollarsOnly = !usdcCause && phase !== "off"
      && usdcForUser(phase === "preview" ? await currentUserId().catch(() => null) : null, phase);
    return <CauseV2DetailScreen display={display} key={`${id}:${tab ?? "story"}`} initialReport={report === "1"} routeId={route.routeId} contractId={result.contractId}
      campaign={result.campaign} now={nowSeconds()} market={market.status === "unavailable" ? null : market} activity={activity} reviews={reviews} initialTab={initialTab}
      donationsClosed={donationsClosed} dollarsOnly={dollarsOnly} {...(usdcCause ? { asset: "USDC" as const } : {})} />;
  }
  if (id.startsWith("v1-")) {
    const result = await publicCauseV1PublishedDetail(id.slice(3));
    if (!result.ok) return result.unread ? <CauseUnread /> : notFound();
    const initialTab = causeV1DetailTab(tab);
    const market = await getMarketPrices();
    const initialDonate = donate === "1";
    const initialRate = rate === "1";
    const initialReport = report === "1";
    return <CauseV1DetailScreen key={`${id}:${initialTab}:${initialDonate}:${initialRate}:${initialReport}`} campaign={result.campaign} metadata={result.metadata}
      initialTab={initialTab} initialDonate={initialDonate} initialRate={initialRate} initialReport={initialReport}
      xlmPriceUsd={market.status === "unavailable" ? null : market.assets.xlm.prices.usd} />;
  }
  const campaignId = resolveCampaignRouteId(id, isLocalPreview);
  if (campaignId) redirect(`/campaigns?id=${encodeURIComponent(campaignId)}`);
  // A link that points at no cause gets the in-app "This cause doesn't exist" (./not-found.tsx).
  notFound();
}
