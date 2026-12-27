"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import MediaImage from "@/components/ui/MediaImage";
import MediaImg from "@/components/ui/MediaImg";
import { preload } from "react-dom";
import Link from "next/link";
import { CheckCircle, FileText, Flag, GridFour, ImageSquare, Info, ListBullets, Star, User } from "@phosphor-icons/react";
import { RiCheckLine, RiExternalLinkLine, RiEyeLine, RiHandHeartLine, RiPulseLine, RiShieldCheckLine, RiUserAddLine } from "@remixicon/react";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { readOrganizerFollow, setOrganizerFollowing } from "@/app/organizer-follow-actions";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerActivityFeed from "@/components/organizer/OrganizerActivityFeed";
import OrganizerMoney from "@/components/organizer/OrganizerMoney";
import OrganizerTipsSection from "@/components/organizer/OrganizerTipsSection";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { Btn, PoweredByStellar } from "@/components/ui/kit";
import { CardPeek, type OpenPeek } from "@/components/CausePeek";
import { causeGoalMetStillOpen, causeRaisedUnits } from "@/lib/cause-deployment";
import { causeMorePhotos, causeVideo } from "@/lib/cause-collage";
import { cardPeek } from "@/lib/home-campaigns";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { CatalogSkeleton, FeaturedCard, SmallCard } from "./PrototypeCausesScreen";
import { SkeletonLine, SkeletonRows } from "@/components/ui/LoadingSkeleton";
import MoneyFlow from "@/components/ui/MoneyFlow";
import PersonLink from "@/components/ui/PersonLink";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import { replaceAppView } from "@/lib/ui/app-navigation";
import { CauseV1ReportSheet, submitCauseV1Report } from "./CauseV1DetailScreen";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { causeCardAmounts, formatUsdCents } from "@/lib/ui/cause-amounts";
import { causeUnitsPercent } from "@/lib/cause-trending";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { formatUsdcList, usdcUnitsToCents } from "@/lib/usdc-money";
import { estimateUsdc, validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import { keptOrganizer, usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import { ownHandle } from "@/lib/ui/private-cache";
import { readPublicCreatorCampaigns } from "@/lib/ui/public-read";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitDelay } from "@/lib/ui/useExitDelay";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { formatCauseDate } from "@/lib/cause-date";
import type { OrganizerActivityItem } from "@/lib/organizer-activity";
import { SOCIAL_PLATFORMS } from "@/lib/organizer-socials";
import type { OrganizerCause, OrganizerReview } from "@/lib/cause-organizer";
import { clearLegacyOrganizerFollow, legacyFollowOffer, readLegacyOrganizerFollow, type OrganizerFollowCode,
  type OrganizerFollowRead } from "@/lib/organizer-follows";
import type { Campaign } from "@/lib/campaign";
import { d4CardStatus } from "@/lib/campaign-discovery";
import { causeBrowseStatus } from "@/lib/donate-catalog";
import { PROTOTYPE_CAUSES, sampleOrganizerRating, type PrototypeCause } from "@/lib/prototype-causes";
import { useT } from "@/components/I18nProvider";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import { localizeSeedCause, seedCauseTitle } from "@/lib/i18n/cause-seed-content";
import { organizerProfileCopy, type OrganizerProfileCopy, type OrganizerProfilePhrase } from "@/lib/i18n/organizer-profile";
import { useSavedCauses, type SavedCauseToggle } from "@/lib/ui/useSavedCauses";
import { CauseScreenHeader, useCauseToast } from "./CauseOrganizerParts";
import { ProfileCounts, PublicGiving, YouSocials, monthOf, youCopyFor } from "@/components/YouProfile";
import { CauseRows } from "@/components/YouTabs";
import type { Locale } from "@/lib/i18n/config";
import type { YouCause } from "@/lib/you-causes";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { failureSentence } from "@/lib/spend-check";
import styles from "./OrganizerProfileScreen.module.css";
import card from "./SettingsRevamp.module.css";
import you from "@/components/YouProfile.module.css";
import source from "@/components/cause/CauseSource.module.css";

type LegacyCampaign = Omit<Campaign, "contribution">;
type ProfileCause = {
  card: PrototypeCause;
  href: string;
  raised: bigint;
  finished: boolean;
  proofDocumented: boolean;
  reportId?: string;
  version: OrganizerCause["version"] | "legacy" | "preview";
  /** What `raised` counts: USDC units (v3 on) or XLM stroops (every earlier cause); a preview counts cents. */
  asset: "XLM" | "USDC";
};

// Owner pick (POV 7, tab bar B, 13 Dec 2026): Running, Activity, Trust, Completed as centred tiles, a count or an icon
// above each label, the selected tile in the main button's blue.
type TabKey = "" | "updates" | "activity" | "trust" | "completed";
const tabs: ReadonlyArray<{ key: TabKey; label: OrganizerProfilePhrase }> = [{ key: "", label: "Running" }, { key: "activity", label: "Activity" },
  { key: "trust", label: "Trust" }, { key: "completed", label: "Completed" }];
// The web version adds Updates beside Running (owner, 16 Dec 2026: "update bar dari si organizer"): what the organizer
// posted on their causes. The phone keeps its four tiles; the source (Organizer30) has no Updates.
const webTabs = [tabs[0], { key: "updates", label: "Updates" }, ...tabs.slice(1)] as const;
/** Updates listed before See all, so the tab is no taller than Running's card and the page still fits the window. */
const UPDATES_SHOWN = 3;
const TAB_ICON = { activity: RiPulseLine, trust: RiShieldCheckLine } as const;
// The D4 archive is read a page of 10 at a time; this organizer's legacy causes are gathered from up to 10 pages
// in the background, so there is no "Load older causes" control (the source has none).
const FOLLOW_TOAST: Partial<Record<OrganizerFollowCode, OrganizerProfilePhrase>> = {
  rate_limited: "Too many follow changes. Try again in a few minutes.", limit: "You can follow up to 500 organizers.",
};
/** Browser storage, or null where the browser blocks it (the old per-device follow flag lives there). */
const localStore = () => { try { return window.localStorage; } catch { return null; } };
const SAVE_TOAST: Partial<Record<SavedCauseToggle, OrganizerProfilePhrase>> = {
  saved: "Saved. It is in Profile, Saved causes", removed: "Removed from saved",
  error: "Saved causes could not be updated. Try again.", unverified: "Verify your account email to save causes.",
};
// Total raised as the prototype writes it (`usd(raised)`: "$3,872.53"), converted once from the summed stroops at
// the current quote. The live figure is a market estimate, said to assistive technology (owner decision, 3 Dec
// 2026: the prototype's look). Without a quote the on-chain XLM is shown, as on the cards, never a dropped figure.
// `unavailable`: a viewer whose money is USDC (owner decision, 7 Dec 2026) reads "Value unavailable" without a quote,
// never the XLM.
const amount = (stroops: bigint, prices: MarketPriceResult | null, unavailable: string | null = null) => {
  const estimate = prices ? estimateUsdc(stroops.toString(), prices) : null;
  return estimate === null || !Number.isFinite(estimate * 100)
    ? { text: unavailable ?? `${formatXlmDisplay(stroops)} XLM`, estimate: false }
    : { text: formatUsdCents(Math.round(estimate * 100)), estimate: stroops > 0n };
};
const previewAmount = (cents: bigint) => ({ text: formatUsdCents(Number(cents)), estimate: false });

function publicCard(cause: OrganizerCause, handle: string, now: string, prices: MarketPriceResult | null,
  rating?: { figure: string | null; count: number } | null, avatar?: string | null, dollarsOnly = false, locale = "en", wallet: string | null = null): ProfileCause {
  const status = causeBrowseStatus(cause, now);
  // Cause v1 keeps its bare id; every later one carries its route prefix (`/cause/v3-16`).
  const id = cause.version === "v1" ? cause.id : `${cause.version}-${cause.id}`;
  const asset = cause.asset ?? "XLM";
  // A seeded example cause reads in the viewer's language; any other cause as written.
  const text = localizeSeedCause({ routeId: id }, { title: cause.title, location: cause.location, coverSrc: cause.coverSrc,
    morePhotos: causeMorePhotos(cause.coverSrc, cause.media), video: causeVideo(cause.coverSrc, cause.media) }, locale);
  const href = cause.version === "v1" ? causeV1DetailPath(id) : `/cause/${id}`;
  const goal = BigInt(cause.goal);
  const raised = BigInt(causeRaisedUnits(cause));
  // A viewer whose money is USDC reads an XLM cause's card in dollars, never XLM (cause-amounts.ts causeCardDollars).
  const amounts = causeCardAmounts({ ...cause, asset }, prices, dollarsOnly);
  // Refunds open is over in every version: each contract takes gifts only while Funding, which never comes back, so one chip
  // is always in one tab.
  const finished = status === "Released" || status === "Closed" || status === "Refunds open";
  return {
    version: cause.version, asset, href, raised, finished, proofDocumented: cause.proofDocumented,
    reportId: id,
    card: {
      id, title: text.title, category: cause.category, organizer: `@${handle}`, place: text.location, avatar: avatar ?? undefined,
      organizerRating: rating?.figure, organizerRatingCount: rating?.count,
      image: text.coverSrc, status, raised: amounts.raisedCents, target: amounts.targetCents,
      raisedDisplay: amounts.raisedDisplay, targetDisplay: amounts.targetDisplay, raisedEstimate: amounts.raisedEstimate,
      ...("raisedUnavailable" in amounts && amounts.raisedUnavailable ? { raisedUnavailable: true } : {}),
      progressPercentOverride: goal > 0n ? causeUnitsPercent(causeRaisedUnits(cause), cause.goal) : undefined,
      ...(status === "Funding" && causeGoalMetStillOpen({ ...cause, id }) ? { goalMet: true } : {}),
      donors: cause.donorCount, organizerFeeBps: 0,
      peek: cardPeek({ id, title: text.title, category: cause.category, coverSrc: text.coverSrc, morePhotos: text.morePhotos, video: text.video, createdAt: cause.createdAt, fundingDeadline: cause.fundingDeadline,
        goal: cause.goal, total: cause.total, netTotal: cause.netTotal, recentDonorCount: null, state: cause.state, paused: cause.paused,
        ...(wallet ? { organizer: { wallet, handle, place: text.location } } : {}) }, now),
    },
  };
}

export function legacyCard(cause: LegacyCampaign, handle: string, now: string, prices: MarketPriceResult | null,
  rating?: { figure: string | null; count: number } | null, avatar?: string | null, donationsClosed = false, dollarsOnly = false): ProfileCause {
  // [C17] Once USDC is the default a D4 cause still in funding reads Closed: it takes no new donation.
  const status = d4CardStatus(cause, BigInt(now), { donationsClosed }) as PrototypeCause["status"];
  const href = `/campaigns?id=${encodeURIComponent(cause.id)}`;
  const raised = BigInt(cause.total);
  const amounts = causeCardAmounts({ total: cause.total, goal: "0", goalUsdCents: null }, prices, dollarsOnly);
  const finished = cause.state === "Closed" || cause.state === "Released" || status === "Refunds open";
  return {
    version: "legacy", asset: "XLM", href, raised, finished,
    proofDocumented: !!cause.proofHash && (cause.approvals.length >= 2 || cause.state === "Released"),
    card: { id: `legacy-${cause.id}`, title: cause.title, category: "Testnet cause", organizer: `@${handle}`, place: "", avatar: avatar ?? undefined,
      organizerRating: rating?.figure, organizerRatingCount: rating?.count, status,
      raised: amounts.raisedCents, target: 0, raisedDisplay: amounts.raisedDisplay, donors: 0, organizerFeeBps: 0,
      ...("raisedUnavailable" in amounts && amounts.raisedUnavailable ? { raisedUnavailable: true } : {}) },
  };
}

function previewCards(handle: string): ProfileCause[] {
  return PROTOTYPE_CAUSES.filter(cause => cause.organizer === `@${handle}`).map(cause => ({
    version: "preview",
    asset: "XLM",
    card: cause,
    href: `/cause/${cause.id}`,
    raised: BigInt(cause.raised),
    finished: cause.status === "Released",
    proofDocumented: cause.status === "Released" && !!cause.proofNote,
  }));
}

/** One rating in the profile's Reviews: the rater (`by` "@handle", or null for Anonymous) and their public photo, the
 *  stars, the comment ("" when none), the cause it rates and when. `route`: the cause's route id, for the "N more" count. */
type RatingRow = { key: string; route: string; by: string | null; photoUrl: string | null; stars: number; text: string;
  title: string | undefined; href: string; at: string | null };

/** The local preview's example ratings: the sample reviews its example causes carry (lib/prototype-causes.ts). */
function previewRatingRows(causes: ProfileCause[]): RatingRow[] {
  return causes.flatMap(({ card, href }) => (card.reviews ?? []).map((review, index) => ({ key: `preview-${card.id}-${index}`, route: card.id,
    by: review.by, photoUrl: null, stars: review.stars, text: review.text, title: card.title, href: `${href}?tab=reviews`, at: null })));
}

/** Source Organizer30 "Total raised" BottomSheet: a handle, what each cause raised in one bordered list, the
 *  sum, and Got it. The sheet itself takes focus, so no control shows a focus ring when it opens. Closed (`open` false),
 *  it stays 200 ms while it slides down, then the screen lets it go. */
function TotalRaisedSheet({ causes, total, format, open, onClose, c }: {
  causes: ProfileCause[]; total: ReactNode; format: (value: bigint, asset: ProfileCause["asset"]) => ReactNode; open: boolean; onClose: () => void; c: OrganizerProfileCopy;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLElement>(null);
  useBackCloses(open, onClose, true);
  useEffect(() => {
    const sheet = ref.current;
    if (!sheet) return;
    const opener = document.activeElement;
    const frame = sheet.closest<HTMLElement>(".sl-app-frame");
    function align() {
      const bounds = frame?.getBoundingClientRect();
      if (!bounds || !sheet) return;
      sheet.style.setProperty("--sheet-center", `${bounds.left + bounds.width / 2}px`);
      sheet.style.setProperty("--sheet-width", `${bounds.width}px`);
      sheet.style.setProperty("--sheet-bottom", `${Math.max(0, window.innerHeight - bounds.bottom)}px`);
    }
    align();
    sheet.showModal();
    body.current?.focus({ preventScroll: true });
    window.addEventListener("resize", align);
    return () => {
      window.removeEventListener("resize", align);
      sheet.close();
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={`${styles.totalDialog} sl-sheet-dialog`} aria-labelledby={id} data-closing={open ? undefined : ""}
    onCancel={event => { event.preventDefault(); if (open) onClose(); }}
    onClick={event => { if (open && event.target === event.currentTarget) onClose(); }}>
    <section ref={body} tabIndex={-1} className={styles.totalSheet}>
      <span className={styles.totalHandle} aria-hidden="true" />
      <h2 id={id}>{c("Total raised")}</h2>
      <p>{c("What each cause on this page has raised, and the sum.")}</p>
      <div className={styles.totalCard}>
        <ul className={styles.totalRows}>
          {causes.map(({ card, href, raised, asset, finished }) => <li key={card.id}>
            <Link href={href} onClick={onClose}>
              {card.image ? <MediaImage src={card.image} width={40} height={40} alt="" />
                : <span className={styles.thumbnail} aria-hidden="true"><ImageSquare size={18} /></span>}
              <span className={styles.totalRowCopy}><strong className="sl-cause-title">{card.title}</strong><small>{finished ? c("Completed") : c("Running")}</small></span>
              <span className={styles.totalAmount}>{format(raised, asset)}</span>
            </Link>
          </li>)}
        </ul>
        <div className={styles.totalSum}><strong>{c(causes.length === 1 ? "Total · {count} cause" : "Total · {count} causes", { count: causes.length })}</strong><strong>{total}</strong></div>
      </div>
      <Btn onClick={onClose}>{c("Got it")}</Btn>
    </section>
  </dialog>;
}

/** `donationsClosed` [C17]: set by the server page once USDC is the default; D4 cards then read Closed while funding.
 *  `pending`: the route's loading frame (OrganizerLoading) while the username resolves: this very page with every figure
 *  shimmering, so the page that replaces it only fills in (owner, 13 Dec 2026: the profile came in four steps). */
/** "Causes @x supports" (board Y6v2): the supported causes the account chose to show, with the month of its first gift
 *  and never an amount. A donor profile with nothing else on it says when none are shown (board Y7). */
function PublicSupports({ handle, supports, sayNone, locale }: { handle: string; supports: Array<{ cause: YouCause; month: string }> | null | undefined;
  sayNone: boolean; locale: Locale }) {
  const yc = youCopyFor(locale);
  if (!supports?.length) return sayNone && supports ? <section className={styles.supports}>
    <h2>{yc("Causes @{handle} supports", { handle })}</h2>
    <div className={styles.emptyCard}><h2>{yc("Nothing shown yet")}</h2><p>{yc("@{handle} has not chosen to show the causes they support.", { handle })}</p></div>
  </section> : null;
  return <section className={styles.supports}>
    <h2>{yc("Causes @{handle} supports", { handle })}</h2>
    <p>{yc("{count} shown", { count: supports.length })}</p>
    <CauseRows openLabel={yc("Open cause")} locale={locale} rows={supports.map(({ cause, month }) => ({ cause,
      sub: [monthOf(`${month}-15T12:00:00.000Z`, locale), cause.organizer.handle ? `@${cause.organizer.handle}` : null].filter(Boolean).join(" · ") }))} />
  </section>;
}

/** The web version's Updates tab: the organizer's own posts on their Cause v2/v3 causes, newest first, read with the
 *  profile (its Activity · Organizer feed), never on their own. Each row opens its cause's page, not Quick donate
 *  (`data-full-story`, WebCauseLinks); the photo is the update's first, else the cause's cover. `items` null: not read.
 *  ponytail: that feed keeps the newest 20 items of every kind, so a very busy organizer lists fewer than all updates. */
function UpdatesPanel({ handle, items, loading, causes, onRetry, c, locale }: { handle: string; items: OrganizerActivityItem[] | null;
  loading: boolean; causes: ProfileCause[]; onRetry: () => void; c: OrganizerProfileCopy; locale: Locale }) {
  const [all, setAll] = useState(false);
  const listId = useId();
  // See all sits beside the title, as on the web Home, so three rows keep the tab as short as Running's card.
  const header = <header className={`${styles.sectionHeader} ${styles.updatesHeader}`}>
    <div><h2>{c("Updates from @{handle}", { handle })}</h2><p>{c("What the organizer posted on their causes, newest first.")}</p></div>
    {items && items.length > UPDATES_SHOWN && <button type="button" className={styles.seeAll} aria-expanded={all} aria-controls={listId}
      onClick={() => setAll(value => !value)}>{all ? c("Show fewer") : c("See all · {count}", { count: items.length })}</button>}
  </header>;
  if (loading) return <section>{header}<SkeletonRows label={c("Loading updates…")} rows={2} /></section>;
  if (!items) return <section>{header}<div className={styles.emptyCard} role="status"><h2>{c("Updates couldn't be loaded right now.")}</h2>
    <button type="button" className={styles.emptyAction} onClick={onRetry}>{c("Retry")}</button></div></section>;
  if (!items.length) return <section>{header}<div className={styles.emptyCard}><h2>{c("No updates yet")}</h2>
    <p>{c("@{handle} has not posted an update on a cause yet.", { handle })}</p></div></section>;
  return <section>
    {header}
    <ol id={listId} className={styles.updates} data-full-story="" data-testid="organizer-updates">
      {(all ? items : items.slice(0, UPDATES_SHOWN)).map(item => {
        const route = `${item.cause.version}-${item.cause.id}`;
        const href = item.cause.version === "v1" ? causeV1DetailPath(item.cause.id) : `/cause/${route}`;
        const card = causes.find(cause => cause.href === href)?.card;
        const photo = item.media?.find(media => media.type === "image")?.url ?? card?.image;
        // The update itself is in the cause's Proof tab.
        return <li key={item.id}><Link href={item.cause.version === "v1" ? causeV1DetailPath(item.cause.id, { tab: "proof" }) : `${href}?tab=proof`}>
          {photo ? <MediaImg src={photo} alt="" sizes="72px" maxWidth={256} loading="lazy" />
            : <span className={styles.updateThumb} aria-hidden="true"><ImageSquare size={20} /></span>}
          <span className={styles.updateCopy}>
            <small className="sl-cause-title">{card?.title ?? seedCauseTitle({ routeId: route }, item.cause.title, locale)}</small>
            <strong>{item.title}</strong>
            <span>{item.body}</span>
          </span>
          <time dateTime={item.at}>{formatCauseDate(Math.floor(Date.parse(item.at) / 1000), locale)}</time>
        </Link></li>;
      })}
    </ol>
  </section>;
}

/** `donor`: the server found no cause of this account to show (owner, 14 Dec 2026), so the page is its donor profile
 *  (board Y7): the card, the giving and supported causes it switched on in You, and no organizer figures, tabs or reviews.
 *  `pending`: the loading frame, while Stellar names the wallet. When the row that was tapped named it (keptOrganizer), the
 *  frame already draws their photo, place and rating and reads the rest, but writes nothing. */
export default function OrganizerProfileScreen({ handle, address: named, preview = false, unavailable = false, donationsClosed = false, pending = false, donor: noCause = false }: {
  handle: string; address: string | null; preview?: boolean; unavailable?: boolean; donationsClosed?: boolean; pending?: boolean; donor?: boolean;
}) {
  const [glance] = useState(() => {
    const kept = preview ? null : keptOrganizer(handle);
    // Your own page: no Follow or Tip that would go a moment later, once the server says whose it is.
    return kept && { ...kept, own: ownHandle() === handle };
  });
  const address = named ?? (pending ? glance?.wallet ?? null : null);
  const back = useGoBack("/causes");
  const { t, locale } = useT();
  const c = useMemo(() => organizerProfileCopy(locale), [locale]);
  const [toastNode, toast] = useCauseToast();
  const savedCauses = useSavedCauses(!preview && !pending);
  const router = useRouter();
  const web = useWebView();
  const webShown = useWebLayoutShown();
  const pathname = usePathname();
  const params = useSearchParams();
  const { prices } = useMarketPrices();
  const dollarsOnly = useXlmDollarsOnly();
  const [attempt, setAttempt] = useState(0);
  // Owner (13 Dec 2026): figures are live, as on the landing. A confirmed gift anywhere reads the profile again (past the
  // edge copy); what it shows meanwhile stays, and Total raised rolls to the new sum (MoneyFlow).
  const giftAt = useLiveGiftAt(pending || preview ? "" : "organizer-live");
  const organizer = usePublicCauseOrganizer(address, "profile", attempt, giftAt);
  const [legacy, setLegacy] = useState<LegacyCampaign[]>([]);
  const [legacyClock, setLegacyClock] = useState("0");
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [legacyError, setLegacyError] = useState(false);
  const [legacyRead, setLegacyRead] = useState(false);
  const [shown, setShown] = useState(0);
  // Follows belong to the signed-in account (organizer_follows); the profile shows only the count. The preview has
  // no account behind it, so its Follow changes the button and nothing else.
  const [followRead, setFollowRead] = useState<{ wallet: string; state: OrganizerFollowRead } | null>(null);
  const [previewFollowing, setPreviewFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [legacyOffer, setLegacyOffer] = useState(false);
  const [report, setReport] = useState<{ layer: HTMLElement; causeId: string } | null>(null);
  const [reportChecking, setReportChecking] = useState(false);
  const [reportError, setReportError] = useState("");
  const reopenReport = useRef(false);
  const rail = useRef<HTMLDivElement>(null);
  const peek = useRef<OpenPeek>(null);
  const tabsId = useId();
  const shownTabs = web ? webTabs : tabs;
  const currentTab = shownTabs.find(tab => tab.key && tab.key === params.get("tab"))?.key ?? "";
  // Activity shows Tips or the organizer's own activity (POV 7 boards G7, G8).
  const feed = params.get("feed") === "organizer" ? "organizer" : "tips";
  const reviewsRef = useRef<HTMLHeadingElement>(null);
  const list = params.get("view") === "list";
  const returnToReport = params.get("report") === "1";
  // You's Public view (board Y6v2) opens this page with ?as=public; the note goes once the follow read says it is not
  // the visitor's own profile.
  const asPublic = params.get("as") === "public";
  const yc = youCopyFor(locale);
  const totalOpen = params.get("total") === "open";
  const totalShown = useExitDelay(totalOpen);

  const loadLegacy = useCallback(async (signal?: AbortSignal) => {
    if (!address || preview || noCause || pending) return;
    setLegacyLoading(true);
    setLegacyError(false);
    try {
      // One request for this organizer's D4 causes, answered from the server's shared snapshot (owner request,
      // 7 Dec 2026), instead of paging the whole D4 list here on every visit.
      const result = await readPublicCreatorCampaigns(address);
      if (!result.ok) throw new Error(result.error);
      if (signal?.aborted) return;
      const found: LegacyCampaign[] = [];
      for (const item of result.campaigns) if (item.config.creator === address && !found.some(existing => existing.id === item.id)) found.push(item);
      setLegacyClock(result.now);
      setLegacy(found);
      setLegacyRead(true);
    } catch {
      if (!signal?.aborted) setLegacyError(true);
    } finally {
      if (!signal?.aborted) setLegacyLoading(false);
    }
  }, [address, preview, noCause, pending]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void loadLegacy(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadLegacy]);

  // The follower count and the viewer's own follow. A follow saved only on this device by the old toggle is offered
  // once to a signed-in visitor who does not follow yet, never turned into a follow by itself; either answer clears
  // it, and a guest keeps it until they sign in.
  useEffect(() => {
    if (!address || preview || pending) return;
    let cancelled = false;
    void readOrganizerFollow(address).catch((): OrganizerFollowRead => ({ ok: false, code: "unavailable", error: "" })).then(state => {
      if (cancelled) return;
      setFollowRead({ wallet: address, state });
      const step = legacyFollowOffer(state, readLegacyOrganizerFollow(localStore(), handle));
      if (step === "offer") setLegacyOffer(true);
      else if (step === "clear") clearLegacyOrganizerFollow(localStore(), handle);
    });
    return () => { cancelled = true; };
  }, [address, preview, handle, pending]);

  const rating = preview ? sampleOrganizerRating(`@${handle}`) : organizer ? organizer.rating : glance?.rating;
  const photoUrl = organizer ? organizer.photoUrl : glance?.photoUrl;
  const follow = followRead && followRead.wallet === address ? followRead.state : null;
  const followers = follow?.ok ? follow.followers : null;
  const following = preview ? previewFollowing : follow?.ok === true && follow.following;
  const ownProfile = follow?.ok ? follow.viewer === "self" : glance?.own === true;
  // Tip is hidden once the public tips read says tips cannot be told apart (the tips table or the saved reviews are not
  // readable, so an Anonymous choice could not be kept). Until it answers the button is drawn (owner, 13 Dec 2026: it
  // appeared late and pushed the row); the tip page checks the same on the server and offers no tip while it is not so.
  const [tipsRead, setTipsRead] = useState<{ wallet: string; ready: boolean } | null>(null);
  const tipsReady = address && tipsRead?.wallet === address ? tipsRead.ready : null;
  const onTipsAvailability = useCallback((ready: boolean) => { if (address) setTipsRead({ wallet: address, ready }); }, [address]);
  // Tip (owner request, 5 Dec 2026): straight to the organizer's own wallet, never a cause. Hidden on your own profile
  // and for an organizer without a wallet; a guest signs in first and comes back to the tip page.
  const tipHref = preview || (!address && !pending) || ownProfile || tipsReady === false ? null
    : follow?.ok === true && follow.viewer === "guest" ? `/signin?${new URLSearchParams({ next: `/organizer/${handle}/tip` })}` : `/organizer/${handle}/tip`;
  const profile = organizer?.profile;
  const quote = validateMarketPrices(prices);
  const quoted = quote.status === "unavailable" ? null : quote;
  const causes = preview ? previewCards(handle) : [
    ...(profile?.causes.map(cause => publicCard(cause, handle, profile.now, quoted, rating, organizer?.photoUrl, dollarsOnly, locale, address)) ?? []),
    ...legacy.map(cause => legacyCard(cause, handle, legacyClock, quoted, rating, organizer?.photoUrl, donationsClosed, dollarsOnly)),
  ];
  const running = causes.filter(cause => !cause.finished);
  const completed = causes.filter(cause => cause.finished);
  const current = running[Math.min(shown, running.length - 1)];
  const reportId = current?.reportId ?? causes.find(cause => cause.reportId)?.reportId;
  const proofs = causes.filter(cause => cause.proofDocumented).length;
  // Total raised rolls to a new sum after it was drawn (MoneyFlow; the first one is drawn still); other figures are text.
  const show = (figure: { text: string; estimate: boolean }, roll = false): ReactNode =>
    <>{roll ? <MoneyFlow value={figure.text} /> : figure.text}{figure.estimate && <span className="sr-only">, {c("market estimate")}</span>}</>;
  // A v3 cause raised USDC, dollars exactly; every earlier cause raised XLM, shown as the market estimate.
  const format = (value: bigint, asset: ProfileCause["asset"], roll = false): ReactNode => show(preview ? previewAmount(value)
    : asset === "USDC" ? { text: formatUsdcList(value), estimate: false }
      : amount(value, quoted, dollarsOnly ? VALUE_UNAVAILABLE[locale] : null), roll);
  // Total raised per asset (DESIGN PR-17): one dollar sum while the XLM quote is usable, else each asset's own figure.
  const totals = causes.reduce((sum, cause) => ({ ...sum, [cause.asset]: sum[cause.asset] + cause.raised }), { XLM: 0n, USDC: 0n });
  const xlmUsd = !preview && quoted && totals.XLM > 0n ? estimateUsdc(totals.XLM.toString(), quoted) : null;
  // The profile card's figure rolls; the How it adds up sheet reads it still.
  const totalOf = (roll: boolean): ReactNode => preview || totals.USDC === 0n ? format(totals.XLM, "XLM", roll)
    : totals.XLM === 0n ? format(totals.USDC, "USDC", roll)
      : xlmUsd !== null && Number.isFinite(xlmUsd * 100)
        ? show({ text: formatUsdCents(Number(usdcUnitsToCents(totals.USDC, "floor")) + Math.round(xlmUsd * 100)), estimate: true }, roll)
        : <>{format(totals.USDC, "USDC", roll)} + {format(totals.XLM, "XLM", roll)}</>;
  const total = totalOf(true);
  // The app gives no ratings on Cause v5 (owner decision, 24 Dec 2026), so its organizer is promised none.
  const rateable = !causes.length || causes.some(cause => cause.version !== "v5");
  // Every rating, one row each (owner request, 17 Dec 2026: who rated, the stars and the comment): Cause v1 rows, and each
  // app-confirmed Cause v2 and v3 rating with its comment when it has one (lib/cause-v2-reviews.ts causeV2RatingRows).
  // A cause's ratings the list does not hold (made outside the app, past the read's limit, or the rows could not be
  // read) keep the on-chain summary line, as the cause page's "N more donor ratings".
  const v2Reviews: OrganizerReview[] | null = profile && Array.isArray(profile.v2Reviews) ? profile.v2Reviews : null;
  const routeOf = (version: OrganizerCause["version"], id: string) => version === "v1" ? id : `${version}-${id}`;
  const ratingRows: RatingRow[] = preview ? previewRatingRows(causes) : [
    ...(profile?.reviews ?? []).map(review => ratingRow(review, "v1")),
    ...(v2Reviews ?? []).map(review => ratingRow(review, review.version ?? "v2")),
  ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  function ratingRow(review: OrganizerReview, version: OrganizerCause["version"]): RatingRow {
    const route = routeOf(version, review.causeId);
    const title = profile?.causes.find(cause => cause.version === version && cause.id === review.causeId)?.title;
    return { key: `${version}-${review.id}`, route, by: review.by === "Anonymous" ? null : review.by, photoUrl: review.photoUrl ?? null,
      stars: review.stars, text: review.text, at: review.createdAt,
      title: title && version !== "v1" ? seedCauseTitle({ routeId: route }, title, locale) : title,
      href: version === "v1" ? causeV1DetailPath(review.causeId, { tab: "reviews" }) : `/cause/${route}?tab=reviews` };
  }
  const listed = new Map<string, number>();
  for (const row of ratingRows) listed.set(row.route, (listed.get(row.route) ?? 0) + 1);
  const ratedCauses = (preview ? [] : profile?.causes ?? []).flatMap(cause => {
    const route = routeOf(cause.version, cause.id);
    const rest = cause.ratings.count - (listed.get(route) ?? 0);
    return cause.version !== "v1" && rest > 0 ? [{ cause, route, rest, written: listed.has(route) }] : [];
  });
  const reviewCount = ratingRows.length + ratedCauses.reduce((sum, item) => sum + item.rest, 0);
  const reviewsUnread = profile?.reviews === null || profile?.v2Reviews === null;
  const hasData = preview || Boolean(profile) || legacy.length > 0;
  // What the profile holds decides, once it is read: an account none of whose causes show any more is a donor's page, and one
  // that has since made its first cause an organizer's.
  const donor = causes.length === 0 && (noCause || (hasData && !preview && !profile?.degraded && legacyRead));
  const loading = address ? organizer === null : pending;
  // What replaces a shimmer arrives with the blur-fade the app's other screens use (sl-arrive); a page drawn whole at once
  // (this tab read it before) does not play it.
  const [shimmered, setShimmered] = useState(loading);
  if (loading && !shimmered) setShimmered(true);
  const arrive = !loading && shimmered ? "sl-arrive" : undefined;
  // The organizer's posts (web Updates tab), already in the profile's Activity read; null while that read is missing.
  const updates = preview || !address ? [] : profile?.activity?.filter(item => item.kind === "update") ?? null;
  const tally: Partial<Record<TabKey, number | null>> = { "": running.length, updates: updates?.length ?? null, completed: completed.length };

  const openReport = useCallback(async (causeId: string, returning = false) => {
    setReportChecking(true);
    setReportError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error(c("Sign-in status could not be verified. Try opening the report again."));
      const next = new URLSearchParams(window.location.search);
      if (!auth.signedIn) {
        next.set("report", "1");
        const destination = `${pathname}?${next}`;
        const signIn = `/signin?next=${encodeURIComponent(destination)}`;
        if (returning) router.replace(signIn);
        else router.push(signIn);
        return;
      }
      const layer = document.getElementById("phone-layer");
      if (!layer) throw new Error(c("The report form could not be opened."));
      next.delete("report");
      window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
      setReport({ layer, causeId });
    } catch (error) {
      setReportError(failureSentence(error, c("The report form could not be opened.")));
    } finally { setReportChecking(false); }
  }, [pathname, router, c]);

  useEffect(() => {
    if (!returnToReport || !reportId || reopenReport.current) return;
    const timer = window.setTimeout(() => {
      reopenReport.current = true;
      void openReport(reportId, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [openReport, reportId, returnToReport]);

  function setOption(name: string, value?: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    // A tab or a feed is this page's own view: the page stays where it is (owner, 13 Dec 2026).
    replaceAppView(`${pathname}${next.size ? `?${next}` : ""}`);
  }

  function showReviews() {
    const heading = reviewsRef.current;
    if (!heading) return;
    heading.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    heading.focus({ preventScroll: true });
  }

  // A shorter tab never pulls the page up (owner, 13 Dec 2026: tapping the tabs jumped back to the top): the panel keeps
  // the height that holds the current scroll, so the tab bar stays where it was tapped; a taller tab simply grows. At the
  // top there is nothing to hold, and a kept height was a hole above Reviews.
  function changeTab(next: string) {
    const panel = document.getElementById(`${tabsId}-panel`);
    const scroller = document.getElementById("app-content");
    if (panel && scroller) {
      const below = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      panel.style.minHeight = scroller.scrollTop > 0 ? `${Math.max(0, panel.offsetHeight - below)}px` : "";
    }
    setShown(0);
    setOption("tab", next);
  }

  function goSignIn() {
    router.push(`/signin?next=${encodeURIComponent(`${pathname}${window.location.search}`)}`);
  }

  function answerLegacyOffer() {
    setLegacyOffer(false);
    clearLegacyOrganizerFollow(localStore(), handle);
  }

  /** Follow or unfollow as the signed-in account; a guest goes to sign-in and comes back to this profile. */
  async function toggleFollow(next = !following) {
    if (preview) {
      setPreviewFollowing(next);
      toast(next ? c("Following @{handle}", { handle }) : c("Unfollowed"));
      return;
    }
    if (!address || pending || followBusy) return;
    if (follow?.ok && follow.viewer === "guest") return goSignIn();
    setFollowBusy(true);
    try {
      const result = await setOrganizerFollowing(address, next);
      if (result.ok) {
        setFollowRead({ wallet: address, state: { ok: true, followers: result.followers, viewer: "account", following: result.following } });
        answerLegacyOffer();
        toast(result.following ? c("Following @{handle}", { handle }) : c("Unfollowed"));
      } else if (result.code === "guest") goSignIn();
      else if (result.code === "self" && follow?.ok) setFollowRead({ wallet: address, state: { ...follow, viewer: "self", following: false } });
      else toast(c(FOLLOW_TOAST[result.code] ?? "Following could not be updated. Try again."));
    } catch {
      toast(c("Following could not be updated. Try again."));
    } finally { setFollowBusy(false); }
  }

  /** Bookmarks belong to the signed-in account (useSavedCauses); a guest's tap goes to sign-in and comes back. */
  async function toggleSave(id: string) {
    const phrase = SAVE_TOAST[await savedCauses.toggle(id)];
    if (phrase) toast(c(phrase));
  }

  function updateSlide() {
    const track = rail.current;
    if (!track) return;
    const first = track.firstElementChild as HTMLElement | null;
    const second = first?.nextElementSibling as HTMLElement | null;
    if (!first || !second) return;
    const step = second.offsetLeft - first.offsetLeft;
    if (step > 0) setShown(Math.max(0, Math.min(running.length - 1, Math.round(track.scrollLeft / step))));
  }

  function goToSlide(index: number) {
    const track = rail.current;
    const slide = track?.children[index] as HTMLElement | undefined;
    if (!track || !slide) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const first = track.firstElementChild as HTMLElement | null;
    track.scrollTo({ left: slide.offsetLeft - (first?.offsetLeft ?? 0), behavior: reduce ? "instant" : "smooth" });
  }

  if (unavailable) return <div className={styles.screen} data-web-wide="" data-web-missing="">
    <CauseScreenHeader title={c("Organizer")} onBack={back} backLabel={c("Back")} />
    <section className={styles.emptyCard} role="alert">
      <h2>{c("This organizer can't be loaded right now.")}</h2>
      <p>{c("The username registry on Stellar Testnet did not answer. Try again in a moment.")}</p>
      <button type="button" className={styles.emptyAction} onClick={() => router.refresh()}>{c("Try again")}</button>
    </section>
    <footer className={styles.powered}><PoweredByStellar /></footer>
  </div>;

  // The giving its owner made public on You (owner decision 14 Dec 2026, board Y1v2); off unless they turned it on. It comes with
  // the profile's read: on a phone it stands over the causes they support, where it pushes no tab from under a finger.
  const giving = !preview && organizer?.giving ? <PublicGiving summary={organizer.giving} handle={handle} locale={locale} /> : null;

  // The card's picture (SettingsRevamp.module.css .profile), the largest thing on the first screen, asked for with the page's
  // first bytes: only that stylesheet names it, so on slow 4G it came after every script and the card was whole 1.5 s late.
  // Not for Tip under it, whose server also draws this frame (app/organizer/[username]/loading.tsx) and never shows the card.
  if (!pathname?.endsWith("/tip")) preload("/illustrations/home-card-pattern.webp", { as: "image", fetchPriority: "high" });

  return <div className={styles.screen} data-testid={pending ? "organizer-loading" : undefined} data-web-wide={web ? "" : undefined} data-web-profile={web ? "" : undefined}>
    <CauseScreenHeader title={c(donor ? "Profile" : "Organizer")} onBack={back} backLabel={c("Back")} />
    {/* Owner request 14 Dec 2026: the long blue paragraph read as clutter; now a title and one short line. */}
    {asPublic && !(follow?.ok && follow.viewer !== "self") && <div className={styles.publicNote} role="note">
      <span className={styles.publicIcon}><RiEyeLine size={18} aria-hidden="true" /></span>
      <p><strong>{yc("Public view")}</strong>
        <span>{yc("Only what you switched on shows. Gift amounts never do.")}</span></p>
    </div>}
    {pending && <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>}

    {/* The card is You's blue card (owner request 14 Dec 2026: "di public profile buat menyerupai seperti di you"),
        with Follow, Tip and Report where You has Edit profile, Public view and Share. */}
    {/* The web version (board C, 16 Dec 2026): the card and its figures in a column on the left, the rest beside it. */}
    <WebColumn className={styles.webSide}>
    <section className={styles.identity} aria-label={c(donor ? "Profile" : "Organizer profile")} data-donor={donor || undefined}>
      <div className={`${card.profile} ${you.compact} ${styles.card}`}>
        <span className={card.profileTop}>
          <span className={card.testnet}>{preview ? c("Example organizer") : "Testnet"}</span>
          <span className={card.stellarMark} aria-hidden="true" />
        </span>
        <span className={`${card.profileMain} ${you.main}`}>
          {loading && !preview && !photoUrl ? <span className={`${styles.avatarPending} sl-skel`} aria-hidden="true" />
            : <span className={`${card.avatarRing} ${glance?.photoUrl ? "" : arrive ?? ""}`}><AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={preview
              ? causes.find(cause => cause.card.avatar)?.card.avatar ?? null : photoUrl ?? null} size={64} alt="" /></span>}
          <span className={`${card.profileCopy} ${you.copy}`}>
            <h2 className={`${card.profileName} ${styles.cardName}`}>@{handle}</h2>
            {(address || pending) && <span className={you.meta}>
              {address ? <a className={card.walletCopy} href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noreferrer"
                aria-label={`${c(donor ? "View wallet" : "View organizer wallet")} ${address.slice(0, 4)}…${address.slice(-4)}`}>
                <span>{address.slice(0, 4)}…{address.slice(-4)}</span><RiExternalLinkLine size={14} aria-hidden="true" /></a>
                : <span className={card.walletCopy}><span aria-hidden="true" className={`${styles.pendingWords} sl-skel`}>GABC…WXYZ</span><RiExternalLinkLine size={14} aria-hidden="true" opacity={0} /></span>}
              {/* Both keep their place, in their own width, until they are read: on a phone Joined wraps to a line of its own, which pushed all below it down (27 Dec 2026). */}
              {organizer?.joined ? <span className={`${card.profileSub} ${you.joined}`}>{yc("Joined {date}", { date: monthOf(`${organizer.joined}-15T12:00:00Z`, locale) })}</span>
                : loading && !preview && <span className={`${card.profileSub} ${you.joined}`}><span aria-hidden="true" className={`${styles.pendingWords} sl-skel`}>{yc("Joined {date}", { date: monthOf("2026-10-15T12:00:00Z", locale) })}</span></span>}
            </span>}
            {glance?.place ? <p className={styles.cardPlace}>{glance.place}</p>
              : loading && !preview ? <p aria-hidden="true" className={styles.pendingLine}><SkeletonLine width="70%" /></p>
              : (preview || address) && causes[0]?.card.place && <p className={`${styles.cardPlace} ${arrive ?? ""}`}>{causes[0].card.place}</p>}
            {(ownProfile || SOCIAL_PLATFORMS.some(platform => organizer?.socials?.[platform]))
              && <YouSocials socials={organizer ? organizer.socials ?? {} : null} c={yc} />}
          </span>
        </span>
        {!preview && (address || pending) && <ProfileCounts followers={followers} following={organizer?.following ?? null}
          supported={organizer?.giving?.causes ?? organizer?.supports?.length ?? null} c={yc} />}
        <div className={styles.actions}>
          {!ownProfile && <button type="button" className={styles.follow} aria-pressed={following} aria-busy={followBusy || undefined}
            disabled={followBusy} onClick={() => void toggleFollow()}>{following ? <RiCheckLine size={18} aria-hidden="true" /> : <RiUserAddLine size={18} aria-hidden="true" />}
            {following ? c("Following") : c("Follow")}</button>}
          {tipHref && !donor && <Link className={styles.donate} href={tipHref} data-testid="organizer-tip"><RiHandHeartLine size={18} aria-hidden="true" />{c("Tip")}</Link>}
          {reportId && address && <button type="button" className={styles.flag} aria-label={c("Report this organizer")} aria-haspopup="dialog"
            aria-busy={reportChecking} disabled={reportChecking || pending} onClick={() => void openReport(reportId)}><Flag size={18} aria-hidden="true" /></button>}
          {/* Its place is kept while the causes load, so Follow and Tip never resize when it arrives. */}
          {!(reportId && address) && loading && !preview && !donor && <button type="button" className={styles.flag} disabled aria-hidden="true" tabIndex={-1}><Flag size={18} aria-hidden="true" /></button>}
        </div>
      </div>
      {legacyOffer && !following && <div className={styles.followOffer} role="status">
        <p>{c("You followed @{handle} on this device before. Follow with your Salapi account?", { handle })}</p>
        <div>
          <button type="button" disabled={followBusy} onClick={() => void toggleFollow(true)}>{c("Follow")}</button>
          <button type="button" disabled={followBusy} onClick={answerLegacyOffer}>{c("No thanks")}</button>
        </div>
      </div>}
      {reportError && <p role="alert" className={styles.notice}>{reportError}</p>}
      {!donor && <dl className={styles.figures} data-testid="organizer-figures">
        <div className={styles.leadFigure}>
          <dt>{c("Total raised")} {hasData ? <button type="button" aria-label={c("How Total raised adds up")} aria-haspopup="dialog" onClick={() => setOption("total", "open")}><Info size={17} weight="fill" aria-hidden="true" /></button>
            : loading && <button type="button" disabled aria-hidden="true" tabIndex={-1}><Info size={17} weight="fill" aria-hidden="true" /></button>}</dt>
          <dd className={arrive ?? (loading ? styles.pendingLine : undefined)}>{hasData ? total : loading ? <SkeletonLine width={120} height={32} center /> : "—"}</dd>
          <small>{preview ? c("Across the example causes shown") : c("Across every cause on this page")}</small>
        </div>
        <div><dd className={arrive ?? (loading ? styles.pendingLine : undefined)}>{hasData ? completed.length : loading ? <SkeletonLine width={32} height={24} center /> : "—"}</dd><dt>{c("Causes finished")}</dt></div>
        <div><dd className={arrive ?? (loading ? styles.pendingLine : undefined)}>{hasData ? proofs : loading ? <SkeletonLine width={32} height={24} center /> : "—"}</dd><dt>{c("Proofs documented")}</dt></div>
        <div><dd className={glance?.rating ? undefined : arrive ?? (loading ? styles.pendingLine : undefined)}>{rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} /> : rating ? c("None") : loading ? <SkeletonLine width={48} height={24} center /> : "—"}</dd>
          {/* "None" only for a rating that was read and is empty; an unread one (a deployment failed: the partial notice says
              why) shows "—", never "None". */}
          {/* Tapping Rating opens the written reviews below (owner request, POV 7, 13 Dec 2026); the whole cell is the target. */}
          <dt><button type="button" className={styles.figureLink} aria-label={`${c("Rating")} · ${c("Read reviews")}`} onClick={showReviews}>{c("Rating")}</button></dt></div>
      </dl>}
    </section>
    {web || donor ? giving : null}
    </WebColumn>

    <WebColumn className={styles.webMain}>

    {!donor && <>
      <div className={styles.tabs} role="tablist" aria-label={c("Organizer")} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const at = shownTabs.findIndex(tab => tab.key === currentTab);
        const next = event.key === "Home" ? 0 : event.key === "End" ? shownTabs.length - 1
          : (at + (event.key === "ArrowLeft" ? -1 : 1) + shownTabs.length) % shownTabs.length;
        changeTab(shownTabs[next].key);
        document.getElementById(`${tabsId}-${next}`)?.focus();
      }}>
        {shownTabs.map(({ key, label }, index) => {
          const count = tally[key];
          const Icon = key === "activity" || key === "trust" ? TAB_ICON[key] : null;
          // Updates is the web layout's own tile: a phone or tablet that kept the web cookie never draws it (globals.css).
          return <button key={key} type="button" role="tab" id={`${tabsId}-${index}`} aria-label={count ? `${c(label)} · ${count}` : undefined}
            aria-controls={`${tabsId}-panel`} aria-selected={currentTab === key} tabIndex={currentTab === key ? 0 : -1} onClick={() => changeTab(key)}
            data-web-only={key === "updates" ? "" : undefined}>
            <span className={styles.tabTop} aria-hidden="true">{Icon ? <Icon size={22} /> : hasData && count !== null ? count ?? 0 : "–"}</span>
            <span className={styles.tabLabel}>{c(label)}</span>
          </button>;
        })}
      </div>

      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${shownTabs.findIndex(tab => tab.key === currentTab)}`}>
        {currentTab === "updates" ? <UpdatesPanel handle={handle} items={updates} loading={loading} causes={causes}
          onRetry={() => setAttempt(value => value + 1)} c={c} locale={locale} />
        : currentTab === "activity" ? <section>
          <div className={`${source.segmented} ${source.sourceSwitch}`} role="group" aria-label={c("Activity source")}>
            <button type="button" aria-pressed={feed === "tips"} onClick={() => setOption("feed")}>{c("Tips")}</button>
            <button type="button" aria-pressed={feed === "organizer"} onClick={() => setOption("feed", "organizer")}>{c("Organizer")}</button>
          </div>
          {feed === "organizer" ? loading ? <div className={source.feed}><SkeletonRows label={c("Loading organizer causes…")} rows={2} /></div>
            : <OrganizerActivityFeed handle={handle} items={preview || !address ? [] : profile?.activity ?? null} onRetry={() => setAttempt(value => value + 1)} />
            : preview || !address ? <div className={source.feed}><div className={source.empty}><h3>{c("No tips yet")}</h3></div></div> : null}
        </section> : currentTab === "trust" ? <><section className={styles.trust}>
          <h2>{c("Why this profile can be trusted")}</h2>
          <ul>
            <li><CheckCircle size={22} aria-hidden="true" /><span><strong>{preview ? c("Example profile") : c("Stellar username registered")}</strong><small>{preview ? c("This profile contains sample data.") : c("The username resolves to the organizer’s public wallet.")}</small></span></li>
            {hasData && <li><FileText size={22} aria-hidden="true" /><span><strong>{proofs === 0 ? c("No proof documented yet") : proofs === 1 ? c("1 proof documented") : c("{count} proofs documented", { count: proofs })}</strong><small>{preview ? c("Example proof records.") : c("Proof commitments appear on each cause’s public payout history.")}</small></span></li>}
            {rating && rateable && <li><Star size={22} aria-hidden="true" /><span><strong>{rating.figure ? c(rating.count === 1 ? "Rated {figure} · {count} donor rating" : "Rated {figure} · {count} donor ratings", { figure: rating.figure, count: rating.count }) : c("No donor ratings yet")}</strong><small>{preview ? c("Example donor ratings.") : c("Eligible donors rate the proof for each payout stage on Stellar.")}</small></span></li>}
          </ul>
        </section>
          {!preview && <OrganizerMoney causes={causes.map(({ card, version, href, raised, asset }) => ({ id: card.id, title: card.title, image: card.image, asset, raised: format(raised, asset),
            href: version === "legacy" ? href : version === "v1" ? causeV1DetailPath(card.id, { tab: "proof" }) : `${href}?tab=proof`,
            history: version !== "legacy" && version !== "v1" }))} />}</> : currentTab === "completed" ? <section>
          {completed.length ? <>
            <div className={styles.layout} role="group" aria-label={c("Cause layout")}>
              <button type="button" aria-label={c("Grid view")} aria-pressed={!list} onClick={() => setOption("view")}><GridFour size={18} aria-hidden="true" /></button>
              <button type="button" aria-label={c("List view")} aria-pressed={list} onClick={() => setOption("view", "list")}><ListBullets size={18} aria-hidden="true" /></button>
            </div>
            <div className={styles.completed} data-list={list || undefined}>
              {completed.map(cause => <SmallCard key={cause.card.id} cause={cause.card} href={cause.href} live={!preview} list={list} />)}
            </div>
          </> : loading ? <CatalogSkeleton part="grid" label={c("Loading organizer causes…")} />
            : <div className={styles.emptyCard}><h2>{c("No completed causes yet")}</h2></div>}
        </section> : <section>
          {(running.length > 0 || loading) && <header className={styles.sectionHeader}><h2>{c("Work being supported now")}</h2><p>{c("Funds, the organizer benefit, proof and donor comments can be read before you give.")}</p></header>}
          {running.length ? <>
            <div ref={rail} className={styles.rail} data-one={running.length === 1 || undefined} onScroll={updateSlide}
              role="group" aria-roledescription={webShown ? undefined : "carousel"} aria-label={c("Running causes")} tabIndex={running.length > 1 && !webShown ? 0 : undefined}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                goToSlide(Math.max(0, Math.min(running.length - 1, shown + (event.key === "ArrowLeft" ? -1 : 1))));
              }}>
              {running.map(cause => <div key={cause.card.id} className={styles.slide}>
                <FeaturedCard cause={cause.card} href={cause.href} live={!preview} saved={savedCauses.ids.includes(cause.card.id)} peek={peek}
                  group={{ label: causesCopy(locale, "Causes"), causes: running.map(({ card }) => card) }}
                  busy={savedCauses.pending === cause.card.id}
                  onSave={cause.version === "legacy" ? undefined : () => void toggleSave(cause.card.id)} />
              </div>)}
            </div>
            {running.length > 1 && <div className={styles.dots} role="group" aria-label={c("Choose a running cause")}>
              {running.map((cause, index) => <button type="button" key={cause.card.id} aria-label={c("Cause {n} of {total}", { n: index + 1, total: running.length })}
                aria-current={index === shown || undefined} onClick={() => goToSlide(index)} />)}
            </div>}
          </> : loading ? <CatalogSkeleton part="featured" label={c("Loading organizer causes…")} />
            : <div className={styles.emptyCard}><h2>{c("No live causes")}</h2><p>{c("Nothing from this organizer is open right now.")}</p></div>}
        </section>}
        {!preview && address && !pending && <OrganizerTipsSection wallet={address} handle={handle} onAvailability={onTipsAvailability}
          hidden={currentTab !== "activity" || feed !== "tips"} />}
      </div>

      {loading && currentTab === "trust" && <p className={styles.notice} role="status">{c("Loading organizer causes…")}</p>}
      {profile?.partial && <div className={styles.notice} role="status">{c("Showing part of this organizer’s public cause history. The totals cover only the causes shown and an overall rating is unavailable.")}
        {/* [C11] A deployment could not be read: Retry reads every one again (the server keeps no copy of this answer). */}
        {profile.degraded && <> <button type="button" onClick={() => setAttempt(value => value + 1)}>{c("Retry")}</button></>}</div>}
      {organizer && !profile && <div className={styles.notice} role="status">{c("Published cause history is temporarily unavailable.")} <button type="button" onClick={() => setAttempt(value => value + 1)}>{c("Retry")}</button></div>}
      {legacyError && <div className={styles.notice} role="status">{c("Earlier Testnet causes could not be loaded.")} <button type="button" onClick={() => void loadLegacy()}>{c("Retry")}</button></div>}
      {legacyLoading && !loading && <p className={`${styles.notice} sl-pulse`} role="status">{c("Loading earlier Testnet causes…")}</p>}

      {/* Every rating with who gave it (owner request, 17 Dec 2026). Its links open the cause's Reviews, never Quick donate
          (data-full-story, WebCauseLinks). */}
      <section className={styles.reviews} aria-label={c("Reviews")} data-full-story="" data-testid="organizer-reviews">
        <h2 ref={reviewsRef} tabIndex={-1}>{reviewCount ? c("Reviews · {count}", { count: reviewCount }) : c("Reviews")}</h2>
        <div className={styles.reviewCard}>
          {ratingRows.map(row => {
            const handle = row.by && /^@[a-z0-9_]{3,32}$/.test(row.by) && !preview ? row.by.slice(1) : null;
            const date = row.at ? formatCauseDate(Math.floor(Date.parse(row.at) / 1000), locale) : "";
            return <article key={row.key} className={styles.ratingRow}>
              <header>
                {row.by ? <AccountAvatar name={row.by.slice(1).replaceAll("_", " ")} photoUrl={row.photoUrl} size={32} alt="" />
                  : <span className={styles.anonymousAvatar} aria-hidden="true"><User size={16} weight="bold" /></span>}
                <strong>{row.by ?? c("Anonymous")}</strong>
                <OrganizerRating figure={String(row.stars)} srLabel={c("{stars} of 5 stars", { stars: row.stars })} />
                <PersonLink handle={handle} photo={42} />
              </header>
              {row.text && <p>{row.text}</p>}
              <footer><Link href={row.href} className="sl-cause-title">{row.title ?? c("Open cause")}</Link>{date && <time dateTime={row.at ?? undefined}>{date}</time>}</footer>
            </article>;
          })}
          {reviewsUnread && <p>{c("Written reviews are temporarily unavailable.")}</p>}
          {ratedCauses.map(({ cause, route, rest, written }) => <article key={route}>
            {written ? <header><strong>{c(rest === 1 ? "{count} more confirmed donor rating" : "{count} more confirmed donor ratings", { count: rest })}</strong></header>
              : <header><strong>{c(cause.ratings.count === 1 ? "{count} confirmed donor rating" : "{count} confirmed donor ratings", { count: cause.ratings.count })}</strong>
                <OrganizerRating figure={(cause.ratings.sum / cause.ratings.count).toFixed(1)} count={cause.ratings.count} /></header>}
            <Link href={`/cause/${route}?tab=reviews`}>{seedCauseTitle({ routeId: route }, cause.title, locale)}</Link>
          </article>)}
          {/* The loading row has the shape of a rating row, so the list fills in without moving. */}
          {!reviewCount && !reviewsUnread && (loading ? <div role="status" aria-busy="true">
            <span className="sr-only">{c("Loading reviews…")}</span>
            <article className={styles.ratingRow} aria-hidden="true">
              <header><span className={`${styles.anonymousAvatar} sl-skel`} /><SkeletonLine width={112} height={16} /></header>
              <footer><SkeletonLine width="56%" height={14} /></footer>
            </article>
          </div>
            : <div className={styles.reviewEmpty}><strong>{c("No reviews yet")}</strong><p>{c(rateable ? "Donors can rate a cause once it is finished." : "These causes aren’t rated. Look for photos of what the money bought on each cause’s page.")}</p></div>)}
        </div>
      </section>
    </>}
    {web || donor ? null : giving}
    <PublicSupports handle={handle} supports={preview ? [] : organizer?.supports}
      sayNone={donor && !giving} locale={locale} />
    </WebColumn>

    {totalShown && hasData && !donor && <TotalRaisedSheet causes={[...running, ...completed]} total={totalOf(false)} format={format} open={totalOpen} onClose={() => setOption("total")} c={c} />}
    {report && address && <CauseV1ReportSheet layer={report.layer} open causeId={report.causeId} name={`@${handle}`} organizerWallet={address}
      onClose={() => setReport(null)} onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} />}
    <CardPeek ref={peek} cards={running.map(({ card }) => card)} />
    <footer className={styles.powered}><PoweredByStellar /></footer>
    {toastNode}
  </div>;
}
