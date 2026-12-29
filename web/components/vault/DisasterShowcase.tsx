"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowRightSLine, RiArrowRightUpLine, RiImageLine, RiInformationLine, RiPlayFill, RiVolumeMuteLine, RiVolumeUpLine } from "@remixicon/react";
import { AID_GROUPS, showcaseLocale, type AidGroupSlug, type DisasterShowcase, type ShowcaseNews } from "@/lib/disaster-showcase";
import { useT } from "@/components/I18nProvider";
import { formatCauseDate } from "@/lib/cause-date";
import type { FeaturedDisaster } from "@/lib/featured-disaster";
import MediaImg from "@/components/ui/MediaImg";
import { noWait } from "@/lib/ui/no-wait";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import styles from "./DisasterShowcase.module.css";

type Copy = (phrase: string) => string;

/** The day a news item was published ("2026-08-10"), in the viewer's language: a calendar day, so read in UTC everywhere. */
export function NewsDay({ day }: { day: string }) {
  return <>{formatCauseDate(Date.parse(day) / 1000, useT().locale, { timeZone: "UTC" })}</>;
}

/** "Illustration · Testnet": every place that draws a showcase says it is one (lib/disaster-showcase.ts). */
export function IllustrationChip({ copy, label = "Illustration · Testnet", className = "" }: { copy: Copy; label?: string; className?: string }) {
  // <small>, not <span>: it sits in headings whose spans are styled as their live dot.
  return <small className={`${styles.chip} ${className}`}><RiInformationLine size={14} aria-hidden="true" />{copy(label)}</small>;
}

export function NewsMark({ news, size = 20 }: { news: ShowcaseNews; size?: number }) {
  // The publisher's own favicon (owner, 17 Dec 2026: the source should look credible), on white so a dark logo reads in Dark.
  // eslint-disable-next-line @next/next/no-img-element -- a 64 px logo from this origin, drawn as is
  if (news.logo) return <img className={styles.markLogo} src={news.logo} onLoad={noWait} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  // <b>, not <span>: the rows it sits in lay out their spans as text columns.
  return <b className={styles.mark} style={{ width: size, height: size, background: news.tone, fontSize: news.mark.length > 2 ? size * 0.36 : size * 0.48 }}
    aria-hidden="true">{news.mark}</b>;
}

export function AidGroupLogo({ slug, size }: { slug: AidGroupSlug; size: number }) {
  // A real group's own logo, shown as an illustration only; the files are in /public/aid-groups.
  // eslint-disable-next-line @next/next/no-img-element -- a 160 px logo from this origin, drawn as is
  return <img className={styles.logo} src={AID_GROUPS[slug].logo} onLoad={noWait} alt="" width={size} height={size} style={{ width: size, height: size }} />;
}

/** The disaster's clip as its banner: muted, looping and inline, as X and TikTok play a feed video, with a sound
 *  switch. Reduced motion shows the poster and plays nothing until asked. */
export function ShowcaseVideo({ showcase, copy, className }: { showcase: DisasterShowcase; copy: Copy; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const video = ref.current;
    if (!video || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    video.play().catch(() => undefined);
  }, []);
  return <div className={`${styles.video} ${className ?? ""}`}>
    <video ref={ref} src={showcase.video.src} poster={showcase.video.poster} muted={muted} loop playsInline preload="metadata"
      style={{ objectPosition: showcase.video.position }} aria-label={copy(showcase.video.label)}
      onTimeUpdate={event => { const video = event.currentTarget; if (video.duration) setProgress(video.currentTime / video.duration); }} />
    <button type="button" className={styles.sound} aria-pressed={!muted} aria-label={muted ? copy("Turn sound on") : copy("Turn sound off")}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
        const video = ref.current;
        setMuted(value => !value);
        if (video?.paused) video.play().catch(() => undefined);
      }}>
      {muted ? <RiVolumeMuteLine size={16} aria-hidden="true" /> : <RiVolumeUpLine size={16} aria-hidden="true" />}
    </button>
    <span className={styles.progress} aria-hidden="true"><span style={{ transform: `scaleX(${progress})` }} /></span>
  </div>;
}

/** Board I1: one disaster on the Vault tab, told by its first news item, and a way to donate straight to it (owner, 13 Dec
 *  2026: "Disaster 1 · Forest fires" read as a label; it now says what it does and opens that disaster's cause page,
 *  where Donate is, rather than skipping it for the amount step). Once the cause takes no more donations its page has no
 *  Donate, so the link says "See this disaster" (22 Dec 2026). */
export function ShowcaseNewsCard({ showcase, href, open, copy }: {
  showcase: DisasterShowcase; href: string; open: boolean; copy: Copy;
}) {
  const news = showcase.news[0];
  return <article className={styles.newsCard}>
    {/* eslint-disable-next-line @next/next/no-img-element -- a 720 px photo from this origin */}
    <img src={showcase.photos[0].src} onLoad={noWait} alt={copy(showcase.photos[0].alt)} />
    <div>
      <p className={styles.source}><NewsMark news={news} size={16} /><strong>{news.outlet}</strong> · <NewsDay day={news.date} /></p>
      <a className={styles.headline} href={news.url} target="_blank" rel="noopener noreferrer">
        <span>{news.headline}</span><RiArrowRightUpLine size={14} aria-hidden="true" />
      </a>
      <Link className={styles.more} href={href}>
        {copy(open ? "Donate straight to this disaster" : "See this disaster")}
        <RiArrowRightSLine size={16} aria-hidden="true" />
      </Link>
    </div>
  </article>;
}

/** The same card for a disaster that takes donations and has no illustration: its own photo, organizer and title. */
export function OpenDisasterCard({ disaster, href, status, copy }: {
  disaster: FeaturedDisaster; href: string; status: string | null; copy: Copy;
}) {
  const by = disaster.organizer ? copy("By {name}").replace("{name}", `@${disaster.organizer}`) : disaster.location;
  return <article className={styles.newsCard}>
    <MediaImg src={disaster.coverSrc} alt="" sizes="96px" minWidth={128} maxWidth={384} />
    <div>
      <p className={styles.source}><strong>{by}</strong>{status ? <> · {status}</> : null}</p>
      <span className={styles.headline}><span>{disaster.title}</span></span>
      <Link className={styles.more} href={href}>
        {copy("Donate straight to this disaster")}
        <RiArrowRightSLine size={16} aria-hidden="true" />
      </Link>
    </div>
  </article>;
}

/** The disaster's first news item in one line (board I2), a link to the article itself: the outlet's logo is only ever
 *  its attribution, beside its name and the article (Orchestrator, 17 Dec 2026). It sits over the card's stretched link. */
export function NewsLine({ news }: { news: ShowcaseNews }) {
  return <a className={styles.newsLine} href={news.url} target="_blank" rel="noopener noreferrer">
    <NewsMark news={news} size={20} />
    <span><small>{news.outlet} · <NewsDay day={news.date} /></small><span>{news.headline}</span></span>
    <RiArrowRightUpLine size={14} aria-hidden="true" />
  </a>;
}

export function AidGroupsLine({ showcase, copy }: { showcase: DisasterShowcase; copy: Copy }) {
  const [first, second] = showcase.groups.map(slug => AID_GROUPS[slug].name);
  return <span className={styles.groupsLine}>
    <span className={styles.logos}>{showcase.groups.map(slug => <AidGroupLogo key={slug} slug={slug} size={28} />)}</span>
    <span>{copy("Aid groups:")} <b>{copy("{a} and {b}").replace("{a}", first).replace("{b}", second)}</b></span>
  </span>;
}

/** The chip over a full card's banner: "Video · 8 photos". */
export function MediaCount({ showcase, copy }: { showcase: DisasterShowcase; copy: Copy }) {
  return <span className={styles.count}><RiPlayFill size={13} aria-hidden="true" />{copy("Video")} ·
    <RiImageLine size={13} aria-hidden="true" />{copy("{n} photos").replace("{n}", String(showcase.photos.length))}</span>;
}

/** Board I2/I3: one full card per disaster, side by side: swipe, or tap its numbered sub-tab; dots show where. */
export function DisasterPager({ labels, label, children }: { labels: readonly string[]; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const go = (index: number) => {
    const pager = ref.current;
    const card = pager?.children[index] as HTMLElement | undefined;
    if (!pager || !card) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pager.scrollTo({ left: card.offsetLeft - (pager.children[0] as HTMLElement).offsetLeft, behavior: reduced ? "auto" : "smooth" });
    setActive(index);
  };
  return <>
    <div className={styles.pills} role="tablist" aria-label={label} style={{ "--count": labels.length } as CSSProperties}>
      {labels.map((name, index) => <button key={index} type="button" role="tab" aria-selected={index === active} onClick={() => go(index)}>
        <i aria-hidden="true">{index + 1}</i><span>{name}</span>
      </button>)}
    </div>
    <div ref={ref} className={styles.pager} onScroll={event => {
      const pager = event.currentTarget;
      setActive(Math.min(labels.length - 1, Math.round(pager.scrollLeft / (pager.scrollWidth / labels.length))));
    }}>{children}</div>
    <div className={styles.dots} aria-hidden="true">{labels.map((_, index) => <span key={index} data-on={index === active ? "" : undefined} />)}</div>
  </>;
}

/** How far a press moves before it is a drag (captured), and before its release is a swipe rather than a tap. */
const DRAG_PX = 8;
const SWIPE_PX = 40;

/**
 * A drag or swipe across a banner steps it: the cause page's banner (ShowcaseHero) and the web Vault's story
 * (WebVault.tsx, tester #27, 19 Dec 2026: "Cuma satu slide?"). A press `grabs` allows is followed; once it moves it is
 * captured, so a release outside the banner still ends it. `swipedRef` tells a click that ended a swipe from a tap.
 */
export function useSwipe(step: (by: 1 | -1) => void, grabs: (target: Element) => boolean) {
  const press = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const onPress = (event: PointerEvent<HTMLElement>) => {
    swiped.current = false;
    press.current = event.button === 0 && grabs(event.target as Element) ? { x: event.clientX, y: event.clientY } : null;
  };
  const onMove = (event: PointerEvent<HTMLElement>) => {
    const from = press.current;
    if (from && Math.abs(event.clientX - from.x) > DRAG_PX && !event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onRelease = (event: PointerEvent<HTMLElement>) => {
    const from = press.current;
    press.current = null;
    if (!from) return;
    const dx = event.clientX - from.x;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(event.clientY - from.y)) { swiped.current = true; step(dx < 0 ? 1 : -1); }
  };
  return { swipedRef: swiped, swipe: { onPointerDown: onPress, onPointerMove: onMove, onPointerUp: onRelease, onPointerCancel: () => { press.current = null; } } };
}

/**
 * Board I4/I5: the cause page's banner is the disaster's clip, under the category and the illustration chip. Given
 * `onOpen` (the web version, owner 16 Dec 2026: the photo grid under it pushed the news, organizer and aid groups off
 * the first screen) the banner holds all the media: small thumbs over it pick the clip or a photo, as board C's cause
 * banner does, the arrow keys step, and a click on a photo opens the cause's gallery there. A drag or swipe steps too
 * (owner, 16 Dec 2026: "swipe swipe sama kaya tampilan app"), as the phone's cause story does.
 */
export function ShowcaseHero({ showcase, copy, badges, onOpen }: {
  showcase: DisasterShowcase; copy: Copy; badges: ReactNode; onOpen?: (index: number) => void;
}) {
  // 0 is the clip, n is photo n - 1.
  const [at, setAt] = useState(0);
  const total = showcase.photos.length;
  const step = (by: number) => setAt(current => (current + by + total + 1) % (total + 1));
  // A press on the banner or its photo (not a thumb or the sound button); a swipe that ends on the photo does not open it.
  const { swipedRef, swipe } = useSwipe(step, target => {
    const button = target.closest("button");
    return !button || button.classList.contains(styles.heroPhoto);
  });
  const photo = onOpen && at > 0 ? showcase.photos[at - 1] : null;
  const chips = <div className={styles.heroChips}>{badges}<IllustrationChip copy={copy} /></div>;
  const photoLabel = (index: number) => copy("Open photo {n} of {total}").replace("{n}", String(index + 1)).replace("{total}", String(total));
  return <div className={styles.hero} data-media={onOpen ? "" : undefined} tabIndex={onOpen ? 0 : undefined}
    aria-roledescription={onOpen ? "carousel" : undefined} aria-label={onOpen ? copy("Photos · {n}").replace("{n}", String(total)) : undefined}
    {...(onOpen ? swipe : {})}
    onKeyDown={onOpen ? event => {
      if (event.target !== event.currentTarget || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      step(event.key === "ArrowRight" ? 1 : -1);
    } : undefined}>
    {photo ? <button type="button" className={styles.heroPhoto} aria-label={photoLabel(at - 1)} onClick={event => {
      // A swipe that ended on the photo is not a tap; a keyboard press (detail 0) always opens.
      if (swipedRef.current) { swipedRef.current = false; if (event.detail !== 0) return; }
      onOpen?.(at - 1);
    }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a 720 px photo from this origin */}
      <img src={photo.src} onLoad={noWait} alt={copy(photo.alt)} draggable={false} />
    </button> : <ShowcaseVideo showcase={showcase} copy={copy} />}
    {onOpen ? <div className={styles.heroBar}>{chips}<div className={styles.heroThumbs} role="group" aria-label={copy("Photos · {n}").replace("{n}", String(total))}>
      <button type="button" aria-current={at === 0 || undefined} aria-label={copy("Video")} onClick={() => setAt(0)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the clip's poster from this origin */}
        <img src={showcase.video.poster} onLoad={noWait} alt="" /><RiPlayFill size={14} aria-hidden="true" />
      </button>
      {showcase.photos.map((item, index) => <button key={item.src} type="button" aria-current={at === index + 1 || undefined}
        aria-label={copy(item.alt)} onClick={() => setAt(index + 1)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a 720 px photo from this origin */}
        <img src={item.src} alt="" loading="lazy" />
      </button>)}
    </div></div> : chips}
  </div>;
}

/** "Photos · 8" in a 4 x 2 grid; a tap opens the cause's gallery at that photo, See all at the first. */
export function ShowcasePhotos({ showcase, copy, onOpen }: { showcase: DisasterShowcase; copy: Copy; onOpen: (index: number) => void }) {
  const total = showcase.photos.length;
  return <section aria-labelledby="showcase-photos">
    <div className={styles.photosHead}>
      <h2 id="showcase-photos">{copy("Photos · {n}").replace("{n}", String(total))}</h2>
      <button type="button" onClick={() => onOpen(0)}>{copy("See all")}</button>
    </div>
    <div className={styles.photoGrid}>
      {showcase.photos.map((photo, index) => <button key={photo.src} type="button" onClick={() => onOpen(index)}
        aria-label={copy("Open photo {n} of {total}").replace("{n}", String(index + 1)).replace("{total}", String(total))}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a 720 px photo from this origin */}
        <img src={photo.src} alt={copy(photo.alt)} loading="lazy" />
      </button>)}
    </div>
  </section>;
}

export function ShowcaseNews({ showcase, copy, locale, className, titleClassName }: {
  showcase: DisasterShowcase; copy: Copy; locale: string; className: string; titleClassName: string;
}) {
  return <section className={className} aria-labelledby="showcase-news">
    <div className={styles.newsHead}>
      <h2 id="showcase-news" className={titleClassName}>{copy("In the news")}</h2>
      <span>{showcase.tag[showcaseLocale(locale)]}</span>
    </div>
    <div className={styles.newsList}>
      {showcase.news.map(news => <a key={news.url} className={styles.newsItem} href={news.url} target="_blank" rel="noopener noreferrer">
        <NewsMark news={news} size={28} />
        <span><small>{news.outlet} · <NewsDay day={news.date} /></small><strong>{news.headline}</strong><em>{new URL(news.url).hostname.replace(/^www\./, "")}</em></span>
        <RiArrowRightUpLine size={16} aria-hidden="true" />
      </a>)}
    </div>
  </section>;
}

/** Under the story: what is real and what is not, then whose video and photos these are. */
export function ShowcaseStoryNote({ showcase, copy }: { showcase: DisasterShowcase; copy: Copy }) {
  return <>
    <p className={styles.note}>{copy("Illustration on Testnet: a real event, real news and real aid groups, so you can picture how disaster relief works. No real money moves, and the aid groups are not Salapi partners yet.")}</p>
    <p className={styles.credit}>{copy("Video: {label}.").replace("{label}", copy(showcase.video.label))} {copy(showcase.credit)}</p>
  </>;
}

export function ShowcaseAidGroups({ showcase, copy, locale, className, titleClassName }: {
  showcase: DisasterShowcase; copy: Copy; locale: string; className: string; titleClassName: string;
}) {
  const language = showcaseLocale(locale);
  return <section className={className} aria-labelledby="showcase-groups">
    <div className={styles.newsHead}>
      <h2 id="showcase-groups" className={titleClassName}>{copy("Aid groups")}</h2>
      {/* The Vault's rule, not a share of this cause: without the Vault on show it would read as one. */}
      {VAULT_HIDDEN ? null : <span>{copy("20% of the Vault, half each")}</span>}
    </div>
    {showcase.groups.map(slug => {
      const group = AID_GROUPS[slug];
      return <Link key={slug} className={styles.groupRow} href={`/vault/aid-groups/${slug}`}>
        <AidGroupLogo slug={slug} size={42} />
        <span><strong>{group.name}</strong><small>{group.line[language]}</small>
          <small>{group.city} · {new URL(group.website).hostname.replace(/^www\./, "")}</small></span>
        <RiArrowRightSLine size={20} aria-hidden="true" />
      </Link>;
    })}
    <p className={styles.groupNote}><RiInformationLine size={14} aria-hidden="true" />{copy("Shown as an example. Salapi has not invited or paid these groups.")}</p>
  </section>;
}
