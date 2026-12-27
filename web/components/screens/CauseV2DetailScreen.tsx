"use client";

import {
  RiArrowRightSLine, RiBookmarkFill, RiBookmarkLine, RiFlagLine, RiInformationFill, RiMoreFill, RiPauseFill, RiPlayFill, RiSettings3Line,
  RiShareLine, RiStarFill, RiStarLine,
} from "@remixicon/react";
import { createPortal } from "react-dom";
import Link from "next/link";
import FloatingCauseHeader, { CausePageTitle } from "@/components/ui/FloatingCauseHeader";
import CauseOrganizerRow from "@/components/ui/CauseOrganizerRow";
import { CauseFeeRow, CauseOrganizerCard } from "@/components/cause/CauseFacts";
import { memo, Suspense, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { causeFeeClaimStatus, causeHeldFeeStroops, type CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { MarketPriceResult } from "@/lib/market-prices";
import { estimateUsdc } from "@/lib/market-prices";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { causeAmountDisplay } from "@/lib/ui/cause-amounts";
import { isReturnNavigation } from "@/lib/ui/app-navigation";
import { formatUsdcList } from "@/lib/usdc-money";
import { categorySlug } from "@/lib/donate-catalog";
import { drawCausePoster } from "@/lib/cause-poster";
import {
  CAUSE_STATUS_TONE, type StatusLine, causeStoryStart, causeV2Finished, causeV2FundingOpen, causeV2PayoutSteps, causeV2ProgressPercent, causeV2Reach,
  causeV2ProofDue, causeV2ReleasedStroops, causeV2StageViews, causeV2StatusLine, causeV2StatusWord, causeV2StoryText, type CauseBeneficiaryProof,
} from "@/lib/cause-v2-view";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { causeV2CheckOperation, causeV2ConfirmRating, causeV2IsOrganizer, causeV2PrepareRating,
  causeV2ReadPendingOperation, causeV2ReadRatingStatus } from "@/app/cause-v2-actions";
import { causeV2ReadReviewOpening, causeV2SaveReview } from "@/app/cause-v2-review-actions";
import {
  CAUSE_V2_REVIEW_ERRORS, CAUSE_V2_REVIEW_MAX, CAUSE_V2_REVIEWS_UNAVAILABLE, causeV2ReviewFinal, causeV2ReviewProblem, causeV2ReviewText,
  parseCauseV2ReviewsRead, type CauseV2ReviewProblem, type CauseV2ReviewsRead,
} from "@/lib/cause-v2-reviews";
import { openPasskeyApproval, passkeyApprovalMessage, usePasskeyCustody } from "@/lib/passkey-approval";
import { useGoBack } from "@/lib/ui/useGoBack";
import CauseActivityFeed from "@/components/cause/CauseActivityFeed";
import CauseProofOfDelivery from "@/components/cause/CauseProofOfDelivery";
import CausePayoutLink from "@/components/cause/CausePayoutLink";
import CauseBudget from "@/components/cause/CauseBudget";
import CauseDonorComments from "@/components/cause/CauseDonorComments";
import CausePartnerCard from "@/components/cause/CausePartner";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { CAUSE_V2_ACTIVITY_EMPTY, type CauseV2Activity } from "@/lib/cause-v2-activity";
import type { CauseBudgetLine } from "@/lib/cause-budget";
import type { CausePartner } from "@/lib/cause-partner";
import { causeApiNamespace, causeGoalMetStillOpen, causeRaisedUnits, causeStorageId, causeV2LinkId, causeV2RouteId } from "@/lib/cause-deployment";
import CausePosterSheet from "@/components/cause/CausePosterSheet";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { localizeSeedCampaign } from "@/lib/i18n/cause-seed-content";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { CauseGallery, CauseSheet, CauseToast, LastDayClock, LocalDate, useAppFrame, useCauseToast } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { useSavedCauses } from "@/lib/ui/useSavedCauses";
import { legacyXlmClosedCopy } from "@/lib/i18n/legacy-xlm-donations";
import { CauseV1ReportSheet, submitCauseV1Report } from "./CauseV1DetailScreen";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { keepCauseCard, shownCover } from "@/lib/ui/cause-card-handoff";
import { useNewest } from "@/lib/ui/useNewReads";
import { connectionAllowsExtras } from "@/lib/ui/screen-settled";
import { loadDonateScreen } from "@/components/cause/CauseScreens";
import styles from "@/components/cause/CauseSource.module.css";
import { Guarded } from "@/components/PressGuard";
import { ShowcaseAidGroups, ShowcaseHero, ShowcaseNews, ShowcasePhotos, ShowcaseStoryNote } from "@/components/vault/DisasterShowcase";
import { disasterShowcase } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { failureSentence } from "@/lib/spend-check";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";

const RATING_WORDS = ["", "Poor", "Below what was promised", "Fine", "Good", "Delivered as promised"] as const;
const REVIEW_PROBLEM = {
  empty: "Comments need visible text.", long: "Comments can be up to 280 characters.", link: "Comments can't include links.",
  markup: "Comments can't include HTML.",
} as const satisfies Record<CauseV2ReviewProblem, string>;
/** Save outcomes after which trying again cannot help (lib/cause-v2-reviews.ts `causeV2ReviewFinal`): said once, no retry. */
const REVIEW_FINAL = {
  not_rater: "Only the donor who sent this rating can add a comment to it.",
  expired: "Comments can be added within 24 hours of a rating.",
  exists: "This rating already has a comment. Comments can't be changed.",
  guest: "Sign in with the account that rated to add a comment.",
} as const;

type Tab = "Activity" | "Proof" | "Reviews";
export type CauseV2Display = {
  place: string; coverSrc: string; story?: string;
  /** Beneficiary proof from Create step 2: published public photos (JPEG) and at most one video. */
  beneficiaryProofs?: CauseBeneficiaryProof[];
  media?: Array<{ url: string; type: string; cover: boolean }>;
  goalUsdCents?: number | null; organizerUsername?: string | null;
  /** The organizer's public photo URL (null: initials), read with the page. */
  organizerPhotoUrl?: string | null;
  /** An admin holds the cause: no gift and no payout. Absent when it does not, or when that could not be read. */
  held?: true;
  /** K13: the organizer's budget from Create, [] or absent when they set none. */
  budget?: CauseBudgetLine[];
  /** K7: the partner NGO the organizer named in Create; null or absent when they named none. */
  partner?: CausePartner | null;
};

/** The cause as Stellar has it now, from the public answer for one cause. Null for anything else. */
async function readCampaign(routeId: string, contractId: string, signal: AbortSignal): Promise<CauseV2Campaign | null> {
  const route = causeV2RouteId(routeId);
  const response = route && await fetch(`/api/public/${causeApiNamespace(route.key)}/${route.id}`, { credentials: "same-origin", redirect: "error", signal, headers: { Accept: "application/json" } });
  const answer = response && response.ok ? await response.json() as { ok?: unknown; contractId?: unknown; campaign?: CauseV2Campaign; held?: unknown } : null;
  if (answer?.ok !== true || answer.contractId !== contractId || answer.campaign?.id !== String(route?.id)) return null;
  // Held by an admin since the page was fetched: it takes no gift, as in the lists (lib/server/causeControls.ts listedPage).
  return answer.held === true ? { ...answer.campaign, paused: true } : answer.campaign;
}

/**
 * Figma v4.2 · 27 Cause page for a verified Cause v2 record (prototype `Campaign27` + `CauseParts`): cover with its
 * category chips, thumbnails, title, organizer, figures, the story, then the Activity | Proof switch (Reviews once
 * finished). Donate opens the separate Amount → Review → Success routes under `/donate/<routeId>`. `routeId` names the
 * cause in full (`v2-5`, `v3-5`): every action, link, saved id and storage key carries it, never the bare number [C2].
 */
export default function CauseV2DetailScreen({ routeId: routeIdProp, contractId, campaign: given, display: recordDisplay, now, market = null, initialTab = "Activity",
  initialReport = false, feedbackEntry = false, activity = CAUSE_V2_ACTIVITY_EMPTY, reviews = CAUSE_V2_REVIEWS_UNAVAILABLE, asset = "XLM", donationsClosed = false,
  dollarsOnly = false }: {
  routeId: string; contractId: string; campaign: CauseV2Campaign; display?: CauseV2Display; now: string; market?: MarketPriceResult | null;
  initialTab?: Tab | "Story"; initialReport?: boolean; feedbackEntry?: boolean;
  /** Confirmed donations (Anonymous unless opted in) and organizer updates, read on the server beside the campaign. A
   *  promise streams in after the page: the Activity section shimmers until it arrives, nothing else waits for it. */
  activity?: CauseV2Activity | PromiseLike<CauseV2Activity>;
  /** Donor reviews (each app-confirmed rating with its optional comment, lib/cause-v2-reviews.ts), streamed like
   *  Activity. Unavailable keeps the on-chain rating totals per stage. */
  reviews?: CauseV2ReviewsRead | PromiseLike<CauseV2ReviewsRead>;
  /** The cause's asset, from its deployment. A USDC cause's figures are exact (toward zero), never an XLM estimate. */
  asset?: "XLM" | "USDC";
  /** [C17] Set by the server once USDC is the default, for an XLM Cause v2 cause only (lib/server/legacyCauseV2.ts): a
   *  closed state replaces Donate. False while the rollout is off or in preview, and always for a v3 cause. */
  donationsClosed?: boolean;
  /** Set by the server for an XLM cause whose viewer's money is USDC (usdcForUser: a preview owner, everyone in
   *  `default`). Owner decision (7 Dec 2026): that viewer sees XLM only as the network fee, so every figure here is the
   *  "≈ $" market estimate, or "Value unavailable" without a quote, never the XLM. False keeps today's display. */
  dollarsOnly?: boolean;
}) {
  const router = useRouter();
  // The web version (owner, 16 Dec 2026): on a computer the page reads in two columns (CauseSource.module.css).
  const web = useWebView();
  // On a computer in the web version the Save, Share and Donate bar sits inside the raised card (owner, 16 Dec 2026: "donate
  // itu menyatu saja" with that card); everywhere else it floats over the bottom of the screen.
  const barInCard = useWebLayoutShown();
  const [refreshing, startRefresh] = useTransition();
  const t = useCauseCopy();
  const locale = useCauseLocale();
  // A seeded example cause reads in the viewer's language (title, story, place, stages); any other cause as written.
  const recordCampaign = useNewest(given, Number(now) * 1000, signal => readCampaign(causeV2LinkId(routeIdProp), contractId, signal));
  const { campaign, display } = useMemo(() => localizeSeedCampaign(causeV2LinkId(routeIdProp), recordCampaign, recordDisplay, locale),
    [routeIdProp, recordCampaign, recordDisplay, locale]);
  // Row I (owner, 13 Dec 2026): an illustrated disaster shows its clip, photos, news and aid groups (lib/disaster-showcase.ts).
  const showcase = disasterShowcase({ routeId: causeV2LinkId(routeIdProp) }, recordCampaign.title);
  const vaultCopy = useMemo(() => disasterVaultCopy(locale), [locale]);
  const back = useGoBack("/causes");
  const frame = useAppFrame();
  const toast = useCauseToast();
  // Refresh re-reads the verified campaign and its Activity on the server; the toast follows the new data.
  const refreshAsked = useRef(false);
  const refreshActivity = useCallback(() => { refreshAsked.current = true; startRefresh(() => router.refresh()); }, [router]);
  useEffect(() => {
    if (refreshing || !refreshAsked.current) return;
    refreshAsked.current = false;
    toast.show(t("Activity is up to date"));
  }, [refreshing, toast, t]);
  const finished = causeV2Finished(campaign, now);
  // Reviews is a tab once the cause is finished, and always while it holds donor ratings, so a review link from an
  // organizer profile (`?tab=reviews`) lands where the review is shown.
  const reviewsTab = finished || campaign.stages.some(stage => stage.ratingsCount > 0);
  const fundingOpen = causeV2FundingOpen(campaign, now);
  // [C17] An archived XLM cause still in funding takes no new gift: the standing block below replaces Donate (the donate
  // route and the server refuse too). Refunds, proof, ratings and payouts are unchanged.
  const donationOpen = fundingOpen && !donationsClosed;
  const closedCopy = fundingOpen && donationsClosed ? legacyXlmClosedCopy(locale) : null;
  const asked = initialTab === "Story" ? null : initialTab;
  const openReviews = feedbackEntry && reviewsTab;
  const [tab, setTab] = useState<Tab>(openReviews ? "Reviews" : asked === "Reviews" && !reviewsTab ? "Activity" : asked ?? "Activity");
  const tabsRef = useRef<HTMLDivElement>(null);
  const toTabs = openReviews || !!asked;
  // On a computer the tabs already sit in the right column, so the page only moves if they are out of view.
  // A link to a tab stays at the tabs while the comments and photos above them come in, until the reader touches the page
  // (10 s at most). After Back or a reload the reader's own place wins.
  useLayoutEffect(() => {
    const main = document.getElementById("app-content");
    if (!toTabs || !main?.firstElementChild) return;
    const hold = () => {
      if (isReturnNavigation()) stop();
      else tabsRef.current?.scrollIntoView({ block: web ? "nearest" : "start", behavior: "instant" });
    };
    // AppScrollReset starts every new screen at the top, sometimes a moment after this.
    const reset = () => { if (main.scrollTop === 0) hold(); };
    const touches = ["wheel", "touchstart", "pointerdown", "keydown", "focusin"];
    const grown = new ResizeObserver(hold);
    const timer = window.setTimeout(stop, 10_000);
    function stop() {
      grown.disconnect(); window.clearTimeout(timer); main!.removeEventListener("scroll", reset);
      touches.forEach(touch => window.removeEventListener(touch, stop));
    }
    grown.observe(main.firstElementChild);
    main.addEventListener("scroll", reset, { passive: true });
    touches.forEach(touch => window.addEventListener(touch, stop, { passive: true }));
    hold();
    return stop;
  }, [toTabs, web]);

  const [photo, setPhoto] = useState<number | null>(null);
  // The cover's photos play as a story (owner, 16 Dec 2026): a new one every 5 s, looping. A swipe moves it; the pause
  // button and the open gallery hold it; reduced motion keeps it still. `far` mounts each photo one step before it shows
  // (the last one too, for a swipe back from the first), but none before the cover is in: together they took the line from
  // it (about 1 s on slow 4G). `loaded` holds the photos that are in, so the bar also waits for the next one.
  const [slide, setSlide] = useState({ at: 0, far: 0 });
  const [storyPaused, setStoryPaused] = useState(false);
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(new Set());
  const photoIn = useCallback((index: number) => setLoaded(current => current.has(index) ? current : new Set([...current, index])), []);
  // A cover that loaded before React started fires no load event here.
  const coverRef = useCallback((image: HTMLImageElement | null) => { if (image?.complete) photoIn(0); }, [photoIn]);
  const swipeFrom = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const [proofPhoto, setProofPhoto] = useState<number | null>(null);
  // Bookmarks belong to the signed-in account; a guest's tap goes to sign-in and comes back (useSavedCauses).
  const savedCauses = useSavedCauses(true);
  const [options, setOptions] = useState(false);
  const openedOptions = useRef(false);
  const [sharing, setSharing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportChecking, setReportChecking] = useState(false);
  const [reportAccessError, setReportAccessError] = useState("");
  const [info, setInfo] = useState<"confirmed" | "escrow" | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [more, setMore] = useState(false);
  const [canRate, setCanRate] = useState(false);
  const [rating, setRating] = useState(false);
  usePasskeyCustody(rating);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState("");
  const [pendingRating, setPendingRating] = useState<{ hash: string; link: string } | null>(null);
  // The optional comment goes with the rating (prototype RatingSheet). It is stored only once the rating is confirmed
  // on Stellar; a failed save keeps the sheet open on the confirmed rating's hash so it can be tried again.
  const [ratingComment, setRatingComment] = useState("");
  const [commentRetry, setCommentRetry] = useState<string | null>(null);
  // The rater's own confirmed rating that can still take a comment (within 24 hours), read from the server, so the
  // offer survives a reload; `commentFresh` marks a sheet opened from it rather than after a failed save.
  const [reviewOpening, setReviewOpening] = useState<{ transactionHash: string; expiresAt: string } | null>(null);
  const [commentFresh, setCommentFresh] = useState(false);
  const handledInitialReport = useRef(false);
  const routeId = causeV2LinkId(routeIdProp);
  const namespace = causeApiNamespace(causeV2RouteId(routeId)?.key ?? "v2");
  const savedId = routeId;
  const saved = savedCauses.ids.includes(savedId);

  const media = useMemo(() => {
    const images = (display?.media ?? []).filter(item => item.type === "image" && typeof item.url === "string");
    const cover = images.find(item => item.cover)?.url ?? display?.coverSrc;
    // The cause's one video from Create step 3 comes after the photos; it is never the cover (owner decision 9 Dec 2026).
    const video = (display?.media ?? []).find(item => item.type === "video" && typeof item.url === "string")?.url;
    return { cover, photos: cover ? [cover, ...images.filter(item => item.url !== cover).map(item => item.url)] : images.map(item => item.url), video };
  }, [display?.media, display?.coverSrc]);
  // The tapped card's photo stays behind the cover until the cover is in. Read once: the page keeps its own card below.
  const [shown] = useState(() => shownCover(savedId));
  // Donate's loading frame draws this card at once (owner decision 5), the same cover and organizer Donate shows.
  const organizerName = display?.organizerUsername ? `@${display.organizerUsername}` : `${campaign.config.creator.slice(0, 6)}…${campaign.config.creator.slice(-4)}`;
  useEffect(() => { keepCauseCard(savedId, { title: campaign.title, cover: media.cover ?? null, organizer: organizerName }); },
    [savedId, campaign.title, media.cover, organizerName]);
  // The organizer turned donations off, or Salapi holds the cause (lib/server/causeControls.ts): nothing is given either way.
  const held = display?.held === true, paused = donationOpen && (campaign.paused || held), canDonate = donationOpen && !paused;
  useEffect(() => { if (canDonate && connectionAllowsExtras()) loadDonateScreen(savedId); }, [canDonate, savedId]);
  const thumbs = media.cover ? media.photos.slice(1) : media.photos;
  const mediaTotal = media.photos.length + (media.video ? 1 : 0);
  const proofPhotos = (display?.beneficiaryProofs ?? []).filter(item => item.mimeType.startsWith("image/")).map(item => item.url);
  const proofVideos = (display?.beneficiaryProofs ?? []).filter(item => item.mimeType.startsWith("video/"));
  const first = media.cover ? 1 : 0;
  const storyCount = media.photos.length;
  const storyOn = !showcase && Boolean(media.cover) && storyCount > 1;
  const storyAt = slide.at < storyCount ? slide.at : 0;
  const storyGo = (step: number) => setSlide(current => {
    const at = ((current.at < storyCount ? current.at : 0) + step + storyCount) % storyCount;
    return { at, far: Math.max(current.far, at) };
  });
  // The story alone, as prototype `CauseStory` shows a cause made in Create: the on-chain summary is its first 280
  // bytes, not a line of its own, so it is not repeated above it.
  const story = causeV2StoryText(display?.story, campaign.summary);
  const storyStart = causeStoryStart(story);
  const storyBody = !more && storyStart || story;
  const usdcCause = asset === "USDC";
  const amounts = causeAmountDisplay({ total: campaign.total, goal: campaign.goal, goalUsdCents: display?.goalUsdCents ?? null,
    ...(usdcCause ? { asset: "USDC" as const } : {}) }, market);
  const usdc = useCallback((stroops: string) => {
    // USDC units are dollars exactly: the list figure ("10.00", "< 0.01"), with no quote.
    if (usdcCause) return formatUsdcList(stroops).replace("$", "");
    // Nothing is $0.00 at any price, so a USDC viewer reads "0.00" even without a quote.
    if (dollarsOnly && /^0+$/.test(stroops)) return "0.00";
    const estimate = market ? estimateUsdc(stroops, market) : null;
    return estimate === null ? null : estimate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, [market, usdcCause, dollarsOnly]);
  // An XLM cause for a USDC viewer never falls back to its XLM: "Value unavailable" while no quote is at hand.
  const xlmHidden = dollarsOnly && !usdcCause;
  const noValue = t("Value unavailable");
  const amountWords = useCallback((stroops: string) => {
    const value = usdc(stroops);
    return value === null ? xlmHidden ? noValue : `${formatXlmDisplay(stroops)} XLM` : `${xlmHidden ? "≈ " : ""}${value} USDC`;
  }, [usdc, xlmHidden, noValue]);
  /** An amount in a line of text: "$400.82", or an XLM cause's estimate, "Value unavailable" or XLM. */
  const lineAmount = (stroops: string) => usdcCause ? formatUsdcList(stroops)
    : usdc(stroops) ? `${xlmHidden ? "≈ " : ""}$${usdc(stroops)}` : xlmHidden ? noValue : `${formatXlmDisplay(stroops)} XLM`;
  const raisedUnits = causeRaisedUnits(campaign);
  const raisedFigure = usdc(raisedUnits);
  // A USDC viewer's goal for an XLM cause with no USD goal of its own: the same market estimate as its raised figure.
  const goalFigure = xlmHidden && amounts.targetCents === 0 && BigInt(campaign.goal) > 0n ? amountWords(campaign.goal) : null;
  const progress = causeV2ProgressPercent(campaign);
  const reach = causeV2Reach(campaign, now);
  const status = causeV2StatusWord(campaign, now);
  const released = causeV2ReleasedStroops(campaign);
  // K14: an organizer fee not claimed yet is still in the contract, so donors see it as held.
  const escrow = (BigInt(campaign.escrow) + causeHeldFeeStroops(campaign)).toString();
  const proofDue = causeV2ProofDue(campaign);
  const standing = causeV2StatusLine(campaign, now, { escrow: amountWords(escrow), released: amountWords(released) });
  const categories = [campaign.category];
  const organizerFee = campaign.stages.reduce((sum, stage) => sum + BigInt(stage.organizerFee), 0n).toString();
  // K14: on the split-claims contract donors see whether the organizer has taken their fee yet, and when.
  const feeClaim = causeFeeClaimStatus(campaign);
  const ratingTotals = campaign.stages.reduce((sum, stage) => ({ count: sum.count + stage.ratingsCount, total: sum.total + stage.ratingsSum }), { count: 0, total: 0 });
  const ratingAverage = ratingTotals.count ? (ratingTotals.total / ratingTotals.count).toFixed(1) : "";

  useEffect(() => {
    if (ratingTotals.count === 0) return;
    let cancelled = false;
    void causeV2ReadReviewOpening(contractId, campaign.id).then(result => {
      if (!cancelled) setReviewOpening(result.ok && result.opening && Date.parse(result.opening.expiresAt) > Date.now() ? result.opening : null);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [contractId, campaign.id, ratingTotals.count]);

  useEffect(() => {
    let cancelled = false;
    void causeV2IsOrganizer(routeId).then(result => { if (!cancelled) setIsOwner(result.ok && result.owner); });
    return () => { cancelled = true; };
  }, [routeId]);

  // A donor is asked to rate once the proof is in review (prototype comment 76): the sheet opens by itself once, and
  // stays one tap away under Proof and in the options. Only a wallet that gave to this stage may rate it.
  useEffect(() => {
    if (campaign.state !== "InReview") return;
    let cancelled = false;
    void causeV2ReadRatingStatus(routeId).then(result => { if (!cancelled) setCanRate(result.ok && result.eligible); });
    void causeV2ReadPendingOperation(routeId, "rate").then(result => {
      if (!cancelled && result.ok && result.pending) setPendingRating({ hash: result.pending.transactionHash, link: result.pending.link });
    });
    return () => { cancelled = true; };
  }, [routeId, campaign.state, contractId]);
  const rateable = canRate && !isOwner;
  useEffect(() => {
    if (!rateable || initialReport) return;
    const timer = window.setTimeout(() => { if (!openedOptions.current) setRating(true); }, 600);
    return () => window.clearTimeout(timer);
  }, [rateable, initialReport]);

  const openReport = useCallback(async (returning = false) => {
    setReportChecking(true);
    setReportAccessError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error(t("Sign-in status could not be verified. Try opening the report again."));
      const next = new URLSearchParams(window.location.search);
      if (!auth.signedIn) {
        next.set("report", "1");
        const signIn = `/signin?next=${encodeURIComponent(`${window.location.pathname}?${next}`)}`;
        if (returning) router.replace(signIn);
        else router.push(signIn);
        return;
      }
      setOptions(false);
      setReportOpen(true);
      next.delete("report");
      window.history.replaceState(null, "", `${window.location.pathname}${next.size ? `?${next}` : ""}`);
    } catch (error) {
      setReportAccessError(failureSentence(error, t("The report form could not be opened.")));
      setOptions(true);
    } finally { setReportChecking(false); }
  }, [router, t]);

  useEffect(() => {
    if (!initialReport || handledInitialReport.current) return;
    handledInitialReport.current = true;
    void openReport(true);
  }, [initialReport, openReport]);

  async function toggleSaved() {
    const result = await savedCauses.toggle(savedId);
    if (result === "saved") toast.show(t("Saved. It is in Profile, Saved causes"));
    else if (result === "removed") toast.show(t("Removed from saved"));
    else if (result === "unverified") toast.show(t("Verify your account email to save causes."));
    else if (result === "error") toast.show(t("Saved causes could not be updated. Try again."));
  }

  /** The comment as it would be stored, or an error to show before anything is sent. Empty means no comment. */
  function checkedComment(): { text: string } | { error: string } {
    const text = causeV2ReviewText(ratingComment);
    // Typed, but only invisible characters: refused, never sent as "no comment".
    if (!text) return /\S/.test(ratingComment) ? { error: t(REVIEW_PROBLEM.empty) } : { text };
    const problem = causeV2ReviewProblem(text);
    return problem ? { error: t(REVIEW_PROBLEM[problem]) } : { text };
  }

  function closeRated(message: string = t("Thanks for rating")) {
    setRating(false); setCanRate(false); setCommentRetry(null); setCommentFresh(false); setRatingComment(""); setRatingError("");
    toast.show(message);
    router.refresh();
  }

  /**
   * After the rating is confirmed: store its comment, if any, then close. A transient failure (still confirming, or
   * unavailable) keeps the sheet open to try again; a final one (not the rater, window over, already written, signed
   * out) is said once and the sheet closes, with no retry offered.
   */
  async function finishRating(hash: string) {
    const comment = checkedComment();
    const keepOpen = (error: string) => {
      setCanRate(false); setPendingRating(null); setCommentRetry(hash); setRatingError(error);
      router.refresh();
    };
    if ("error" in comment) return keepOpen(comment.error);
    if (comment.text) {
      const saved = await causeV2SaveReview(hash, comment.text).catch(() => null);
      if (saved && !saved.ok && causeV2ReviewFinal(saved.code)) {
        setReviewOpening(null);
        return closeRated(t(REVIEW_FINAL[saved.code as keyof typeof REVIEW_FINAL]));
      }
      if (saved && !saved.ok && saved.code === "invalid") {
        const problem = (Object.keys(CAUSE_V2_REVIEW_ERRORS) as CauseV2ReviewProblem[]).find(key => CAUSE_V2_REVIEW_ERRORS[key] === saved.error);
        return keepOpen(t(REVIEW_PROBLEM[problem ?? "empty"]));
      }
      if (!saved || !saved.ok) return keepOpen(t("Your comment could not be saved right now. Try again."));
      setReviewOpening(null);
    }
    closeRated();
  }

  async function retryComment() {
    if (!commentRetry || ratingBusy) return;
    const comment = checkedComment();
    if ("error" in comment) { setRatingError(comment.error); return; }
    if (!comment.text) { setRatingError(t(REVIEW_PROBLEM.empty)); return; }
    setRatingBusy(true); setRatingError("");
    try { await finishRating(commentRetry); } finally { setRatingBusy(false); }
  }

  /** Close the rating sheet. After a confirmed rating it thanks the donor once; a sheet opened only to add a comment
   *  just closes (the offer stays while the window is open). */
  function closeSheet() {
    if (ratingBusy) return;
    if (commentRetry && !commentFresh) return closeRated();
    setRating(false); setCommentRetry(null); setCommentFresh(false); setRatingError("");
  }

  /** Open the sheet on the rater's own rating that can still take a comment (after a reload, within 24 hours). */
  function openComment() {
    if (!reviewOpening) return;
    setRatingComment(""); setRatingError(""); setCommentFresh(true); setCommentRetry(reviewOpening.transactionHash); setRating(true);
  }

  async function sendRating() {
    if (ratingBusy) return;
    const comment = checkedComment();
    if ("error" in comment) { setRatingError(comment.error); return; }
    // A passkey wallet approves in a window opened by this tap, pointed at the rating once it is prepared.
    const passkey = openPasskeyApproval();
    setRatingBusy(true); setRatingError("");
    let approving = false;
    try {
      const prepared = await causeV2PrepareRating(routeId, ratingStars);
      if (!prepared.ok) { setRatingError(prepared.error); return; }
      if (passkey) {
        approving = true;
        const outcome = await passkey.approve(prepared.intentId).wait();
        if (outcome !== "signed") { setRatingError(passkeyApprovalMessage(outcome)); return; }
      }
      const result = await causeV2ConfirmRating(prepared.intentId);
      if (!result.ok) {
        const pending = "pending" in result && result.pending && typeof result.hash === "string";
        if (pending) setPendingRating({ hash: String(result.hash), link: "link" in result && typeof result.link === "string" ? result.link : "" });
        setRatingError(pending ? t("Your rating is still confirming on Stellar. Check its status before rating again.") : result.error);
        return;
      }
      await finishRating(result.hash);
    } finally { if (!approving) passkey?.close(); setRatingBusy(false); }
  }

  async function checkRating() {
    if (!pendingRating || ratingBusy) return;
    setRatingBusy(true);
    try {
      const result = await causeV2CheckOperation(pendingRating.hash);
      if (result.ok) { const hash = pendingRating.hash; setPendingRating(null); await finishRating(hash); }
      else if (!("pending" in result && result.pending)) { setPendingRating(null); setRatingError(result.error); }
      else setRatingError(t("Your rating is still confirming on Stellar. Check its status before rating again."));
    } finally { setRatingBusy(false); }
  }

  const go = (to: string) => { setOptions(false); router.push(to); };
  const link = typeof window === "undefined" ? `/cause/${savedId}` : `${window.location.origin}/cause/${savedId}`;
  const goalMet = canDonate && causeGoalMetStillOpen({ ...campaign, id: routeId });
  // The picture has a full bar then too, so it says the cause is still open.
  const reachNote = [goalMet ? causesCopy(locale, "Goal met, still open") : "", reach.donors > 0 ? (reach.donors === 1 ? t("1 donor") : t("{n} donors", { n: reach.donors.toLocaleString("en-US") })) : t("No donors yet"),
    reach.daysLeft && reach.daysLeft > 0 ? (reach.daysLeft === 1 ? t("1 day left") : t("{n} days left", { n: reach.daysLeft })) : ""].filter(Boolean).join(" · ");
  const drawPoster = useCallback(() => drawCausePoster({
    eyebrow: t("Organized by {name}", { name: organizerName }), cover: media.cover, title: campaign.title,
    lines: [story.slice(0, 160)].filter(Boolean),
    progress: BigInt(campaign.goal) > 0n ? { part: progress / 100,
      text: t("{raised} raised of {goal}", { raised: raisedFigure ? `$${raisedFigure}` : amountWords(raisedUnits), goal: goalFigure ?? amounts.targetDisplay ?? "" }),
      note: reachNote } : undefined,
    footer: t("Give on Salapi · Powered by Stellar"),
  }), [t, organizerName, media.cover, campaign.title, campaign.goal, raisedUnits, story, progress, raisedFigure, amountWords, goalFigure, amounts.targetDisplay, reachNote]);

  const steps = causeV2PayoutSteps(campaign, now);
  const stageViews = causeV2StageViews(campaign);
  const staged = campaign.config.recurring && campaign.stages.length > 1;
  const escrowPart = BigInt(campaign.total) > 0n ? Number(BigInt(escrow) * 100n / BigInt(campaign.total)) : 0;
  // Donor comments sit under their donation in Activity (Ariq, 17 Dec 2026, option C: no Comments tab).
  const tabs: Tab[] = reviewsTab ? ["Activity", "Proof", "Reviews"] : ["Activity", "Proof"];
  const commentBox = <>
    <textarea className={styles.rtText} aria-label={t("Tell other donors more")} aria-describedby={`rating-comment-${campaign.id}`}
      placeholder={t("Tell other donors more (optional)")} value={ratingComment} maxLength={CAUSE_V2_REVIEW_MAX} disabled={ratingBusy}
      onChange={event => { setRatingComment(event.target.value); setRatingError(""); }} />
    <p id={`rating-comment-${campaign.id}`} className={styles.rtHint}>{t("Your stars and comment are public with your @username and photo, unless you gave to this cause anonymously. Comments can't be edited.")}</p>
  </>;
  const stageRatingLines = campaign.stages.flatMap((stage, index) => stage.ratingsCount > 0 ? [<div key={index} className={styles.pfRating}>
    <p className={styles.labelSm}>{staged ? stage.title : t("Proof of delivery")}<span className={`${styles.pfScore} ${styles.paraXs}`}>
      <RiStarFill size={14} aria-hidden="true" />{(stage.ratingsSum / stage.ratingsCount).toFixed(1)}</span></p>
    <p className={`${styles.paraSm} ${styles.sub}`}>{stage.ratingsCount === 1 ? t("1 donor rating, recorded on Stellar.")
      : t("{n} donor ratings, recorded on Stellar.", { n: stage.ratingsCount })}</p>
  </div>] : []);

  const photoLabels = { dialog: t("Photos"), close: t("Close photos"), previous: t("Previous photo"), next: t("Next photo"),
    count: (current: number, total: number) => t("{n} of {total}", { n: current, total }),
    photo: (current: number, total: number) => t("Photo {n} of {total}", { n: current, total }) };
  // With the video as the last slide the gallery is no longer photos only, so its names stop saying so.
  const galleryLabels = media.video ? { ...photoLabels, dialog: t("Photos and video"), close: t("Close"), previous: t("Previous"),
    next: t("Next"), video: t("Cause video") } : photoLabels;

  // Owner, 16 Dec 2026 (board C-Cause): on a computer the funding card and the donor activity share the right column,
  // and the news, story and aid groups follow the cover on the left. Phones keep the one column in this same order.
  const storyBlock = <>
      {showcase && <ShowcaseNews showcase={showcase} copy={vaultCopy} locale={locale} className={`${styles.card} ${styles.mt3}`} titleClassName={styles.cardTitle} />}

      {/* K13 (Ariq, 20 Dec 2026): the organizer's budget above the story, when they set one at Create. */}
      {display?.budget && <CauseBudget lines={display.budget} goalCents={display.goalUsdCents} web={web} />}

      <section className={`${styles.card} ${styles.story}`}>
        <h2 className={styles.cardTitle}>{t("Story")}</h2>
        <p className={styles.storyBody}>{storyBody}</p>
        {storyStart && <button type="button" className={`${styles.link} ${styles.mt3}`} onClick={() => setMore(value => !value)}>{more ? t("Read less") : t("Read more")}</button>}
        {showcase && <ShowcaseStoryNote showcase={showcase} copy={vaultCopy} />}
        <p className={styles.storyMeta}><CreatedLine seconds={campaign.createdAt} /></p>
        {proofPhotos.length + proofVideos.length > 0 && <div className={styles.needProof}>
          <h3>{t("Proof for the beneficiary")}</h3>
          {proofPhotos.length > 0 && <div className={styles.thumbs}>{proofPhotos.map((src, index) => <button key={src} type="button"
            aria-label={t("Open proof photo {n} of {total}", { n: index + 1, total: proofPhotos.length })} onClick={() => setProofPhoto(index)}>
            <MediaImg src={src} alt="" loading="lazy" sizes="72px" maxWidth={256} />
          </button>)}</div>}
          {proofVideos.map(item => <video key={item.url} className={styles.needProofVideo} src={item.url} controls playsInline preload="metadata"
            aria-label={t("Proof video")} />)}
        </div>}
      </section>

      {showcase && <ShowcaseAidGroups showcase={showcase} copy={vaultCopy} locale={locale} className={`${styles.card} ${styles.mt3}`} titleClassName={styles.cardTitle} />}
      {/* C14 (Ariq, 20 Dec 2026): the newest three donor comments on the phone too, as the web popup shows them; See all
          opens Activity right below, where every comment sits under its donation. Nothing while there are none. */}
      {!web && /^v[234]-\d+$/.test(routeId) && <CauseDonorComments routeId={routeId} preview={3}
        className={`${styles.card} ${styles.mt3} ${styles.comments}`}
        onSeeAll={() => { setTab("Activity"); tabsRef.current?.scrollIntoView({ block: "start" }); }} />}
  </>;

  // Refunds are open and some of them still wait: the way to them stands where Donate was (its card is the last of the page).
  const refunds = campaign.state === "Refundable" && BigInt(campaign.escrow) > 0n;
  const ctaBar = <div className={styles.ctaBar} data-cause="" data-closed={(!donationOpen && !closedCopy && !refunds) || undefined}>
    <button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSave}`}
      aria-label={saved ? t("Remove from saved causes") : t("Save this cause")} aria-pressed={saved} aria-busy={savedCauses.pending === savedId || undefined} onClick={() => void toggleSaved()}>
      {saved ? <RiBookmarkFill size={20} aria-hidden="true" /> : <RiBookmarkLine size={20} aria-hidden="true" />}</button>
    <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={() => setSharing(true)}>{t("Share")}</button>
    {donationOpen && (paused
      ? <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled>{t("Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
      // The web version opens Quick donate over the page from here (components/web/WebCauseLinks); a phone opens the route.
      : <Link className={`${styles.btn} ${styles.btnPrimary}`} href={`/donate/${savedId}`} data-testid="cause-v2-donate" data-quick-donate="">
        {t("Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>)}
    {closedCopy && <Link className={`${styles.btn} ${styles.btnPrimary}`} href="/causes" data-testid="legacy-xlm-browse">
      {closedCopy.browse}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>}
    {refunds && <Link className={`${styles.btn} ${styles.btnPrimary}`} href={`/manage/${routeId}/refund`}>{t("Review refund")}</Link>}
    {paused && <p>{t("Donations are paused.")}</p>}
  </div>;

  return <>
    <main className={styles.screen} data-testid="cause-v2-detail" data-web-wide={web || undefined} data-web-cause={web || undefined}>
      <FloatingCauseHeader title={campaign.title} onBack={back} overlay backLabel={t("Back")}
        trailing={<button type="button" className={styles.iconBtn} aria-label={t("Cause options")} aria-haspopup="dialog"
          aria-busy={reportChecking} onClick={() => { openedOptions.current = true; setOptions(true); }}><RiMoreFill size={20} aria-hidden="true" /></button>} />

      {/* In the web version the banner holds the photos too, so the grid under it goes (ShowcaseHero onOpen). */}
      {showcase ? <ShowcaseHero showcase={showcase} copy={vaultCopy} onOpen={web ? setPhoto : undefined} badges={categories.map(name =>
        <span key={name} className={`${styles.badge} ${styles.cat}`} data-cat={categorySlug(name)}>{t.text(name)}</span>)} />
        : <div className={styles.hero} data-story={storyOn || undefined}
          onPointerDown={event => { swiped.current = false; swipeFrom.current = storyOn ? { x: event.clientX, y: event.clientY } : null; }}
          onPointerCancel={() => { swipeFrom.current = null; }}
          onPointerUp={event => {
            const from = swipeFrom.current; swipeFrom.current = null;
            if (!from) return;
            const dx = event.clientX - from.x;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(event.clientY - from.y)) { swiped.current = true; storyGo(dx < 0 ? 1 : -1); }
          }}>
        {media.cover ? <>
          {/* Verified public cover from the published manifest, resized for the screen (lib/ui/optimized-media.ts). */}
          <MediaImg className={styles.heroImage} src={media.cover} style={shown} alt="" fetchPriority="high" ref={coverRef} onLoad={() => photoIn(0)} onError={() => photoIn(0)} sizes={web ? "(min-width: 1024px) and (pointer: fine) 820px, (max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px"
            : "(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px"} minWidth={384} />
          {storyOn && loaded.has(0) && media.photos.map((src, index) => index > 0 && (index <= slide.far + 1 || index === storyCount - 1)
            ? <MediaImg key={`${src}-${index}`} className={styles.storySlide} data-on={index === storyAt || undefined} src={src} alt=""
              fetchPriority="low" sizes={web ? "(min-width: 1024px) and (pointer: fine) 820px, (max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px"
            : "(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px"} minWidth={384} onLoad={() => photoIn(index)} onError={() => photoIn(index)} />
            : null)}
          <button type="button" className={styles.heroOpen} aria-label={media.video
            ? t("Open photos and video, {n} in total", { n: mediaTotal }) : t("Open photos, {n} in total", { n: mediaTotal })}
            onClick={event => {
              // A swipe that ended on the button is not a tap; a keyboard press (detail 0) always opens.
              if (swiped.current) { swiped.current = false; if (event.detail !== 0) return; }
              setPhoto(storyOn ? storyAt : 0);
            }} />
          {storyOn && <>
            <div className={styles.storyBars} data-paused={storyPaused || photo !== null || !loaded.has((storyAt + 1) % storyCount) || undefined} aria-hidden="true">
              {media.photos.map((src, index) => <span key={`${src}-${index}`}>
                <i className={index < storyAt ? styles.storyDone : index === storyAt ? styles.storyNow : undefined}
                  onAnimationEnd={event => { if (event.target === event.currentTarget) storyGo(1); }} />
              </span>)}
            </div>
            <button type="button" className={styles.storyPause} aria-label={t(storyPaused ? "Play photos" : "Pause photos")}
              onClick={() => setStoryPaused(paused => !paused)}>
              {storyPaused ? <RiPlayFill size={16} aria-hidden="true" /> : <RiPauseFill size={16} aria-hidden="true" />}
            </button>
          </>}
        </> : <div className={styles.coverEmpty} />}
        <div className={styles.heroBadges}>
          {categories.map(name => <span key={name} className={`${styles.badge} ${styles.cat}`} data-cat={categorySlug(name)}>{t.text(name)}</span>)}
        </div>
      </div>}

      {showcase ? !web && <ShowcasePhotos showcase={showcase} copy={vaultCopy} onOpen={setPhoto} />
        : (thumbs.length > 0 || media.video) && <div className={styles.thumbs}>
        {thumbs.map((src, index) => <button key={`${src}-${index}`} type="button" data-on={(storyOn && index + first === storyAt) || undefined}
          aria-label={t("Open photo {n} of {total}", { n: index + first + 1, total: media.photos.length })} onClick={() => setPhoto(index + first)}>
          {/* Verified public thumbnail, resized (lib/ui/optimized-media.ts). */}
          <MediaImg src={src} alt="" loading="lazy" sizes="72px" maxWidth={256} />
        </button>)}
        {/* The video tile, as Create step 3 draws it (source MediaPicker): its first frame under a round play mark. The
            #t=0.1 fragment makes iOS Safari paint that frame, as no poster is made for the video. */}
        {media.video && <button type="button" className={styles.thumbVideo} aria-label={t("Open the cause video")}
          onClick={() => setPhoto(media.photos.length)}>
          <video src={`${media.video}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />
          <span className={styles.thumbPlay} aria-hidden="true"><RiPlayFill size={16} /></span>
        </button>}
      </div>}

      <CausePageTitle className={styles.title} title={campaign.title} />

      {isOwner && <section className={styles.rows}>
        <Link href={`/manage/${routeId}`} className={styles.navRow}>
          <span className={styles.methodBadge} aria-hidden="true"><RiSettings3Line size={20} /></span>
          <span className={styles.navRowText}><span className={styles.labelSm}>{t("Manage cause")}</span>
            <span className={`${styles.paraXs} ${styles.sub}`}>{t("You run this cause")}</span></span>
          <RiArrowRightSLine size={20} aria-hidden="true" />
        </Link>
      </section>}

      {/* K3 (Ariq, 20 Dec 2026): the organizer fee under the organizer, in the same card. */}
      <CauseOrganizerCard>
        <CauseOrganizerRow wallet={campaign.config.creator} place={display?.place} handle={display?.organizerUsername}
          photoUrl={display?.organizerPhotoUrl} />
        <CauseFeeRow bps={campaign.config.organizerFeeBps} />
      </CauseOrganizerCard>
      {display?.partner && <CausePartnerCard partner={{ ...display.partner, cause: campaign.title }} web={web} />}

      <WebColumn className={styles.webAside}>
      <section className={`${styles.card} ${styles.funding}`} aria-label={t("Cause funding")}>
        <div className={styles.fundingAmounts}>
          <p className={styles.raised}>{raisedFigure ? <>{usdcCause ? "" : "≈ "}<MoneyFlow value={raisedFigure} /> USDC</> : xlmHidden ? noValue : `${formatXlmDisplay(raisedUnits)} XLM`} <span>{t("raised")}</span></p>
          {amounts.targetDisplay && goalFigure !== noValue && <p className={styles.goal}>{t("of {goal}", { goal: amounts.targetCents > 0
            ? `${(amounts.targetCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC` : goalFigure ?? amounts.targetDisplay })}</p>}
        </div>
        {BigInt(campaign.goal) > 0n && <div className={styles.progress} role="img" aria-label={t("{n}% of goal", { n: progress })}>
          <span style={{ translate: `${(progress - 100).toFixed(2)}% 0` }} /></div>}
        <p className={styles.reach}>
          {reach.lastDaySeconds !== null ? <LastDayClock seconds={reach.lastDaySeconds} label={(hours, minutes, clock) => ({
            text: t("{clock} left", { clock }), aria: t("{hours} hours {minutes} minutes left", { hours, minutes }) })} />
            : reach.daysLeft ? <span>{reach.daysLeft === 1 ? t("1 day left") : t("{n} days left", { n: reach.daysLeft })}</span>
              : reach.closedAt ? <span>{t("Closed")} <LocalDate seconds={reach.closedAt} locale={locale} withYear={false} /></span> : null}
          <span aria-hidden="true">·</span>
          <span>{reach.donors > 0 ? reach.donors === 1 ? t("1 donor") : t("{n} donors", { n: reach.donors.toLocaleString("en-US") }) : t("No donors yet")}</span>
        </p>
        {goalMet && <p className={styles.reach} data-testid="cause-goal-met">{t("The goal is reached, and you can still give.")}</p>}
        {!standing && staged && <p className={`${styles.reach}`}>{t("Paid out in {n} stages, each after donors rate its proof.", { n: campaign.stages.length })}</p>}
        {standing && <div className={styles.standing} role="status">
          <span className={`${styles.badge} ${styles.chip}`} data-tone={CAUSE_STATUS_TONE[status]}>{t(status)}</span>
          <p className={`${styles.paraXs} ${styles.sub} ${styles.tabular}`}><StandingLine line={standing} />
            {proofDue && <>{" "}<StandingLine line={{ key: "If no proof is posted by {date}, refunds open.", date: proofDue }} /></>}</p>
        </div>}
        {held && !refunds && (donationOpen || BigInt(escrow) > 0n) && <div className={styles.standing} role="status" data-testid="cause-held">
          <span className={`${styles.badge} ${styles.chip}`} data-tone="warning">{t("Paused")}</span>
          <p className={`${styles.paraXs} ${styles.sub}`}>{t(CAUSE_HELD)}</p>
        </div>}
        {closedCopy && <div className={styles.standing} role="status" data-testid="legacy-xlm-closed">
          <span className={`${styles.badge} ${styles.chip}`} data-tone="faded">{closedCopy.chip}</span>
          <p className={`${styles.paraXs} ${styles.sub}`}>{closedCopy.notice}</p>
        </div>}
        {barInCard && ctaBar}
      </section>

      {!web && storyBlock}

      <WebColumn className={styles.webFeed}>
      <div ref={tabsRef} className={`${styles.segmented} ${styles.causeTabs}`} role="tablist" aria-label={t("Cause details")}>
        {tabs.map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>{t(item)}</button>)}
      </div>

      {tab === "Activity" && <ActivitySection only="User" donorCount={campaign.donorCount} activity={activity} causeId={causeStorageId(routeId)} routeId={routeId} organizer={organizerName}
        refreshing={refreshing} onRefresh={refreshActivity} loadingLabel={t("Loading activity…")} asset={asset} dollarsOnly={xlmHidden}
        outsideUrl={campaign.state === "Funding" ? undefined : `https://stellar.expert/explorer/testnet/contract/${contractId}`} />}

      {tab === "Proof" && <section className={styles.card}>
        <div className={styles.proofStats}>
          {/* Confirmed is every settled donation in full, as escrow and the raised figure are; the line under it is what is left after the fees. */}
          {([["confirmed", campaign.total], ["escrow", escrow]] as const).map(([kind, stroops]) => <div key={kind} className={styles.stat}>
            <p className={styles.statLabel}>{kind === "escrow" ? t("Held in escrow") : t("Confirmed contributions")}
              <button type="button" className={styles.info} aria-haspopup="dialog"
                aria-label={kind === "escrow" ? t("What is escrow?") : t("What is a confirmed contribution?")} onClick={() => setInfo(kind)}>
                <RiInformationFill size={16} aria-hidden="true" /></button></p>
            {xlmHidden && !usdc(stroops) ? <p className={styles.statTotal}>{noValue}</p>
              : <p className={styles.statTotal}>{usdc(stroops) ?? formatXlmDisplay(stroops)} <small>{usdc(stroops) ? "USDC" : "XLM"}</small></p>}
            {!usdcCause && !xlmHidden && <p className={styles.statLine}>{formatXlmDisplay(stroops)} XLM</p>}
            {kind === "confirmed" && BigInt(campaign.netTotal) > 0n && <p className={styles.statNote}>
              {t(campaign.config.organizerFeeBps > 0 ? "After the 2% and organizer fees · {amount}" : "After the 2% fee · {amount}", { amount: lineAmount(campaign.netTotal) })}</p>}
            {kind === "confirmed" && BigInt(campaign.netTotal) > 0n && <p className={styles.statNote}>
              {t("Organizer fee ({percent}) · {amount}", { percent: `${campaign.config.organizerFeeBps / 100}%`, amount: lineAmount(organizerFee) })}</p>}
            {kind === "confirmed" && feeClaim && <p className={styles.statNote} data-testid="cause-fee-claim">{feeClaim.claimedAt
              ? <>{t("Organizer fee claimed")} · <LocalDate seconds={feeClaim.claimedAt} locale={locale} />
                <CausePayoutLink activity={activity} action="claim_fee" stageIndex={campaign.feeClaims?.lastIndexOf(feeClaim.claimedAt) ?? -1} /></> : t("Organizer fee not claimed yet")}</p>}
            {kind === "escrow" && BigInt(campaign.total) > 0n && <p className={styles.statNote}>{t("{n}% of what was donated", { n: escrowPart })}</p>}
          </div>)}
        </div>
        {(BigInt(raisedUnits) > 0n || BigInt(escrow) > 0n) && raisedFigure && !usdcCause && <p className={styles.priceNote}>{t("USDC at the last known price.")}</p>}
      </section>}

      {tab === "Proof" && staged && <section className={`${styles.card} ${styles.mt3}`}>
        <h2 className={styles.cardTitle}>{t("Payout stages")}</h2>
        <p className={`${styles.paraSm} ${styles.sub}`} style={{ marginBottom: 12 }}>{t("Funds leave escrow one stage at a time, each after three donors to that stage rate its proof.")}</p>
        <ol className={styles.steps}>{stageViews.map(view => <li key={view.index} className={styles.step} data-current={view.current || undefined}>
          <span><span className={styles.stepCopy}>
            <span className={styles.stepTop}><span className={styles.labelSm}>{view.title}</span>
              <span className={`${styles.badge} ${styles.chip}`} data-tone={view.tone}>{view.state === "Paid" ? t("Paid") : view.state === "Waiting" ? t("Waiting") : t(view.state)}</span></span>
            <span className={`${styles.paraXs} ${styles.sub} ${styles.tabular}`} style={{ display: "block" }}>
              {amountWords(view.amount)}{view.dueDate !== "0" && <> · {t("due")} <LocalDate seconds={view.dueDate} locale={locale} /></>}</span>
            {(view.current && view.state === "In review") && <span className={`${styles.paraXs} ${styles.sub}`} style={{ display: "block" }}>
              {t("{n} of 3 donor ratings", { n: Math.min(view.ratings, 3) })}</span>}
          </span></span>
        </li>)}</ol>
      </section>}

      {tab === "Proof" && !staged && <section className={`${styles.card} ${styles.mt3}`}>
        <h2 className={styles.cardTitle}>{t("Payout steps")}</h2>
        <p className={`${styles.paraSm} ${styles.sub}`} style={{ marginBottom: 12 }}>{t("Funds stay in escrow until every step is done.")}</p>
        <ol className={styles.steps}>{steps.map(step => <li key={step.name} className={styles.step}>
          <span><span className={styles.stepCopy}>
            <span className={`${styles.labelSm}`} style={{ display: "block" }}>{t(step.name)}</span>
            {step.note && <span className={`${styles.paraXs} ${styles.sub}`} style={{ display: "block" }}>{t(step.note)}</span>}
          </span></span>
          <span className={`${styles.badge} ${styles.chip}`} data-tone={step.tone}>{typeof step.state === "object"
            ? t("{n} of 3", { n: step.state.ratings }) : t(step.state)}</span>
        </li>)}</ol>
      </section>}

      {tab === "Proof" && <div className={styles.proofNews}><ActivitySection only="Organizer" donorCount={campaign.donorCount} activity={activity} organizer={organizerName}
        refreshing={refreshing} onRefresh={refreshActivity} loadingLabel={t("Loading activity…")} /></div>}

      {tab === "Proof" && <CauseProofOfDelivery campaign={campaign} namespace={namespace} activity={activity} className={styles.mt3}
        feeAmount={usdcCause ? undefined : units => xlmHidden && !usdc(units) ? null : units !== "0" && usdc(units) === "0.00" ? "< $0.01" : lineAmount(units)}>
        {rateable && <div className={styles.mt3}><button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
          onClick={() => setRating(true)}><RiStarFill size={18} aria-hidden="true" /> {t("Rate this cause")}</button></div>}
      </CauseProofOfDelivery>}


      {tab === "Reviews" && reviewsTab && <section className={styles.card}>
        <div className={styles.pfHeader}>
          <h2 className={styles.cardTitle} style={{ margin: 0 }}>{t("Donor reviews")}{ratingTotals.count > 0 && ` · ${ratingTotals.count}`}</h2>
          {ratingTotals.count > 0 && <span className={`${styles.pfScore} ${styles.labelSm}`}><RiStarFill size={16} aria-hidden="true" />{ratingAverage}</span>}
        </div>
        {ratingTotals.count === 0
          ? <p className={`${styles.paraSm} ${styles.sub}`} style={{ marginTop: 8 }}>{t("No reviews yet. Donors who gave can rate the cause once its proof is in.")}</p>
          : <ReviewsSection reviews={reviews} total={ratingTotals.count} fallback={stageRatingLines} loadingLabel={t("Loading activity…")} />}
        {reviewOpening && !rateable && <div className={styles.mt3}><button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
          data-testid="cause-v2-add-comment" onClick={openComment}>{t("Add a comment to your rating")}</button></div>}
        {rateable && <div className={styles.mt3}><button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
          onClick={() => setRating(true)}><RiStarFill size={18} aria-hidden="true" /> {t("Rate this cause")}</button></div>}
      </section>}
      </WebColumn>
      </WebColumn>
      {web && storyBlock}

      {campaign.state === "Refundable" && <section className={`${styles.card} ${styles.mt3}`}>
        <h2 className={styles.cardTitle}>{t("Refunds are open")}</h2>
        <p className={`${styles.paraSm} ${styles.sub}`} style={{ marginBottom: 12 }}>{t("Eligible donors can claim their unreleased gross allocations, including fees. Payouts already made remain final.")}</p>
        <Link className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`} href={`/manage/${routeId}/refund`}>{t("Review your refund")}</Link>
      </section>}

      <p className="sl-powered-by" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, margin: 0, padding: "16px 0 9px", color: "var(--sl-sub)", fontSize: 14 }}>
        {t("Powered by")} {/* eslint-disable-next-line @next/next/no-img-element -- static brand mark */}
        <img src="/stellar.png" width={70} height={18} alt="Stellar" style={{ objectFit: "contain" }} /></p>
    </main>

    {frame && !barInCard && createPortal(ctaBar, frame)}

    <CauseGallery photos={media.photos} video={media.video} at={photo} onClose={() => setPhoto(null)} labels={galleryLabels} />
    <CauseGallery photos={proofPhotos} at={proofPhoto} onClose={() => setProofPhoto(null)}
      labels={{ ...photoLabels, dialog: t("Proof for the beneficiary") }} />

    <CausePosterSheet open={sharing} onClose={() => setSharing(false)} draw={drawPoster} fileName={`salapi-${savedId}.png`} text={link} onToast={toast.show} />

    <CauseV1ReportSheet layer={frame} open={reportOpen && !isOwner} causeId={savedId} name={campaign.title}
      onClose={() => setReportOpen(false)} onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} />

    <CauseSheet open={rating} onClose={closeSheet} title={t("How did this cause do?")} closeLabel={t("Close")}>
      <div className={styles.rtCause}>
        <p className={styles.rtCauseTitle}>{campaign.title}</p>
        <p className={`${styles.paraXs} ${styles.sub} ${styles.tabular}`}>{organizerName} · {t("{amount} raised", { amount: amountWords(raisedUnits) })}</p>
      </div>
      {!commentRetry && !pendingRating && <p className={styles.sheetText} style={{ marginBottom: 12 }}>{t("You gave to this cause. Any rating counts, even 1 star, and the third one unlocks the money. If the proof looks wrong, do not rate it. Report the cause.")}</p>}
      {commentRetry ? <>
        <p className={styles.sheetText}>{commentFresh ? t("Add a comment to the rating you sent. You can add one within 24 hours of rating.")
          : t("Your rating is on Stellar, but your comment was not saved.")}</p>
        {commentBox}
        {ratingError && <p className={styles.error} role="alert">{ratingError}</p>}
        <div className={styles.sheetActions} style={{ marginTop: 12 }}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={ratingBusy} onClick={() => void retryComment()}>{ratingBusy ? t("Sending…") : t("Save comment")}</button>
          <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} disabled={ratingBusy} onClick={closeSheet}>{commentFresh ? t("Not now") : t("Close")}</button>
        </div>
      </> : pendingRating ? <>
        <p className={styles.sheetText}>{t("Your rating is still confirming on Stellar. Check its status before rating again.")}</p>
        {commentBox}
        <div className={styles.sheetActions} style={{ marginTop: 12 }}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={ratingBusy} onClick={() => void checkRating()}>{ratingBusy ? t("Checking…") : t("Check status")}</button>
          {pendingRating.link && <a className={`${styles.btn} ${styles.btnSecondary}`} href={pendingRating.link} target="_blank" rel="noreferrer">{t("View transaction")}</a>}
        </div>
      </> : <>
        <div className={styles.rtStars} role="radiogroup" aria-label={t("Rating")}>
          {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" role="radio" aria-checked={ratingStars === value}
            aria-label={t("{n} of 5", { n: value })} data-on={value <= ratingStars} disabled={ratingBusy} onClick={() => setRatingStars(value)}>
            <RiStarFill size={32} aria-hidden="true" /></button>)}
        </div>
        <p className={styles.rtWord} aria-live="polite">{t(RATING_WORDS[ratingStars] as Exclude<typeof RATING_WORDS[number], "">)}</p>
        {commentBox}
        {ratingError && <p className={styles.error} role="alert">{balanceMessage(locale, ratingError)}</p>}
        <Guarded on={rating} className={styles.sheetActions} style={{ marginTop: 12 }}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={ratingBusy} onClick={() => void sendRating()}>{ratingBusy ? t("Sending…") : t("Send rating")}</button>
          <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} disabled={ratingBusy} onClick={() => setRating(false)}>{t("Not now")}</button>
        </Guarded>
      </>}
    </CauseSheet>

    <CauseSheet open={options} onClose={() => setOptions(false)} title={t("Cause options")} closeLabel={t("Close")}>
      <section className={styles.rows} style={{ marginBottom: 0 }}>
        {isOwner && <button type="button" className={styles.navRow} onClick={() => go(`/manage/${routeId}`)}>
          <span className={styles.methodBadge} aria-hidden="true"><RiSettings3Line size={20} /></span>
          <span className={styles.navRowText}><span className={styles.labelSm}>{t("Manage cause")}</span>
            <span className={`${styles.paraXs} ${styles.sub}`}>{t("You run this cause")}</span></span>
          <RiArrowRightSLine size={20} aria-hidden="true" />
        </button>}
        <button type="button" className={styles.navRow} onClick={() => { setOptions(false); setSharing(true); }}>
          <span className={styles.methodBadge} aria-hidden="true"><RiShareLine size={20} /></span><span className={styles.labelSm}>{t("Share")}</span>
        </button>
        <button type="button" className={styles.navRow} onClick={() => { setOptions(false); void toggleSaved(); }}>
          <span className={styles.methodBadge} aria-hidden="true">{saved ? <RiBookmarkFill size={20} /> : <RiBookmarkLine size={20} />}</span>
          <span className={styles.labelSm}>{saved ? t("Remove from saved") : t("Save this cause")}</span>
        </button>
        {rateable && <button type="button" className={styles.navRow} onClick={() => { setOptions(false); if (finished) setTab("Reviews"); setRating(true); }}>
          <span className={styles.methodBadge} aria-hidden="true"><RiStarLine size={20} /></span><span className={styles.labelSm}>{t("Rate this cause")}</span>
        </button>}
        {!isOwner && <button type="button" className={styles.navRow} aria-busy={reportChecking} disabled={reportChecking} onClick={() => void openReport()}>
          <span className={styles.methodBadge} aria-hidden="true"><RiFlagLine size={20} /></span><span className={styles.labelSm}>{t("Report this cause")}</span>
        </button>}
      </section>
      {reportAccessError && <p className={styles.error} role="status">{reportAccessError}</p>}
    </CauseSheet>

    <CauseSheet open={info !== null} onClose={() => setInfo(null)} title={info === "escrow" ? t("Held in escrow") : t("Confirmed contributions")} closeLabel={t("Close")}>
      <p className={styles.sheetText}>{info === "escrow"
        ? t("Donations are not paid to the organizer at once. They wait in escrow on Stellar until the organizer uploads proof of delivery and donors rate it. The percentage is the part of everything donated that is still waiting.")
        : t("Every donation that has settled on Stellar, counted in full. A donation still on its way is not counted yet. The organizer fee under it is the part the organizer keeps for running the cause, at the rate donors saw before they gave.")}</p>
      <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`} onClick={() => setInfo(null)}>{t("Got it")}</button>
    </CauseSheet>

    <CauseToast message={toast.message} open={toast.open} />
  </>;
}

/** "Created 1 Dec 2026", written in the viewer's own time zone once the page has hydrated. */
function CreatedLine({ seconds }: { seconds: string }) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  return <>{Number(seconds) > 0 ? <>{t("Created")} <LocalDate seconds={seconds} locale={locale} /></> : null}</>;
}

/** The status sentence under the figures. A ledger date in it is written in the viewer's zone after hydration. */
function StandingLine({ line }: { line: StatusLine }) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const { key, ...values } = line;
  const vars: Record<string, string | number> = { ...values };
  if (!("date" in values)) return <>{t(key, vars)}</>;
  const [before, after] = t(key, { ...vars, date: "\u0000" }).split("\u0000");
  return <>{before}<LocalDate seconds={values.date} locale={locale} withYear={false} />{after ?? ""}</>;
}

type FeedProps = Omit<Parameters<typeof CauseActivityFeed>[0], "activity">;
type ActivityRead = CauseV2Activity | PromiseLike<CauseV2Activity>;
const isPending = (activity: ActivityRead): activity is PromiseLike<CauseV2Activity> =>
  typeof (activity as PromiseLike<CauseV2Activity>).then === "function";

/** The Activity section. A streamed read gets its own boundary, so only this section shimmers until it arrives; a
 *  value renders the feed directly. Memoized so the page's own re-renders (save state, owner check) never reach the
 *  boundary while it is still being hydrated. */
const ActivitySection = memo(function ActivitySection({ activity, loadingLabel, ...feed }: FeedProps & { activity: ActivityRead; loadingLabel: string }) {
  if (!isPending(activity)) return <CauseActivityFeed activity={activity} {...feed} />;
  return <Suspense fallback={<SkeletonRows label={loadingLabel} rows={3} testId="cause-activity-loading" />}>
    <StreamedActivityFeed activity={activity} {...feed} />
  </Suspense>;
});

/** The Activity feed once its server read has streamed in. */
function StreamedActivityFeed({ activity, ...feed }: FeedProps & { activity: PromiseLike<CauseV2Activity> }) {
  return <CauseActivityFeed activity={use(activity)} {...feed} />;
}

type ReviewsRead = CauseV2ReviewsRead | PromiseLike<CauseV2ReviewsRead>;
type ReviewListProps = { total: number; fallback: ReactNode; loadingLabel: string };
const isPendingReviews = (reviews: ReviewsRead): reviews is PromiseLike<CauseV2ReviewsRead> =>
  typeof (reviews as PromiseLike<CauseV2ReviewsRead>).then === "function";

/** Donor reviews under Reviews: a streamed read gets its own boundary, so only this list shimmers until it arrives. */
const ReviewsSection = memo(function ReviewsSection({ reviews, ...list }: ReviewListProps & { reviews: ReviewsRead }) {
  if (!isPendingReviews(reviews)) return <CauseReviewList read={reviews} {...list} />;
  return <Suspense fallback={<SkeletonRows label={list.loadingLabel} rows={2} />}><StreamedReviews reviews={reviews} {...list} /></Suspense>;
});

function StreamedReviews({ reviews, ...list }: ReviewListProps & { reviews: PromiseLike<CauseV2ReviewsRead> }) {
  return <CauseReviewList read={use(reviews)} {...list} />;
}

/** Prototype CauseReviews rows: @username or Anonymous, the stars, then the comment when there is one. Ratings the
 *  app did not record (or hidden reviews) are counted in one line; with no rows at all the stage totals stay. */
function CauseReviewList({ read, total, fallback }: ReviewListProps & { read: CauseV2ReviewsRead }) {
  const t = useCauseCopy();
  const checked = parseCauseV2ReviewsRead(read);
  if (!checked.ok || checked.reviews.length === 0) return <>{fallback}</>;
  const rest = Math.max(0, total - checked.reviews.length);
  return <>
    {checked.reviews.map(review => <div key={review.id} className={styles.pfRating} data-testid="cause-v2-review">
      <p className={styles.labelSm}>{review.by ?? t("Anonymous")}<span className={`${styles.pfScore} ${styles.paraXs} ${styles.tabular}`}>
        <RiStarFill size={14} aria-hidden="true" /><span aria-hidden="true">{review.stars}</span>
        <span className="sr-only">{t("{n} of 5", { n: review.stars })}</span></span></p>
      {review.text && <p className={`${styles.paraSm} ${styles.sub}`}>{review.text}</p>}
    </div>)}
    {rest > 0 && <p className={`${styles.paraSm} ${styles.sub} ${styles.pfRating}`}>{rest === 1
      ? t("1 more donor rating, recorded on Stellar.") : t("{n} more donor ratings, recorded on Stellar.", { n: rest })}</p>}
  </>;
}
