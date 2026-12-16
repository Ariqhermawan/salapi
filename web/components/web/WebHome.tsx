"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine, RiFireFill, RiFlag2Fill, RiSmartphoneLine, RiSparkling2Fill, RiStarLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import MediaImg from "@/components/ui/MediaImg";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { PICK_LABEL } from "@/components/CausePeek";
import VaultPiggyScene from "@/components/vault/VaultPiggyScene";
import WebQuickDonate from "@/components/web/WebQuickDonate";
import { homeCausePickLists, homeCausesClosestFirst, homeCauseHref, homeCauseProgress, type HomeCause, type HomePickKind } from "@/lib/home-campaigns";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { validateMarketPrices } from "@/lib/market-prices";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import { lastFeaturedDisaster, readFeaturedDisaster } from "@/lib/featured-disaster";
import { disasterShowcase } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { entryCopy } from "@/lib/i18n/home-entry";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCopy } from "@/lib/i18n/web-version";
import styles from "./WebHome.module.css";

/** How many causes "This week on Salapi" lists under the lead (canvas board C-Home: two columns of three). */
const WEEK_ROWS = 6;
/** The hero's tabs (owner, 16 Dec 2026: "trending, almost there sama new"), each holding every cause the phone Home's
 *  own rule gives that tag (lib/home-campaigns.ts rankHomeCauses, Trending as #421 set it), best first. Almost there is
 *  the exception: every open cause, closest to its goal first, so the tab always shows (owner, 16 Dec 2026). */
const HERO_TABS: HomePickKind[] = ["trending", "almost", "new"];
const TAB_ICON = { trending: RiFireFill, almost: RiFlag2Fill, new: RiSparkling2Fill };
/** How far a mouse moves before a press on the hero is a drag rather than a click. */
const DRAG_PX = 6;
/** Past this share of the hero's width a drag moves on to the next cause. */
const SWIPE_SHARE = 0.15;
/** The longest a drag's glide may take before the hero sets the cause in place. */
const SETTLE_MS = 900;
/** Past this many causes the hero counts ("3 of 20") instead of a dot each, so the row fits a 1024 px hero; Almost
 *  there holds every open cause. */
const MAX_DOTS = 12;

/** The lead cause, then the week's list: Trending first, then the rest of the open causes in Home's own order. The
 *  hero's tabs: each tag that holds a cause, with all of its causes; Almost there holds every open cause. */
export function webHomeCauses(causes: HomeCause[], now: string): { lead: HomeCause | null; week: HomeCause[]; trending: ReadonlySet<string>;
  tabs: { kind: HomePickKind; causes: HomeCause[] }[] } {
  const ranked = homeCausePickLists(causes, now);
  const order = [...ranked.trending, ...ranked.almost, ...ranked.new, ...causes];
  const unique = order.filter((cause, index) => order.findIndex(other => other.id === cause.id) === index);
  const hero = { ...ranked, almost: homeCausesClosestFirst(causes) };
  return { lead: unique[0] ?? null, week: unique.slice(1, 1 + WEEK_ROWS), trending: new Set(ranked.trending.map(cause => cause.id)),
    tabs: HERO_TABS.filter(kind => hero[kind].length > 0).map(kind => ({ kind, causes: hero[kind] })) };
}

/** The first running disaster that has news (lib/disaster-showcase.ts), for the card under the Vault (board C-Home):
 *  undefined while the vault's cause line or the disasters are read, null when none is illustrated or the read failed. */
function useDisasterNews(causeKey: "v2" | "v3" | null) {
  const [answer, setAnswer] = useState(() => causeKey ? lastFeaturedDisaster(causeKey) : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!causeKey) return;
    const request = new AbortController();
    void readFeaturedDisaster(causeKey, request.signal).then(result => {
      if (request.signal.aborted) return;
      if (result.ok) setAnswer(result);
      else setFailed(true);
    });
    return () => request.abort();
  }, [causeKey]);
  if (!causeKey || (!answer && !failed)) return undefined;
  for (const disaster of answer?.disasters ?? []) {
    const showcase = disasterShowcase({ routeId: `${causeKey}-${disaster.id}` }, disaster.title);
    if (showcase) return { showcase, href: `/cause/${causeKey}-${disaster.id}` };
  }
  return null;
}

/** Only a Cause v2/v3 donates in the app's own flow (the frame Quick donate shows); an earlier cause opens its page. */
const quick = (cause: HomeCause) => /^v[23]-/.test(cause.id);

/**
 * Home's own parts in the web version (owner decision 16 Dec 2026, canvas board C-Home): the hero's causes under the
 * Trending, Almost there and New tabs, the Disaster Vault with its moving piggy, the week's causes with their money and
 * organizers, and the way back to the phone version. Home draws them inside its own
 * box (PrototypeHomeScreen `web`), beside its wallet card, actions and LIVE strip; CSS shows them on a computer only.
 * A cause opens Quick donate, a popup over Home, never the cause's page.
 */
export default function WebHome({ causes, now, vault, causeKey }: { causes: HomeCause[]; now: string; vault: ReactNode;
  /** The Vault's cause line, from its asset (USDC: Cause v3); null while the Vault is read. */
  causeKey: "v2" | "v3" | null }) {
  const { locale } = useT();
  const news = useDisasterNews(causeKey);
  const vaultCopy = disasterVaultCopy(locale);
  const { prices } = useMarketPrices();
  const checked = validateMarketPrices(prices);
  const dollarsOnly = useCatalogDollarsOnly();
  const [open, setOpen] = useState<HomeCause | null>(null);
  const { lead, week, trending, tabs } = webHomeCauses(causes, now);
  const [picked, setPicked] = useState<HomePickKind | null>(null);
  const tab = tabs.find(item => item.kind === picked) ?? tabs[0] ?? null;
  // With no cause in any tag, the hero shows the lead alone, as before, with no tabs.
  const heroCauses = tab ? tab.causes : lead ? [lead] : [];
  // The week's organizers, as Quick donate's organizer card shows them: public photo and profile rating (owner, 16 Dec 2026).
  const weekWallets = week.map(cause => cause.organizer?.wallet);
  const photos = usePublicAccountPhotos(weekWallets);
  const ratings = usePublicOrganizerRatings(weekWallets);
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = tabs.findIndex(item => item.kind === tab?.kind);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    setPicked(next.kind);
    event.currentTarget.querySelector<HTMLElement>(`#web-hero-tab-${next.kind}`)?.focus();
  };
  const amounts = (cause: HomeCause) => causePeekAmounts(cause, checked.status === "unavailable" ? null : checked, dollarsOnly);
  // A USDC cause reads as the web Causes rows and organizer cards do: "$232.04 raised of 1,440.00 USDC".
  const weekMoney = (cause: HomeCause) => {
    const figures = amounts(cause);
    if (figures.unit === "XLM") return { raised: `${figures.raised} XLM`, goal: `${figures.goal} XLM` };
    return { raised: figures.raised, goal: figures.goal && cause.id.startsWith("v3-") ? `${figures.goal.replace("$", "")} USDC` : figures.goal };
  };
  const raisedLine = (cause: HomeCause) => {
    const figures = amounts(cause);
    const raised = figures.unit === "XLM" ? `${figures.raised} XLM` : figures.raised;
    const goal = figures.unit === "XLM" ? `${figures.goal} XLM` : figures.goal;
    return raised && goal ? `${entryCopy(locale, "{amount} raised", { amount: raised })} · ${entryCopy(locale, "Goal {amount}", { amount: goal })}` : null;
  };
  const daysLine = (cause: HomeCause) => {
    const days = causeDaysLeft(cause.fundingDeadline, now);
    return days < 1 ? webCopy(locale, "Ends today") : webCopy(locale, "{n} days left", { n: days });
  };
  const opener = (cause: HomeCause) => quick(cause) ? { onClick: () => setOpen(cause) } : null;

  return <>
    {heroCauses.length ? <section className={styles.lead} data-web-only aria-label={tab ? homeCopy(locale, "Causes") : heroCauses[0].title}>
      {tab ? <div className={styles.heroTabs} role="tablist" aria-label={homeCopy(locale, "Causes")} onKeyDown={onTabKey}>
        {tabs.map(({ kind }) => {
          const Icon = TAB_ICON[kind];
          const on = kind === tab.kind;
          return <button key={kind} type="button" role="tab" id={`web-hero-tab-${kind}`} aria-selected={on} aria-controls="web-hero-panel"
            tabIndex={on ? 0 : -1} onClick={() => setPicked(kind)} data-testid="web-hero-tab"><Icon size={16} aria-hidden="true" />{homeCopy(locale, PICK_LABEL[kind])}</button>;
        })}
      </div> : null}
      {/* A new tab starts at its first cause. */}
      <HeroCarousel key={tab?.kind ?? "lead"} causes={heroCauses} tab={tab?.kind ?? null}>{(cause, near, first) => <>
        {cause.coverSrc ? <MediaImg src={cause.coverSrc} alt="" sizes="760px" minWidth={828} className={styles.leadPhoto} draggable={false}
          loading={near ? "eager" : "lazy"} fetchPriority={first && !picked ? "high" : undefined} /> : null}
        <span className={styles.leadShade} aria-hidden="true" />
        <div className={styles.leadCopy}>
          <p className={styles.chips}>
            {trending.has(cause.id) ? <span className={styles.chipTrend}><RiFireFill size={14} aria-hidden="true" />{homeCopy(locale, "Trending")}</span> : null}
            <span className={styles.chipCat}>{homeCopy(locale, cause.category)}</span>
          </p>
          <h2>{cause.title}</h2>
          <p className={styles.leadBy}>{[cause.organizer?.handle ? `@${cause.organizer.handle}` : null, cause.organizer?.place || null].filter(Boolean).join(" · ")}</p>
          <div className={styles.leadMoney}>
            <span className={styles.bar} role="img" aria-label={webCopy(locale, "{n}% of goal", { n: homeCauseProgress(cause) })}><i style={{ width: `${Math.min(100, homeCauseProgress(cause))}%` }} /></span>
            <span>{raisedLine(cause)} · {daysLine(cause)}</span>
          </div>
          <div className={styles.leadActions}>
            <Link href={homeCauseHref(cause.id)} className={styles.ghost} draggable={false} data-full-story>{webCopy(locale, "Read story")}</Link>
            {quick(cause) ? <button type="button" className={styles.primary} aria-haspopup="dialog" onClick={() => setOpen(cause)} data-testid="web-lead-donate">
              {entryCopy(locale, "Donate")}<RiArrowRightSLine size={20} aria-hidden="true" />
            </button> : <Link href={homeCauseHref(cause.id)} className={styles.primary} draggable={false}>{entryCopy(locale, "Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>}
          </div>
        </div>
      </>}</HeroCarousel>
    </section> : null}

    {/* With no news to show, the Vault takes the news card's place too, so the column under the wallet is not left empty. */}
    <Link href="/vault" className={`${styles.vault}${news === null ? ` ${styles.vaultFill}` : ""}`} data-web-only data-web-wide>
      <span className={styles.vaultCopy}>
        <strong>{homeCopy(locale, "Disaster Vault")}</strong>
        <span><span className={styles.vaultValue}>{vault}</span><small>{webCopy(locale, "Shared pool · Testnet USDC")}</small></span>
      </span>
      <VaultPiggyScene funded className={` ${styles.vaultPig}`} />
    </Link>

    {news ? <Link href={news.href} className={styles.news} data-web-only data-testid="web-home-news">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={news.showcase.photos[0]?.src ?? news.showcase.video.poster} alt="" width={128} height={96} loading="lazy" />
      <span>
        <small>{vaultCopy("In the news")} · {news.showcase.news[0].outlet} · {news.showcase.news[0].date}</small>
        <b>{news.showcase.news[0].headline}</b>
        <span>{vaultCopy("Donate straight to this disaster")}<RiArrowRightSLine size={16} aria-hidden="true" /></span>
      </span>
    </Link> : news === undefined ? <span className={`${styles.news} ${styles.newsWait} sl-skel`} data-web-only aria-hidden="true" /> : null}

    {week.length > 0 ? <section className={styles.week} data-web-only aria-labelledby="web-week-title">
      <div className={styles.weekHead}>
        <h2 id="web-week-title">{webCopy(locale, "This week on Salapi")}</h2>
        <Link href="/causes">{homeCopy(locale, "See all")}</Link>
      </div>
      <ol className={styles.weekList}>
        {week.map((cause, index) => {
          const progress = homeCauseProgress(cause);
          const wallet = cause.organizer?.wallet;
          const handle = cause.organizer?.handle ?? null;
          const rating = wallet ? ratings.get(wallet) : undefined;
          const money = weekMoney(cause);
          const body = <>
            <span className={styles.rank} aria-hidden="true">{String(index + 2).padStart(2, "0")}</span>
            <span className={styles.thumb}>{cause.coverSrc ? <MediaImg src={cause.coverSrc} alt="" sizes="112px" minWidth={128} /> : null}</span>
            <span className={styles.rowCopy}>
              <strong>{cause.title}</strong>
              {/* The organizer as Quick donate's card shows them; the rating once it is read, never a guess first. */}
              <span className={styles.rowBy} data-testid="web-week-organizer">
                {wallet ? <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet} photoUrl={photos.get(wallet) ?? null} size={20} alt="" /> : null}
                {handle ? <span className={styles.rowHandle}>@{handle}</span> : null}
                {rating === undefined ? null : rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} />
                  : <em><RiStarLine size={14} aria-hidden="true" />{webCopy(locale, "No ratings yet")}</em>}
                <span className={styles.rowCat}>{homeCopy(locale, cause.category)}</span>
              </span>
              <span className={styles.rowMoney} data-testid="web-week-money">{money.raised === null ? VALUE_UNAVAILABLE[locale] : <>
                <b>{money.raised}</b> {money.goal ? causesCopy(locale, "raised of {goal}").replace("{goal}", money.goal) : causesCopy(locale, "raised")}
              </>}</span>
              <span className={styles.rowBar}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, progress)}%` }} /></span><b>{progress}%</b></span>
            </span>
          </>;
          const action = opener(cause);
          return <li key={cause.id}>
            {action ? <button type="button" className={styles.row} aria-haspopup="dialog" aria-label={`${webCopy(locale, "Quick donate")}: ${cause.title}`} {...action} data-testid="web-week-row">{body}</button>
              : <Link href={homeCauseHref(cause.id)} className={styles.row}>{body}</Link>}
          </li>;
        })}
      </ol>
    </section> : null}

    <a href="/web?version=phone" className={styles.phoneSwitch} data-web-only data-testid="web-phone-version">
      <RiSmartphoneLine size={18} aria-hidden="true" />{webCopy(locale, "Phone version")}
    </a>

    {open ? <WebQuickDonate key={open.id} cause={open} onClose={() => setOpen(null)} /> : null}
  </>;
}

/**
 * The hero's causes side by side, one in view (owner, 16 Dec 2026: "bisa swipe campaign campaign yg ada di kategori
 * tersebut"): a trackpad swipes them natively (scroll snap), a mouse drags them, the arrows and the arrow keys step,
 * and the dots say where it is and jump. Nothing plays on its own (board C-Home has no autoplay). Only the cause in
 * view takes focus and clicks; a drag never ends in a click.
 */
function HeroCarousel({ causes, tab, children }: { causes: HomeCause[]; tab: HomePickKind | null;
  children: (cause: HomeCause, near: boolean, first: boolean) => ReactNode }) {
  const { locale } = useT();
  const track = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; left: number; id: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [index, setIndex] = useState(0);
  const count = causes.length;
  // A re-read that shortens the list never leaves the dots past its end.
  const at = Math.min(index, count - 1);
  const go = (to: number) => {
    const node = track.current;
    if (!node) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollTo({ left: Math.max(0, Math.min(count - 1, to)) * node.clientWidth, behavior: calm ? "auto" : "smooth" });
  };
  const onScroll = () => {
    const node = track.current;
    if (!node?.clientWidth) return;
    setIndex(Math.round(node.scrollLeft / node.clientWidth));
    // A drag's glide has arrived: snap comes back on.
    if (node.dataset.drag && Math.abs(node.scrollLeft - Number(node.dataset.drag)) < 2) node.removeAttribute("data-drag");
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || count < 2) return;
    press.current = { x: event.clientX, left: event.currentTarget.scrollLeft, id: event.pointerId, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = press.current;
    const node = event.currentTarget;
    if (!from || from.id !== event.pointerId) return;
    const dx = event.clientX - from.x;
    if (!from.moved) {
      if (Math.abs(dx) < DRAG_PX) return;
      // Captured only once it is a drag, so a plain click still reaches Read story or Donate.
      from.moved = true;
      node.setPointerCapture(event.pointerId);
      node.dataset.drag = "";
    }
    node.scrollLeft = from.left - dx;
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const from = press.current;
    press.current = null;
    if (!from?.moved) return;
    const node = event.currentTarget;
    dragged.current = true;
    window.setTimeout(() => { dragged.current = false; });
    const dx = event.clientX - from.x;
    const start = Math.round(from.left / node.clientWidth);
    const to = Math.max(0, Math.min(count - 1, Math.abs(dx) > node.clientWidth * SWIPE_SHARE ? start + (dx < 0 ? 1 : -1) : start));
    // Snap stays off until the glide reaches the cause (onScroll), so the track never jumps to the nearest one first;
    // a glide that never arrives is set in place.
    node.dataset.drag = String(to * node.clientWidth);
    go(to);
    window.setTimeout(() => {
      if (!node.dataset.drag) return;
      node.scrollLeft = to * node.clientWidth;
      node.removeAttribute("data-drag");
    }, SETTLE_MS);
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!dragged.current) return;
    dragged.current = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    // The cause that had focus goes inert: focus waits on the carousel, and Tab enters the cause in view. It moves
    // before the glide starts: a focus ring drawn mid-glide makes the browser snap back and drop the glide.
    if (event.target !== event.currentTarget && (event.target as Element).closest("[data-hero-slide]")) event.currentTarget.focus({ preventScroll: true });
    go(at + (event.key === "ArrowRight" ? 1 : -1));
  };
  const panel = tab ? { role: "tabpanel", id: "web-hero-panel", "aria-labelledby": `web-hero-tab-${tab}` } : { role: "group" };

  return <div className={styles.heroCarousel} {...panel} aria-roledescription="carousel" tabIndex={-1} onKeyDown={onKeyDown} data-testid="web-hero">
    <div ref={track} className={styles.heroTrack} data-many={count > 1 || undefined} onScroll={onScroll} onPointerDown={onPointerDown}
      onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onClickCapture={onClickCapture}>
      {causes.map((cause, slide) => <div key={cause.id} className={styles.heroSlide} role="group" aria-roledescription="slide" aria-label={cause.title}
        inert={slide !== at} data-hero-slide>{children(cause, Math.abs(slide - at) <= 1, slide === 0)}</div>)}
    </div>
    {count > 1 ? <div className={styles.heroNav}>
      <button type="button" aria-label={webCopy(locale, "Previous cause")} disabled={at === 0} onClick={() => go(at - 1)}><RiArrowLeftSLine size={22} aria-hidden="true" /></button>
      {count > MAX_DOTS ? <span className={styles.heroCount}>{entryCopy(locale, "{n} of {count}", { n: at + 1, count })}</span>
        : <div className={styles.heroDots}>
          {causes.map((cause, slide) => <button key={cause.id} type="button" aria-label={entryCopy(locale, "{n} of {count}", { n: slide + 1, count })}
            aria-current={slide === at || undefined} onClick={() => go(slide)} />)}
        </div>}
      <button type="button" aria-label={webCopy(locale, "Next cause")} disabled={at === count - 1} onClick={() => go(at + 1)}><RiArrowRightSLine size={22} aria-hidden="true" /></button>
    </div> : null}
  </div>;
}
