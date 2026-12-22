"use client";

import Link from "next/link";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine, RiArrowRightUpLine, RiFireFill, RiFlag2Fill, RiSmartphoneLine, RiSparkling2Fill, RiStarLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import MediaImg from "@/components/ui/MediaImg";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { PICK_LABEL } from "@/components/CausePeek";
import VaultPiggyScene from "@/components/vault/VaultPiggyScene";
import { IllustrationChip, NewsDay, NewsMark } from "@/components/vault/DisasterShowcase";
import WebQuickDonate from "@/components/web/WebQuickDonate";
import { causeStoryPhotos, useWebStory, WebStoryPhotos } from "@/components/web/WebStory";
import { homeCausePickLists, homeCausesClosestFirst, homeCauseHref, homeCauseProgress, type HomeCause, type HomePickKind } from "@/lib/home-campaigns";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { validateMarketPrices } from "@/lib/market-prices";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import { closingDay, disasterStatus, lastFeaturedDisaster, readFeaturedDisaster, takesDonations, type FeaturedDisaster } from "@/lib/featured-disaster";
import { disasterShowcase, showcaseLocale } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { entryCopy } from "@/lib/i18n/home-entry";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCopy } from "@/lib/i18n/web-version";
import type { Locale } from "@/lib/i18n/config";
import styles from "./WebHome.module.css";

/** How many causes "This week on Salapi" lists under the lead (canvas board C-Home: two columns of three). */
const WEEK_ROWS = 6;
/** The hero's tabs (owner, 16 Dec 2026: "trending, almost there sama new"), each holding every cause the phone Home's
 *  own rule gives that tag (lib/home-campaigns.ts rankHomeCauses, Trending as #421 set it), best first. Almost there is
 *  the exception: every open cause, closest to its goal first, so the tab always shows (owner, 16 Dec 2026). */
const HERO_TABS: HomePickKind[] = ["trending", "almost", "new"];
const TAB_ICON = { trending: RiFireFill, almost: RiFlag2Fill, new: RiSparkling2Fill };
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

/** The disaster with news (lib/disaster-showcase.ts) for the card under the Vault: one that takes donations first, then
 *  one happening now before a past one (owner pick, 17 Dec 2026): undefined while the vault's cause line or the disasters are read, null when none is
 *  illustrated or the read failed. */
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
  const shown = (answer?.disasters ?? []).flatMap(disaster => {
    const showcase = disasterShowcase({ routeId: disaster.routeId }, disaster.title);
    return showcase ? [{ disaster, showcase, href: `/cause/${disaster.routeId}` }] : [];
  });
  const open = shown.filter(item => takesDonations(item.disaster));
  const first = open.length ? open : shown;
  return first.find(item => !item.showcase.past) ?? first[0] ?? null;
}

/** "10 donors · Closes 21 Dec" under the disaster card's title; nothing from an answer without either. */
function newsTitle(showcase: NonNullable<ReturnType<typeof disasterShowcase>>, locale: Locale) {
  const text = showcase.text[showcaseLocale(locale)];
  return `${text.short} · ${text.location.split(",")[0]}`;
}

/** What the card opens: the cause page has a Donate only while the cause takes donations. */
const newsAction = (disaster: FeaturedDisaster, copy: (phrase: string) => string) =>
  copy(takesDonations(disaster) ? "Donate" : "See this disaster");

function newsMeta(disaster: FeaturedDisaster, locale: Locale | undefined, copy: (phrase: string) => string) {
  const closes = closingDay(disaster, showcaseLocale(locale));
  const parts = [disaster.donors === null ? null : disaster.donors === 1 ? copy("1 donor") : copy("{n} donors").replace("{n}", disaster.donors.toLocaleString("en-US")),
    closes ? copy("Closes {date}").replace("{date}", closes) : null].filter(Boolean);
  return parts.length ? <small>{parts.join(" · ")}</small> : null;
}

/** Only a Cause v2/v3 donates in the app's own flow (the frame Quick donate shows); an earlier cause opens its page. */
const quick = (cause: HomeCause) => /^v[234]-/.test(cause.id);

/**
 * Home's own parts in the web version (owner decision 16 Dec 2026, canvas board C-Home): the hero's causes under the
 * Trending, Almost there and New tabs, the Disaster Vault with its moving piggy, the week's causes with their money and
 * organizers, and the way back to the phone version. Home draws them inside its own
 * box (PrototypeHomeScreen `web`), beside its wallet card, actions and LIVE strip; CSS shows them on a computer only.
 * A cause opens Quick donate, a popup over Home, never the cause's page.
 */
export default function WebHome({ causes, now, vault, causeKey, waiting = false }: { causes: HomeCause[]; now: string; vault: ReactNode;
  /** The Vault's cause line, from its asset (USDC: Cause v3); null while the Vault is read. */
  causeKey: "v2" | "v3" | null;
  /** Home's catalog is still read: the lead's place stands, so the rows beside and under it keep their height. */
  waiting?: boolean }) {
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
  // Every organizer on show, in the hero and the week, as Quick donate's organizer card shows them: public photo and
  // profile rating (owner, 16 Dec 2026). Read once for all the tabs, the first tab's first, so a tab switch reads nothing.
  const wallets = [...tabs.flatMap(item => item.causes), ...(lead ? [lead] : []), ...week].map(cause => cause.organizer?.wallet);
  const photos = usePublicAccountPhotos(wallets);
  const ratings = usePublicOrganizerRatings(wallets);
  // The rating once it is read, never a guess first.
  const organizer = (cause: HomeCause, size: number) => {
    const wallet = cause.organizer?.wallet;
    const handle = cause.organizer?.handle ?? null;
    const rating = wallet ? ratings.get(wallet) : undefined;
    return <>
      {wallet ? <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet} photoUrl={photos.get(wallet) ?? null} size={size} alt="" /> : null}
      {handle ? <span className={styles.rowHandle}>@{handle}</span> : null}
      {rating === undefined ? null : rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} />
        : <em><RiStarLine size={14} aria-hidden="true" />{webCopy(locale, "No ratings yet")}</em>}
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
  const amounts = (cause: HomeCause) => causePeekAmounts(cause, checked.status === "unavailable" ? null : checked, dollarsOnly);
  // A USDC cause reads as the web Causes rows and organizer cards do: "$232.04 raised of 1,440.00 USDC".
  const weekMoney = (cause: HomeCause) => {
    const figures = amounts(cause);
    if (figures.unit === "XLM") return { raised: `${figures.raised} XLM`, goal: `${figures.goal} XLM` };
    return { raised: figures.raised, goal: figures.goal && /^v[34]-/.test(cause.id) ? `${figures.goal.replace("$", "")} USDC` : figures.goal };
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
      <HeroCarousel key={tab?.kind ?? "lead"} causes={heroCauses} tab={tab?.kind ?? null} paused={open !== null} priority={!picked}>{cause => <>
        <span className={styles.leadShade} aria-hidden="true" />
        <div className={styles.leadCopy}>
          <p className={styles.chips}>
            {trending.has(cause.id) ? <span className={styles.chipTrend}><RiFireFill size={14} aria-hidden="true" />{homeCopy(locale, "Trending")}</span> : null}
            <span className={styles.chipCat}>{homeCopy(locale, cause.category)}</span>
          </p>
          <h2>{cause.title}</h2>
          {/* A div: the avatar draws a div, which a p may not hold. */}
          <div className={styles.leadBy} data-testid="web-hero-organizer">
            {organizer(cause, 24)}{cause.organizer?.place ? <span className={styles.leadPlace}>{cause.organizer.place}</span> : null}
          </div>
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
    </section> : waiting ? <section className={`${styles.leadWaiting} sl-skel`} data-web-only aria-hidden="true" /> : null}

    {/* Owner pick, 17 Dec 2026 (canvas J539yK74, Option 3): the Vault as a short strip, its piggy and amount centred as one
        group; with no news to show it takes the news card's place too, the piggy over the amount. */}
    <Link href="/vault" className={`${styles.vault}${news === null ? ` ${styles.vaultFill}` : ""}`} data-web-only data-web-wide>
      <span className={styles.vaultGroup}>
        <VaultPiggyScene funded className={` ${styles.vaultPig}`} />
        <span className={styles.vaultCopy}>
          <strong>{homeCopy(locale, "Disaster Vault")}</strong>
          <span className={styles.vaultValue}>{vault}</span>
          <small>{webCopy(locale, "Shared pool · Testnet USDC")}</small>
        </span>
      </span>
      <RiArrowRightSLine className={styles.vaultGo} size={20} aria-hidden="true" />
    </Link>

    {/* The disaster as a photo card. Its urgency is the disaster's own status in the Vault (a 2004 disaster's appeal is
        open, never "Happening now"); the news is its dated source, with the publisher's logo and name (owner: the
        source should look credible). The article keeps the date it was published, never sold as new. The logo is only ever
        the source's attribution: beside the outlet's name, and a link to the article itself (Orchestrator, 17 Dec 2026), so
        the card is an article under one stretched link to the cause, not a link holding a link. */}
    {news ? <article className={styles.news} data-web-only data-testid="web-home-news">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={news.showcase.banner.src} alt="" width={440} height={158} loading="lazy" style={{ objectPosition: news.showcase.banner.position }} />
      <span className={styles.newsTop}>
        <b className={styles.newsStatus} data-past={news.showcase.past || !takesDonations(news.disaster) || undefined}><i aria-hidden="true" />
          {takesDonations(news.disaster) ? vaultCopy(news.showcase.past ? "Appeal open" : "Happening now")
            : disasterStatus(news.disaster, showcaseLocale(locale), vaultCopy)}</b>
        <IllustrationChip copy={vaultCopy} />
      </span>
      <span className={styles.newsFoot}>
        <span className={styles.newsCopy}>
          <a className={styles.newsSource} href={news.showcase.news[0].url} target="_blank" rel="noopener noreferrer">
            <NewsMark news={news.showcase.news[0]} size={18} />
            <b>{news.showcase.news[0].outlet}</b><span>· <NewsDay day={news.showcase.news[0].date} /></span>
            <RiArrowRightUpLine size={14} aria-hidden="true" /></a>
          <b className={styles.newsTitle}>{newsTitle(news.showcase, locale)}</b>
          {newsMeta(news.disaster, locale, vaultCopy)}
        </span>
        <span className={styles.newsDonate}>{newsAction(news.disaster, vaultCopy)}<RiArrowRightSLine size={18} aria-hidden="true" /></span>
      </span>
      <Link className={styles.newsGo} href={news.href} aria-label={`${newsTitle(news.showcase, locale)}, ${newsAction(news.disaster, vaultCopy)}`} />
    </article> : news === undefined ? <span className={`${styles.newsWait} sl-skel`} data-web-only aria-hidden="true" /> : null}

    {week.length > 0 ? <section className={styles.week} data-web-only aria-labelledby="web-week-title">
      <div className={styles.weekHead}>
        <h2 id="web-week-title">{webCopy(locale, "This week on Salapi")}</h2>
        <Link href="/causes" data-tab-link="">{homeCopy(locale, "See all")}</Link>
      </div>
      <ol className={styles.weekList}>
        {week.map((cause, index) => {
          const progress = homeCauseProgress(cause);
          const money = weekMoney(cause);
          const body = <>
            <span className={styles.rank} aria-hidden="true">{String(index + 2).padStart(2, "0")}</span>
            <span className={styles.thumb}>{cause.coverSrc ? <MediaImg src={cause.coverSrc} alt="" sizes="112px" minWidth={128} /> : null}</span>
            <span className={styles.rowCopy}>
              <strong>{cause.title}</strong>
              <span className={styles.rowBy} data-testid="web-week-organizer">
                {organizer(cause, 20)}<span className={styles.rowCat}>{homeCopy(locale, cause.category)}</span>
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

/** One cause on show at a time, gliding sideways between them. Each plays its photos as a story (WebStory.tsx, as
 *  Quick donate's popup does, owner 16 Dec 2026): a tap, a drag or a trackpad swipe steps a photo, and past its last
 *  photo (on its own after 5 s too) the next cause starts at its first, before its first the previous one at its last,
 *  round the row's ends. The arrows, dots and arrow keys jump a whole cause and stop at the ends. Only the cause in view plays, and none while a popup is open. */
function HeroCarousel({ causes, tab, paused, priority, children }: { causes: HomeCause[]; tab: HomePickKind | null; paused: boolean;
  /** The first cause's cover is the page's main picture (no tab picked yet). */
  priority: boolean; children: (cause: HomeCause) => ReactNode }) {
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
  // lone cause plays itself again.
  const edge = (slide: number, by: 1 | -1) => show((slide + by + count) % count, by < 0);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    // The cause that had focus goes inert: focus waits on the carousel, and Tab enters the cause in view.
    if (event.target !== event.currentTarget && (event.target as Element).closest("[data-hero-slide]")) event.currentTarget.focus({ preventScroll: true });
    go(at + (event.key === "ArrowRight" ? 1 : -1));
  };
  const panel = tab ? { role: "tabpanel", id: "web-hero-panel", "aria-labelledby": `web-hero-tab-${tab}` } : { role: "group" };

  return <div className={styles.heroCarousel} {...panel} aria-roledescription="carousel" tabIndex={-1} onKeyDown={onKeyDown} data-testid="web-hero">
    {/* A transform, not a scroll: it lines up again at any width, and only the stories and the buttons move it. */}
    <div className={styles.heroTrack} style={{ transform: `translateX(${-at * 100}%)` }}>
      {causes.map((cause, slide) => <HeroSlide key={cause.id} cause={cause} current={slide === at} paused={paused} near={Math.abs(slide - at) <= 1}
        priority={priority && slide === 0} entry={arrival.to === slide ? arrival : null} onEdge={by => edge(slide, by)}>{children(cause)}</HeroSlide>)}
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
function HeroSlide({ cause, current, paused, near, priority, entry, onEdge, children }: { cause: HomeCause; current: boolean; paused: boolean;
  near: boolean; priority: boolean; entry: { visit: number; last: boolean } | null; onEdge: (by: 1 | -1) => void; children: ReactNode }) {
  const photos = causeStoryPhotos(cause);
  const story = useWebStory(photos.length, { active: current && !paused, onEdge, entry });
  return <div className={`${styles.heroSlide} ${story.frameClass}`} role="group" aria-roledescription="slide" aria-label={cause.title}
    inert={!current} data-hero-slide {...story.frame}>
    <WebStoryPhotos story={story} photos={photos} sizes="760px" minWidth={828} loading={near ? "eager" : "lazy"} priority={priority}
      ahead={current} barsClassName={styles.heroBars} />
    {children}
  </div>;
}
