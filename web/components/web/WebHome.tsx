"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { RiAddLine, RiArrowLeftSLine, RiArrowRightSLine, RiArrowRightUpLine, RiBookOpenLine, RiFireFill, RiFlag2Fill, RiSparkling2Fill } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import AccountAvatar from "@/components/AccountAvatar";
import CauseSwipeCard, { causeSwipeCardClass } from "@/components/CauseSwipeCard";
import { OrganizerRatingSlot } from "@/components/ui/OrganizerRating";
import { PICK_LABEL } from "@/components/CausePeek";
import { IllustrationChip, NewsDay, NewsMark } from "@/components/vault/DisasterShowcase";
import { useWelcome } from "@/components/welcome/WelcomeProvider";
import { openQuickDonate, useHeldCauses } from "@/components/web/WebCauseLinks";
import WebCauseStory from "@/components/web/WebCauseStory";
import { causeStoryPhotos } from "@/components/web/WebStory";
import { causeGoalMetStillOpen } from "@/lib/cause-deployment";
import { homeCausePickLists, homeCausesClosestFirst, homeCauseHref, homeCauseProgress, type HomeCause, type HomePickKind } from "@/lib/home-campaigns";
import { causePeekAmounts, causeToGo } from "@/lib/ui/cause-amounts";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { validateMarketPrices } from "@/lib/market-prices";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import { DISASTER_SHOWCASES } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { entryCopy } from "@/lib/i18n/home-entry";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import styles from "./WebHome.module.css";

/** "This week on Salapi" beside the big cause, and the cards of "More causes" under it (canvas 89sDHKzHYaJCg5EbU2T8JV). */
const WEEK_ROWS = 3;
const MORE_CARDS = 3;
/** Two rows of the week in a short window, none under an organizer's own causes there (WebHome.module.css and
 *  PrototypeHomeScreen.module.css hide the others until the page is live). */
const SHORT = "(max-height:840px)";
const watchShort = (changed: () => void) => {
  const query = matchMedia(SHORT);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
/** The hero's tabs (owner, 16 Dec 2026: "trending, almost there sama new"), each holding the causes the phone Home's
 *  own rule gives that tag (lib/home-campaigns.ts rankHomeCauses, Trending as #421 set it), best first. Almost there is
 *  the exception: every open cause, closest to its goal first, so the tab always shows (owner, 16 Dec 2026). */
const HERO_TABS: HomePickKind[] = ["trending", "almost", "new"];
const TAB_ICON = { trending: RiFireFill, almost: RiFlag2Fill, new: RiSparkling2Fill };
/** Past this many causes the hero counts ("3 of 20") instead of a dot each, so the row fits a 1024 px hero; Almost
 *  there holds every open cause. */
const MAX_DOTS = 12;

/** The illustrated disaster this cause is, known by its cover: the app draws that photo only over the seeded cause
 *  (lib/i18n/cause-seed-content.ts). */
const showcaseOf = (cause: HomeCause) => DISASTER_SHOWCASES.find(item => item.routeId === cause.id && item.photos[0].src === cause.coverSrc);

/** Only a Cause v2 to v5 donates in the app's own flow (the frame Quick donate shows); an earlier cause opens its page. */
const quick = (cause: HomeCause) => /^v[2-5]-/.test(cause.id);

/** Every cause has one place on the page (owner, 23 Dec 2026): the lead; the disaster in the news on its own card; the
 *  week's rows; the cards of More causes; whatever is left moves through the hero under its tags. A tag's best cause goes
 *  to the lists last, so its tab keeps it while there are causes enough. */
export function webHomeCauses(causes: HomeCause[], now: string, rows = WEEK_ROWS): { lead: HomeCause | null; week: HomeCause[]; more: HomeCause[]; news: HomeCause | null;
  trending: ReadonlySet<string>; tabs: { kind: HomePickKind; causes: HomeCause[] }[] } {
  const ranked = homeCausePickLists(causes, now);
  const order = [...ranked.trending, ...ranked.almost, ...ranked.new, ...causes];
  const unique = order.filter((cause, index) => order.findIndex(other => other.id === cause.id) === index);
  const hero = { ...ranked, almost: homeCausesClosestFirst(causes) };
  const news = unique.length > 1 + rows ? unique.find(cause => quick(cause) && showcaseOf(cause)?.past === false) ?? null : null;
  const [lead = null, ...rest] = unique.filter(cause => cause !== news);
  const best = new Set(HERO_TABS.map(kind => hero[kind].find(cause => cause !== lead && cause !== news)));
  const listed = [...rest.filter(cause => !best.has(cause)), ...rest.filter(cause => best.has(cause))];
  const week = listed.slice(0, rows);
  const cards = listed.slice(rows, rows + MORE_CARDS);
  // A row with a gap in it is left out; its causes stay in the hero.
  const more = cards.length === MORE_CARDS ? cards : [];
  const placed = new Set([news, ...week, ...more].map(cause => cause?.id));
  return { lead, week, more, news, trending: new Set(ranked.trending.map(cause => cause.id)),
    tabs: HERO_TABS.map(kind => ({ kind, causes: hero[kind].filter(cause => !placed.has(cause.id)) })).filter(tab => tab.causes.length > 0) };
}

/**
 * Home's own parts in the web version (owner pick, 23 Dec 2026, canvas 89sDHKzHYaJCg5EbU2T8JV option 1): the big cause
 * under the Trending, Almost there and New tabs, "This week on Salapi" beside it, then More causes, the disaster in the
 * news and the way to start a cause. Home draws them inside its own box (PrototypeHomeScreen `web`), beside its wallet
 * card, actions and LIVE strip; CSS shows them on a computer only. A cause opens Quick donate, a popup over Home that
 * starts at $0, never the cause's page: its buttons here, and its photo and its title as Donate's cards do (owner, 26 Dec
 * 2026), links to its page that WebCauseLinks takes over.
 */
export default function WebHome({ causes, now, mine = false, waiting = false }: { causes: HomeCause[]; now: string;
  /** The organizer's own causes stand over the week's, and take its third row's room; in a short window all of it. */
  mine?: boolean;
  /** Home's catalog is still read: the lead's and the week's places stand, so nothing under them moves. */
  waiting?: boolean }) {
  const { locale } = useT();
  const { prices } = useMarketPrices();
  const checked = validateMarketPrices(prices);
  const dollarsOnly = useCatalogDollarsOnly();
  useHeldCauses(causes);
  // Under the guest welcome no photo here is seen: none is asked for before its own buttons answer (as HomeCausePicks).
  const covered = useWelcome().open;
  const short = useSyncExternalStore(watchShort, () => matchMedia(SHORT).matches, () => false);
  const { lead, week, more, news, trending, tabs } = webHomeCauses(causes, now, short && mine ? 0 : short || mine ? 2 : WEEK_ROWS);
  const [picked, setPicked] = useState<HomePickKind | null>(null);
  const tab = tabs.find(item => item.kind === picked) ?? tabs[0] ?? null;
  // With no cause in any tag, the hero shows the lead alone, with no tabs.
  const heroCauses = tab ? tab.causes : lead ? [lead] : [];
  // Every organizer on show, as Quick donate's organizer card shows them: public photo and profile rating (owner, 16 Dec
  // 2026). Read once for all the tabs, the first tab's first, so a tab switch reads nothing.
  const wallets = [...tabs.flatMap(item => item.causes), ...(lead ? [lead] : []), ...more, ...(news ? [news] : [])].map(cause => cause.organizer?.wallet);
  const photos = usePublicAccountPhotos(wallets);
  const ratings = usePublicOrganizerRatings(wallets);
  // The rating once it is read, never a guess first.
  const organizer = (cause: HomeCause, size: number) => {
    const wallet = cause.organizer?.wallet;
    const handle = cause.organizer?.handle ?? null;
    const rating = wallet ? ratings.get(wallet) : undefined;
    return <>
      {wallet ? <span className={styles.face}><AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet} photoUrl={photos.get(wallet) ?? null} size={size} alt="" /></span> : null}
      {handle ? <span className={styles.handle}>@{handle}</span> : null}
      <OrganizerRatingSlot rating={rating} />
      {cause.organizer?.place ? <span className={styles.place}>{cause.organizer.place}</span> : null}
    </>;
  };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = tabs.findIndex(item => item.kind === tab?.kind);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    setPicked(next.kind);
    event.currentTarget.querySelector<HTMLElement>(`#web-hero-tab-${next.kind}`)?.focus();
  };
  // A USDC cause reads as the web Causes rows and organizer cards do: "$232.04 raised of 1,440.00 USDC".
  const money = (cause: HomeCause) => {
    const figures = causePeekAmounts(cause, checked.status === "unavailable" ? null : checked, dollarsOnly);
    if (figures.unit === "XLM") return { raised: `${figures.raised} XLM`, goal: `${figures.goal} XLM` };
    return { raised: figures.raised, goal: figures.goal && /^v[345]-/.test(cause.id) ? `${figures.goal.replace("$", "")} USDC` : figures.goal };
  };
  const daysLine = (cause: HomeCause) => {
    const days = causeDaysLeft(cause.fundingDeadline, now);
    return days < 1 ? webCopy(locale, "Ends today") : webCopy(locale, "{n} days left", { n: days });
  };
  const donorsLine = ({ donorCount }: HomeCause) => !donorCount ? null
    : donorCount === 1 ? disasterVaultCopy(locale)("1 donor") : disasterVaultCopy(locale)("{n} donors").replace("{n}", donorCount.toLocaleString("en-US"));
  const tagLine = (cause: HomeCause) => trending.has(cause.id)
    ? <><RiFireFill size={16} aria-hidden="true" />{homeCopy(locale, "Trending")}</> : homeCopy(locale, cause.category);
  /** The bar, what came in at the left and what is still to go at the right. */
  const progress = (cause: HomeCause) => {
    const percent = homeCauseProgress(cause);
    const { raised, goal } = money(cause);
    const toGo = causeToGo(cause);
    return <>
      <span className={styles.bar} role="img" aria-label={webCopy(locale, "{n}% of goal", { n: percent })}><i style={{ width: `${Math.min(100, percent)}%` }} /></span>
      <span className={styles.money}>
        <span>{raised === null ? VALUE_UNAVAILABLE[locale] : <><b><MoneyFlow value={raised} /></b> {causesCopy(locale, "raised")}</>}</span>
        {toGo !== null ? <span className={styles.toGo}><MoneyLine line={webCausesCopy(locale, "{amount} to go", { amount: MONEY_SLOT })} value={toGo} /></span>
          : causeGoalMetStillOpen(cause) ? <span>{causesCopy(locale, "Goal met, still open")}</span> : goal ? <span>{entryCopy(locale, "Goal {amount}", { amount: goal })}</span> : null}
      </span>
    </>;
  };
  const actions = (cause: HomeCause, testId: string) => <div className={styles.actions}>
    <Link href={homeCauseHref(cause.id)} className={styles.ghost} draggable={false} data-full-story><RiBookOpenLine size={18} aria-hidden="true" />{webCopy(locale, "Read story")}</Link>
    {quick(cause) ? <button type="button" className={styles.primary} aria-haspopup="dialog" data-quick-cause={cause.id} onClick={() => openQuickDonate(cause)} data-testid={testId}>
      {entryCopy(locale, "Donate")}<RiArrowRightSLine size={20} aria-hidden="true" />
    </button> : <Link href={homeCauseHref(cause.id)} className={styles.primary} draggable={false}>{entryCopy(locale, "Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>}
  </div>;
  /** A whole row or card that opens Quick donate (an earlier cause: its page). */
  const opener = (cause: HomeCause, className: string, testId: string, body: ReactNode) => quick(cause)
    ? <button type="button" className={className} aria-haspopup="dialog" data-quick-cause={cause.id} onClick={() => openQuickDonate(cause)} data-testid={testId}><span className="sr-only">{webCopy(locale, "Quick donate")}: </span>{body}</button>
    : <Link href={homeCauseHref(cause.id)} className={className}>{body}</Link>;
  const title = (cause: HomeCause) => <h2><Link href={homeCauseHref(cause.id)} prefetch={false}>{cause.title}</Link></h2>;
  const source = news ? showcaseOf(news)?.news[0] : undefined;
  const illustrated = <IllustrationChip copy={disasterVaultCopy(locale)} className={styles.illustration} />;

  return <>
    {heroCauses.length ? <section className={styles.lead} data-web-only data-web-lead aria-label={tab ? homeCopy(locale, "Causes") : heroCauses[0].title}>
      {tab ? <div className={styles.heroTabs} role="tablist" aria-label={homeCopy(locale, "Causes")} onKeyDown={onTabKey}>
        {tabs.map(({ kind }) => {
          const Icon = TAB_ICON[kind];
          const on = kind === tab.kind;
          return <button key={kind} type="button" role="tab" id={`web-hero-tab-${kind}`} aria-selected={on} aria-controls="web-hero-panel"
            tabIndex={on ? 0 : -1} onClick={() => setPicked(kind)} data-testid="web-hero-tab"><Icon size={16} aria-hidden="true" />{homeCopy(locale, PICK_LABEL[kind])}</button>;
        })}
      </div> : null}
      {/* A new tab starts at its first cause. */}
      <HeroCarousel key={tab?.kind ?? "lead"} causes={heroCauses} tab={tab?.kind ?? null} priority={!picked && !covered} covered={covered}>{cause =>
        <div className={styles.leadCopy}>
          {/* A div: the avatar draws a div, which a p may not hold. */}
          <div className={styles.leadBy} data-testid="web-hero-organizer">{organizer(cause, 64)}</div>
          <div className={styles.leadRow}>{title(cause)}{actions(cause, "web-lead-donate")}</div>
          <p className={styles.leadLine}><b data-trending={trending.has(cause.id) || undefined}>{tagLine(cause)}</b>
            <span>{[donorsLine(cause), daysLine(cause)].filter(Boolean).join(" · ")}</span></p>
          {progress(cause)}
        </div>
      }</HeroCarousel>
    </section> : waiting ? <section className={`${styles.leadWaiting} sl-skel`} data-web-only data-web-lead aria-hidden="true" /> : null}

    {week.length > 0 ? <section className={styles.week} data-web-only aria-labelledby="web-week-title">
      <div className={styles.weekHead}>
        <h2 id="web-week-title">{webCopy(locale, "This week on Salapi")}</h2>
        <Link href="/causes" data-tab-link="">{homeCopy(locale, "See all")}</Link>
      </div>
      <ul className={styles.weekList}>
        {week.map(cause => {
          const percent = homeCauseProgress(cause);
          const { raised, goal } = money(cause);
          return <li key={cause.id}>{opener(cause, styles.row, "web-week-row", <>
            <span className={styles.thumb}>{cause.coverSrc ? <MediaImg src={cause.coverSrc} alt="" loading={covered ? "lazy" : undefined} sizes="112px" minWidth={128} /> : null}</span>
            <span className={styles.rowCopy}>
              <strong>{cause.title}</strong>
              <span className={styles.rowMoney} data-testid="web-week-money">{raised === null ? VALUE_UNAVAILABLE[locale] : <>
                <b>{raised}</b> {causeGoalMetStillOpen(cause) ? `${causesCopy(locale, "raised")} · ${causesCopy(locale, "Goal met, still open")}` : goal ? causesCopy(locale, "raised of {goal}").replace("{goal}", goal) : causesCopy(locale, "raised")}
              </>}</span>
              <span className={styles.rowBar}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, percent)}%` }} /></span><b>{percent}%</b></span>
            </span>
          </>)}</li>;
        })}
      </ul>
    </section> : waiting ? <section className={`${styles.weekWaiting} sl-skel`} data-web-only aria-hidden="true" /> : null}

    {more.length > 0 ? <section className={styles.more} data-web-only aria-labelledby="web-more-title">
      <div className={styles.moreHead}>
        <h2 id="web-more-title">{webCopy(locale, "More causes")}</h2>
        <Link href="/causes" data-tab-link="">{homeCopy(locale, "See all")}</Link>
      </div>
      <ul className={styles.moreList} data-size="web">
        {more.map(cause => {
          const { raised, goal } = money(cause);
          const by = cause.organizer;
          return <li key={cause.id}>{opener(cause, causeSwipeCardClass, "web-more-card", <CauseSwipeCard title={cause.title} percent={homeCauseProgress(cause)}
            photo={<>{cause.coverSrc ? <MediaImg className={styles.cover} src={cause.coverSrc} alt="" loading="lazy" sizes="420px" minWidth={640} /> : null}{showcaseOf(cause) ? illustrated : null}</>}
            organizer={by ? by.handle ? `@${by.handle}` : `${by.wallet.slice(0, 6)}…${by.wallet.slice(-4)}` : null} photoUrl={by ? photos.get(by.wallet) ?? null : null} place={by?.place}
            tag={tagLine(cause)} note={daysLine(cause)} raised={raised === null ? null : <MoneyFlow value={raised} />} toGo={causeToGo(cause)} goal={goal} goalMet={causeGoalMetStillOpen(cause)} />)}</li>;
        })}
      </ul>
    </section> : null}

    {/* The disaster in the news, with its dated source: the outlet's name beside its own logo, a link to the article. */}
    {news && source ? <article className={styles.news} data-web-only data-testid="web-home-news">
      <WebCauseStory href={homeCauseHref(news.id)} photos={[news.coverSrc!]} className={styles.newsPhoto} sizes="720px" minWidth={828}>{illustrated}</WebCauseStory>
      <div className={styles.newsCopy}>
        <a className={styles.newsSource} href={source.url} target="_blank" rel="noopener noreferrer">
          <NewsMark news={source} size={20} /><b>{source.outlet}</b><span>· <NewsDay day={source.date} /></span><RiArrowRightUpLine size={14} aria-hidden="true" /></a>
        {title(news)}
        <div className={styles.newsBy}>{organizer(news, 28)}</div>
        {progress(news)}
        {actions(news, "web-news-donate")}
      </div>
    </article> : null}

    {/* Always drawn, so it carries the mark that spreads Home across the window (app/globals.css). */}
    <section className={styles.start} data-web-only data-web-wide aria-labelledby="web-start-title">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing from this origin, drawn as is */}
      <img src="/you-doodles/your-causes.png" alt="" width={96} height={96} loading="lazy" />
      <div><h2 id="web-start-title">{webCopy(locale, "Need help for something near you?")}</h2><p>{webCopy(locale, "A photo and your story are enough to begin.")}</p></div>
      <Link href="/create" data-tab-link=""><RiAddLine size={20} aria-hidden="true" />{homeCopy(locale, "Start a cause")}</Link>
    </section>
  </>;
}

/** One cause on show at a time, gliding sideways between them. Each plays its photos as a story (WebStory.tsx, as
 *  Quick donate's popup does, owner 16 Dec 2026): the arrows at the photo's sides, a drag or a trackpad swipe step a photo,
 *  and past its last photo (on its own after 5 s too) the next cause starts at its first, before its first the previous one
 *  at its last, round the row's ends. A tap opens the cause (owner, 26 Dec 2026). The buttons at the top, the dots and the
 *  arrow keys jump a whole cause and stop at the ends. Only the cause in view plays, and none while a popup is open. */
function HeroCarousel({ causes, tab, priority, covered, children }: { causes: HomeCause[]; tab: HomePickKind | null;
  /** The first cause's cover is the page's main picture (no tab picked yet). */
  priority: boolean; covered: boolean; children: (cause: HomeCause) => ReactNode }) {
  const { locale } = useT();
  const [index, setIndex] = useState(0);
  // The cause the last move went to starts its story afresh: at its first photo, or at its last coming back.
  const [arrival, setArrival] = useState({ to: 0, visit: 0, last: false });
  const count = causes.length;
  // A re-read that shortens the list never leaves the dots past its end.
  const at = Math.min(index, count - 1);
  const show = (target: number, last: boolean) => {
    setIndex(target);
    setArrival(current => ({ to: target, visit: current.visit + 1, last }));
  };
  // The arrows, dots and keys stop at either end.
  const go = (to: number) => {
    const target = Math.max(0, Math.min(count - 1, to));
    if (target !== at) show(target, false);
  };
  // A story never stands still (owner check, 16 Dec 2026: a one-cause tab stopped on its last photo): past the row's
  // last photo it starts over at the first cause, before the first it goes round to the last cause's last photo, and a
  // lone cause plays itself again (its story loops, so with one photo it has no arrows that would turn nothing).
  const box = useRef<HTMLDivElement>(null);
  const edge = (slide: number, by: 1 | -1) => {
    // What had focus in this cause (the arrow just pressed) goes inert with it, as in onKeyDown.
    if (document.activeElement?.closest("[data-hero-slide]")) box.current?.focus({ preventScroll: true });
    show((slide + by + count) % count, by < 0);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    // The cause that had focus goes inert: focus waits on the carousel, and Tab enters the cause in view.
    if (event.target !== event.currentTarget && (event.target as Element).closest("[data-hero-slide]")) event.currentTarget.focus({ preventScroll: true });
    go(at + (event.key === "ArrowRight" ? 1 : -1));
  };
  const panel = tab ? { role: "tabpanel", id: "web-hero-panel", "aria-labelledby": `web-hero-tab-${tab}` } : { role: "group" };

  return <div className={styles.heroCarousel} {...panel} aria-roledescription="carousel" tabIndex={-1} onKeyDown={onKeyDown} ref={box} data-testid="web-hero">
    {/* A transform, not a scroll: it lines up again at any width, and only the stories and the buttons move it. */}
    <div className={styles.heroTrack} style={{ transform: `translateX(${-at * 100}%)` }}>
      {causes.map((cause, slide) => <HeroSlide key={cause.id} cause={cause} current={slide === at} near={!covered && Math.abs(slide - at) <= 1}
        priority={priority && slide === 0} entry={arrival.to === slide ? arrival : null} onEdge={count > 1 ? by => edge(slide, by) : undefined}>{children(cause)}</HeroSlide>)}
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

/** One cause in the hero: its photos as a story, playing while it is the one in view. The cause in view mounts its
 *  next photo ahead, and its neighbours their first, so neither a step nor a glide waits on a picture. */
function HeroSlide({ cause, current, near, priority, entry, onEdge, children }: { cause: HomeCause; current: boolean; near: boolean;
  priority: boolean; entry: { visit: number; last: boolean } | null; onEdge?: (by: 1 | -1) => void; children: ReactNode }) {
  return <div className={styles.heroSlide} role="group" aria-roledescription="slide" aria-label={cause.title} inert={!current} data-hero-slide>
    <WebCauseStory href={homeCauseHref(cause.id)} photos={causeStoryPhotos(cause)} className={styles.heroPhoto} sizes="840px" minWidth={828} loading={near ? "eager" : "lazy"}
      priority={priority} paused={!current} hints onEdge={onEdge} entry={entry} barsClassName={styles.heroBars} />
    {children}
  </div>;
}
