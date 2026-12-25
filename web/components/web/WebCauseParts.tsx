"use client";

import { useEffect, useState, type ReactNode } from "react";
import { preload } from "react-dom";
import Link from "next/link";
import { RiArrowLeftSLine, RiArrowRightSLine, RiBookOpenLine, RiFireFill, RiFlag2Fill, RiGroupLine, RiMapPinLine, RiSparkling2Fill, RiStarFill,
  RiStarLine, RiTimeLine } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import { useT } from "@/components/I18nProvider";
import { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import { causeHref, goalDisplay, percent, Raised, raisedLine, raisedText, ratingFor, ReasonLine } from "@/components/screens/PrototypeCausesScreen";
import { ratingLabel } from "@/components/ui/OrganizerRating";
import { useQuickDonateOpen } from "@/components/web/WebCauseLinks";
import { useWebStory, WebStoryPhotos } from "@/components/web/WebStory";
import type { WebHighlightKind } from "@/lib/donate-catalog";
import type { ForYouReason } from "@/lib/for-you";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { homeCount } from "@/lib/i18n/revamp-home";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import type { PrototypeCause } from "@/lib/prototype-causes";
import { usdcAsDollars } from "@/lib/ui/cause-amounts";
import { mediaSources, type MediaWidth } from "@/lib/ui/optimized-media";
import styles from "./WebCauses.module.css";

type Locale = ReturnType<typeof useT>["locale"];
/** A card's kind badge, or a highlight's (Spotlight walks one category's open causes). */
export type CauseMark = "trending" | "almost";
type HighlightKind = WebHighlightKind | "spot";

const DAY = 86_400;
/** How long "+$X just now" stays in place of "raised of …" after a gift lands (Galeri v2.6). */
const GIFT_MS = 2600;

/** Cents as the web version's dollars: 31262 to "$312.62". */
export const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** A cause read in USDC (so in dollars on the web); an earlier XLM cause adds nothing to a dollar sum. */
export const inDollars = (cause: PrototypeCause) => !cause.raisedUnavailable && usdcAsDollars(raisedText(cause)) !== null;
/** What a set of causes raised in dollars, or null when none of them reads in USDC. */
export function raisedSum(causes: readonly PrototypeCause[]): string | null {
  const counted = causes.filter(inDollars);
  return counted.length ? dollars(counted.reduce((sum, cause) => sum + cause.raised, 0)) : null;
}
const photosOf = (cause: PrototypeCause) => cause.image ? [cause.image, ...(cause.photos ?? []).filter(src => src !== cause.image)] : cause.photos ?? [];
/** How wide a photo is drawn: on a highlight's big card, and on a cause card. */
const BIG_PHOTO = { sizes: "(max-width: 1200px) 400px, 640px", minWidth: 828 } as const;
const CARD_PHOTO = { sizes: "(max-width: 1200px) 360px, 520px", minWidth: 640 } as const;
/** Starts a cause's first photo before its card is drawn, in the very file the card will ask for. */
export function warmCausePhoto(cause: PrototypeCause, big = false) {
  const [photo] = photosOf(cause);
  if (!photo) return;
  const { sizes, minWidth } = big ? BIG_PHOTO : CARD_PHOTO;
  const { src, srcSet, sizes: imageSizes } = mediaSources(photo, sizes, { min: minWidth });
  preload(src, { as: "image", imageSrcSet: srcSet, imageSizes, fetchPriority: big ? "high" : undefined });
}
const town = (place: string) => place.split(",").slice(0, 2).join(",").trim();

function startedLine(locale: Locale, cause: PrototypeCause) {
  if (!cause.pick) return "";
  const days = Math.floor((Number(cause.pick.now) - Number(cause.pick.createdAt)) / DAY);
  return days < 1 ? webCausesCopy(locale, "Started today")
    : webCausesCopy(locale, days === 1 ? "Started {n} day ago" : "Started {n} days ago", { n: days.toLocaleString("en-US") });
}
function daysLine(locale: Locale, cause: PrototypeCause) {
  if (cause.status !== "Funding" || cause.daysLeft === undefined) return "";
  return cause.daysLeft > 0 ? homeCount(locale, cause.daysLeft, "{count} day left", "{count} days left") : causesCopy(locale, "Last day");
}

/** Plays its story only while half of it is on screen (and Quick donate is not over it). */
function useOnScreen() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry.intersectionRatio >= 0.5), { threshold: [0, 0.5, 1] });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, seen] as const;
}

/** A highlight's icon (the pills', Home's hero tabs' and Browse's) and its name. */
export const HIGHLIGHT_ICON = { trending: RiFireFill, new: RiSparkling2Fill, almost: RiFlag2Fill, closest: RiFlag2Fill } as const;
const HIGHLIGHT_NAME = { trending: "Trending", new: "New", almost: "Almost there" } as const;
export const highlightName = (locale: Locale, kind: WebHighlightKind) =>
  kind === "closest" ? webCausesCopy(locale, "Closest to goal") : causesCopy(locale, HIGHLIGHT_NAME[kind]);

export function Badge({ kind }: { kind: WebHighlightKind }) {
  const { locale } = useT();
  const Icon = HIGHLIGHT_ICON[kind];
  return <span className={styles.badge} data-kind={kind}><Icon size={15} aria-hidden="true" />{highlightName(locale, kind)}</span>;
}

/** The organizer, the same on every card (owner, Galeri v2.4): photo, @handle, then "Organizer · ★ 4.8 (12)". Links to
 *  their page when they have a handle. */
function OrganizerRow({ cause }: { cause: PrototypeCause }) {
  const { locale } = useT();
  const handle = cause.organizer.startsWith("@") ? cause.organizer.slice(1) : null;
  const rating = ratingFor(cause, true);
  const body = <>
    <AccountAvatar name={cause.organizer.replace(/^@/, "").replaceAll("_", " ")} photoUrl={cause.avatar ?? null} size={36} alt="" />
    <span><b>{cause.organizer}</b>
      <small>{webCopy(locale, "Organizer")}{cause.organizerRatingUnread ? null : <> · {rating
        ? <><RiStarFill size={14} aria-hidden="true" /><span aria-hidden="true">{rating.figure}{rating.count ? ` (${rating.count.toLocaleString("en-US")})` : ""}</span>
          <span className="sr-only">{ratingLabel(locale, rating)}</span></>
        : <><RiStarLine size={14} aria-hidden="true" />{webCopy(locale, "No ratings yet")}</>}</>}</small></span>
  </>;
  return handle ? <Link href={`/organizer/${handle}`} className={styles.org} prefetch={false}>{body}</Link> : <span className={styles.org}>{body}</span>;
}

/**
 * A cause's photos as a story (components/web/WebStory, as Home's hero and Quick donate play them). A click on the photo
 * opens Quick donate (the link under it, which WebCauseLinks takes over); the arrows and a trackpad swipe step. In a
 * highlight (`onEdge`) the last photo hands over to the next cause; a card's story loops. `eager` starts the first photo
 * as the frame is drawn, `priority` ahead of the others; until it is there its place shimmers and the next ones wait.
 */
function StoryFrame({ cause, className, sizes, minWidth, eager = false, priority = false, onEdge, startLast = false, children }: {
  cause: PrototypeCause; className: string; sizes: string; minWidth: MediaWidth; eager?: boolean; priority?: boolean;
  onEdge?: (by: 1 | -1) => void; startLast?: boolean; children?: ReactNode;
}) {
  const { locale } = useT();
  const photos = photosOf(cause);
  const [box, seen] = useOnScreen();
  const popup = useQuickDonateOpen();
  const edge = photos.length ? onEdge : undefined;
  const story = useWebStory(photos.length, { active: seen && !popup, onEdge: edge, entry: edge ? { visit: 0, last: startLast } : null });
  const steps = edge ? true : photos.length > 1;
  const [waiting, setWaiting] = useState(true);
  return <div ref={box} className={`${styles.reel} ${className}`}>
    <div className={`${styles.reelFrame} ${story.frameClass}`} {...story.frame}>
      {/* Not on the cards still far below: their shimmer would run unseen. */}
      {photos.length && waiting && (eager || seen) ? <i className={`${styles.reelWait} sl-skel`} aria-hidden="true" /> : null}
      {photos.length ? <WebStoryPhotos story={story} photos={photos} sizes={sizes} minWidth={minWidth} loading="lazy" eagerFirst={eager} priority={priority}
        onFirst={() => setWaiting(false)} ahead={seen && !waiting} barsClassName={styles.reelBars} />
        : <span className={styles.reelEmpty} aria-hidden="true" />}
      <Link href={causeHref(cause.id, true)} className={styles.reelOpen} tabIndex={-1} aria-hidden="true" draggable={false} prefetch={false} />
      {children}
      {steps && <>
        <button type="button" className={styles.reelArrow} data-side="prev" aria-label={webCausesCopy(locale, "Previous photo")} onClick={() => story.step(-1)}>
          <RiArrowLeftSLine size={20} aria-hidden="true" /></button>
        <button type="button" className={styles.reelArrow} data-side="next" aria-label={webCausesCopy(locale, "Next photo")} onClick={() => story.step(1)}>
          <RiArrowRightSLine size={20} aria-hidden="true" /></button>
      </>}
    </div>
  </div>;
}

/** Raised (rolling, MoneyFlow), the goal and share, the bar, donors and one more line. A gift that lands while it is on
 *  screen swaps "raised of …" for "+$X just now" in green for a moment (owner, Galeri v2.4: never over the share). */
function MoneyBox({ cause, foot }: { cause: PrototypeCause; foot: string }) {
  const { locale } = useT();
  const [seen, setSeen] = useState(cause.raised);
  const [gift, setGift] = useState<{ cents: number; at: number } | null>(null);
  if (cause.raised !== seen) {
    setSeen(cause.raised);
    if (cause.raised > seen && inDollars(cause)) setGift({ cents: cause.raised - seen, at: cause.raised });
  }
  useEffect(() => {
    if (!gift) return;
    const timer = window.setTimeout(() => setGift(null), GIFT_MS);
    return () => window.clearTimeout(timer);
  }, [gift]);
  const target = goalDisplay(cause);
  const share = percent(cause);
  const hasBar = cause.target > 0 || cause.progressPercentOverride !== undefined;
  return <div className={styles.money} data-gift={gift ? "" : undefined}>
    <div className={styles.fig}>
      <span className={styles.amt}>
        <b className={styles.big}><Raised cause={cause} flow /></b>
        <span className={styles.of}>
          <span className={styles.ofWas}>{raisedLine(locale, cause, target, true)}</span>
          <span className={styles.ofGift} aria-live="polite">{gift ? webCausesCopy(locale, "+{amount} just now", { amount: dollars(gift.cents) }) : ""}</span>
        </span>
      </span>
      {hasBar ? <span className={styles.share}>{share}%</span> : null}
    </div>
    {hasBar ? <span className={styles.bar} role="img" aria-label={causesCopy(locale, "{percent} of goal").replace("{percent}", `${share}%`)}>
      <i style={{ translate: `${(Math.min(100, share) - 100).toFixed(2)}% 0` }} />
    </span> : null}
    <div className={styles.reach}>
      <span><RiGroupLine size={16} aria-hidden="true" />{cause.donors > 0 ? homeCount(locale, cause.donors, "{count} donor", "{count} donors") : causesCopy(locale, "No donors yet")}</span>
      {foot ? <span>{foot}</span> : null}
    </div>
  </div>;
}

/** Read story opens Quick donate on the full story, Donate on its photos (Galeri v2.6); View cause, once it stops taking
 *  gifts, goes to the cause page (WebCauseLinks opens only causes still taking gifts). */
function Foot({ cause }: { cause: PrototypeCause }) {
  const { locale } = useT();
  const href = causeHref(cause.id, true);
  const open = cause.status === "Funding";
  return <div className={styles.foot}>
    <Link href={href} className={`${styles.btn} ${styles.btnLine}`} data-quick-story prefetch={false} title={webCopy(locale, "Read story")} aria-label={webCopy(locale, "Read story")}>
      <RiBookOpenLine size={18} aria-hidden="true" /><span className={styles.btnText}>{webCopy(locale, "Read story")}</span></Link>
    <Link href={href} className={open ? styles.btn : `${styles.btn} ${styles.btnSoft}`} prefetch={false}>
      {causesCopy(locale, open ? "Donate" : "View cause")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
  </div>;
}

/** One cause card (Galeri v2.6): its photo story with the badge, days left and town, then organizer, title, money, actions. */
export function WebCauseCard({ cause, mark, reason, toGo = false, eager = false, children }: {
  cause: PrototypeCause; mark?: CauseMark; reason?: ForYouReason;
  /** In the Closest to goal (or Almost there) chapter, what it still needs, where For you gives its reason. */
  toGo?: boolean;
  /** Its first photo loads as the card is drawn, not once it nears the window. */
  eager?: boolean;
  /** Drawn over the photo, above its link (Saved causes' bookmark). */
  children?: ReactNode;
}) {
  const { locale } = useT();
  const open = cause.status === "Funding";
  const days = daysLine(locale, cause);
  return <article className={styles.card} data-reveal>
    <StoryFrame cause={cause} className={styles.cardPhoto} {...CARD_PHOTO} eager={eager}>
      <span className={styles.chipsTop}>{!open ? <span className={styles.badge} data-kind="wait"><RiTimeLine size={15} aria-hidden="true" />{causesCopy(locale, cause.status)}</span>
        : mark ? <Badge kind={mark} /> : null}</span>
      {open && days ? <span className={styles.chipsEnd}><span className={styles.chip}><RiTimeLine size={14} aria-hidden="true" />{days}</span></span> : null}
      {cause.place ? <span className={styles.chipsBottom}><span className={styles.chip}><RiMapPinLine size={14} aria-hidden="true" />{town(cause.place)}</span></span> : null}
      {children}
    </StoryFrame>
    <div className={styles.cardBody}>
      <OrganizerRow cause={cause} />
      <h3><Link href={causeHref(cause.id, true)} prefetch={false}>{cause.title}</Link></h3>
      {reason ? <ReasonLine reason={reason} organizer={cause.organizer} /> : toGo ? <WhyLine kind="closest" cause={cause} /> : null}
      <MoneyBox cause={cause} foot={startedLine(locale, cause)} />
      <Foot cause={cause} />
    </div>
  </article>;
}

/** Why a highlighted cause is there: donors this week, when it started, or what it still needs. */
function WhyLine({ kind, cause, mark }: { kind: HighlightKind; cause: PrototypeCause; mark?: CauseMark }) {
  const { locale } = useT();
  const week = cause.pick?.recentDonorCount ?? 0;
  const weekText = webCausesCopy(locale, week === 1 ? "{n} donor this week" : "{n} donors this week", { n: week.toLocaleString("en-US") });
  const toGo = inDollars(cause) && cause.target > cause.raised
    ? <MoneyLine line={webCausesCopy(locale, "{amount} to go", { amount: MONEY_SLOT })} value={dollars(cause.target - cause.raised)} />
    : webCopy(locale, "{n}% of goal", { n: percent(cause) });
  const spot = kind === "spot";
  if (kind === "trending" || (spot && mark === "trending")) return <p className={styles.why} data-kind="trending">
    <RiFireFill size={16} aria-hidden="true" /><span>{spot ? <>{causesCopy(locale, "Trending")} · {weekText}</> : weekText}</span></p>;
  if (kind === "new") return <p className={styles.why} data-kind="new"><RiSparkling2Fill size={16} aria-hidden="true" /><span>{startedLine(locale, cause)}</span></p>;
  return <p className={styles.why} data-kind="almost">
    <RiFlag2Fill size={16} aria-hidden="true" /><span>{spot && mark === "almost" ? <>{causesCopy(locale, "Almost there")} · {toGo}</> : toGo}</span></p>;
}

/**
 * A highlight (Galeri v2.6): a tinted header with its label and arrows (always there; still at 1 / 1), over one cause
 * the arrows, a swipe or the end of its story swap for the next. Trending on All causes (New when nothing trends this
 * week); a category's Spotlight walks its causes still taking gifts.
 */
export function WebHighlight({ kind, causes, head, big = false, markOf }: {
  kind: HighlightKind; causes: PrototypeCause[]; head: ReactNode; big?: boolean; markOf: (cause: PrototypeCause) => CauseMark | undefined;
}) {
  const { locale } = useT();
  const [id, setId] = useState(causes[0]?.id);
  const [move, setMove] = useState<{ dir: 1 | -1; edge: boolean } | null>(null);
  const count = causes.length;
  // The cause in view stays in view when a re-read reorders the list; one that left it gives way to the first.
  const at = Math.max(0, causes.findIndex(cause => cause.id === id));
  const cause = causes[at];
  if (!cause) return null;
  const go = (by: 1 | -1, edge = false) => {
    setMove({ dir: by, edge });
    setId(causes[(at + by + count) % count].id);
  };
  return <article className={styles.hl} data-kind={kind} data-big={big || undefined} data-reveal>
    <header className={styles.hlHead}>{head}
      <div className={styles.nav}>
        <button type="button" aria-label={webCopy(locale, "Previous cause")} disabled={count < 2} onClick={() => go(-1)}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
        <span className={styles.count}><b>{at + 1}</b> / {count}</span>
        <button type="button" aria-label={webCopy(locale, "Next cause")} disabled={count < 2} onClick={() => go(1)}><RiArrowRightSLine size={20} aria-hidden="true" /></button>
      </div>
    </header>
    <div key={cause.id} className={styles.hlBody} data-dir={move?.dir}>
      <StoryFrame cause={cause} className={styles.hlPhoto} {...(big ? BIG_PHOTO : CARD_PHOTO)} eager priority onEdge={count > 1 ? by => go(by, true) : undefined} startLast={move?.edge === true && move.dir < 0} />
      <div className={styles.hlCopy}>
        <OrganizerRow cause={cause} />
        <h3><Link href={causeHref(cause.id, true)} prefetch={false}>{cause.title}</Link></h3>
        <WhyLine kind={kind} cause={cause} mark={markOf(cause)} />
        <MoneyBox cause={cause} foot={cause.status === "Funding" ? daysLine(locale, cause) : causesCopy(locale, cause.status)} />
        <Foot cause={cause} />
      </div>
    </div>
  </article>;
}
