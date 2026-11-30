"use client";

import Image from "next/image";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookmarkSimple, CaretDown, Check, GridFour, ListBullets, MagnifyingGlass, X } from "@phosphor-icons/react";
import {
  RiApps2Line,
  RiBearSmileLine,
  RiBrushLine,
  RiDropLine,
  RiFloodLine,
  RiGraduationCapLine,
  RiGroupLine,
  RiHandHeartLine,
  RiHeartPulseLine,
  RiHome4Line,
  RiLeafLine,
  RiParentLine,
  RiRestaurantLine,
} from "@remixicon/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { d4CampaignStatusFilterLabel } from "@/lib/campaign-discovery";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { useGoBack } from "@/lib/ui/useGoBack";
import { PROTOTYPE_CAUSES, PROTOTYPE_CATEGORY_ASSETS, type PrototypeCause } from "@/lib/prototype-causes";
import styles from "./PrototypeCausesScreen.module.css";

const SAVED_KEY = "salapi.local-preview.prototype-causes.v1";
const LIVE_SAVED_KEY = "salapi.cause-v1.saved.v1";
const ALL = "All";
const categoryId = (category: string) => category.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "");
const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (cause: PrototypeCause) => cause.progressPercentOverride ?? (cause.target ? Math.round((cause.raised / cause.target) * 10000) / 100 : 0);
const statusTone = (status: PrototypeCause["status"]) => status === "Funding" ? "funding"
  : status === "Released" ? "released" : status === "In review" ? "review" : status === "Awaiting proof" ? "waiting" : "paused";

function CausePhoto({ cause, featured = false, unoptimized = false }: { cause: PrototypeCause; featured?: boolean; unoptimized?: boolean }) {
  return <span className={`${styles.photo} ${featured ? styles.featuredPhoto : styles.smallPhoto}`}>
    {cause.image ? <Image src={cause.image} fill sizes={featured ? "(max-width: 500px) 100vw, 480px" : "(max-width: 500px) 50vw, 230px"} alt="" unoptimized={unoptimized} /> : <span className={styles.photoEmpty} aria-hidden="true" />}
  </span>;
}

function Progress({ cause }: { cause: PrototypeCause }) {
  const value = Math.min(100, percent(cause));
  return <span className={styles.progress} role="img" aria-label={`${percent(cause)}% of goal`}>
    <span style={{ width: `${value}%` }} />
  </span>;
}

function Status({ cause }: { cause: PrototypeCause }) {
  return <span className={`${styles.status} ${styles[`status_${statusTone(cause.status)}`]}`}>{cause.status}</span>;
}

function SaveButton({ cause, saved, onClick }: { cause: PrototypeCause; saved: boolean; onClick: () => void }) {
  return <button type="button" className={styles.save} aria-pressed={saved}
    aria-label={saved ? `Remove ${cause.title} from saved causes` : `Save ${cause.title}`} onClick={onClick}>
    <BookmarkSimple size={19} weight={saved ? "fill" : "regular"} aria-hidden="true" />
  </button>;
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

function CategoryArt({ name, size }: { name: string; size: number }) {
  if (name === ALL) return <RiApps2Line size={size} aria-hidden="true" />;
  const asset = PROTOTYPE_CATEGORY_ASSETS[name];
  if (asset) return <Image src={asset} alt="" width={size} height={size} unoptimized />;
  const Icon = CATEGORY_ICONS[name as keyof typeof CATEGORY_ICONS];
  return Icon ? <Icon size={size} aria-hidden="true" /> : null;
}

function CategoryPicker({ categories, value, onChange }: {
  categories: string[]; value: string; onChange: (name: string) => void;
}) {
  const { locale } = useT();
  const [trigger, mount] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const placement = open ? categoryMenuPlacement(trigger) : undefined;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = categories.filter(name => [name, homeCopy(locale, name === ALL ? "All categories" : name)]
    .some(label => label.toLocaleLowerCase().includes(normalizedQuery)));

  return <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (!next) setQuery(""); }}>
    <Popover.Trigger ref={mount} className={styles.categoryPicker} data-state={open ? "open" : "closed"}
      aria-label={value === ALL ? "Search categories" : `Category: ${value}. Change`}>
      {value === ALL ? <MagnifyingGlass size={18} aria-hidden="true" /> : <CategoryArt name={value} size={20} />}
      <span>{value === ALL ? "Category" : value}</span>
      <CaretDown size={18} aria-hidden="true" className={styles.categoryChevron} />
    </Popover.Trigger>
    <Popover.Portal container={trigger?.closest<HTMLElement>(".sl-app-frame") ?? undefined}>
      <Popover.Content aria-label="Cause categories" className={styles.categoryMenu} align="start" sideOffset={8}
        alignOffset={placement?.offset} collisionPadding={{ top: 16, bottom: 16, left: 0, right: 0 }}
        collisionBoundary={trigger?.closest<HTMLElement>("#app-content") ?? undefined} style={{ width: placement?.width }}>
        <label className={styles.search}>
          <MagnifyingGlass size={18} aria-hidden="true" />
          <input type="search" placeholder="Search categories" aria-label="Search categories" autoComplete="off"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={18} aria-hidden="true" /></button>}
        </label>
        {visible.length > 0 ? <div className={styles.categoryGrid} role="radiogroup" aria-label="Cause categories">
          {visible.map(name => <button type="button" role="radio" key={name} aria-checked={value === name}
            className={styles.categoryCell} onClick={() => { onChange(name); setOpen(false); setQuery(""); }}>
            <span className={styles.categoryArt}><CategoryArt name={name} size={32} /></span>
            <span className={styles.categoryName}>{name === ALL ? "All categories" : name}</span>
          </button>)}
        </div> : <p className={styles.noCategoryMatch} role="status">{`No category matches “${query.trim()}”.`}</p>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

function categoryMenuPlacement(trigger: HTMLElement | null): { width: number; offset: number } | undefined {
  const frame = trigger?.closest<HTMLElement>(".sl-app-frame");
  const main = trigger?.closest<HTMLElement>("#app-content");
  if (!trigger || !frame || !main || !frame.offsetWidth) return undefined;
  const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
  const screen = main.getBoundingClientRect();
  return { width: screen.width / scale - 32, offset: -((trigger.getBoundingClientRect().left - screen.left) / scale - 16) };
}

function CategoryPill({ name }: { name: string }) {
  return <span className={styles.categoryPill} data-category={categoryId(name)}>
    <span>{name}</span>
  </span>;
}

function FeaturedCard({ cause, saved, onSave, href, live }: { cause: PrototypeCause; saved: boolean; onSave: () => void; href: string; live: boolean }) {
  return <article className={styles.featuredWrap}>
    <Link className={styles.featured} href={href} aria-label={`${cause.title}, ${cause.raisedDisplay ?? `${money(cause.raised)} USDC`} raised`}>
      <span className={styles.featuredImage}>
        <CausePhoto cause={cause} featured unoptimized={live} />
        <span className={styles.photoTags}>
          <span className={styles.categoryTags}>{[cause.category, ...(cause.alsoIn ?? [])].map(name => <CategoryPill key={name} name={name} />)}</span>
          <Status cause={cause} />
        </span>
        <span className={styles.ribbon}>Featured</span>
      </span>
      <span className={styles.featuredBody}>
        <strong className={styles.featuredTitle}>{cause.title}</strong>
        <span className={styles.organizer}>{cause.organizer} · {cause.place}</span>
        <Progress cause={cause} />
        <span className={styles.featureAmount}>
          <span><b>{cause.raisedDisplay ?? `≈ ${money(cause.raised)} USDC`}</b> raised of {cause.targetDisplay ?? money(cause.target)}</span>
          <strong>{percent(cause)}%</strong>
        </span>
        <span className={styles.reach}>{cause.donors} donors · {cause.daysLeft} days left</span>
      </span>
    </Link>
    <SaveButton cause={cause} saved={saved} onClick={onSave} />
  </article>;
}

function SmallCard({ cause, list = false, href, live }: { cause: PrototypeCause; list?: boolean; href: string; live: boolean }) {
  const [category, ...more] = [cause.category, ...(cause.alsoIn ?? [])];
  return <Link href={href} className={styles.smallCard} data-list={list || undefined}>
    <span className={styles.smallImage}>
      <CausePhoto cause={cause} unoptimized={live} />
      <span className={styles.smallTop}><CategoryPill name={category} />
        {more.length > 0 && <span className={styles.morePill}>+{more.length}</span>}
      </span>
      <span className={styles.smallBottom}><Status cause={cause} /></span>
    </span>
    <span className={styles.smallBody}>
      <strong>{cause.title}</strong>
      <Progress cause={cause} />
      <b className={styles.smallRaised}>{cause.raisedDisplay ?? (cause.raised === 0 ? "0 USDC" : `≈ ${money(cause.raised)} USDC`)}</b>
      <span className={styles.smallSub}>raised of {cause.targetDisplay ?? money(cause.target)}</span>
    </span>
  </Link>;
}

function causeHref(id: string, live: boolean) {
  if (!live) return `/cause/${id}`;
  return id.startsWith("v2-") ? `/cause/${id}` : causeV1DetailPath(id);
}

export default function PrototypeCausesScreen({ initialSavedOnly = false, live = false, causes, loading = false, loadError = null, onRetry }: {
  initialSavedOnly?: boolean; live?: boolean; causes?: PrototypeCause[]; loading?: boolean; loadError?: string | null; onRetry?: () => void;
}) {
  const { locale } = useT();
  const params = useSearchParams();
  const pathname = usePathname() ?? "/campaigns";
  const router = useRouter();
  const backHome = useGoBack("/");
  const backToYou = useGoBack("/you");
  const query = params.get("q") ?? "";
  const requestedCategory = params.get("c") ?? ALL;
  const selectedStatus = params.get("s") ?? ALL;
  const list = params.get("view") === "list";
  const savedOnly = initialSavedOnly || params.get("saved") === "1";
  const catalogCauses = causes ?? PROTOTYPE_CAUSES;
  const savedKey = live ? LIVE_SAVED_KEY : SAVED_KEY;
  const [saved, setSaved] = useState<string[]>([]);
  const [saveError, setSaveError] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusTriggerRef = useRef<HTMLButtonElement>(null);
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const statusOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const updateParams = useCallback((updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const queryString = next.toString();
    router.replace(`${pathname}${queryString ? `?${queryString}` : ""}`, { scroll: false });
  }, [params, pathname, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const value: unknown = JSON.parse(localStorage.getItem(savedKey) || "[]");
        if (Array.isArray(value) && value.every(id => typeof id === "string" && /^[a-z0-9-]+$/.test(id))) setSaved(value);
      } catch { setSaveError(true); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [savedKey]);

  const categories = useMemo(() => [...new Set(catalogCauses.flatMap(cause => [cause.category, ...(cause.alsoIn ?? [])]))], [catalogCauses]);
  const statuses = useMemo(() => ["Funding", "Awaiting proof", "In review", "Released"]
    .filter(status => catalogCauses.some(cause => (cause.status === "Paused" ? "Funding" : cause.status) === status)), [catalogCauses]);
  const statusOptions = [...new Set([ALL, ...statuses])];
  const status = statusOptions.includes(selectedStatus) ? selectedStatus : ALL;
  const statusTriggerLabel = status === ALL ? "Status" : d4CampaignStatusFilterLabel(status, locale);
  const statusOptionLabel = (status: string) => status === ALL ? d4CampaignStatusFilterLabel(ALL, locale) : d4CampaignStatusFilterLabel(status, locale);
  const validCategory = categories.find(item => item === requestedCategory)
    ?? categories.find(item => categoryId(item) === requestedCategory) ?? ALL;
  const matching = catalogCauses.filter(cause => {
    const searchable = `${cause.title} ${cause.organizer} ${cause.place} ${cause.category} ${cause.summary ?? ""} ${(cause.alsoIn ?? []).join(" ")} ${cause.status}`.toLocaleLowerCase();
    const matchesText = !query.trim() || searchable.includes(query.trim().toLocaleLowerCase());
    const causeStatus = cause.status === "Paused" ? "Funding" : cause.status;
    const matchesStatus = status === ALL || causeStatus === status;
    const matchesCategory = validCategory === ALL || [cause.category, ...(cause.alsoIn ?? [])].includes(validCategory);
    const matchesSaved = !savedOnly || saved.includes(cause.id);
    return matchesText && matchesStatus && matchesCategory && matchesSaved;
  });
  const featured = !savedOnly ? matching.find(cause => cause.id === "bantayan") ?? (live ? matching[0] : undefined) : undefined;
  const cards = matching.filter(cause => cause.id !== featured?.id);

  useEffect(() => {
    if (!statusMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!statusTriggerRef.current?.contains(target) && !statusMenuRef.current?.contains(target)) setStatusMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setStatusMenuOpen(false);
      statusTriggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    statusOptionRefs.current.find(option => option?.getAttribute("aria-checked") === "true")?.focus();
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [statusMenuOpen]);

  const chooseStatus = (status: string) => {
    updateParams({ s: status === ALL ? null : status });
    setStatusMenuOpen(false);
    statusTriggerRef.current?.focus();
  };

  const onStatusMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = statusOptions.findIndex(option => option === status);
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % statusOptions.length;
    if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + statusOptions.length) % statusOptions.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = statusOptions.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      statusOptionRefs.current[nextIndex]?.focus();
    }
  };

  function toggleSaved(cause: PrototypeCause) {
    const next = saved.includes(cause.id) ? saved.filter(id => id !== cause.id) : [cause.id, ...saved];
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(next);
      setSaveError(false);
    } catch { setSaveError(true); }
  }

  const title = savedOnly ? "Saved causes" : "Causes";
  return <div className={styles.screen}>
    <header className={styles.header}>
      <button type="button" className={styles.back} onClick={savedOnly ? backToYou : backHome} aria-label="Back">‹</button>
      <h1>{title}</h1>
    </header>

    {loading && <div className={styles.empty} role="status"><p>Loading causes…</p></div>}
    {loadError && <div className={styles.empty} role="alert"><h2>Causes could not load</h2><p>{loadError}</p>
      {onRetry && <button type="button" onClick={onRetry}>Try again</button>}</div>}

    {!savedOnly && !loading && !loadError && catalogCauses.length > 0 && <label className={styles.search}>
      <MagnifyingGlass size={18} aria-hidden="true" />
      <input type="search" aria-label="Search causes" placeholder="Search causes" autoComplete="off" value={query}
        onChange={event => updateParams({ q: event.target.value || null })} />
      {query && <button type="button" aria-label="Clear search" onClick={() => updateParams({ q: null })}><X size={18} aria-hidden="true" /></button>}
    </label>}

    {!savedOnly && !loading && !loadError && catalogCauses.length > 0 && (statuses.length > 1 || categories.length > 1) && <div className={styles.filters} role="group" aria-label="Filters">
      {statuses.length > 1 && <div className={styles.statusFilter}>
        <button ref={statusTriggerRef} type="button" className={styles.statusPicker}
          aria-label={`Status: ${statusTriggerLabel}`} aria-haspopup="menu" aria-expanded={statusMenuOpen}
          aria-controls="prototype-cause-status-menu" onClick={() => setStatusMenuOpen(open => !open)}>
          <span className={styles.statusPickerLabel}>{statusTriggerLabel}</span>
          <CaretDown size={18} aria-hidden="true" className={statusMenuOpen ? styles.statusCaretOpen : undefined} />
        </button>
        {statusMenuOpen && <div ref={statusMenuRef} id="prototype-cause-status-menu" className={styles.statusMenu}
          role="menu" aria-label="Status" onKeyDown={onStatusMenuKeyDown}>
          {statusOptions.map((option, index) => <button key={option} ref={node => { statusOptionRefs.current[index] = node; }}
            type="button" role="menuitemradio" aria-checked={status === option} className={styles.statusMenuOption}
            onClick={() => chooseStatus(option)}>
            <span>{statusOptionLabel(option)}</span>
            {status === option && <Check size={20} weight="bold" aria-hidden="true" />}
          </button>)}
        </div>}
      </div>}
      {categories.length > 1 && <CategoryPicker categories={[ALL, ...categories]} value={validCategory}
        onChange={category => updateParams({ c: category === ALL ? null : category })} />}
    </div>}

    {!loading && !loadError && saveError && <p className={styles.error} role="status">Saved causes could not be updated in this browser.</p>}
    {!loading && !loadError && featured && <FeaturedCard cause={featured} saved={saved.includes(featured.id)}
      href={causeHref(featured.id, live)} live={live} onSave={() => toggleSaved(featured)} />}
    {!loading && !loadError && cards.length > 0 && <>
      <div className={styles.collectionHead}>
        {featured && <h2>All causes</h2>}
        {!savedOnly && <div className={styles.layout} role="group" aria-label="Cause layout">
          <button type="button" aria-label="Grid view" title="Grid view" aria-pressed={!list} onClick={() => updateParams({ view: list ? null : "grid" })}><GridFour size={18} aria-hidden="true" /></button>
          <button type="button" aria-label="List view" title="List view" aria-pressed={list} onClick={() => updateParams({ view: list ? null : "list" })}><ListBullets size={18} aria-hidden="true" /></button>
        </div>}
      </div>
      <div className={styles.grid} data-layout={savedOnly || list ? "list" : "grid"} aria-label="Causes">
        {cards.map(cause => <SmallCard key={cause.id} cause={cause} list={savedOnly || list}
          href={causeHref(cause.id, live)} live={live} />)}
      </div>
    </>}
    {!loading && !loadError && cards.length === 0 && !featured && <div className={styles.empty} role="status">
      <h2>{live && !savedOnly && catalogCauses.length === 0 ? "No causes yet"
        : savedOnly ? "No saved causes" : query ? `No results for “${query.trim()}”` : "No causes match"}</h2>
      <p>{live && !savedOnly && catalogCauses.length === 0 ? "Start the first one."
        : savedOnly ? "Tap the bookmark on a cause to keep it here." : "Try all causes, another category, or another status."}</p>
      {live && !savedOnly && catalogCauses.length === 0
        ? <><Link href="/create" className={styles.browse}>Create cause</Link>
          <Link href="/campaigns?mode=testnet" className={styles.legacyBrowse}>View earlier Testnet campaigns</Link></>
        : savedOnly
          ? <Link href={live ? "/causes" : "/campaigns?mode=testnet"} className={styles.browse}>Browse causes</Link>
          : (query || validCategory !== ALL || status !== ALL) && <button type="button" onClick={() => updateParams({ q: null, c: null, s: null })}>Clear filters</button>}
    </div>}
    {live && savedOnly && <Link href="/campaigns?mode=testnet&saved=1" className={styles.legacyBrowse}>View earlier saved Testnet causes</Link>}
  </div>;
}
