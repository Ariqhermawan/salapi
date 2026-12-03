"use client";

import Image from "next/image";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { ArrowLeft, BookmarkSimple, CaretDown, Check, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CategoryArt, CategoryPicker } from "@/components/HomeCausePicks";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { ALL, browseCategories, browseCauseRows, browseStatuses, CAUSE_CATEGORIES, causeCategories, categoryPath, categorySlug, donatePicks, filterBrowseCauses } from "@/lib/donate-catalog";
import { homeCount } from "@/lib/i18n/revamp-home";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { getNavigationEntrySnapshot, subscribeNavigationViewState } from "@/lib/ui/app-navigation";
import { useGoBack } from "@/lib/ui/useGoBack";
import { PROTOTYPE_CAUSES, sampleOrganizerRating, type PrototypeCause } from "@/lib/prototype-causes";
import styles from "./PrototypeCausesScreen.module.css";

const SAVED_KEY = "salapi.local-preview.prototype-causes.v1";
const LIVE_SAVED_KEY = "salapi.cause-v1.saved.v1";
const pickLabels = { trending: "Trending", almost: "Almost there", new: "New" };
const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const goalDisplay = (cause: PrototypeCause) => cause.targetDisplay ?? (cause.target > 0 ? money(cause.target) : null);
const percent = (cause: PrototypeCause) => cause.progressPercentOverride ?? (cause.target ? Math.round((cause.raised / cause.target) * 10_000) / 100 : 0);
const statusTone = (status: PrototypeCause["status"]) => status === "Funding" ? "funding"
  : status === "Released" ? "released" : status === "Awaiting proof" || status === "Refund available" ? "waiting" : "review";

function causeHref(id: string, live: boolean) {
  return !live || id.startsWith("v2-") ? `/cause/${id}` : causeV1DetailPath(id);
}

function ratingFor(cause: PrototypeCause, live: boolean) {
  if (!live) return sampleOrganizerRating(cause.organizer);
  return cause.organizerRating ? { figure: cause.organizerRating, count: cause.organizerRatingCount ?? 0 } : null;
}

function CausePhoto({ cause, large = false, live }: { cause: PrototypeCause; large?: boolean; live: boolean }) {
  return <span className={styles.photo}>
    {cause.image ? <Image src={cause.image} fill sizes={large ? "(max-width: 500px) 100vw, 480px" : "180px"} alt="" unoptimized={live} />
      : <span className={styles.photoEmpty} aria-hidden="true" />}
  </span>;
}

function Progress({ cause }: { cause: PrototypeCause }) {
  if (!cause.target && cause.progressPercentOverride === undefined) return null;
  return <span className={styles.progress} role="img" aria-label={`${percent(cause)}% of goal`}>
    <span style={{ width: `${Math.min(100, percent(cause))}%` }} />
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

export function FeaturedCard({ cause, saved, onSave, live, embedded = false, href = causeHref(cause.id, live) }: {
  cause: PrototypeCause; saved: boolean; onSave?: () => void; live: boolean; embedded?: boolean; href?: string;
}) {
  const { locale } = useT();
  const rating = ratingFor(cause, live);
  const target = goalDisplay(cause);
  return <article className={styles.featuredWrap} data-embedded={embedded || undefined}>
    <Link className={styles.featured} href={href}>
      <span className={styles.featuredImage}><CausePhoto cause={cause} large live={live} /></span>
      <span className={styles.featuredBody}>
      <CardTags cause={cause} />
      <strong className={styles.featuredTitle}>{cause.title}</strong>
      <span className={styles.byline}>
        <AccountAvatar name={cause.organizer.replace(/^@/, "").replaceAll("_", " ")} photoUrl={cause.avatar ?? null} size={20} alt="" />
        <span className={styles.organizer}>{[cause.organizer, cause.place].filter(Boolean).join(" · ")}</span>
        {rating && <OrganizerRating figure={rating.figure} count={rating.count} />}
      </span>
      <Progress cause={cause} />
      <span className={styles.featureAmount}>
        <span><b>{cause.raisedDisplay ?? `≈ ${money(cause.raised)} USDC`}</b>{" "}
          {target ? causesCopy(locale, "raised of {goal}").replace("{goal}", target) : causesCopy(locale, "raised")}</span>
        {target && <strong>{percent(cause)}%</strong>}
      </span>
      {embedded && <span className={styles.reach}>{homeCount(locale, cause.donors, "{count} donor", "{count} donors")}
        {cause.status === "Funding" && cause.daysLeft !== undefined
          && ` · ${homeCount(locale, cause.daysLeft, "{count} day left", "{count} days left")}`}
      </span>}
      </span>
    </Link>
    {onSave && <button type="button" className={styles.save} aria-pressed={saved}
      aria-label={saved ? `Remove ${cause.title} from saved causes` : `Save ${cause.title}`} onClick={onSave}>
      <BookmarkSimple size={19} weight={saved ? "fill" : "regular"} aria-hidden="true" />
    </button>}
  </article>;
}

export function SmallCard({ cause, inRow = false, byline = true, live, list = false, href = causeHref(cause.id, live) }: {
  cause: PrototypeCause; inRow?: boolean; byline?: boolean; live: boolean; list?: boolean; href?: string;
}) {
  const { locale } = useT();
  const [category, ...more] = causeCategories(cause);
  const rating = ratingFor(cause, live);
  const target = goalDisplay(cause);
  return <Link href={href} className={styles.smallCard} data-list={list || undefined}>
    <span className={styles.smallImage}>
      <CausePhoto cause={cause} live={live} />
      {!inRow && <span className={styles.smallTop}><CategoryPill name={category} />
        {more.length > 0 && <span className={styles.morePill}>+{more.length}</span>}
      </span>}
      <span className={styles.smallBottom}><Status cause={cause} /></span>
    </span>
    <span className={styles.smallBody}>
      <strong>{cause.title}</strong>
      {byline && <span className={styles.smallByline}>
        <span className={styles.smallOrganizer}>
          <AccountAvatar name={cause.organizer.replace(/^@/, "").replaceAll("_", " ")} photoUrl={cause.avatar ?? null} size={20} alt="" />
          <span className={styles.organizer}>{cause.organizer}</span>
        </span>
        {rating && <OrganizerRating figure={rating.figure} count={rating.count} />}
      </span>}
      <Progress cause={cause} />
      <b className={styles.smallRaised}>{cause.raisedDisplay ?? (cause.raised === 0 ? "0 USDC" : `≈ ${money(cause.raised)} USDC`)}</b>
      <span className={styles.smallSub}>
        {target ? causesCopy(locale, "raised of {goal}").replace("{goal}", target) : causesCopy(locale, "raised")}</span>
    </span>
  </Link>;
}

function DonateBar({ query, onQuery, status, statuses, onStatus }: {
  query: string; onQuery: (query: string) => void; status: string; statuses: string[]; onStatus: (status: string) => void;
}) {
  const { locale } = useT();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const label = (option: string) => copy(option);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const display = status === ALL ? copy("Status") : label(status);
  function focusOption(index: number) {
    menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')[index]?.focus();
  }
  return <div className={styles.filters} role="group" aria-label={copy("Filters")}>
    <label className={styles.search}>
      <MagnifyingGlass size={20} aria-hidden="true" />
      <input type="search" aria-label={copy("Search causes")} placeholder={copy("Search causes")} autoComplete="off"
        value={query} onChange={event => onQuery(event.target.value)} />
      {query && <button type="button" aria-label={copy("Clear search")} onClick={() => onQuery("")}><X size={18} aria-hidden="true" /></button>}
    </label>
    {statuses.length > 2 && <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
      <Popover.Trigger ref={setTrigger} className={styles.statusPicker} aria-label={`${copy("Status")}: ${display}`}
        aria-haspopup="menu" aria-controls={menuOpen ? menuId : undefined}>
        <span>{display}</span><CaretDown size={18} aria-hidden="true" />
      </Popover.Trigger>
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
            <span>{label(option)}</span>{status === option && <Check size={18} weight="bold" aria-hidden="true" />}
          </button>)}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>}
  </div>;
}

function PickTrack({ causes, live, saved, onSave }: {
  causes: PrototypeCause[]; live: boolean; saved: string[]; onSave: (cause: PrototypeCause) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  function go(index: number) {
    const track = ref.current;
    if (!track) return;
    const target = Math.max(0, Math.min(causes.length - 1, index));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({ left: target * track.clientWidth, behavior: reduceMotion ? "instant" : "smooth" });
  }
  return <>
    <div ref={ref} className={styles.pickTrack} tabIndex={0} role="group" aria-roledescription="carousel" aria-label="Picked causes"
      onScroll={event => setActive(Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth))}
      onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        go(active + (event.key === "ArrowLeft" ? -1 : 1));
      }}>
      {causes.map((cause, index) => <div key={cause.id} role="group" aria-roledescription="slide"
        aria-label={`${index + 1} of ${causes.length}`} inert={index !== active} className={styles.slide}>
        <FeaturedCard cause={cause} saved={saved.includes(cause.id)} onSave={() => onSave(cause)} live={live} embedded />
      </div>)}
    </div>
    {causes.length > 1 && <div className={styles.dots} role="group" aria-label="Go to cause">
      {causes.map((cause, index) => <button key={cause.id} type="button" aria-label={`${index + 1} of ${causes.length}`}
        aria-current={index === active || undefined} onClick={() => go(index)} />)}
    </div>}
  </>;
}

function DonatePicks({ picks, kind, onKind, live, saved, onSave }: {
  picks: ReturnType<typeof donatePicks>; kind: string; onKind: (kind: string) => void;
  live: boolean; saved: string[]; onSave: (cause: PrototypeCause) => void;
}) {
  const { locale } = useT();
  const id = useId();
  const current = picks.find(pick => pick.kind === kind) ?? picks[0];
  return <section className={styles.picks} aria-label="Picked causes">
    <div className={styles.pickTabs} role="tablist" aria-label="Picked causes" onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = picks.indexOf(current);
      const next = event.key === "Home" ? 0 : event.key === "End" ? picks.length - 1
        : (index + (event.key === "ArrowLeft" ? -1 : 1) + picks.length) % picks.length;
      onKind(picks[next].kind);
      document.getElementById(`${id}-${picks[next].kind}`)?.focus();
    }}>
      {picks.map(pick => <button key={pick.kind} type="button" role="tab" id={`${id}-${pick.kind}`} aria-controls={`${id}-panel`}
        aria-selected={pick.kind === current.kind} tabIndex={pick.kind === current.kind ? 0 : -1} onClick={() => onKind(pick.kind)}>
        {causesCopy(locale, pickLabels[pick.kind])}
      </button>)}
    </div>
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${current.kind}`}>
      <PickTrack key={`${current.kind}:${current.causes.map(cause => cause.id).join(",")}`} causes={current.causes} live={live} saved={saved} onSave={onSave} />
    </div>
  </section>;
}

function CategoryRow({ category, causes, live, restore, onSeeAll }: {
  category: string; causes: PrototypeCause[]; live: boolean; restore?: number; onSeeAll: () => void;
}) {
  const { locale } = useT();
  const ref = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState(false);
  const id = useId();
  const name = causesCopy(locale, category);
  const measure = useCallback(() => {
    const list = ref.current;
    if (list) setMore(list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
  }, []);
  useLayoutEffect(() => {
    if (ref.current && restore !== undefined) ref.current.scrollLeft = restore;
  }, [restore]);
  useLayoutEffect(() => {
    if (!ref.current) return;
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(ref.current);
    return () => resize.disconnect();
  }, [measure, causes.length]);
  return <section className={styles.categoryRow} aria-labelledby={id}>
    <header className={styles.rowHeading}>
      <span className={styles.categoryArt}><CategoryArt name={category} /></span>
      <h3 id={id}>{name}</h3>
      <Link href={categoryPath(category)} className={styles.seeAll} aria-label={`${causesCopy(locale, "See all")}, ${name}`} onNavigate={onSeeAll}>
        {causesCopy(locale, "See all")}
      </Link>
    </header>
    <ul ref={ref} className={styles.strip} data-category-row={category} data-more={more || undefined} aria-label={name} onScroll={measure}>
      {causes.map(cause => <li key={cause.id}><SmallCard cause={cause} inRow live={live} /></li>)}
    </ul>
  </section>;
}

type ScrollSpot = { top: number; strips: Map<string, number> };
const scrollSpots = new Map<string, ScrollSpot>();
const navigationKey = () => getNavigationEntrySnapshot().split(":")[0];
const noNavigationKey = () => "";

export default function PrototypeCausesScreen({ initialSavedOnly = false, categorySlugParam, live = false, causes, loading = false, loadError = null, onRetry }: {
  initialSavedOnly?: boolean; categorySlugParam?: string; live?: boolean; causes?: PrototypeCause[];
  loading?: boolean; loadError?: string | null; onRetry?: () => void;
}) {
  const { locale } = useT();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const goBack = useGoBack(categorySlugParam ? "/causes" : "/you");
  const key = useSyncExternalStore(subscribeNavigationViewState, navigationKey, noNavigationKey);
  const main = useRef<HTMLDivElement>(null);
  const savedKey = live ? LIVE_SAVED_KEY : SAVED_KEY;
  const [saved, setSaved] = useState<string[]>([]);
  const [saveError, setSaveError] = useState(false);
  const savedOnly = initialSavedOnly || params.get("saved") === "1";
  const catalog = causes ?? PROTOTYPE_CAUSES;
  const categories = browseCategories(catalog);
  // A category page is resolved against the whole taxonomy, not against the categories the catalog happens
  // to hold, so a real but empty category shows its own empty state instead of bouncing to the full list.
  const pageCategory = categorySlugParam
    ? CAUSE_CATEGORIES.find(name => categorySlug(name) === categorySlugParam)
      ?? categories.find(name => categorySlug(name) === categorySlugParam)
    : undefined;
  const requestedCategory = params.get("c") ?? ALL;
  const category = pageCategory || categories.find(name => name === requestedCategory || categorySlug(name) === requestedCategory) || ALL;
  const query = params.get("q") ?? "";
  const requestedStatus = params.get("s") ?? ALL;
  const statuses = browseStatuses(pageCategory ? filterBrowseCauses(catalog, pageCategory, ALL) : catalog);
  const status = statuses.includes(requestedStatus) ? requestedStatus : ALL;
  const ready = !loading && !loadError;
  const showGrid = !!pageCategory || category !== ALL || !!query.trim();
  const pool = filterBrowseCauses(catalog, category, status);
  const shown = query.trim() ? filterBrowseCauses(pool, ALL, ALL, query) : pool;
  const picks = ready && !savedOnly && !categorySlugParam && !query.trim() ? donatePicks(pool) : [];
  const rows = !savedOnly && !showGrid ? browseCauseRows(shown, categories) : [];
  const spot = !savedOnly && !categorySlugParam && key ? scrollSpots.get(key) : undefined;
  // A real category that simply has nothing in it yet: there is no search or status to clear.
  const emptyCategory = !savedOnly && !!pageCategory && catalog.length > 0 && !query.trim() && status === ALL;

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
    const scroller = main.current?.closest<HTMLElement>("#app-content");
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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const value: unknown = JSON.parse(localStorage.getItem(savedKey) || "[]");
        if (Array.isArray(value) && value.every(id => typeof id === "string" && /^[a-z0-9-]+$/.test(id))) setSaved(value);
      } catch { setSaveError(true); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [savedKey]);

  function toggleSaved(cause: PrototypeCause) {
    const next = saved.includes(cause.id) ? saved.filter(id => id !== cause.id) : [cause.id, ...saved];
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(next);
      setSaveError(false);
    } catch { setSaveError(true); }
  }

  const savedCauses = saved.flatMap(id => {
    const cause = catalog.find(item => item.id === id);
    return cause ? [cause] : [];
  });
  const title = savedOnly ? copy("Saved causes") : copy(pageCategory || "Causes");
  return <div ref={main} className={styles.screen}>
    {savedOnly || categorySlugParam ? <header className={styles.header}>
      <button type="button" className={styles.back} onClick={goBack} aria-label={copy("Back")}><ArrowLeft size={20} aria-hidden="true" /></button>
      {pageCategory && !savedOnly && <span className={styles.categoryArt}><CategoryArt name={pageCategory} /></span>}
      <h1 className={savedOnly ? undefined : styles.categoryTitle} title={title}>{title}</h1>
    </header> : <h1 className="sr-only">{title}</h1>}

    {loading && <div className={styles.empty} role="status"><p>{copy("Loading Testnet causes…")}</p></div>}
    {loadError && <div className={styles.empty} role="alert"><h2>{copy("Causes could not load")}</h2><p>{loadError}</p>
      {onRetry && <button type="button" onClick={onRetry}>{copy("Try again")}</button>}</div>}

    {ready && !savedOnly && catalog.length > 0 && (!categorySlugParam || pageCategory) && <DonateBar query={query} status={status} statuses={statuses}
      onQuery={next => updateParams({ q: next })} onStatus={next => updateParams({ s: next === ALL ? null : next })} />}
    {ready && saveError && <p className={styles.error} role="status">Saved causes could not be updated in this browser.</p>}
    {picks.length > 0 && <DonatePicks picks={picks} kind={params.get("pick") ?? "trending"} live={live} saved={saved}
      onKind={next => updateParams({ pick: next === "trending" ? null : next })} onSave={toggleSaved} />}

    {ready && !savedOnly && !categorySlugParam && catalog.length > 0 && <header className={styles.collectionHead}>
      <h2>{copy("All causes")}</h2>
      {categories.length > 1 && <CategoryPicker categories={[ALL, ...categories]} value={category} copy={copy} look="chip"
        onChange={next => updateParams({ c: next === ALL ? null : next })} />}
    </header>}
    {ready && !categorySlugParam && rows.length > 0 && <div className={styles.rows}>
      {rows.map(row => <CategoryRow key={row.category} {...row} live={live} onSeeAll={keepSpot} restore={spot?.strips.get(row.category)} />)}
    </div>}
    {ready && !savedOnly && showGrid && shown.length > 0 && (!categorySlugParam || pageCategory) &&
      <div className={styles.grid} aria-label={copy("Causes")}>{shown.map(cause => <SmallCard key={cause.id} cause={cause} live={live} />)}</div>}
    {ready && savedOnly && savedCauses.map(cause => <FeaturedCard key={cause.id} cause={cause} saved onSave={() => toggleSaved(cause)} live={live} />)}
    {ready && (savedOnly ? savedCauses.length === 0 : shown.length === 0) && (!categorySlugParam || pageCategory) &&
      <div className={styles.empty} role="status">
        <Image src="/illustrations/empty-causes.png" alt="" width={96} height={96} unoptimized />
        <h2>{copy(savedOnly ? "No saved causes" : catalog.length === 0 ? "No causes yet"
          : emptyCategory ? "No causes in this category yet"
            : query.trim() ? "No results for “{query}”" : "No causes match").replace("{query}", query.trim())}</h2>
        <p>{copy(savedOnly ? "Tap the bookmark on a cause to keep it here." : !catalog.length || emptyCategory ? "Start the first one."
          : pageCategory ? "Try another word or status." : "Try all causes, another category, or another status.")}</p>
        {savedOnly ? <Link href="/causes" className={styles.browse}>{copy("Browse causes")}</Link>
          : !catalog.length ? <Link href="/create" className={styles.browse}>{copy("Create cause")}</Link>
            : emptyCategory ? <><Link href="/create" className={styles.browse}>{copy("Create cause")}</Link>
              <Link href="/causes" className={styles.legacyBrowse}>{copy("Browse causes")}</Link></>
              : <button type="button" onClick={() => updateParams({ q: null, c: null, s: null })}>
                {copy(category !== ALL && !pageCategory || status !== ALL ? "Clear filters" : "Clear search")}
              </button>}
      </div>}
    {/* Donors with Testnet XLM still in D4 escrow reach their earlier campaign (and its refund) from here.
        Shown whether the catalog loaded or failed, so a catalog outage never hides the archive. */}
    {live && !savedOnly && !categorySlugParam && (ready || !!loadError) &&
      <Link href="/campaigns?mode=testnet" className={styles.legacyBrowse} data-archive-link>{copy("View earlier Testnet campaigns")}</Link>}
    {live && savedOnly && ready && <Link href="/campaigns?mode=testnet&saved=1" className={styles.legacyBrowse}>{copy("View earlier saved Testnet causes")}</Link>}
  </div>;
}
