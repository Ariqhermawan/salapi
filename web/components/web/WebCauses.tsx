"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { RiHeart3Line, RiSearchLine } from "@remixicon/react";
import { CategoryArt } from "@/components/HomeCausePicks";
import { useT } from "@/components/I18nProvider";
import { WebCauseRow } from "@/components/screens/PrototypeCausesScreen";
import { ALL, browseCategories, browseCauseRows, categorySlug, filterBrowseCauses } from "@/lib/donate-catalog";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCopy } from "@/lib/i18n/web-version";
import type { ForYouPick } from "@/lib/for-you";
import type { PrototypeCause } from "@/lib/prototype-causes";
import styles from "./WebCauses.module.css";

/**
 * Causes in the web version (owner decision 16 Dec 2026, canvas board C-Causes): every cause listed under its category,
 * the categories as chapters on the left, a search across titles and organizers. The phone screen stays underneath for
 * its own state; CSS shows this one on a computer only. A cause's row opens Quick donate (components/web/WebCauseLinks).
 */
export default function WebCauses({ causes, loading, error, onRetry, archiveLinks, forYou }: {
  causes: PrototypeCause[]; loading: boolean; error: string | null; onRetry: () => void; archiveLinks: boolean;
  /** A signed-in donor's For you picks (lib/for-you.ts), the first chapter as on the phone's first picks tab. */
  forYou?: readonly ForYouPick[] | null;
}) {
  const { locale } = useT();
  const [query, setQuery] = useState("");
  const shown = query.trim() ? filterBrowseCauses(causes, ALL, ALL, query) : causes;
  const rows = browseCauseRows(shown, browseCategories(shown));
  // For you (#427) comes first for a signed-in donor, each row with why it is there; a search shows matches only.
  const forYouRows = query.trim() ? [] : (forYou ?? []).flatMap(pick => {
    const cause = causes.find(item => item.id === pick.id);
    return cause ? [{ cause, reason: pick.reason }] : [];
  });
  // The chapter in view, marked in the rail as the page scrolls (board C-Causes): the last one inside the top 40% of
  // the screen, so a chapter is marked once its heading passes that line, and the last chapter at the page end.
  const listRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState<string | null>(null);
  const held = useRef<string | null>(null);
  const chapterIds = [...(forYouRows.length ? ["chapter-for-you"] : []), ...rows.map(({ category }) => `chapter-${categorySlug(category)}`)].join(" ");
  useEffect(() => {
    const sections = [...(listRef.current?.querySelectorAll<HTMLElement>("section[id^='chapter-']") ?? [])];
    if (!sections.length) return;
    const showing = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) showing.add(entry.target.id);
        else showing.delete(entry.target.id);
      }
      const last = [...sections].reverse().find(section => showing.has(section.id));
      if (last && !held.current) setInView(last.id);
    }, { rootMargin: "0px 0px -60% 0px" });
    sections.forEach(section => observer.observe(section));
    return () => observer.disconnect();
  }, [chapterIds]);
  const current = inView && chapterIds.split(" ").includes(inView) ? inView : chapterIds.split(" ")[0];
  // Owner, 16 Dec 2026: a chapter link ran one long smooth scroll past every chapter between, each flashing by while the
  // rail mark hopped along. A chapter link now jumps straight there and the mark stays on it until the reader scrolls.
  const jump = (event: MouseEvent<HTMLElement>) => {
    const id = (event.target as Element).closest<HTMLAnchorElement>("a[href^='#chapter-']")?.hash.slice(1);
    const chapter = id ? document.getElementById(id) : null;
    if (!id || !chapter || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    held.current = id;
    setInView(id);
    chapter.scrollIntoView({ block: "start", behavior: "instant" });
    chapter.focus({ preventScroll: true });
    // No address change: Next answers a replaced URL by putting the scroll back. The jump's own scroll event comes on the
    // next frame; the reader's next scroll after that lets the mark follow again.
    const release = () => { if (held.current === id) held.current = null; };
    requestAnimationFrame(() => requestAnimationFrame(() => addEventListener("scroll", release, { once: true, capture: true, passive: true })));
  };
  const count = (n: number) => webCopy(locale, n === 1 ? "{n} cause" : "{n} causes", { n: n.toLocaleString("en-US") });
  const body = error && !causes.length
    ? <p className={styles.state} role="alert">{causesCopy(locale, "Causes could not be loaded. Please try again.")}{" "}
      <button type="button" onClick={onRetry}>{causesCopy(locale, "Retry")}</button></p>
    : loading && !causes.length ? <p className={styles.state} role="status">{causesCopy(locale, "Loading Testnet causes…")}</p>
    : !rows.length ? <p className={styles.state} role="status">{causesCopy(locale, "No causes match")}</p>
    : <>{forYouRows.length > 0 && <section id="chapter-for-you" className={styles.chapter} tabIndex={-1} aria-labelledby="chapter-for-you-title" data-web-for-you>
      <header>
        <span className={`${styles.art} ${styles.forYouArt}`}><RiHeart3Line aria-hidden="true" /></span>
        <h2 id="chapter-for-you-title">{causesCopy(locale, "For you")}</h2>
        <small>{count(forYouRows.length)}</small>
      </header>
      <ul>{forYouRows.map(({ cause, reason }) => <li key={cause.id}><WebCauseRow cause={cause} live reason={reason} /></li>)}</ul>
    </section>}{rows.map(({ category, causes: list }) => <section key={category} id={`chapter-${categorySlug(category)}`} className={styles.chapter} tabIndex={-1}
      aria-labelledby={`chapter-${categorySlug(category)}-title`}>
      <header>
        <span className={styles.art}><CategoryArt name={category} /></span>
        <h2 id={`chapter-${categorySlug(category)}-title`}>{causesCopy(locale, category)}</h2>
        <small>{count(list.length)}</small>
      </header>
      <ul>{list.map(cause => <li key={cause.id}><WebCauseRow cause={cause} live /></li>)}</ul>
    </section>)}</>;

  return <div className={styles.page} data-web-only data-web-wide data-web-causes>
    <header className={styles.head}>
      <div>
        {causes.length > 0 && <p className={styles.kicker}>{count(causes.length)}</p>}
        <h1>{causesCopy(locale, "Causes")}</h1>
      </div>
      <label className={styles.search}>
        <RiSearchLine size={18} aria-hidden="true" />
        <span className="sr-only">{causesCopy(locale, "Search causes")}</span>
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={causesCopy(locale, "Search causes")} />
      </label>
    </header>
    <div className={styles.columns}>
      {rows.length > 0 && <nav className={styles.chapters} aria-label={webCopy(locale, "Chapters")} onClick={jump}>
        <p>{webCopy(locale, "Chapters")}</p>
        <ol>{forYouRows.length > 0 && <li>
          <a href="#chapter-for-you" aria-current={current === "chapter-for-you" ? "true" : undefined}>
            <span className={`${styles.art} ${styles.forYouArt}`}><RiHeart3Line aria-hidden="true" /></span>
            <span>{causesCopy(locale, "For you")}</span><b>{forYouRows.length}</b>
          </a>
        </li>}{rows.map(({ category, causes: list }) => <li key={category}>
          <a href={`#chapter-${categorySlug(category)}`} aria-current={current === `chapter-${categorySlug(category)}` ? "true" : undefined}>
            <span className={styles.art}><CategoryArt name={category} /></span>
            <span>{causesCopy(locale, category)}</span><b>{list.length}</b>
          </a>
        </li>)}</ol>
      </nav>}
      <div className={styles.list} ref={listRef}>{body}
        {/* As on the phone list: while XLM is the main list, the earlier Testnet campaigns (and their refunds). */}
        {archiveLinks && <Link href="/campaigns?mode=testnet" className={styles.archive} data-archive-link>{causesCopy(locale, "View earlier Testnet campaigns")}</Link>}
      </div>
    </div>
  </div>;
}
