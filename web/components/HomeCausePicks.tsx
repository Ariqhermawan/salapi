"use client";

import Link from "next/link";
import Image from "next/image";
import * as Popover from "@radix-ui/react-popover";
import {
  RiApps2Line,
  RiArrowDownSLine,
  RiBearSmileLine,
  RiBrushLine,
  RiCloseCircleFill,
  RiDropLine,
  RiFireFill,
  RiFlag2Fill,
  RiFloodLine,
  RiGraduationCapLine,
  RiGroupLine,
  RiHandHeartLine,
  RiHeartPulseLine,
  RiHome4Line,
  RiLeafLine,
  RiParentLine,
  RiRestaurantLine,
  RiSearchLine,
  RiSparkling2Fill,
} from "@remixicon/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { homeCauseHref, homeCausePickList, homeCausePicks, homeCauseProgress, homePickCategories, type HomeCause, type HomeListedCauses, type HomePickKind } from "@/lib/home-campaigns";
import CausePeek from "@/components/CausePeek";
import CauseCollage from "@/components/ui/CauseCollage";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow from "@/components/ui/MoneyFlow";
import AccountAvatar from "@/components/AccountAvatar";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { validateMarketPrices } from "@/lib/market-prices";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { donateTabWord, homeCopy } from "@/lib/i18n/revamp-home";
import { PROTOTYPE_CATEGORY_ASSETS } from "@/lib/prototype-causes";
import styles from "./HomeCausePicks.module.css";

const PICKS = {
  trending: { label: "Trending", Icon: RiFireFill },
  new: { label: "New", Icon: RiSparkling2Fill },
  almost: { label: "Almost there", Icon: RiFlag2Fill },
};

export default function HomeCausePicks({ causes, listed = null, now, loading, unavailable, onRetry }: {
  /** The open causes (funding, not paused, before the deadline, under the goal): only these are picks. */
  causes: HomeCause[];
  /** Whether "See all" lists any cause at all (open or not): false only when the catalog is known to be empty. */
  listed?: HomeListedCauses;
  now: string; loading: boolean; unavailable: boolean; onRetry: () => void;
}) {
  const { locale } = useT();
  const copy = (phrase: string) => homeCopy(locale, phrase);
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const categories = homePickCategories(causes);
  const requested = search.get("cat");
  const category = requested && categories.includes(requested) ? requested : "All";
  const picks = homeCausePicks(causes, category, now);
  const browseHref = category === "All" ? "/causes" : `/causes?c=${encodeURIComponent(category)}`;
  // With no open cause, "No causes yet" is said only when the catalog is known to list none; otherwise causes exist
  // (waiting for proof, in review, paying out) and Home says none is open for donations right now.
  const noneListed = causes.length === 0 && listed === false;
  // A tap on a card opens the peek over Home with that tag's causes (source `Home08`). It is kept in the address,
  // pushed as an entry of its own: the phone's back closes it and leaves Home where it was.
  const requestedPick = search.get("pick");
  const peek = (["trending", "new", "almost"] as HomePickKind[]).find(kind => kind === requestedPick) ?? null;
  const peekList = peek ? homeCausePickList(causes, peek, category, now) : [];
  const openedHere = useRef(false);
  const closing = useRef(false);
  useEffect(() => { if (!peek) closing.current = false; }, [peek]);

  function openPeek(kind: HomePickKind, id: string) {
    const params = new URLSearchParams(search);
    params.set("pick", kind);
    params.set("cause", id);
    openedHere.current = true;
    window.history.pushState(null, "", `${pathname}?${params}${window.location.hash}`);
  }
  const closePeek = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("pick") || closing.current) return;
    closing.current = true;
    if (openedHere.current) { openedHere.current = false; window.history.back(); return; }
    // Opened from a link: the popup goes, with no step back past Home.
    params.delete("pick"); params.delete("cause");
    const query = params.toString();
    window.history.replaceState(null, "", `${pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [pathname]);
  const movePeek = useCallback((id: string) => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("pick") || closing.current || params.get("cause") === id) return;
    params.set("cause", id);
    window.history.replaceState(window.history.state, "", `${pathname}?${params}${window.location.hash}`);
  }, [pathname]);
  // Focus comes back to the card that opened it.
  const peekCard = () => document.querySelector<HTMLElement>(`[data-testid="home-cause-pick"][data-pick="${peek}"]`);
  // Each card names who runs the cause and what it has raised of its goal, as the Causes cards do (board
  // farreledwin/salapi#15, 17 Dec 2026: a title and a percentage alone read as untrustworthy). The figures are the
  // peek's own (Home's one money format). Home's first load never asks for organizer photos (e2e
  // public-account-photo.spec.ts): a card shows the photo this tab already read (the peek, Causes), else initials.
  const { prices: marketPrices } = useMarketPrices();
  const checkedPrices = validateMarketPrices(marketPrices);
  const dollarsOnly = useCatalogDollarsOnly();
  const photos = usePublicAccountPhotos(picks.map(({ cause }) => cause.organizer?.wallet), false);

  function changeCategory(next: string) {
    const params = new URLSearchParams(search);
    if (next === "All") params.delete("cat");
    else params.set("cat", next);
    const query = params.toString();
    window.history.replaceState(null, "", `${pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }

  return <section className={styles.causes} aria-labelledby="prototype-home-causes">
    <div className={styles.heading}>
      {/* Named as the Donate tab, which "See all" opens and lights at once: one name for one place (board
          farreledwin/salapi#18, 17 Dec 2026). */}
      <h2 id="prototype-home-causes">{donateTabWord(locale)}</h2>
      {causes.length > 0 && <CategoryPicker categories={categories} value={category} onChange={changeCategory} copy={copy} />}
      {(causes.length > 0 || listed === true) && <Link prefetch={false} href={browseHref} data-tab-link="">{copy("See all")}</Link>}
    </div>
    {loading ? <div className={styles.picks} data-count={3} role="status" aria-busy="true" data-testid="home-cause-picks-loading">
      {/* The three pick tiles shimmer in their places while the Testnet catalog is read, in the shape three picks take:
          the first spans the row. The spoken line comes after them, so the grid's first child is a tile. */}
      {[0, 1, 2].map(key => <span key={key} className={`${styles.tileSkeleton} sl-skel`} aria-hidden="true" />)}
      <span className="sr-only">{copy("Loading Testnet causes…")}</span>
    </div> : unavailable ? <section className={styles.state} aria-labelledby="prototype-home-causes">
      <div role="status">{copy("Causes could not be loaded. Please try again.")}</div>
      <button type="button" onClick={onRetry}>{copy("Retry")}</button>
    </section> : picks.length > 0 ? <div className={styles.picks} data-count={picks.length} data-testid="home-cause-picks">
      {picks.map(({ kind, cause }, index) => {
        const { label, Icon } = PICKS[kind];
        const progress = homeCauseProgress(cause);
        const progressLabel = `${progress}%`;
        // Before the app's code is in, a tap submits the empty form below: the browser itself opens the cause's page.
        return <button key={cause.id} type="submit" form="home-picks" formAction={homeCauseHref(cause.id)} className={styles.tile} data-pick={kind} aria-haspopup="dialog"
          data-photo={cause.coverSrc ? undefined : "none"} data-testid="home-cause-pick" data-cause-href={homeCauseHref(cause.id)}
          onClick={event => { event.preventDefault(); openPeek(kind, cause.id); }}>
          {cause.coverSrc ? <>
            {/* Catalog covers are validated public media on the configured origin. */}
            {/* The first (largest) tile is usually Home's largest paint: fetch its cover first. */}
            {/* The first tile spans the row, the others half of it (the frame is the phone's width below 640 px, else 390 px). */}
            {/* A portrait or square cover is joined by the cause's next photos side by side (Opsi 3 Kolase, owner
                16 Dec 2026), on every pick: Trending, New and Almost there. */}
            <CauseCollage className={styles.collage} photos={[cause.coverSrc, ...cause.morePhotos ?? []]} draw={(src, sizes) =>
              <MediaImg className={styles.cover} src={src} alt="" fetchPriority={index === 0 && !sizes ? "high" : undefined}
                sizes={sizes ?? (index === 0 ? "(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" : "(max-width: 639px) 50vw, (pointer: coarse) 50vw, 195px")} minWidth={256} />} />
            <span className={styles.shade} aria-hidden="true" />
          </> : <span className={`${styles.cover} ${styles.noPhoto}`} aria-hidden="true"><CategoryArt name={cause.category} full /></span>}
          <span className={styles.inner}>
            <span className={styles.top}>
              {/* A narrow card keeps the tag's icon and speaks its name (CSS); the organizer keeps the room. */}
              <span className={styles.tag}><Icon size={14} aria-hidden="true" /><span className={styles.tagLabel}>{copy(label)}</span></span>
              {cause.organizer && <PickOrganizer organizer={cause.organizer} photoUrl={photos.get(cause.organizer.wallet) ?? null} />}
            </span>
            <span className={styles.body}>
              {/* The title takes the room left between the top row and the figures, in whole lines (CSS); the bar and the
                  figures keep theirs, so they are never cut off. */}
              <span className={styles.titleBox}><span className={styles.title}>{cause.title}</span></span>
              <PickFunding progress={progress} progressLabel={progressLabel}
                amounts={causePeekAmounts(cause, checkedPrices.status === "unavailable" ? null : checkedPrices, dollarsOnly)} />
            </span>
          </span>
        </button>;
      })}
    </div> : <section className={styles.state} aria-labelledby="prototype-home-causes" data-empty={!causes.length || undefined}
      data-testid={causes.length ? undefined : "home-causes-empty"} data-listed={causes.length ? undefined : noneListed ? "none" : "some"}>
      <div className={styles.emptyContent}>
        {!causes.length && <span className={styles.emptyArt}><Image src="/illustrations/empty-causes.png" alt="" width={128} height={128} unoptimized /></span>}
        <div className={styles.emptyMessage} role="status">
          <h2>{copy(causes.length ? "No picks in this category." : noneListed ? "No causes yet" : "No causes open right now")}</h2>
          {!causes.length && <p>{copy(noneListed ? "Start the first one." : "Causes taking donations show here.")}</p>}
        </div>
        {!causes.length && <div className={styles.createSlot}>
          <button type="button" className={styles.create} onClick={() => router.push("/create")}>{copy("Create cause")}</button>
          {!noneListed && <Link prefetch={false} href="/causes" className={styles.seeAllCauses} data-tab-link="">{copy("See all causes")}</Link>}
        </div>}
      </div>
    </section>}
    <form id="home-picks" hidden />
    <CausePeek kind={peek} causes={peekList} start={search.get("cause")} now={now} onClose={closePeek} onMove={movePeek} returnFocus={peekCard} />
  </section>;
}

/** Who runs the cause, as the Causes cards name them: their photo (when this tab has read it) or initials, the @username (or the
 *  short wallet when they have none) and, where the card is wide enough, the place. */
function PickOrganizer({ organizer, photoUrl }: { organizer: NonNullable<HomeCause["organizer"]>; photoUrl: string | null }) {
  const name = organizer.handle ? `@${organizer.handle}` : `${organizer.wallet.slice(0, 6)}…${organizer.wallet.slice(-4)}`;
  return <span className={styles.organizer} data-testid="home-cause-pick-organizer">
    {/* The initials repeat the name beside them: only the name is spoken. */}
    <span className={styles.avatar} aria-hidden="true"><AccountAvatar name={organizer.handle?.replaceAll("_", " ") ?? organizer.wallet} photoUrl={photoUrl} size={16} alt="" /></span>
    <span className={styles.handle}>{name}</span>
    {organizer.place && <span className={styles.place}><span aria-hidden="true"> · </span>{organizer.place}</span>}
  </span>;
}

/** The bar (its share is its spoken name) and what the cause has raised of its goal ("$82.32 raised of $1,500.00"), in the Home peek's
 *  figures. The raised figure rolls (MoneyFlow) only when a re-read changes it: the first value, kept or read, is drawn
 *  still. An earlier XLM cause with no usable quote says "Value unavailable" and the goal alone, as the Causes cards do. */
function PickFunding({ progress, progressLabel, amounts }: {
  progress: number; progressLabel: string; amounts: ReturnType<typeof causePeekAmounts>;
}) {
  const { locale } = useT();
  const xlm = amounts.unit === "XLM";
  const raised = amounts.raised === null ? null : xlm ? `${amounts.raised} XLM` : amounts.raised;
  // The goal figure never breaks across lines ("10.00 XLM", "≈ $5.00"); the words around it may, on a narrow card.
  const goal = amounts.goal === null ? null : (xlm ? `${amounts.goal} XLM` : amounts.goal).replaceAll(" ", "\u00a0");
  const line = raised === null ? goal && causesCopy(locale, "Goal {goal}").replace("{goal}", () => goal)
    : goal ? causesCopy(locale, "raised of {goal}").replace("{goal}", () => goal) : causesCopy(locale, "raised");
  // A narrow card says it shorter, "$345.72 of $1,440.00" on one row, so its photo keeps its room.
  const short = raised !== null && goal ? causesCopy(locale, "of {goal}").replace("{goal}", () => goal) : null;
  return <span className={styles.foot}>
    <span className={styles.progress} role="img" aria-label={homeCopy(locale, "{percent} of goal").replace("{percent}", progressLabel)}><span style={{ translate: `${(progress - 100).toFixed(2)}% 0` }} /></span>
    {/* A re-read that moves the total rolls the figure and slides the bar with it (owner, 10 Dec 2026). */}
    <b className={styles.raised} data-unavailable={raised === null || undefined}>{raised === null ? VALUE_UNAVAILABLE[locale] : <MoneyFlow value={raised} />}</b>
    {line && <span className={styles.goal}><span className={styles.goalLong}>{line}</span>{short && <span className={styles.goalShort}>{short}</span>}</span>}
  </span>;
}

const CATEGORY_ICONS = {
  Community: RiGroupLine,
  Medical: RiHeartPulseLine,
  "Disaster relief": RiFloodLine,
  Education: RiGraduationCapLine,
  Family: RiParentLine,
  "Care & meals": RiRestaurantLine,
  "Animal care": RiBearSmileLine,
  "Volunteer action": RiHandHeartLine,
  "Creator support": RiBrushLine,
  Housing: RiHome4Line,
  Environment: RiLeafLine,
  "Clean water": RiDropLine,
};

export function CategoryArt({ name, size = 32, full = false }: { name: string; size?: number;
  /** Drawn larger than `size` by its CSS (a photo-less pick's corner art, 40–88 px): keep the full drawing. */
  full?: boolean }) {
  if (name === "All") return <RiApps2Line size={size} aria-hidden="true" />;
  const src = Object.hasOwn(PROTOTYPE_CATEGORY_ASSETS, name) ? PROTOTYPE_CATEGORY_ASSETS[name] : undefined;
  if (!src) {
    const Icon = CATEGORY_ICONS[name as keyof typeof CATEGORY_ICONS];
    return Icon ? <Icon size={Math.min(size, 24)} aria-hidden="true" /> : null;
  }
  // The drawings are 192 px; drawn at 32 px or less, a phone needs at most 96 (3×): it takes the 96 px copy
  // (public/prototype-causes/cat-*-96.png, 6 KB instead of 35–42 KB each; Causes draws a dozen of them).
  const thumb = !full && size <= 32;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} srcSet={thumb ? `${src.replace(/\.png$/, "-96.png")} 96w, ${src} 192w` : undefined}
    sizes={thumb ? `${size}px` : undefined} alt="" width={size} height={size} />;
}

export function CategoryPicker({ categories, value, onChange, copy, look = "pill" }: {
  categories: string[]; value: string; onChange: (name: string) => void; copy: (phrase: string) => string; look?: "pill" | "chip";
}) {
  const [trigger, mount] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const placement = open ? menuPlace(trigger) : undefined;
  const label = (name: string) => copy(name === "All" ? "All categories" : name);
  const match = query.trim().toLocaleLowerCase();
  const visible = categories.filter(name => [name, label(name)].some(text => text.toLocaleLowerCase().includes(match)));

  return <>
    <div className={styles.categorySlot} data-look={look}>
      <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (!next) setQuery(""); }}>
        <Popover.Trigger ref={mount} className={styles.categoryButton} data-all={value === "All" || undefined} aria-label={value === "All" ? copy("Search categories") : copy("Category: {category}. Change").replace("{category}", label(value))}>
          {/* Causes has its own search field, so the chip there wears the All categories mark instead of a second magnifier. */}
          {value === "All" && look === "pill" ? <RiSearchLine size={16} aria-hidden="true" /> : <CategoryArt name={value} size={look === "chip" ? 20 : 18} />}
          <span>{value === "All" ? copy("Category") : label(value)}</span><RiArrowDownSLine size={16} aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal container={trigger?.closest<HTMLElement>(".sl-app-frame") ?? undefined}>
          <Popover.Content aria-label={copy("Cause categories")} className={styles.popover} align="start" sideOffset={8}
            alignOffset={placement?.offset} collisionPadding={{ top: 16, right: 16, bottom: placement?.bottom ?? 16, left: 16 }}
            collisionBoundary={trigger?.closest<HTMLElement>("#app-content") ?? undefined}
            style={{ width: placement?.width }}>
            <div className={styles.search}>
              <RiSearchLine size={18} aria-hidden="true" />
              <input type="search" placeholder={copy("Search categories")} aria-label={copy("Search categories")} autoComplete="off"
                value={query} onChange={event => setQuery(event.target.value)} />
              {query && <button type="button" onClick={() => setQuery("")} aria-label={copy("Clear search")}><RiCloseCircleFill size={18} aria-hidden="true" /></button>}
            </div>
            {visible.length > 0 ? <div className={styles.categoryGrid} role="radiogroup" aria-label={copy("Cause categories")}>
              {visible.map(name => <button type="button" role="radio" key={name} aria-checked={value === name}
                className={styles.categoryCell} onClick={() => { onChange(name); setOpen(false); setQuery(""); }}>
                <span className={styles.categoryArt}><CategoryArt name={name} /></span>{label(name)}
              </button>)}
            </div> : <p className={styles.noMatch} role="status">{copy("No category matches “{search}”.").replace("{search}", query.trim())}</p>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  </>;
}

/** Where the dropdown goes (prototype `CategoryButton` `menuPlace`): the screen's width less 16 px a side, moved to
 *  16 px from the screen's left edge, in the phone's own pixels. `bottom` is its edge padding at the foot: the tab bar
 *  floats over the screen's last 76 px (and its round + rises 20 px past it), so the dropdown keeps 16 px clear of the
 *  bar, never under it, and its grid scrolls in the room that is left (or it opens upward where there is more). */
function menuPlace(trigger: HTMLElement | null): { width: number; offset: number; bottom: number } | undefined {
  const frame = trigger?.closest<HTMLElement>(".sl-app-frame");
  const main = trigger?.closest<HTMLElement>("#app-content");
  if (!trigger || !frame || !main || !frame.offsetWidth) return undefined;
  const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
  const screen = main.getBoundingClientRect();
  const bar = [...frame.querySelectorAll<HTMLElement>(".sl-tabbar, .sl-tabbar-create")]
    .map(part => part.getBoundingClientRect()).filter(box => box.height > 0);
  const barTop = bar.length ? Math.min(...bar.map(box => box.top)) : screen.bottom;
  return { width: screen.width / scale - 32, offset: -((trigger.getBoundingClientRect().left - screen.left) / scale - 16),
    bottom: 16 + Math.max(0, screen.bottom - barTop) };
}
