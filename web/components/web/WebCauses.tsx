"use client";

import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { RiAddLine, RiApps2Line, RiArrowRightSLine, RiHeart3Line, RiSearchLine } from "@remixicon/react";
import { CategoryArt } from "@/components/HomeCausePicks";
import { useT } from "@/components/I18nProvider";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { useHeldCauses } from "@/components/web/WebCauseLinks";
import { Badge, HIGHLIGHT_ICON, highlightName, raisedSum, warmCausePhoto, WebCauseCard, WebHighlight, type CauseMark } from "@/components/web/WebCauseParts";
import { ALL, browseCategories, browseCauseRows, categorySlug, causeTakesGifts, causesClosestFirst, filterBrowseCauses, FOR_YOU_WAIT_MS, webCausesWaiting,
  webCauseHighlights, type WebHighlightSlot } from "@/lib/donate-catalog";
import { DISASTER_SHOWCASES } from "@/lib/disaster-showcase";
import type { ForYouPick } from "@/lib/for-you";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { donateTabWord } from "@/lib/i18n/revamp-home";
import { WEB_CAUSE_CATEGORY, webCausesCopy, type WebCausesPhrase } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import type { PrototypeCause } from "@/lib/prototype-causes";
import { getNavigationViewStateSnapshot, returnPlace, writeNavigationViewState } from "@/lib/ui/app-navigation";
import { useLandingFigures } from "@/lib/ui/useLandingFigures";
import { takeTypedBefore } from "@/lib/ui/typed-before";
import styles from "./WebCauses.module.css";

const FOR_YOU = "for-you";
type Row = { cause: PrototypeCause; reason?: ForYouPick["reason"]; toGo?: boolean };
const FOR_YOU_TONE = "#335cff";
/** Revealed cards follow one another by this much (React Bits AnimatedContent, Galeri v2.6). */
const REVEAL_STEP_MS = 70;
/** A view's cards whose first photo loads as soon as it is chosen; the ones after them as they near the window. */
const EAGER_CARDS = 12;
/** The disaster of today: Home's last cause, on a card of its own (WebHome `news`). */
const inTheNews = (cause: PrototypeCause) => DISASTER_SHOWCASES.some(item => !item.past && item.routeId === cause.id);
/** The pointer (or keyboard focus) stays this long on a Browse row before its photos start: passing over it loads nothing. */
const REST_MS = 80;
/** A view chosen is held at its top this long: a wheel notch's or Page Down's own scroll glides on for up to 0.24 s (measured), whatever is set meanwhile. */
const HOLD_TOP_MS = 300;
const SUBS: Record<WebHighlightSlot, WebCausesPhrase> = { trending: "Most donors this week", new: "Started in the last 14 days", closest: "Still taking gifts, closest to goal first" };
/** Each highlight's own page in Browse takes its pill's colour (the page's --trend, --fresh and --near). */
const KIND_TONE: Record<WebHighlightSlot, string> = { trending: "#fa7319", new: "#335cff", closest: "#1daf61" };

/**
 * Causes in the web version (owner's Galeri v2.6 mockup, approved 16 Dec 2026): the landing's live numbers, a rail that
 * switches between All causes, For you, Trending, New, Closest to goal and each category, and on All causes the Highlights
 * (Trending, one card that fits the screen) above the chapters: For you, New, Closest to goal, then each category, all
 * with the same cards (owner, 17 Dec 2026). A category, and each highlight in Browse, opens with its own banner and a
 * Spotlight of its causes still taking gifts.
 * The phone screen stays underneath for its own state; CSS shows this one on a computer only. Donate, a cause's photo
 * and its title open Quick donate (components/web/WebCauseLinks); Read story opens the cause page.
 */
export default function WebCauses({ causes, partial = false, loading, error, onRetry, archiveLinks, forYou, giftAt = "", category, under = false }: {
  causes: PrototypeCause[]; loading: boolean; error: string | null; onRetry: () => void; archiveLinks: boolean;
  /** A cause could not be read, so the list is short: its totals are left out, as a figure that was not read is. */
  partial?: boolean;
  /** A signed-in donor's For you picks (lib/for-you.ts), with each card's reason. */
  forYou?: readonly ForYouPick[] | null;
  /** The latest confirmed gift (useLiveGiftAt), so the numbers panel reads its figures again. */
  giftAt?: string;
  /** The category a shared link names (/causes/<slug>): the view the page opens on. */
  category?: string;
  /** Under Home (WebHomeDonate): the next section of that page, without the lists Home's big cause already shows. */
  under?: boolean;
}) {
  const { locale } = useT();
  const [query, setQuery] = useState("");
  const [pick, setPicked] = useState<string | null>(null);
  // Back, a reload and the menu bring a page to the place it was left at: the view chosen there comes with it. Read once the
  // page is drawn: the server knows none, and a screen a tap opens is first drawn on the address of the one before it.
  const [left, setLeft] = useState("");
  useLayoutEffect(() => {
    const snapshot = getNavigationViewStateSnapshot("donate");
    if (snapshot) setLeft((JSON.parse(snapshot) as { category: string }).category);
  }, []);
  const figures = useLandingFigures(giftAt);
  useHeldCauses(useMemo(() => causes.flatMap(cause => cause.peek?.cause ?? []), [causes]));
  const searching = query.trim() !== "";
  const shown = searching ? filterBrowseCauses(causes, ALL, ALL, query) : causes;
  // Under Home what holds the disaster of today comes last: Home ends on that cause, and its photo again right after it
  // read as a page starting over.
  const newsLast = <T,>(list: T[], holds: (item: T) => boolean) => under ? [...list].sort((a, b) => Number(holds(a)) - Number(holds(b))) : list;
  const inOrder = (list: ReturnType<typeof browseCauseRows>) => newsLast(list, row => row.causes.some(inTheNews));
  const allRows = inOrder(browseCauseRows(shown, browseCategories(shown)));
  const forYouRows = (forYou ?? []).flatMap(pick => {
    const cause = causes.find(item => item.id === pick.id);
    return cause ? [{ cause, reason: pick.reason }] : [];
  });
  // The rail lists them in the page's own order (browseCauseRows: a category with only finished causes last).
  const categories = inOrder(browseCauseRows(causes, browseCategories(causes))).map(row => row.category);
  const { slots, trending, almost } = webCauseHighlights(causes);
  const kinds: string[] = slots.map(slot => slot.kind);
  const picked = pick ?? [ALL, FOR_YOU, ...kinds, ...categories].find(name => categorySlug(name) === (left || category)) ?? ALL;
  const view = picked === FOR_YOU ? (forYouRows.length ? FOR_YOU : ALL) : categories.includes(picked) || kinds.includes(picked) ? picked : ALL;
  // Trending leads as the Highlights card; New and Closest to goal follow For you as chapters. In a week nothing trends,
  // the next kind leads and is left out of the chapters.
  const [lead, ...kindChapters] = slots;
  /** What a view of its own lists: For you, a highlight or a category. */
  const viewRows = (name: string): Row[] => name === FOR_YOU ? forYouRows
    : (slots.find(slot => slot.kind === name)?.causes ?? filterBrowseCauses(causes, name, ALL)).map(cause => ({ cause }));
  // Its Spotlight: still taking gifts, Trending first, then closest to its goal.
  const spotlight = (list: Row[]) => causesClosestFirst(list.map(({ cause }) => cause).filter(causeTakesGifts))
    .sort((a, b) => Number(trending.has(b.id)) - Number(trending.has(a.id)));
  const markOf = (cause: PrototypeCause): CauseMark | undefined => trending.has(cause.id) ? "trending" : almost.has(cause.id) ? "almost" : undefined;
  // A short list gives no count, as it gives no total.
  const count = (n: number) => partial ? null : webCopy(locale, n === 1 ? "{n} cause" : "{n} causes", { n: n.toLocaleString("en-US") });

  // While the catalog loads (about a second and a half on Production, 17 Dec 2026), the page keeps its shape: the numbers
  // panel, the rail and the Highlights card shimmer where they will stand, so nothing jumps when they come (they pushed
  // the columns 135 px down). A signed-in donor's For you picks are waited for too, at most FOR_YOU_WAIT_MS once the
  // causes are in (lib/donate-catalog.ts webCausesWaiting).
  const [forYouWaitedOut, setForYouWaitedOut] = useState(false);
  const picksLoading = forYou === null && causes.length > 0 && !forYouWaitedOut;
  useEffect(() => {
    if (!picksLoading) return;
    const timer = window.setTimeout(() => setForYouWaitedOut(true), FOR_YOU_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [picksLoading]);
  const waiting = webCausesWaiting({ loading, causes: causes.length, error, forYou, waitedOut: forYouWaitedOut });
  // Under Home it comes whole, never as a grey frame the reader catches up with, and not at all without causes (Home has
  // said so). A transition: its cards are made between frames, not in one go while the reader scrolls. Once there it stays.
  const whole = !waiting && causes.length > 0;
  const [stands, setStands] = useState(!under || whole);
  useEffect(() => { if (whole) startTransition(() => setStands(true)); }, [whole]);
  // And a chapter at a time: put on the page all at once they held a scroll for about 0.3 s on a slow laptop (2 Jan 2027).
  // For a reader brought back to their place they stand there at once.
  const [chapters, setChapters] = useState(under && !returnPlace("/app") ? 1 : Infinity);
  useEffect(() => { if (stands && chapters < allRows.length) startTransition(() => setChapters(count => count + 1)); }, [stands, chapters, allRows.length]);
  const rows = allRows.slice(0, chapters);

  // The rail's knob slides to the view picked (Galeri v2.6), measured from the button it sits under.
  const railRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState<CSSProperties | undefined>(undefined);
  const railKey = `${stands} ${view} ${forYouRows.length} ${kinds.join("|")} ${categories.join("|")}`;
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const place = () => {
      const on = rail.querySelector<HTMLElement>("button[aria-current='true']");
      if (on) setKnob({ transform: `translateY(${on.offsetTop}px)`, height: on.offsetHeight });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [railKey]);

  // Cards rise into place as they come on screen, a little after one another (reduced motion: already there, CSS).
  const viewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const items = viewRef.current?.querySelectorAll<HTMLElement>("[data-reveal]:not([data-in])");
    if (!items?.length) return;
    const observer = new IntersectionObserver(entries => {
      let order = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const item = entry.target as HTMLElement;
        item.style.setProperty("--reveal-delay", `${order++ * REVEAL_STEP_MS}ms`);
        item.dataset.in = "";
        observer.unobserve(item);
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    items.forEach(item => observer.observe(item));
    return () => observer.disconnect();
  });

  // A view chosen (the open one too) opens at the top of Donate (owner, 25 Dec 2026). The app scrolls inside .sl-main,
  // not the window: at once with the new view, then on every frame for HOLD_TOP_MS, until the glide of a scroll made
  // before the click is over. A new wheel, key or pointer input lets go of it at once.
  const [chosen, setChosen] = useState(0);
  const [turned, setTurned] = useState(false);
  const choose = (next: string) => {
    if (next !== view) setTurned(true);
    setPicked(next);
    setChosen(times => times + 1);
    writeNavigationViewState("donate", { category: categorySlug(next) });
  };
  useLayoutEffect(() => {
    const page = chosen ? viewRef.current?.closest<HTMLElement>("[data-web-causes]") : null, main = page?.closest(".sl-main");
    if (!page || !main) return;
    const until = performance.now() + HOLD_TOP_MS, input = new AbortController();
    const hold = () => {
      if (input.signal.aborted) return;
      main.scrollTo({ top: page.offsetTop, behavior: "instant" });
      if (performance.now() < until) requestAnimationFrame(hold);
    };
    hold();
    for (const type of ["wheel", "keydown", "pointerdown"]) window.addEventListener(type, () => input.abort(), { capture: true, passive: true, signal: input.signal });
    return () => input.abort();
  }, [chosen]);

  // A Browse row the pointer or the focus rests on starts its view's photos, the Spotlight's first.
  const restRef = useRef(0);
  const leave = () => window.clearTimeout(restRef.current);
  const rest = (name: string) => {
    leave();
    restRef.current = window.setTimeout(() => {
      const list = name === ALL ? [] : viewRows(name);
      const [first] = name === ALL ? lead?.causes ?? [] : spotlight(list);
      if (first) warmCausePhoto(first, true);
      for (const { cause } of list.slice(0, EAGER_CARDS)) warmCausePhoto(cause);
    }, REST_MS);
  };
  useEffect(() => () => window.clearTimeout(restRef.current), []);

  const grid = (list: Row[], solo: string | null, eager = false) => <div className={styles.grid}>
    {list.map(({ cause, reason, toGo }, index) => <WebCauseCard key={cause.id} cause={cause} mark={markOf(cause)} reason={reason} toGo={toGo}
      eager={eager && index < EAGER_CARDS} />)}
    {solo && list.length === 1 && !searching ? <div className={styles.solo} data-reveal>
      <span className={styles.soloArt}><CategoryArt name={solo} /></span>
      <h3>{webCausesCopy(locale, "Only one {name} cause so far", { name: causesCopy(locale, solo) })}</h3>
      <p>{webCausesCopy(locale, "Know a group doing this kind of work? Their cause can be the next one here.")}</p>
      <Link href="/create" className={`${styles.btn} ${styles.btnSoft}`} prefetch={false}><RiAddLine size={18} aria-hidden="true" />{causesCopy(locale, "Start a cause")}</Link>
    </div> : null}
  </div>;

  const chapter = (key: string, name: string, art: ReactNode, list: Row[], solo: string | null) =>
    <section key={key} className={styles.chapter} aria-labelledby={`web-causes-${key}`}>
      <header>
        <span className={styles.chapterArt}>{art}</span>
        <h2 id={`web-causes-${key}`}>{name}</h2>
        <small>{count(list.length)}</small>
        <button type="button" className={styles.more} onClick={() => choose(key)}>
          {webCausesCopy(locale, "Explore")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
      </header>
      {grid(list, solo)}
    </section>;

  const allView = <>
    {!searching && !under && lead && <section className={styles.highlights} aria-labelledby="web-causes-highlights">
      <div className={styles.secHead}><h2 id="web-causes-highlights">{webCausesCopy(locale, "Highlights")}</h2><small>{webCausesCopy(locale, "From live numbers")}</small></div>
      <WebHighlight kind={lead.kind} causes={lead.causes} big markOf={markOf}
        head={<><Badge kind={lead.kind} /><span className={styles.sub}>{webCausesCopy(locale, SUBS[lead.kind])}</span></>} />
    </section>}
    {rows.length || (!searching && (forYouRows.length || !under && kindChapters.length)) ? <div className={styles.chapters}>
      {!searching && forYouRows.length > 0 && chapter(FOR_YOU, causesCopy(locale, "For you"), <RiHeart3Line aria-hidden="true" />, newsLast(forYouRows, ({ cause }) => inTheNews(cause)), null)}
      {/* The same chapter and cards as For you (owner, 17 Dec 2026): Closest to goal says what each cause still needs where
          For you gives its reason; New has no line, its cards already say when they started. */}
      {!searching && !under && kindChapters.map(({ kind, causes: list }) => {
        const Icon = HIGHLIGHT_ICON[kind];
        return chapter(kind, highlightName(locale, kind), <Icon aria-hidden="true" data-kind={kind} />,
          list.map(cause => ({ cause, toGo: kind === "closest" })), null);
      })}
      {rows.map(({ category, causes: list }) => chapter(category, causesCopy(locale, category), <CategoryArt name={category} />,
        list.map(cause => ({ cause })), category))}
    </div> : <p className={styles.state} role="status">{causesCopy(locale, "No causes match")}</p>}
  </>;

  const categoryView = (name: string) => {
    const mine = name === FOR_YOU;
    // A highlight (Trending, New, Closest to goal) opens as a category does: its pill's colour and line, all its causes.
    const kind = slots.find(slot => slot.kind === name);
    const list = viewRows(name);
    const listed = searching ? list.filter(({ cause }) => filterBrowseCauses([cause], ALL, ALL, query).length) : list;
    const copy = mine ? { head: "Picked for you", line: "Causes close to the ones you helped, and a few that still need a first push.", tone: FOR_YOU_TONE } as const
      : kind ? { head: null, line: SUBS[kind.kind], tone: KIND_TONE[kind.kind] } : WEB_CAUSE_CATEGORY[name];
    const label = mine ? causesCopy(locale, "For you") : kind ? highlightName(locale, kind.kind) : causesCopy(locale, name);
    const head = copy?.head ? webCausesCopy(locale, copy.head) : label;
    const spot = spotlight(list);
    const raised = raisedSum(list.map(({ cause }) => cause));
    const KindIcon = kind ? HIGHLIGHT_ICON[kind.kind] : null;
    const art = mine ? <RiHeart3Line aria-hidden="true" /> : KindIcon ? <KindIcon aria-hidden="true" data-kind={kind?.kind} /> : <CategoryArt name={name} />;
    return <>
      <section className={styles.catHero} style={{ "--tone": copy?.tone ?? FOR_YOU_TONE } as CSSProperties} aria-labelledby="web-causes-cat">
        {/* One row, so the Spotlight under it ends inside the window as the Highlights card does (owner, 25 Dec 2026). */}
        <div className={styles.catTop}>
          <span className={styles.catArt}>{art}</span>
          <div className={styles.catCopy}>
            <p className={styles.catKicker}>{head === label ? count(list.length) : <><b>{label}</b>{!partial && <span> · {count(list.length)}</span>}</>}</p>
            {/* The headline's words blur in one after another (React Bits BlurText). */}
            <h2 id="web-causes-cat" className={styles.words} data-long={head.length > 44 || undefined}>{head.split(" ").flatMap((word, index) => [index ? " " : null,
              <span key={index} style={{ "--word": index } as CSSProperties}>{word}</span>])}</h2>
            {copy ? <p className={styles.catLine}>{webCausesCopy(locale, copy.line)}</p> : null}
          </div>
          {!partial && <dl className={styles.catStats}>
            {raised ? <div><dt>{webCausesCopy(locale, "Raised so far")}</dt><dd><MoneyFlow value={raised} /></dd></div> : null}
            <div><dt>{webCausesCopy(locale, "Funding now")}</dt><dd>{spot.length.toLocaleString("en-US")}</dd></div>
          </dl>}
          {!mine && <Link href="/create" className={`${styles.btn} ${styles.btnSoft}`} prefetch={false}><RiAddLine size={16} aria-hidden="true" />{causesCopy(locale, "Start a cause")}</Link>}
        </div>
        {spot.length > 0 && <WebHighlight key={name} kind="spot" causes={spot} big markOf={markOf}
          head={<><span className={styles.spot}><span className={styles.catArt}>{art}</span>{webCausesCopy(locale, "Spotlight")}</span>
            <span className={styles.sub}>{spot.length > 1 ? webCausesCopy(locale, "Trending first, then closest to goal")
              : webCausesCopy(locale, "The one {name} cause still taking gifts", { name: label })}</span></>} />}
      </section>
      <h2 className={styles.browse}>{mine ? webCausesCopy(locale, "Your picks") : kind ? [label, count(list.length)].filter(Boolean).join(" · ")
        : webCausesCopy(locale, "Browse {name} causes", { name: label })}</h2>
      {listed.length ? grid(listed, mine || kind ? null : name, true) : <p className={styles.state} role="status">{causesCopy(locale, "No causes match")}</p>}
    </>;
  };

  const body = error && !causes.length
    ? <p className={styles.state} role="alert">{causesCopy(locale, "Causes could not be loaded. Please try again.")}{" "}
      <button type="button" onClick={onRetry}>{causesCopy(locale, "Retry")}</button></p>
    : waiting ? <div className={styles.waiting} role="status" data-testid="web-causes-loading">
      <span className="sr-only">{causesCopy(locale, "Loading Testnet causes…")}</span>
      <i className={`${styles.skelHead} sl-skel`} aria-hidden="true" /><i className={`${styles.skelCard} sl-skel`} aria-hidden="true" />
    </div>
    : <div key={view} className={styles.view} data-turned={turned || undefined}>{view === ALL ? allView : categoryView(view)}</div>;

  const total = partial ? null : raisedSum(causes);
  // A landing figure still on its way keeps its cell shimmering, so the panel's cells never slide when it comes (they did
  // when the causes came first); one the read did not give is left out.
  const figure = (label: WebCausesPhrase, value: number | null | undefined, icon: string) => value === null ? null
    : <div><dt>{webCausesCopy(locale, label)}</dt><dd>{value === undefined ? <i className={`${styles.statSkel} sl-skel`} aria-hidden="true" />
      : <><Image src={icon} alt="" width={58} height={58} />{value.toLocaleString("en-US")}</>}</dd></div>;
  const railItems: { key: string; label: string; n: number; art: ReactNode }[] = [
    { key: ALL, label: causesCopy(locale, "All causes"), n: causes.length, art: <RiApps2Line aria-hidden="true" /> },
    ...forYouRows.length ? [{ key: FOR_YOU, label: causesCopy(locale, "For you"), n: forYouRows.length, art: <RiHeart3Line aria-hidden="true" /> }] : [],
    // The Highlights' three (owner, 17 Dec 2026), with the pills' icons: no drawing of their own yet.
    ...slots.map(({ kind, causes: list }) => {
      const Icon = HIGHLIGHT_ICON[kind];
      return { key: kind, label: highlightName(locale, kind), n: list.length, art: <Icon aria-hidden="true" data-kind={kind} /> };
    }),
    ...categories.map(category => ({ key: category, label: causesCopy(locale, category), n: filterBrowseCauses(causes, category, ALL).length,
      art: <CategoryArt name={category} /> })),
  ];
  // A little room before the highlights and again before the categories.
  const firstKind = railItems.findIndex(item => kinds.includes(item.key));
  const firstCategory = railItems.findIndex(item => item.key !== ALL && item.key !== FOR_YOU && !kinds.includes(item.key));

  if (!stands) return null;
  return <div className={styles.page} data-web-only data-web-wide data-web-causes data-home-donate={under || undefined}>
    <header className={styles.head}>
      {/* The Donate tab's page takes the tab's word, as Home's section does (board farreledwin/salapi#18). */}
      {under ? <h2>{donateTabWord(locale)}</h2> : <h1>{donateTabWord(locale)}</h1>}
      <label className={styles.search}>
        <RiSearchLine size={18} aria-hidden="true" />
        <span className="sr-only">{causesCopy(locale, "Search causes")}</span>
        <input ref={takeTypedBefore} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={causesCopy(locale, "Search causes")} />
      </label>
    </header>
    {waiting ? <section className={styles.stats} aria-hidden="true">
      <p className={styles.live}><span /><b>{webCausesCopy(locale, "Live on Stellar Testnet")}</b></p>
      <dl>{[webCausesCopy(locale, "Raised for causes"), causesCopy(locale, "Causes"), webCausesCopy(locale, "Donors"), webCausesCopy(locale, "Registered organizers")]
        .map((label, index) => <div key={label} className={index ? undefined : styles.statHero}>
          <dt>{label}</dt><dd><i className={`${styles.statSkel} sl-skel`} data-hero={index ? undefined : ""} /></dd>
        </div>)}</dl>
    </section> : null}
    {!waiting && causes.length > 0 && <section className={styles.stats} aria-label={webCausesCopy(locale, "Causes in numbers")}>
      <p className={styles.live}><span aria-hidden="true" /><b>{webCausesCopy(locale, "Live on Stellar Testnet")}</b></p>
      <dl>
        {total ? <div className={styles.statHero}><dt>{webCausesCopy(locale, "Raised for causes")}</dt>
          <dd><MoneyFlow value={total} /><span className={styles.usdc}><Image src="/home-money/usdc.svg" alt="" width={22} height={22} />USDC</span></dd></div> : null}
        {!partial && <div><dt>{causesCopy(locale, "Causes")}</dt><dd><Image src="/landing/assets/icon-causes.webp" alt="" width={58} height={58} />{causes.length.toLocaleString("en-US")}</dd></div>}
        {figure("Donors", figures ? figures.donors : undefined, "/landing/assets/icon-donors.webp")}
        {figure("Registered organizers", figures ? figures.organizers : undefined, "/landing/assets/icon-organizers.webp")}
      </dl>
    </section>}
    <div className={styles.columns}>
      {waiting ? <div className={styles.rail} aria-hidden="true"><p>{webCausesCopy(locale, "Browse")}</p>
        <div className={styles.railList}><ol>{Array.from({ length: 11 }, (_, index) => <li key={index} data-gap={index === 1 || index === 4 || undefined}>
          <i className={`${styles.railSkel} sl-skel`} /></li>)}</ol></div>
      </div> : null}
      {!waiting && causes.length > 0 && <nav className={styles.rail} aria-label={webCausesCopy(locale, "Browse")}>
        <p>{webCausesCopy(locale, "Browse")}</p>
        <div className={styles.railList} ref={railRef}>
          <span className={styles.knob} style={knob} aria-hidden="true" />
          <ol>{railItems.map((item, index) => <li key={item.key} data-gap={(index === firstKind || index === firstCategory) && index > 0 || undefined}
            onPointerEnter={() => rest(item.key)} onPointerLeave={leave} onFocus={() => rest(item.key)} onBlur={leave}>
            <button type="button" aria-current={view === item.key ? "true" : undefined} onClick={() => choose(item.key)}>
              <span className={styles.railArt}>{item.art}</span><span>{item.label}</span>{!partial && <b>{item.n}</b>}
            </button>
          </li>)}</ol>
        </div>
      </nav>}
      <div className={styles.list} ref={viewRef}>{body}
        {/* As on the phone list: while XLM is the main list, the earlier Testnet campaigns (and their refunds). */}
        {archiveLinks && <Link href="/campaigns?mode=testnet" className={styles.archive} data-archive-link>{causesCopy(locale, "View earlier Testnet campaigns")}</Link>}
      </div>
    </div>
  </div>;
}
