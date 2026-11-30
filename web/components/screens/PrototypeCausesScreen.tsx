"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookmarkSimple, CaretDown, Check, GridFour, ListBullets, MagnifyingGlass, X } from "@phosphor-icons/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { d4CampaignStatusFilterLabel } from "@/lib/campaign-discovery";
import type { Locale } from "@/lib/i18n/config";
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

function statusLabel(status: PrototypeCause["status"], locale: Locale) {
  return status === "Paused" ? status : d4CampaignStatusFilterLabel(status, locale);
}

function Status({ cause }: { cause: PrototypeCause }) {
  const { locale } = useT();
  return <span className={`${styles.status} ${styles[`status_${statusTone(cause.status)}`]}`}>{statusLabel(cause.status, locale)}</span>;
}

function SaveButton({ cause, saved, onClick }: { cause: PrototypeCause; saved: boolean; onClick: () => void }) {
  return <button type="button" className={styles.save} aria-pressed={saved}
    aria-label={saved ? `Remove ${cause.title} from saved causes` : `Save ${cause.title}`} onClick={onClick}>
    <BookmarkSimple size={19} weight={saved ? "fill" : "regular"} aria-hidden="true" />
  </button>;
}

function CategoryPill({ name, count }: { name: string; count?: number }) {
  return <span className={styles.categoryPill} data-category={categoryId(name)}>
    <span>{name}</span>
    {count ? <small>+{count}</small> : null}
  </span>;
}

function FeaturedCard({ cause, saved, onSave, href, live }: { cause: PrototypeCause; saved: boolean; onSave: () => void; href: string; live: boolean }) {
  return <article className={styles.featuredWrap}>
    <Link className={styles.featured} href={href} aria-label={`${cause.title}, ${cause.raisedDisplay ?? `${money(cause.raised)} USDC`} raised`}>
      <span className={styles.featuredImage}>
        <CausePhoto cause={cause} featured unoptimized={live} />
        <span className={styles.photoTags}>
          <CategoryPill name={cause.category} />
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
      <span className={styles.smallTop}><CategoryPill name={category} count={more.length} /></span>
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
  const selectedCategory = params.get("c") ?? ALL;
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
  const statusOptions = [...new Set([ALL, ...statuses, ...(selectedStatus !== ALL ? [selectedStatus] : [])])];
  const statusTriggerLabel = selectedStatus === ALL ? "Status" : d4CampaignStatusFilterLabel(selectedStatus, locale);
  const statusOptionLabel = (status: string) => status === ALL ? d4CampaignStatusFilterLabel(ALL, locale) : d4CampaignStatusFilterLabel(status, locale);
  const validCategory = selectedCategory === ALL || categories.some(item => categoryId(item) === selectedCategory) ? selectedCategory : ALL;
  const matching = catalogCauses.filter(cause => {
    const searchable = `${cause.title} ${cause.organizer} ${cause.place} ${cause.category} ${cause.summary ?? ""} ${(cause.alsoIn ?? []).join(" ")} ${cause.status}`.toLocaleLowerCase();
    const matchesText = !query.trim() || searchable.includes(query.trim().toLocaleLowerCase());
    const causeStatus = cause.status === "Paused" ? "Funding" : cause.status;
    const matchesStatus = selectedStatus === ALL || causeStatus === selectedStatus;
    const matchesCategory = validCategory === ALL || [cause.category, ...(cause.alsoIn ?? [])].some(item => categoryId(item) === validCategory);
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
    const currentIndex = statusOptions.findIndex(option => option === selectedStatus);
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

    {!savedOnly && !loading && !loadError && catalogCauses.length > 0 && <div className={styles.filters}>
      <div className={styles.chips} role="group" aria-label="Filters">
        <button ref={statusTriggerRef} type="button" className={styles.statusPicker}
          aria-label={`Status: ${statusTriggerLabel}`} aria-haspopup="menu" aria-expanded={statusMenuOpen}
          aria-controls="prototype-cause-status-menu" onClick={() => setStatusMenuOpen(open => !open)}>
          <span className={styles.statusPickerLabel}>{statusTriggerLabel}</span>
          <CaretDown size={16} aria-hidden="true" className={statusMenuOpen ? styles.statusCaretOpen : undefined} />
        </button>
        <span className={styles.filterRule} aria-hidden="true" />
        <button type="button" className={styles.categoryFilter} aria-pressed={validCategory === ALL}
          onClick={() => updateParams({ c: null })}>All</button>
        {categories.map(category => <button type="button" key={category} className={styles.categoryFilter}
          aria-pressed={validCategory === categoryId(category)} onClick={() => updateParams({ c: validCategory === categoryId(category) ? null : categoryId(category) })}>
          {PROTOTYPE_CATEGORY_ASSETS[category] ? <Image src={PROTOTYPE_CATEGORY_ASSETS[category]} alt="" width={24} height={24} /> : null}{category}
        </button>)}
      </div>
      {statusMenuOpen && <div ref={statusMenuRef} id="prototype-cause-status-menu" className={styles.statusMenu}
        role="menu" aria-label="Status" onKeyDown={onStatusMenuKeyDown}>
        {statusOptions.map((status, index) => <button key={status} ref={node => { statusOptionRefs.current[index] = node; }}
          type="button" role="menuitemradio" aria-checked={selectedStatus === status} className={styles.statusMenuOption}
          onClick={() => chooseStatus(status)}>
          <span>{statusOptionLabel(status)}</span>
          {selectedStatus === status && <Check size={20} weight="bold" aria-hidden="true" />}
        </button>)}
      </div>}
    </div>}

    {!loading && !loadError && saveError && <p className={styles.error} role="status">Saved causes could not be updated in this browser.</p>}
    {!loading && !loadError && featured && <FeaturedCard cause={featured} saved={saved.includes(featured.id)}
      href={live ? causeV1DetailPath(featured.id) : `/cause/${featured.id}`} live={live} onSave={() => toggleSaved(featured)} />}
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
          href={live ? causeV1DetailPath(cause.id) : `/cause/${cause.id}`} live={live} />)}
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
          : (query || validCategory !== ALL || selectedStatus !== ALL) && <button type="button" onClick={() => updateParams({ q: null, c: null, s: null })}>Clear filters</button>}
    </div>}
    {live && savedOnly && <Link href="/campaigns?mode=testnet&saved=1" className={styles.legacyBrowse}>View earlier saved Testnet causes</Link>}
  </div>;
}
