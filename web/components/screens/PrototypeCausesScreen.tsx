"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import { centsToGo, usdcAsDollars } from "@/lib/ui/cause-amounts";
import { isOptimizableMedia } from "@/lib/ui/optimized-media";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { RiArrowDownSLine, RiArrowLeftSLine, RiBookmarkFill, RiBookmarkLine, RiCheckLine, RiCloseCircleFill, RiFireLine, RiHeart3Line, RiSearchLine, RiSeedlingLine, RiUserFollowLine } from "@remixicon/react";
import { createContext, startTransition, use, useCallback, useEffect, useId, useLayoutEffect, useOptimistic, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CardPeek, type OpenPeek, type PeekGroup } from "@/components/CausePeek";
import { CategoryArt, CategoryPicker, daysLeftText, PICKS } from "@/components/HomeCausePicks";
import CauseSwipeCard, { causeListClass, causeSwipeCardClass, CauseSwipeSkeleton } from "@/components/CauseSwipeCard";
import SwipeStrip from "@/components/ui/SwipeStrip";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown, useWebView } from "@/components/WebView";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { useConnectionAllowsExtras } from "@/lib/ui/useConnectionAllowsExtras";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import TapPopover from "@/components/ui/TapPopover";
import CardMoney from "@/components/ui/CardMoney";
import MoneyFlow from "@/components/ui/MoneyFlow";
import CauseCollage from "@/components/ui/CauseCollage";
import { COLLAGE_MAX } from "@/lib/cause-collage";
import { ALL, browseCategories, browseCauseRows, browseStatuses, CAUSE_CATEGORIES, causeCategories, causePickerCategories, categoryPath, categorySlug, donatePicks, filterBrowseCauses } from "@/lib/donate-catalog";
import { donateTabWord, homeCount } from "@/lib/i18n/revamp-home";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { causeApiNamespace, causeV2RouteId, causeV5RouteId } from "@/lib/cause-deployment";
import { fetchCauseV5 } from "@/lib/cause-v5-card";
import { showToast } from "@/lib/entry-toast";
import { useSavedCauses, type SavedCauseToggle } from "@/lib/ui/useSavedCauses";
import { getNavigationEntrySnapshot, isReturnNavigation, subscribeNavigationViewState } from "@/lib/ui/app-navigation";
import { useGoBack } from "@/lib/ui/useGoBack";
import { takeTypedBefore } from "@/lib/ui/typed-before";
import { PROTOTYPE_CAUSES, sampleOrganizerRating, type PrototypeCause } from "@/lib/prototype-causes";
import type { ForYouPick, ForYouReason } from "@/lib/for-you";
import { rememberPickChoice, usePrefersGeneralPicks } from "@/lib/ui/causes-pick-choice";
import { keepCauseCard } from "@/lib/ui/cause-card-handoff";
import { noWait } from "@/lib/ui/no-wait";
import styles from "./PrototypeCausesScreen.module.css";

/** Saved causes in the web version (components/web/WebSavedCauses): loaded only for it, drawn by the server with the page. */
const WebSavedCauses = dynamic(() => import("@/components/web/WebSavedCauses"));

/** Each picks tab: its word, and the rule its list follows (lib/home-campaigns.ts, lib/for-you.ts). */
const PICK_TABS = {
  foryou: { label: "For you", Icon: RiHeart3Line, rule: "Based on causes you helped" },
  trending: { ...PICKS.trending, rule: "3 or more donors in 7 days" },
  almost: { ...PICKS.almost, rule: "Halfway or more, closest first" },
  new: { ...PICKS.new, rule: "Started in the last 14 days" },
} as const;
type PickList = { kind: keyof typeof PICK_TABS; causes: PrototypeCause[]; reasons?: ReadonlyMap<string, ForYouReason> };
const REASON_ICONS = { gave: RiHeart3Line, follow: RiUserFollowLine, popular: RiFireLine, fresh: RiSeedlingLine };

/** Why a For you card is there: the cause the viewer helped, the organizer they follow, or the slot's own kind. */
export function ReasonLine({ reason, organizer }: { reason: ForYouReason; organizer: string }) {
  const { locale } = useT();
  const Icon = REASON_ICONS[reason.kind];
  const text = reason.kind === "gave" ? causesCopy(locale, "Because you helped {title}").replace("{title}", () => reason.title)
    : reason.kind === "follow" ? causesCopy(locale, "You follow {name}").replace("{name}", () => organizer)
    : causesCopy(locale, reason.kind === "popular" ? "Popular this week" : "Few have helped yet");
  return <span className={styles.reason}><Icon size={16} aria-hidden="true" /><span>{text}</span></span>;
}
const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const goalDisplay = (cause: PrototypeCause) => cause.targetDisplay ?? (cause.target > 0 ? money(cause.target) : null);
export const percent = (cause: PrototypeCause) => cause.progressPercentOverride ?? (cause.target ? Math.round((cause.raised / cause.target) * 10_000) / 100 : 0);
// Prototype `STATUS_TONE_ON_PHOTO` (causeStatus.ts). Scheduled and Refunds open are live contract states the
// prototype has none of: Scheduled reads like Paused (not taking donations yet), Refunds open like Awaiting proof.
const STATUS_TONES: Record<PrototypeCause["status"], "info" | "warning" | "success" | "faded"> = {
  Funding: "info", Paused: "faded", Scheduled: "faded", "Awaiting proof": "warning", "In review": "faded",
  "Proof approved": "success", "Refunds open": "warning", Released: "success", Closed: "faded",
};
const statusTone = (status: PrototypeCause["status"]) => STATUS_TONES[status] ?? "faded";

/** A live catalog id: `v2-N` / `v3-N` open their own route; a bare id is Cause v1 [C18]. */
export function causeHref(id: string, live: boolean) {
  return !live || causeV2RouteId(id) || causeV5RouteId(id) ? `/cause/${id}` : causeV1DetailPath(id);
}

/** A tapped card: the cause's loading frame draws it at once (components/route-loading/CauseDetailLoading.tsx), its cover from
 *  the file the card drew (a card's first image, when it has one). */
const keepCard = (cause: PrototypeCause, card: HTMLElement) => keepCauseCard(cause.id, { title: cause.title, cover: cause.image ?? null, organizer: cause.organizer,
  shown: cause.image && card.querySelector("img")?.currentSrc || undefined });

export function ratingFor(cause: PrototypeCause, live: boolean) {
  if (!live) return sampleOrganizerRating(cause.organizer);
  return cause.organizerRating ? { figure: cause.organizerRating, count: cause.organizerRatingCount ?? 0 } : null;
}

/** Prototype `initials`: the first letters of a handle's words, at most two ("@karangtaruna_rw06" → "KR"). */
function initials(name: string) {
  const words = name.replace(/^@/, "").split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

/** The organizer's round photo at 20px, or their initials in the same grey circle (prototype `.avatar-initials`). */
function OrganizerPic({ cause }: { cause: PrototypeCause }) {
  return cause.avatar
    ? <AccountAvatar name={cause.organizer.replace(/^@/, "").replaceAll("_", " ")} photoUrl={cause.avatar} size={20} alt="" />
    : <span className={styles.initials} aria-hidden="true">{initials(cause.organizer)}</span>;
}

/** The words after the raised figure: "raised of $1,540.00", "raised", or, when the raised figure is unavailable, "Goal
 *  1,540.00" (or nothing), so a card never reads "Value unavailable raised". A goal that is met says that gifts are still taken. An earlier cause's goal in XLM has no sign. */
export function raisedLine(locale: Parameters<typeof causesCopy>[0], cause: PrototypeCause, target: string | null, namesAsset = false) {
  if (cause.raisedUnavailable) return target ? causesCopy(locale, "Goal {goal}").replace("{goal}", target) : null;
  if (cause.goalMet) return `${causesCopy(locale, "raised")} · ${causesCopy(locale, "Goal met, still open")}`;
  // On the web version's wide rows the goal names its asset, as board C-Causes reads: "raised of 1,450.00 USDC".
  const goal = target && usdcAsDollars(raisedText(cause)) !== null ? namesAsset ? `${target} USDC` : `$${target}` : target;
  return goal ? causesCopy(locale, "raised of {goal}").replace("{goal}", goal) : causesCopy(locale, "raised");
}

/** The raised figure with its asset: "312.62 USDC", "0 USDC", or an earlier cause's "2,143.79 XLM". */
export const raisedText = (cause: PrototypeCause) => cause.raisedDisplay ?? (cause.raised === 0 ? "0 USDC" : `${money(cause.raised)} USDC`);

/** The raised figure, plus the estimate note for assistive technology. A USDC figure is printed in dollars, as a cause's
 *  donation rows and the Vault balance are (owner: the web version 16 Dec 2026, the phone 22 Dec 2026). */
export function Raised({ cause, flow = false }: { cause: PrototypeCause; flow?: boolean }) {
  const { locale } = useT();
  // An earlier XLM cause once lists read in dollars, with no quote: its raised figure is unknown, never its XLM.
  if (cause.raisedUnavailable) return <>{VALUE_UNAVAILABLE[locale]}</>;
  const text = raisedText(cause);
  const figure = usdcAsDollars(text) || text;
  // A card rolls its raised figure to a new total (CardMoney); a small card's ellipsis line keeps it as text, since one
  // NumberFlow box cannot be cut short with "…".
  return <>{flow ? <CardMoney value={figure} /> : figure}
    {cause.raisedEstimate && <span className="sr-only">, {causesCopy(locale, "market estimate")}</span>}</>;
}

/** False until the page has come in (globals.css sl-enter-forward and its cards, RouteMotion): the photos past the first screen wait
 *  for that. Drawn with the tap they were a quarter of a second in which the phone answered nothing (owner, 28 Dec 2026). */
const Landed = createContext(true);
const LANDED_MS = 450;
/** What can be in sight as the page comes in: the cards of a strip (a row's card and its gap take 256 px, a pick's more) and
 *  the category rows (one every 376 px or more; the first starts 560 px down under the picks, 120 px without them). What lies
 *  past the window is drawn once the page has come in (30 Dec 2026: five of the eight cards a phone drew first). The app's own
 *  box is measured: a computer's handset and a tablet held sideways are smaller than their window. */
function inSight(rowsTop: number) {
  const { clientWidth, clientHeight } = document.getElementById("app-content") ?? document.documentElement;
  return { cards: Math.ceil((clientWidth - 16) / 256), rows: Math.max(1, Math.ceil((clientHeight - rowsTop) / 376)) };
}
const noSubscription = () => () => undefined;

function CausePhoto({ cause, width = "180px", live, first = false, far = false }: { cause: PrototypeCause; width?: string; live: boolean; first?: boolean;
  /** Not on the first screen: left out of the server's HTML, where the browser asks for every photo within some 1,250 px
   *  while the app's code is still coming, and drawn once the page has come in; come back to, it is drawn at once. */
  far?: boolean;
}) {
  const landed = use(Landed);
  // The cover, joined side by side by the cause's next photos when the card fits more than one (Opsi 3 Kolase).
  const photos = cause.image ? [cause.image, ...(cause.photos ?? []).filter(src => src !== cause.image)].slice(0, COLLAGE_MAX) : [];
  return <span className={styles.photo}>
    {far && !landed ? null : photos.length ? <CauseCollage photos={photos} draw={(src, sizes) =>
      <CardImage src={src} sizes={sizes ?? width} live={live} first={first && sizes === null} />} />
      : <span className={styles.photoEmpty} aria-hidden="true" />}
  </span>;
}

function CardImage({ src, sizes, live, first = false }: { src: string; sizes: string; live: boolean; first?: boolean }) {
  // A live cause's photo is resized only when it is in the public media bucket (lib/ui/optimized-media.ts); if the
  // resized file fails, the original is drawn.
  const [failed, setFailed] = useState(false);
  const optimize = !live || (isOptimizableMedia(src) && !failed);
  // C50 (tester feedback, 19 Dec 2026): the first pick's cover is the page's largest paint on a phone, so it is asked for
  // at once and ahead of the rest (Next 16 deprecates `priority`; HomeCausePicks does the same for Home's first pick).
  const priority = first ? "high" as const : undefined;
  // A picture drawn as given keeps the address Home's card asks for (MediaImg): next/image adds the deployment's number
  // to a file of ours, and a phone that came from Home fetched the disaster photo a second time.
  // eslint-disable-next-line @next/next/no-img-element
  if (!optimize) return <img src={src} alt="" loading={first ? "eager" : "lazy"} decoding="async" fetchPriority={priority} onLoad={noWait} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />;
  return <Image src={src} fill sizes={sizes} alt="" loading={first ? "eager" : undefined} fetchPriority={priority}
    onError={live ? () => setFailed(true) : undefined} />;
}

function Progress({ cause }: { cause: PrototypeCause }) {
  const { locale } = useT();
  if (!cause.target && cause.progressPercentOverride === undefined) return null;
  // Source ProgressFill: the full fill slid left by what is still to raise, so a re-read that moves the total slides it
  // (a transform, CSS); the first value, kept or read, is drawn still.
  return <span className={styles.progress} role="img" aria-label={causesCopy(locale, "{percent} of goal").replace("{percent}", `${percent(cause)}%`)}>
    <span style={{ translate: `${(Math.min(100, percent(cause)) - 100).toFixed(2)}% 0` }} />
  </span>;
}

function Status({ cause }: { cause: PrototypeCause }) {
  return <span className={styles.status} data-tone={statusTone(cause.status)}>{causesCopy(useT().locale, cause.status)}</span>;
}

function CategoryPill({ name }: { name: string }) {
  const { locale } = useT();
  return <span className={styles.categoryPill} data-category={categorySlug(name)}>{causesCopy(locale, name)}</span>;
}

function CardTags({ cause }: { cause: PrototypeCause }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fold, setFold] = useState(false);
  const [first, ...more] = causeCategories(cause);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !more.length) return;
    const measure = () => {
      const chips = [...row.querySelectorAll<HTMLElement>(`.${styles.categoryPill}`)];
      const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
      const width = chips.reduce((sum, chip) => sum + chip.scrollWidth + gap, 0);
      setFold(width + ((row.lastElementChild as HTMLElement | null)?.offsetWidth ?? 0) > row.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    document.fonts.addEventListener("loadingdone", measure);
    return () => { observer.disconnect(); document.fonts.removeEventListener("loadingdone", measure); };
  }, [cause.category, cause.alsoIn, more.length]);
  return <span ref={ref} className={styles.cardTags}>
    <CategoryPill name={first} />
    {more.map(name => <span key={name} data-folded={fold || undefined}><CategoryPill name={name} /></span>)}
    {fold && <span className={styles.morePill}>+{more.length}</span>}
    <Status cause={cause} />
  </span>;
}

/** "9 days left" or "Last day" while it takes gifts, else its status ("Awaiting proof"). */
function whenLine(locale: ReturnType<typeof useT>["locale"], cause: PrototypeCause) {
  if (cause.status !== "Funding") return causesCopy(locale, cause.status);
  return cause.daysLeft === undefined ? "" : daysLeftText(locale, cause.daysLeft);
}

/** "17 donors", or "No donors yet" while nothing has come in. */
function donorsLine(locale: ReturnType<typeof useT>["locale"], cause: PrototypeCause) {
  return cause.donors > 0 ? homeCount(locale, cause.donors, "{count} donor", "{count} donors") : cause.raised === 0 ? causesCopy(locale, "No donors yet") : "";
}

/** "17 donors · 9 days left", "No donors yet · Last day" (prototype `causeReach`), or the status alone. */
function reachLine(locale: ReturnType<typeof useT>["locale"], cause: PrototypeCause) {
  return [cause.status === "Funding" && donorsLine(locale, cause), whenLine(locale, cause)].filter(Boolean).join(" · ");
}

function SaveButton({ title, saved, busy, className, onSave }: { title: string; saved: boolean; busy: boolean; className: string; onSave: () => void }) {
  const { locale } = useT();
  return <button type="button" className={className} aria-pressed={saved} aria-busy={busy || undefined}
    aria-label={causesCopy(locale, saved ? "Remove {title} from saved causes" : "Save {title}").replace("{title}", () => title)} onClick={onSave}>
    {saved ? <RiBookmarkFill size={20} aria-hidden="true" /> : <RiBookmarkLine size={20} aria-hidden="true" />}
  </button>;
}

type SaveProps = { live: boolean; saved: string[]; pending: string | null; onSave: (cause: PrototypeCause) => void; peek: RefObject<OpenPeek | null> };

/** The heading of a cause's popup by its category. Alone in it unless `causes` names the row it stands in. */
const categoryGroup = (locale: ReturnType<typeof useT>["locale"], name: string, causes: PrototypeCause[]): PeekGroup =>
  ({ label: causesCopy(locale, name), icon: <CategoryArt name={name} size={24} />, causes });

/** A cause on the phone's Donate (owner pick "Geser", 23 Dec 2026): Home's card with its bookmark beside it, never on the
 *  photo. A category's row (`row`) shows the organizer's rating where the others show the category, or its donors while the
 *  organizer has none. */
function DonateCard({ cause, live, saved, pending, onSave, peek, group, row = false, first = false, far = false,
  width = row ? "244px" : "(max-width: 500px) 100vw, 360px", reason }: SaveProps & {
  cause: PrototypeCause; row?: boolean; reason?: ForYouReason;
  /** The causes its popup swipes between: its row's; left out, itself alone. */
  group?: PeekGroup;
  /** The first pick on the page: its cover loads eagerly, at high priority (C50). */
  first?: boolean;
  /** Past the first screen of a phone: its cover waits for the app (CausePhoto). */
  far?: boolean;
  /** The card's own width (SwipeStrip.module.css), or as wide as the page. */
  width?: string;
}) {
  const { locale } = useT();
  // A visible card whose tap opens the cause's page prefetches that page's loading frame (the tap then shows it at once),
  // except with Data Saver or on a 2G/3G-class connection, where those optional bytes would compete with the catalog's
  // photos. A card that opens the popup asks for nothing: the popup's own links do, once it is open (owner, 26 Dec 2026).
  const prefetch = useConnectionAllowsExtras() && !cause.peek;
  const [category] = causeCategories(cause);
  const rating = ratingFor(cause, live);
  const target = goalDisplay(cause);
  const dollars = cause.raisedUnavailable || usdcAsDollars(raisedText(cause)) !== null;
  return <li>
    <Link href={causeHref(cause.id, live)} className={causeSwipeCardClass} prefetch={prefetch ? undefined : false} draggable={false} aria-haspopup={cause.peek && "dialog"}
      onClick={event => { keepCard(cause, event.currentTarget); peek.current?.(event, cause.id, group ?? categoryGroup(locale, category, [cause])); }}>
      <CauseSwipeCard title={cause.title} photo={<CausePhoto cause={cause} width={width} live={live} first={first} far={far} />}
        organizer={cause.organizer} photoUrl={cause.avatar ?? null} place={row ? undefined : cause.place}
        tag={row ? rating ? <OrganizerRating figure={rating.figure} count={rating.count} /> : donorsLine(locale, cause) : <><CategoryArt name={category} size={18} />{causesCopy(locale, category)}</>}
        note={row ? whenLine(locale, cause) : reachLine(locale, cause)}
        percent={cause.target || cause.progressPercentOverride !== undefined ? percent(cause) : null}
        raised={cause.raisedUnavailable ? null : <Raised cause={cause} flow />}
        toGo={dollars && !cause.raisedUnavailable && !cause.raisedEstimate && (!live || /^v[345]-/.test(cause.id)) && cause.status === "Funding" ? centsToGo(cause.raised, cause.target) : null}
        goal={target && (dollars ? `$${target}` : `${target} XLM`)} goalMet={cause.goalMet}>
        {reason && <ReasonLine reason={reason} organizer={cause.organizer} />}
      </CauseSwipeCard>
    </Link>
    <SaveButton className={styles.cardSave} title={cause.title} saved={saved.includes(cause.id)} busy={pending === cause.id} onSave={() => onSave(cause)} />
  </li>;
}

export function FeaturedCard({ cause, saved, onSave, live, href = causeHref(cause.id, live), busy = false, peek, group }: {
  cause: PrototypeCause; saved: boolean; onSave?: () => void; live: boolean; href?: string; busy?: boolean; peek: RefObject<OpenPeek | null>; group?: PeekGroup;
}) {
  const { locale } = useT();
  const prefetch = useConnectionAllowsExtras() && !cause.peek; // As DonateCard's.
  const rating = ratingFor(cause, live);
  const target = goalDisplay(cause);
  const web = useWebLayoutShown();
  return <article className={styles.featuredWrap}>
    <Link className={styles.featured} href={href} prefetch={prefetch ? undefined : false} aria-haspopup={cause.peek && "dialog"}
      onClick={event => { keepCard(cause, event.currentTarget); peek.current?.(event, cause.id, group ?? categoryGroup(locale, cause.category, [cause])); }}>
      <span className={styles.featuredImage}><CausePhoto cause={cause} width="(max-width: 500px) 100vw, 480px" live={live} /></span>
      <span className={styles.featuredBody}>
      <CardTags cause={cause} />
      <strong className={styles.featuredTitle}>{cause.title}</strong>
      <span className={styles.byline}>
        <span className={styles.who}>
          <OrganizerPic cause={cause} />
          <span className={styles.organizer}>{[cause.organizer, cause.place].filter(Boolean).join(" · ")}</span>
        </span>
        {rating && <OrganizerRating figure={rating.figure} count={rating.count} />}
      </span>
      <Progress cause={cause} />
      <span className={styles.featureAmount}>
        <span><b><Raised cause={cause} flow /></b>{" "}
          {raisedLine(locale, cause, target, web)}</span>
        {target && <strong aria-hidden="true"><MoneyFlow value={`${percent(cause)}%`} /></strong>}
      </span>
      </span>
    </Link>
    {onSave && <button type="button" className={styles.save} aria-pressed={saved} aria-busy={busy || undefined}
      aria-label={causesCopy(locale, saved ? "Remove {title} from saved causes" : "Save {title}").replace("{title}", cause.title)} onClick={onSave}>
      {saved ? <RiBookmarkFill size={18} aria-hidden="true" /> : <RiBookmarkLine size={18} aria-hidden="true" />}
    </button>}
  </article>;
}

export function SmallCard({ cause, live, list = false, href = causeHref(cause.id, live) }: {
  cause: PrototypeCause; live: boolean; list?: boolean; href?: string;
}) {
  const { locale } = useT();
  const prefetch = useConnectionAllowsExtras();
  const [category, ...more] = causeCategories(cause);
  const target = goalDisplay(cause);
  const web = useWebLayoutShown();
  // A visible card prefetches its cause's loading frame (a tap then shows it at once), except with Data Saver or on a
  // 2G/3G-class connection, where those optional bytes would compete with the catalog's photos.
  return <Link href={href} className={styles.smallCard} data-list={list || undefined} prefetch={prefetch ? undefined : false} onClick={event => keepCard(cause, event.currentTarget)}>
    <span className={styles.smallImage}>
      <CausePhoto cause={cause} live={live} />
      <span className={styles.smallTop}><CategoryPill name={category} />
        {more.length > 0 && <span className={styles.morePill}>+{more.length}</span>}
      </span>
      <span className={styles.smallBottom}><Status cause={cause} /></span>
    </span>
    <span className={styles.smallBody}>
      <strong>{cause.title}</strong>
      <Progress cause={cause} />
      <b className={styles.smallRaised}><Raised cause={cause} /></b>
      <span className={styles.smallSub}>
        {raisedLine(locale, cause, target, web)}</span>
    </span>
  </Link>;
}

function DonateBar({ query, onQuery, status, statuses, onStatus }: {
  query: string; onQuery: (query: string) => void; status: string; statuses: string[]; onStatus: (status: string) => void;
}) {
  const { locale } = useT();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const label = (option: string) => copy(option);
  // The address holds the search and follows each letter a moment later: the field shows the letter itself meanwhile, or it goes
  // back to the old words in between and loses the caret and the word a phone's keyboard is still composing.
  const [words, setWords] = useOptimistic(query);
  // `await`: words typed before the app's code arrived come in with the first drawing, and Next follows the address only after it.
  const search = (next: string) => startTransition(async () => { setWords(next); await null; onQuery(next); });
  const [menuOpen, setMenuOpen] = useState(false);
  useBackCloses(menuOpen, () => setMenuOpen(false));
  const menuId = useId();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const display = status === ALL ? copy("Status") : label(status);
  function focusOption(index: number) {
    menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')[index]?.focus();
  }
  return <div className={styles.filters} role="group" aria-label={copy("Filters")}>
    <label className={styles.search}>
      <RiSearchLine size={20} aria-hidden="true" />
      <input ref={takeTypedBefore} type="search" aria-label={copy("Search causes")} placeholder={copy("Search causes")} autoComplete="off"
        value={words} onChange={event => search(event.target.value)} />
      {words && <button type="button" className={styles.searchClear} aria-label={copy("Clear search")} onClick={() => search("")}>
        <RiCloseCircleFill size={18} aria-hidden="true" /></button>}
    </label>
    {statuses.length > 2 && <TapPopover open={menuOpen} onOpenChange={setMenuOpen} button={{ ref: setTrigger, className: styles.statusPicker,
      "aria-label": `${copy("Status")}: ${display}`, "aria-haspopup": "menu", "aria-controls": menuOpen ? menuId : undefined,
      children: <><span>{display}</span><RiArrowDownSLine size={20} aria-hidden="true" /></> }}>
      <Popover.Portal container={trigger?.closest<HTMLElement>(".sl-app-frame") ?? undefined}>
        <Popover.Content id={menuId} ref={menu} className={styles.statusMenu} align="end" sideOffset={8}
          collisionBoundary={trigger?.closest<HTMLElement>("#app-content") ?? undefined} role="menu"
          aria-label={copy("Status")}
          onOpenAutoFocus={event => { event.preventDefault(); focusOption(statuses.indexOf(status)); }}
          onKeyDown={event => {
            const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              focusOption((index + (event.key === "ArrowDown" ? 1 : -1) + statuses.length) % statuses.length);
            } else if (event.key === "Home" || event.key === "End") {
              event.preventDefault();
              focusOption(event.key === "Home" ? 0 : statuses.length - 1);
            }
          }}>
          {statuses.map(option => <button key={option} type="button" role="menuitemradio" aria-checked={status === option} className={styles.statusMenuOption}
            onClick={() => { onStatus(option); setMenuOpen(false); }}>
            <span>{label(option)}</span>{status === option && <RiCheckLine size={18} aria-hidden="true" />}
          </button>)}
        </Popover.Content>
      </Popover.Portal>
    </TapPopover>}
  </div>;
}

function DonatePicks({ picks, kind, onKind, cards, ...save }: {
  picks: PickList[]; kind: string; onKind: (kind: PickList["kind"]) => void; cards?: number;
} & SaveProps) {
  const { locale } = useT();
  const id = useId();
  const current = picks.find(pick => pick.kind === kind) ?? picks[0];
  const { Icon, rule, label } = PICK_TABS[current.kind];
  const group: PeekGroup = { label: causesCopy(locale, label), icon: <Icon size={20} data-pick={current.kind} />, causes: current.causes };
  // A tab's causes come in from its own side of the tab they replace; the first list is simply there.
  const [side, setSide] = useState<"left" | "right">();
  function choose(next: PickList) {
    if (next !== current) setSide(picks.indexOf(next) > picks.indexOf(current) ? "right" : "left");
    onKind(next.kind);
  }
  // Four tabs do not fit every language at phone width (Indonesian and Vietnamese at 390 px, all at 320 px, measured
  // 14 Dec 2026): the row then scrolls sideways and its edge fades, as the category rows do.
  const tabs = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const list = tabs.current;
    if (list) setMore(list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
  }, []);
  useLayoutEffect(() => {
    if (!tabs.current) return;
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(tabs.current);
    return () => resize.disconnect();
  }, [measure, picks.length]);
  return <section className={styles.picks} aria-label={causesCopy(locale, "Picked causes")}>
    <div ref={tabs} className={styles.pickTabs} data-more={more || undefined} onScroll={measure} role="tablist" aria-label={causesCopy(locale, "Picked causes")} onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = picks.indexOf(current);
      const next = event.key === "Home" ? 0 : event.key === "End" ? picks.length - 1
        : (index + (event.key === "ArrowLeft" ? -1 : 1) + picks.length) % picks.length;
      choose(picks[next]);
      document.getElementById(`${id}-${picks[next].kind}`)?.focus();
    }}>
      {picks.map(pick => <button key={pick.kind} type="button" role="tab" id={`${id}-${pick.kind}`} aria-controls={`${id}-panel`}
        aria-selected={pick.kind === current.kind} tabIndex={pick.kind === current.kind ? 0 : -1} onClick={event => {
          event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
          choose(pick);
        }}>
        {causesCopy(locale, PICK_TABS[pick.kind].label)}
      </button>)}
    </div>
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${current.kind}`}>
      <div key={current.kind} className={styles.pickList} data-from={side}>
        <p className={styles.pickRule} data-kind={current.kind}><Icon size={16} aria-hidden="true" /><span>{webCausesCopy(locale, rule)}</span>
          <span>{homeCount(locale, current.causes.length, "{count} cause", "{count} causes")}</span></p>
        <SwipeStrip key={current.causes.map(cause => cause.id).join(",")} size="pick">
          {current.causes.slice(0, cards).map((cause, index) => <DonateCard key={cause.id} cause={cause} {...save} group={group}
            far={!cards && index > 1} width={current.causes.length > 1 ? "312px" : undefined} reason={current.reasons?.get(cause.id)} first={index === 0} />)}
        </SwipeStrip>
      </div>
    </div>
  </section>;
}

function CategoryRow({ category, causes, restore, far, cards, onSeeAll, ...save }: SaveProps & {
  category: string; causes: PrototypeCause[]; restore?: number; far: boolean; cards?: number; onSeeAll: () => void;
}) {
  const { locale } = useT();
  const ref = useRef<HTMLUListElement>(null);
  const id = useId();
  const name = causesCopy(locale, category);
  useLayoutEffect(() => {
    if (ref.current && restore !== undefined) ref.current.scrollLeft = restore;
  }, [restore]);
  return <section className={styles.categoryRow} aria-labelledby={id}>
    <header className={styles.rowHeading}>
      <span className={styles.categoryArt}><CategoryArt name={category} /></span>
      <h3 id={id}>{name}</h3>
      <Link href={categoryPath(category)} className={styles.seeAll} aria-label={`${causesCopy(locale, "See all")}, ${name}`} onNavigate={onSeeAll}>
        {causesCopy(locale, "See all")}
      </Link>
    </header>
    <SwipeStrip list={ref} size="row" data-category-row={category} aria-label={name}>
      {causes.slice(0, cards).map((cause, index) => <DonateCard key={cause.id} cause={cause} row far={far || (!cards && index > 1)} group={categoryGroup(locale, category, causes)} {...save} />)}
    </SwipeStrip>
  </section>;
}

/** While the Testnet catalog loads, its own card shapes shimmer where the cards will be (picks, category rows, or the
 *  grid); the search bar and headings are already drawn. One "Loading Testnet causes…" for screen readers. */
export function CatalogSkeleton({ part, label }: { part: "picks" | "rows" | "list" | "grid" | "saved" | "featured"; label?: string }) {
  const line = (width: string) => <span className={`${styles.skeletonLine} sl-skel`} style={{ width }} />;
  const small = (key: number) => <span key={key} className={`${styles.smallCard} ${styles.skeletonCard}`}>
    <span className={`${styles.smallImage} sl-skel`} />
    <span className={styles.smallBody}>{line("92%")}{line("64%")}<span className={`${styles.skeletonBar} sl-skel`} />{line("48%")}</span>
  </span>;
  const swipe = (size: "pick" | "row") => <SwipeStrip size={size}>{[0, 1].map(key => <li key={key}><CauseSwipeSkeleton /></li>)}</SwipeStrip>;
  const featured = (key: number) => <span key={key} className={`${styles.featuredWrap} ${styles.skeletonCard}`}>
    <span className={`${styles.featuredImage} sl-skel`} />
    <span className={styles.featuredBody}>{line("38%")}{line("86%")}{line("56%")}<span className={`${styles.skeletonBar} sl-skel`} />{line("70%")}</span>
  </span>;
  const body = part === "picks" ? <div className={styles.picks}>
    <div className={styles.pickTabs}>{[0, 1, 2].map(key => <span key={key} className={`${styles.skeletonPill} sl-skel`} />)}</div>
    <div className={styles.pickRule}>{line("56%")}</div>
    {swipe("pick")}
  </div> : part === "rows" ? <div className={styles.rows}>{[0, 1].map(row => <div key={row} className={styles.categoryRow}>
    <div className={styles.rowHeading}><span className={`${styles.skeletonArt} sl-skel`} />{line("40%")}</div>
    {swipe("row")}
  </div>)}</div> : part === "list" ? <ul className={causeListClass}>{[0, 1].map(key => <li key={key}><CauseSwipeSkeleton /></li>)}</ul> : part === "grid" ? <div className={styles.grid}>{[0, 1, 2, 3].map(key => small(key))}</div>
    : part === "featured" ? featured(0) : <div className={styles.savedList}>{[0, 1].map(key => featured(key))}</div>;
  return label ? <div role="status" aria-busy="true" data-testid="causes-loading">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true">{body}</div>
  </div> : <div aria-hidden="true">{body}</div>;
}

type ScrollSpot = { top: number; strips: Map<string, number> };
const scrollSpots = new Map<string, ScrollSpot>();
const navigationKey = () => getNavigationEntrySnapshot().split(":")[0];
/** The place kept under this history entry. The screen listens to it, not to the entry's id: a tab opens under a new id, and
 *  hearing of it had every card drawn a second time while the page came in (30 Dec 2026). */
const scrollSpot = () => scrollSpots.get(navigationKey());
const noScrollSpot = () => undefined;

/** Prototype `EmptyState`: a page-level one has its gray drawing and sits in the middle of the room left;
 *  one inside a card (`card`) has no drawing. At most one way out, a lighter link under it. */
function EmptyState({ art, title, line, card = false, children }: {
  art?: "search" | "causes"; title: string; line?: string; card?: boolean; children?: ReactNode;
}) {
  return <div className={card ? styles.emptyCard : styles.emptyPage} role="status">
    {/* A static, already-sized line drawing. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {art && !card && <img className={styles.emptyArt} src={`/illustrations/empty-${art}.png`} alt="" width={240} height={240} />}
    <h2>{title}</h2>
    {line && <p>{line}</p>}
    {children && <div className={styles.emptyActions}>{children}</div>}
  </div>;
}

/** Prototype `NoMatch`. A category's page passes no `category`: there the category is the page, not a filter. */
function NoMatch({ query, status, category = ALL, onClear }: { query: string; status: string; category?: string; onClear: () => void }) {
  const { locale } = useT();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const words = query.trim();
  const filtered = category !== ALL || status !== ALL;
  const title = words ? copy("No results for \"{query}\"").replace("{query}", words)
    : status !== ALL ? copy("No causes match") : copy("No {category} causes").replace("{category}", copy(category));
  const line = words && filtered ? "Nothing in these filters matches. Try all causes."
    : status !== ALL ? "Try another status or category." : "Try another word or category.";
  return <EmptyState art="search" title={title} line={copy(line)}>
    <button type="button" className={styles.secondaryButton} onClick={onClear}>{copy(filtered ? "Clear filters" : "Clear search")}</button>
  </EmptyState>;
}

type SavedTitle = { id: string; title: string | null };
/** A saved cause can leave the browse catalog (hidden from search, or closed with nothing raised). Saved still
 *  keeps it, so its proof can be followed (prototype Saved): its title comes from the cause's own public read. */
function useOffCatalogTitles(ids: string[], enabled: boolean): SavedTitle[] {
  const key = enabled ? ids.slice(0, 20).join(",") : "";
  const [titles, setTitles] = useState<{ key: string; rows: SavedTitle[] }>({ key: "", rows: [] });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void Promise.all(key.split(",").map(async id => {
      // A saved `v2-N` / `v3-N` id reads its own deployment's API; a bare saved id is Cause v1.
      if (causeV5RouteId(id)) return { id, title: (await fetchCauseV5(id, controller.signal))?.title ?? null };
      const route = causeV2RouteId(id);
      try {
        const response = await fetch(`/api/public/${causeApiNamespace(route?.key ?? "v1")}/${route ? route.id : id}`, {
          credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal, headers: { Accept: "application/json" },
        });
        const body: unknown = response.ok ? await response.json() : null;
        const campaign = body && typeof body === "object" && (body as { ok?: unknown }).ok === true ? (body as { campaign?: unknown }).campaign : null;
        const title = campaign && typeof campaign === "object" ? (campaign as { title?: unknown }).title : null;
        return { id, title: typeof title === "string" && title.trim() && title.length <= 90 ? title.trim() : null };
      } catch { return { id, title: null }; }
    })).then(rows => { if (!controller.signal.aborted) setTitles({ key, rows }); });
    return () => controller.abort();
  }, [key]);
  if (!key) return [];
  const known = titles.key === key ? titles.rows : [];
  return key.split(",").map(id => known.find(row => row.id === id) ?? { id, title: null });
}

function SavedElsewhereCard({ id, title, live, busy, onRemove }: { id: string; title: string | null; live: boolean; busy: boolean; onRemove: () => void }) {
  const { locale } = useT();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const name = title ?? copy("Cause");
  return <article className={styles.elsewhere}>
    <Link href={causeHref(id, live)} className={styles.elsewhereLink}>
      <strong>{name}</strong>
      <span>{copy("This cause is no longer listed")}</span>
      <span>{copy("Open it to follow its proof and payout.")}</span>
    </Link>
    <button type="button" className={styles.save} data-inline aria-pressed="true" aria-busy={busy || undefined}
      aria-label={copy("Remove {title} from saved causes").replace("{title}", name)} onClick={onRemove}>
      <RiBookmarkFill size={18} aria-hidden="true" />
    </button>
  </article>;
}

const TOGGLE_TOAST: Partial<Record<SavedCauseToggle, string>> = {
  saved: "Saved. It is in Profile, Saved causes",
  removed: "Removed from saved",
  error: "Saved causes could not be updated. Try again.",
  unverified: "Verify your account email to save causes.",
};

export default function PrototypeCausesScreen({ initialSavedOnly = false, categorySlugParam, live = false, causes, loading = false, loadError = null, onRetry,
  archiveLinks = true, onSavedIds, forYou }: {
  initialSavedOnly?: boolean; categorySlugParam?: string; live?: boolean; causes?: PrototypeCause[];
  /** The signed-in donor's For you picks (lib/for-you.ts), shown as the first picks tab; null while they are read (the
   *  picks wait, so Trending never flashes before them); undefined or empty: none (a guest, or no gift yet). */
  forYou?: readonly ForYouPick[] | null;
  loading?: boolean; loadError?: string | null; onRetry?: () => void;
  /** Told the account's saved ids once read (null when they cannot be: failed, unverified or a guest), so the live
   *  Saved catalog reads only the earlier causes saved (CauseV1CausesScreen). */
  onSavedIds?: (ids: readonly string[] | null) => void;
  /** The links to the earlier Testnet (D4) archive. Off once the USDC catalog is the main list (owner decision,
   *  7 Dec 2026): the archive pages stay reachable by direct link, and each earlier cause from Activity, receipts and
   *  Notifications. */
  archiveLinks?: boolean;
}) {
  const { locale } = useT();
  const web = useWebView();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const goBack = useGoBack(categorySlugParam ? "/causes" : "/you");
  const keptSpot = useSyncExternalStore(subscribeNavigationViewState, scrollSpot, noScrollSpot);
  const main = useRef<HTMLDivElement>(null);
  const savedOnly = initialSavedOnly || params.get("saved") === "1";
  const peek = useRef<OpenPeek>(null);
  const savedCauseList = useSavedCauses(live);
  const saved = savedCauseList.ids;
  useEffect(() => {
    if (!onSavedIds || savedCauseList.status === "loading") return;
    onSavedIds(savedCauseList.status === "ready" ? saved : null);
  }, [onSavedIds, savedCauseList.status, saved]);
  const catalog = causes ?? PROTOTYPE_CAUSES;
  const categories = browseCategories(catalog);
  // The Category picker offers every category, as Home's does (owner, 4 Dec 2026); an empty one shows "No … causes".
  // The rows below stay one per category that holds a cause, in the catalog's order.
  const pickerCategories = causePickerCategories(categories);
  // Prototype Category10n: a category page exists only for a category some listed cause has. An empty
  // category, or a slug that names none, opens the Donate page (owner decision, 3 Dec 2026: as the prototype).
  const pageCategory = categorySlugParam ? categories.find(name => categorySlug(name) === categorySlugParam) : undefined;

  const requestedCategory = params.get("c") ?? ALL;
  const category = pageCategory || pickerCategories.find(name => name === requestedCategory || categorySlug(name) === requestedCategory) || ALL;
  const query = params.get("q") ?? "";
  const requestedStatus = params.get("s") ?? ALL;
  const statuses = browseStatuses(pageCategory ? filterBrowseCauses(catalog, pageCategory, ALL) : catalog);
  const status = statuses.includes(requestedStatus) ? requestedStatus : ALL;
  const ready = !loading && !loadError;
  // While the catalog loads, the header already names a known category instead of flashing "Causes".
  const pendingCategory = categorySlugParam && !ready ? CAUSE_CATEGORIES.find(name => categorySlug(name) === categorySlugParam) : undefined;
  const showGrid = !!pageCategory || category !== ALL || !!query.trim();
  const pool = filterBrowseCauses(catalog, category, status);
  const shown = query.trim() ? filterBrowseCauses(pool, ALL, ALL, query) : pool;
  const showPicks = ready && !savedOnly && !categorySlugParam && !query.trim();
  const forYouCauses = (forYou ?? []).flatMap(pick => {
    const cause = pool.find(item => item.id === pick.id);
    return cause ? [{ cause, reason: pick.reason }] : [];
  });
  const picks: PickList[] = !showPicks ? [] : [
    ...(forYouCauses.length ? [{ kind: "foryou" as const, causes: forYouCauses.map(entry => entry.cause),
      reasons: new Map(forYouCauses.map(entry => [entry.cause.id, entry.reason])) }] : []),
    ...donatePicks(pool),
  ];
  const picksPending = showPicks && forYou === null;
  const prefersGeneral = usePrefersGeneralPicks();
  const firstPick = picks[0]?.kind === "foryou" && !prefersGeneral ? "foryou" : "trending";
  const rows = !savedOnly && !showGrid ? browseCauseRows(shown, categories) : [];
  const spot = !savedOnly && !categorySlugParam ? keptSpot : undefined;
  const savedReady = savedCauseList.status === "ready";
  // A page the server drew keeps every row it came with, and its photos further down come once it answers taps.
  const [tapped] = useState(useSyncExternalStore(noSubscription, () => true, () => false));
  const [landed, setLanded] = useState(() => tapped && isReturnNavigation(pathname));
  useEffect(() => {
    if (landed) return;
    const timer = setTimeout(() => startTransition(() => setLanded(true)), LANDED_MS);
    return () => clearTimeout(timer);
  }, [landed]);
  const first = landed || !tapped ? undefined : inSight(picks.length ? 560 : 120);

  function updateParams(updates: Record<string, string | null>) {
    const next = new URLSearchParams(window.location.search);
    next.delete("view");
    for (const [name, value] of Object.entries(updates)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  }

  function keepSpot() {
    const scroller = main.current?.closest<HTMLElement>("#app-content"), key = navigationKey();
    if (!scroller || !key) return;
    const strips = new Map(Array.from(main.current?.querySelectorAll<HTMLElement>("[data-category-row]") ?? [],
      row => [row.dataset.categoryRow ?? "", row.scrollLeft] as const));
    if (scrollSpots.size >= 60) scrollSpots.delete(scrollSpots.keys().next().value ?? "");
    scrollSpots.set(key, { top: scroller.scrollTop, strips });
  }

  useLayoutEffect(() => {
    const scroller = main.current?.closest<HTMLElement>("#app-content");
    if (ready && spot && scroller) scroller.scrollTo({ top: spot.top, behavior: "instant" });
  }, [ready, spot]);

  useEffect(() => {
    if (ready && categorySlugParam && !pageCategory) router.replace("/causes");
  }, [categorySlugParam, pageCategory, ready, router]);

  // Saved belongs to the account (prototype `<Gated><Saved/>`): a guest goes to sign-in and comes back here.
  useEffect(() => {
    if (live && savedOnly && savedCauseList.status === "guest") router.replace(`/signin?next=${encodeURIComponent("/saved")}`);
  }, [live, savedOnly, savedCauseList.status, router]);

  async function toggleSaved(id: string) {
    const result = await savedCauseList.toggle(id);
    const message = TOGGLE_TOAST[result];
    if (message) showToast(copy(message));
  }

  const savedCauses = saved.flatMap(id => {
    const cause = catalog.find(item => item.id === id);
    return cause ? [cause] : [];
  });
  const offCatalog = useOffCatalogTitles(saved.filter(id => !catalog.some(item => item.id === id)), live && savedOnly && ready && savedReady);
  const savedEmpty = savedReady && savedCauses.length === 0 && offCatalog.length === 0;
  const headerCategory = pageCategory ?? pendingCategory;
  // The main list is the Donate tab's page and takes the tab's word, as Home's section does (board farreledwin/salapi#18).
  const title = savedOnly ? copy("Saved causes") : headerCategory ? copy(headerCategory) : donateTabWord(locale);
  // The catalog reader's own error lines are English; the screen shows the translated catalog error.
  const save: SaveProps = { live, saved, pending: savedCauseList.pending, onSave: cause => void toggleSaved(cause.id), peek };
  const errorLine = loadError ? copy("The Causes catalog is unavailable. Refresh and try again.") : "";
  // Its parts rise in one after another as Donate is entered, as Home's and You's do (owner, 10 Dec 2026).
  const phone = <Landed value={landed}><div ref={main} className={`${styles.screen} sl-stagger`} data-tab-veil="">
    {savedOnly || categorySlugParam ? <header className={styles.header}>
      <button type="button" className={styles.back} onClick={goBack} aria-label={copy("Back")}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      {headerCategory && !savedOnly && <span className={styles.categoryArt}><CategoryArt name={headerCategory} /></span>}
      <h1 title={title}>{title}</h1>
    </header> : <h1 className="sr-only">{title}</h1>}

    {loadError && <div className={styles.notice} role="alert"><h2>{copy("Causes could not load")}</h2><p>{errorLine}</p>
      {onRetry && <button type="button" className={styles.secondaryButton} onClick={onRetry}>{copy("Try again")}</button>}</div>}

    {/* The search bar is drawn while the catalog loads (its Status menu waits for the statuses the catalog has). */}
    {!savedOnly && (ready ? catalog.length > 0 : loading) && (!categorySlugParam || pageCategory || pendingCategory) && <DonateBar query={query} status={status} statuses={statuses}
      onQuery={next => updateParams({ q: next })} onStatus={next => updateParams({ s: next === ALL ? null : next })} />}
    {loading && (savedOnly || showGrid || categorySlugParam
      ? <CatalogSkeleton part={savedOnly ? "saved" : "list"} label={copy("Loading Testnet causes…")} />
      : <CatalogSkeleton part="picks" label={copy("Loading Testnet causes…")} />)}
    {picksPending ? <CatalogSkeleton part="picks" label={copy("Loading Testnet causes…")} />
      : picks.length > 0 && <DonatePicks picks={picks} kind={params.get("pick") ?? firstPick} cards={first?.cards} {...save}
      onKind={next => {
        // With For you first, Trending goes in the URL too, so it holds where the choice cannot be kept.
        const personal = picks[0]?.kind === "foryou";
        if (personal) rememberPickChoice(next === "foryou" ? "foryou" : "general");
        updateParams({ pick: next === "trending" && !personal ? null : next });
      }} />}

    {(ready ? catalog.length > 0 : loading && !showGrid) && !savedOnly && !categorySlugParam && <header className={styles.collectionHead}>
      <h2>{copy("All causes")}</h2>
      {ready && <CategoryPicker categories={[ALL, ...pickerCategories]} value={category} copy={copy} look="chip"
        onChange={next => updateParams({ c: next === ALL ? null : next })} />}
    </header>}
    {loading && !savedOnly && !showGrid && !categorySlugParam && <CatalogSkeleton part="rows" />}
    {ready && !categorySlugParam && rows.length > 0 && <div className={styles.rows}>
      {rows.slice(0, first?.rows).map((row, index) => <CategoryRow key={row.category} {...row} {...save} cards={first?.cards} far={!first && index > (picks.length ? 0 : 1)} onSeeAll={keepSpot} restore={spot?.strips.get(row.category)} />)}
    </div>}
    {ready && !savedOnly && showGrid && shown.length > 0 && (!categorySlugParam || pageCategory) &&
      // The cards on screen as Causes is opened follow one another in (RouteMotion, owner 10 Dec 2026); a page read later stays still.
      <ul className={`${causeListClass} sl-stagger`} aria-label={copy("Causes")}>{shown.map((cause, index) => <DonateCard key={cause.id} cause={cause} {...save} far={index > 2} first={index === 0} />)}</ul>}

    {savedOnly && ready && (savedCauseList.status === "loading" || savedCauseList.status === "guest") &&
      <div className={styles.notice} role="status"><p>{copy("Loading saved causes…")}</p></div>}
    {savedOnly && ready && savedCauseList.status === "unverified" &&
      <EmptyState card title={copy("Saved causes")} line={copy("Verify your account email to save causes.")} />}
    {savedOnly && ready && savedCauseList.status === "failed" && <div className={styles.notice} role="alert">
      <p>{copy("Saved causes could not load. Try again.")}</p>
      <button type="button" className={styles.secondaryButton} onClick={savedCauseList.retry}>{copy("Try again")}</button></div>}
    {savedOnly && ready && savedReady && (savedCauses.length > 0 || offCatalog.length > 0) && <div className={styles.savedList}>
      {savedCauses.map(cause => <FeaturedCard key={cause.id} cause={cause} saved busy={savedCauseList.pending === cause.id}
        onSave={() => void toggleSaved(cause.id)} live={live} peek={peek} />)}
      {offCatalog.map(row => <SavedElsewhereCard key={row.id} id={row.id} title={row.title} live={live}
        busy={savedCauseList.pending === row.id} onRemove={() => void toggleSaved(row.id)} />)}
    </div>}
    {savedOnly && ready && savedEmpty && <EmptyState card title={copy("No saved causes")} line={copy("Tap the bookmark on a cause to keep it here.")}>
      <Link href="/causes" className={styles.secondaryButton}>{copy("Browse causes")}</Link>
    </EmptyState>}

    {ready && !savedOnly && shown.length === 0 && (!categorySlugParam || pageCategory) && (catalog.length === 0
      ? <EmptyState art="causes" title={copy("No causes yet")} line={copy("Start the first one.")}>
        <Link href="/create" className={styles.primaryButton}>{copy("Create cause")}</Link>
      </EmptyState>
      : <NoMatch query={query} status={status} category={pageCategory ? ALL : category}
        onClear={() => updateParams({ q: null, c: null, s: null })} />)}

    {/* While XLM is the main list, donors with Testnet XLM still in D4 escrow reach their earlier campaign (and its
        refund) from here, whether the catalog loaded or failed. Hidden once the USDC catalog is the main list. */}
    {live && archiveLinks && !savedOnly && !categorySlugParam &&
      <Link href="/campaigns?mode=testnet" className={styles.legacyBrowse} data-archive-link>{copy("View earlier Testnet campaigns")}</Link>}
    {live && archiveLinks && savedOnly && ready && savedReady &&
      <Link href="/campaigns?mode=testnet&saved=1" className={styles.legacyBrowse}>{copy("View earlier saved Testnet causes")}</Link>}
    <CardPeek ref={peek} cards={catalog} />
  </div></Landed>;
  // Saved causes in the web version on a computer: Donate's cards in a grid (WebSavedCauses), the phone screen kept
  // underneath out of sight (globals.css [data-web-saved] ~ *). The /saved page only: Donate's own web page covers the rest.
  return web && initialSavedOnly ? <>
    <WebSavedCauses catalogLoading={loading} catalogError={!!loadError} onRetryCatalog={onRetry} status={savedCauseList.status} onRetrySaved={savedCauseList.retry}
      saved={savedCauses} offCatalog={offCatalog} pending={savedCauseList.pending} live={live} onRemove={id => void toggleSaved(id)}
      archiveLink={live && archiveLinks} onBack={goBack} />
    {phone}
  </> : phone;
}
