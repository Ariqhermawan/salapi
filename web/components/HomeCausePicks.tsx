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
import { causeGoalMetStillOpen } from "@/lib/cause-deployment";
import { homeCauseHref, homeCausePickList, homeCausePicks, homeCauseProgress, homePickCategories, type HomeCause, type HomeListedCauses, type HomePickKind } from "@/lib/home-campaigns";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import CausePeek, { pickHead } from "@/components/CausePeek";
import CauseSwipeCard, { causeSwipeCardClass, CauseSwipeSkeleton } from "@/components/CauseSwipeCard";
import SwipeStrip from "@/components/ui/SwipeStrip";
import CauseCollage from "@/components/ui/CauseCollage";
import MediaImg from "@/components/ui/MediaImg";
import { useWelcome } from "@/components/welcome/WelcomeProvider";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { validateMarketPrices } from "@/lib/market-prices";
import { causePeekAmounts, causeToGo } from "@/lib/ui/cause-amounts";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { useConnectionAllowsExtras } from "@/lib/ui/useConnectionAllowsExtras";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { donateTabWord, homeCopy, homeCount } from "@/lib/i18n/revamp-home";
import { PROTOTYPE_CATEGORY_ASSETS } from "@/lib/prototype-causes";
import styles from "./HomeCausePicks.module.css";

/** Each pick's word and icon, here and on Donate's tabs. */
export const PICKS = {
  trending: { label: "Trending", Icon: RiFireFill },
  new: { label: "New", Icon: RiSparkling2Fill },
  almost: { label: "Almost there", Icon: RiFlag2Fill },
};

/** "9 days left", or "Last day", as every cause card counts them. */
export function daysLeftText(locale: ReturnType<typeof useT>["locale"], days: number): string {
  return days > 0 ? homeCount(locale, days, "{count} day left", "{count} days left") : causesCopy(locale, "Last day");
}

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
  const covered = useWelcome().open;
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
  // peek's own (Home's one money format).
  const { prices: marketPrices } = useMarketPrices();
  const checkedPrices = validateMarketPrices(marketPrices);
  const dollarsOnly = useCatalogDollarsOnly();
  // The organizers' photos are read once the cards are drawn with initials, except on a slow or data-saving connection.
  const photos = usePublicAccountPhotos(picks.map(({ cause }) => cause.organizer?.wallet), useConnectionAllowsExtras());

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
    {loading ? <div className={styles.loading} role="status" aria-busy="true" data-testid="home-cause-picks-loading">
      {/* The pick cards shimmer in their places while the Testnet catalog is read. */}
      <SwipeStrip size="home" aria-hidden="true">{[0, 1].map(key => <li key={key}><CauseSwipeSkeleton /></li>)}</SwipeStrip>
      <span className="sr-only">{copy("Loading Testnet causes…")}</span>
    </div> : unavailable ? <section className={styles.state} aria-labelledby="prototype-home-causes">
      <div role="status">{copy("Causes could not be loaded. Please try again.")}</div>
      <button type="button" onClick={onRetry}>{copy("Retry")}</button>
    </section> : picks.length > 0 ? <SwipeStrip size="home" aria-labelledby="prototype-home-causes" data-count={picks.length} data-testid="home-cause-picks">
      {picks.map(({ kind, cause }, index) => {
        const { label, Icon } = PICKS[kind];
        const { organizer } = cause;
        const amounts = causePeekAmounts(cause, checkedPrices.status === "unavailable" ? null : checkedPrices, dollarsOnly);
        const money = (figure: string | null) => figure !== null && amounts.unit === "XLM" ? `${figure} XLM` : figure;
        const raised = money(amounts.raised);
        // Before the app's code is in, a tap submits the empty form below: the browser itself opens the cause's page.
        return <li key={cause.id}><button type="submit" form="home-picks" formAction={homeCauseHref(cause.id)} className={causeSwipeCardClass} data-pick={kind} aria-haspopup="dialog"
          data-photo={cause.coverSrc ? undefined : "none"} data-testid="home-cause-pick" data-cause-href={homeCauseHref(cause.id)}
          onClick={event => { event.preventDefault(); openPeek(kind, cause.id); }}>
          <CauseSwipeCard title={cause.title} percent={homeCauseProgress(cause)}
            // Catalog covers are validated public media on the configured origin. The first card is usually Home's largest
            // paint: fetch its cover first. A portrait or square cover is joined by the cause's next photos side by side
            // (Opsi 3 Kolase, owner 16 Dec 2026). Under the guest welcome no cover is seen, so none is asked for before its
            // own buttons answer: Continue as guest draws Home again, with the covers.
            photo={cause.coverSrc ? <CauseCollage photos={[cause.coverSrc, ...cause.morePhotos ?? []]} draw={(src, sizes) =>
              <MediaImg className={styles.cover} src={src} alt="" loading={covered ? "lazy" : undefined}
                fetchPriority={index === 0 && !sizes && !covered ? "high" : undefined}
                sizes={sizes ?? "292px"} minWidth={256} />} />
              : <span className={styles.noPhoto} aria-hidden="true"><CategoryArt name={cause.category} full /></span>}
            organizer={organizer ? organizer.handle ? `@${organizer.handle}` : `${organizer.wallet.slice(0, 6)}…${organizer.wallet.slice(-4)}` : null}
            photoUrl={organizer ? photos.get(organizer.wallet) ?? null : null} place={organizer?.place}
            tag={<><Icon size={14} aria-hidden="true" />{copy(label)}</>} note={daysLeftText(locale, causeDaysLeft(cause.fundingDeadline, now))}
            raised={raised === null ? null : <MoneyFlow value={raised} />} toGo={causeToGo(cause)} goal={money(amounts.goal)} goalMet={causeGoalMetStillOpen(cause)} />
        </button></li>;
      })}
    </SwipeStrip> : <section className={styles.state} aria-labelledby="prototype-home-causes" data-empty={!causes.length || undefined}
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
    <CausePeek head={peek && pickHead(peek, locale)} causes={peekList} start={search.get("cause")} now={now} onClose={closePeek} onMove={movePeek} returnFocus={peekCard} />
  </section>;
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
  const toggle = (next: boolean) => { setOpen(next); if (!next) setQuery(""); };
  useBackCloses(open, () => toggle(false));
  const placement = open ? menuPlace(trigger) : undefined;
  const label = (name: string) => copy(name === "All" ? "All categories" : name);
  const match = query.trim().toLocaleLowerCase();
  const visible = categories.filter(name => [name, label(name)].some(text => text.toLocaleLowerCase().includes(match)));

  return <>
    <div className={styles.categorySlot} data-look={look}>
      <Popover.Root open={open} onOpenChange={toggle}>
        <Popover.Trigger ref={mount} className={styles.categoryButton} data-all={value === "All" || undefined} aria-label={value === "All" ? copy("Search categories") : copy("Category: {category}. Change").replace("{category}", label(value))}>
          {/* Causes has its own search field, so the chip there wears the All categories mark instead of a second magnifier. */}
          {value === "All" && look === "pill" ? <RiSearchLine size={16} aria-hidden="true" /> : <CategoryArt name={value} size={look === "chip" ? 20 : 18} />}
          <span>{value === "All" ? copy("Category") : label(value)}</span><RiArrowDownSLine size={16} aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal container={trigger?.closest<HTMLElement>(".sl-app-frame") ?? undefined}>
          <Popover.Content aria-label={copy("Cause categories")} className={styles.popover} align="start" sideOffset={8}
            alignOffset={placement?.offset} collisionPadding={{ top: 16, right: 16, bottom: placement?.bottom ?? 16, left: 16 }}
            collisionBoundary={trigger?.closest<HTMLElement>("#app-content") ?? undefined}
            style={{ width: placement?.width }}
            onOpenAutoFocus={event => {
              // Opened with a finger, the menu itself takes the focus instead of its search field: there the phone's
              // keyboard would rise over the categories before anyone has seen them.
              if (!window.matchMedia("(pointer: coarse)").matches) return;
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}>
            <div className={styles.search}>
              <RiSearchLine size={18} aria-hidden="true" />
              <input type="search" placeholder={copy("Search categories")} aria-label={copy("Search categories")} autoComplete="off"
                value={query} onChange={event => setQuery(event.target.value)} />
              {query && <button type="button" onClick={() => setQuery("")} aria-label={copy("Clear search")}><RiCloseCircleFill size={18} aria-hidden="true" /></button>}
            </div>
            {visible.length > 0 ? <div className={styles.categoryGrid} role="radiogroup" aria-label={copy("Cause categories")}>
              {visible.map(name => <button type="button" role="radio" key={name} aria-checked={value === name}
                className={styles.categoryCell} onClick={() => { onChange(name); toggle(false); }}>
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
