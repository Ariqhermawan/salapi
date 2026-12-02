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
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { homeCauseHref, homeCausePicks, homeCauseProgress, homePickCategories, type HomeCause } from "@/lib/home-campaigns";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { PROTOTYPE_CATEGORY_ASSETS } from "@/lib/prototype-causes";
import styles from "./HomeCausePicks.module.css";

const PICKS = {
  trending: { label: "Trending", Icon: RiFireFill },
  new: { label: "New", Icon: RiSparkling2Fill },
  almost: { label: "Almost there", Icon: RiFlag2Fill },
};

export default function HomeCausePicks({ causes, now, loading, unavailable, onRetry }: {
  causes: HomeCause[]; now: string; loading: boolean; unavailable: boolean; onRetry: () => void;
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

  function changeCategory(next: string) {
    const params = new URLSearchParams(search);
    if (next === "All") params.delete("cat");
    else params.set("cat", next);
    const query = params.toString();
    window.history.replaceState(null, "", `${pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }

  return <section className={styles.causes} aria-labelledby="prototype-home-causes">
    <div className={styles.heading}>
      <h2 id="prototype-home-causes">{copy("Causes")}</h2>
      {categories.length > 2 && <CategoryPicker categories={categories} value={category} onChange={changeCategory} copy={copy} />}
      {causes.length > 0 && <Link href={browseHref}>{copy("See all")}</Link>}
    </div>
    {loading || unavailable ? <section className={styles.state} aria-labelledby="prototype-home-causes">
      <div role="status">{copy(loading ? "Loading Testnet causes…" : "Causes could not be loaded. Please try again.")}</div>
      {unavailable && <button type="button" onClick={onRetry}>{copy("Retry")}</button>}
    </section> : picks.length > 0 ? <div className={styles.picks} data-count={picks.length} data-testid="home-cause-picks">
      {picks.map(({ kind, cause }) => {
        const { label, Icon } = PICKS[kind];
        const progress = homeCauseProgress(cause);
        const progressLabel = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(progress / 100);
        return <Link key={cause.id} href={homeCauseHref(cause.id)} className={styles.tile} data-pick={kind}
          data-photo={cause.coverSrc ? undefined : "none"} data-testid="home-cause-pick">
          {cause.coverSrc ? <>
            {/* Catalog covers are validated public media on the configured origin. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.cover} src={cause.coverSrc} alt="" />
            <span className={styles.shade} aria-hidden="true" />
          </> : <span className={`${styles.cover} ${styles.noPhoto}`} aria-hidden="true"><CategoryArt name={cause.category} /></span>}
          <span className={styles.tag}><Icon size={14} aria-hidden="true" />{copy(label)}</span>
          <span className={styles.body}>
            <span className={styles.title}>{cause.title}</span>
            <span className={styles.foot}>
              <span className={styles.progress} role="img" aria-label={copy("{percent} of goal").replace("{percent}", progressLabel)}><span style={{ width: `${progress}%` }} /></span>
              <span aria-hidden="true">{progressLabel}</span>
            </span>
          </span>
        </Link>;
      })}
    </div> : <section className={styles.state} aria-labelledby="prototype-home-causes" data-empty={!causes.length || undefined}>
      <div className={styles.emptyContent}>
        {!causes.length && <span className={styles.emptyArt}><Image src="/illustrations/empty-causes.png" alt="" width={128} height={128} unoptimized /></span>}
        <div className={styles.emptyMessage} role="status">
          <h2>{copy(causes.length ? "No picks in this category." : "No causes yet")}</h2>
          {!causes.length && <p>{copy("Start the first one.")}</p>}
        </div>
        {!causes.length && <div className={styles.createSlot}>
          <button type="button" className={styles.create} onClick={() => router.push("/create")}>{copy("Create cause")}</button>
        </div>}
      </div>
    </section>}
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

export function CategoryArt({ name, size = 32 }: { name: string; size?: number }) {
  if (name === "All") return <RiApps2Line size={size} aria-hidden="true" />;
  const src = Object.hasOwn(PROTOTYPE_CATEGORY_ASSETS, name) ? PROTOTYPE_CATEGORY_ASSETS[name] : undefined;
  if (!src) {
    const Icon = CATEGORY_ICONS[name as keyof typeof CATEGORY_ICONS];
    return Icon ? <Icon size={Math.min(size, 24)} aria-hidden="true" /> : null;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={size} height={size} />;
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
        <Popover.Trigger ref={mount} className={styles.categoryButton} aria-label={value === "All" ? copy("Search categories") : copy("Category: {category}. Change").replace("{category}", label(value))}>
          {value === "All" ? <RiSearchLine size={look === "chip" ? 20 : 16} aria-hidden="true" /> : <CategoryArt name={value} size={look === "chip" ? 20 : 18} />}
          <span>{value === "All" ? copy("Category") : label(value)}</span><RiArrowDownSLine size={16} aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal container={trigger?.closest<HTMLElement>(".sl-app-frame") ?? undefined}>
          <Popover.Content aria-label={copy("Cause categories")} className={styles.popover} align="start" sideOffset={8}
            alignOffset={placement?.offset} collisionPadding={16}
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

function menuPlace(trigger: HTMLElement | null): { width: number; offset: number } | undefined {
  const frame = trigger?.closest<HTMLElement>(".sl-app-frame");
  const main = trigger?.closest<HTMLElement>("#app-content");
  if (!trigger || !frame || !main || !frame.offsetWidth) return undefined;
  const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
  const screen = main.getBoundingClientRect();
  return { width: screen.width / scale - 32, offset: -((trigger.getBoundingClientRect().left - screen.left) / scale - 16) };
}
