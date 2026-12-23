"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCloseLine, RiInformationLine, RiMapPin2Line, RiPauseFill, RiPlayFill, RiTimeLine } from "@remixicon/react";
import { Ico } from "@/components/ui/kit";
import { AidGroupDetails } from "@/components/vault/AidGroupScreen";
import { AidGroupLogo, IllustrationChip, MediaCount, ShowcaseVideo, useSwipe } from "@/components/vault/DisasterShowcase";
import { AID_GROUPS, showcaseLocale, type AidGroupSlug, type DisasterShowcase } from "@/lib/disaster-showcase";
import type { FeaturedDisaster } from "@/lib/featured-disaster";
import styles from "./WebVault.module.css";

type Copy = (phrase: string) => string;
type Feed = "activity" | "progress";

/** One illustrated disaster, as the Vault screen reads it (components/screens/TransparencyScreen.tsx). `open`: its cause
 *  still takes donations; `status`: "Closes 21 Dec", "Donations closed" (lib/featured-disaster.ts disasterStatus). */
export type WebVaultStory = { disaster: FeaturedDisaster; showcase: DisasterShowcase; href: string; raised: string; open: boolean; status: string | null };

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/**
 * The Disaster Vault in the web version (owner, 16 Dec 2026, canvas board C-Vault): the live parts of the four phone
 * tabs on one screen, in the Cause page's two columns, with no page scroll (owner, 16 Dec 2026). On the left the running
 * disasters play as a story in the banner (it takes the height left over), with the shown one's aid groups under it,
 * then the steps beside In the news; on the right the live pool card, then Activity | Progress. An aid group opens its page (/vault/aid-groups/<slug>) as a side sheet.
 * The Vault screen draws it beside its phone screen; CSS shows it only on a computer (app/globals.css).
 */
export default function WebVault({ copy, locale, running, stories, fallback, steps, pool, activity, progress, news, feed, onBack }: {
  copy: Copy; locale: string;
  /** How many disasters take donations now, illustrated or not; the title says nothing when none does. */
  running: number;
  /** The illustrated ones, or null while the running disasters are read. */
  stories: readonly WebVaultStory[] | null;
  /** In the banner's place when no running disaster is illustrated: the live cards or "No disaster is running". */
  fallback: ReactNode;
  steps: ReactNode; pool: ReactNode; activity: ReactNode; progress: ReactNode; news: ReactNode;
  /** The tab a link asked for (`?tab=progress`); Activity otherwise. */
  feed: Feed;
  onBack: () => void;
}) {
  const [shown, setShown] = useState<Feed>(feed);
  const [group, setGroup] = useState<AidGroupSlug | null>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (group && !sheet.current?.open) sheet.current?.showModal();
  }, [group]);
  return <div className={styles.page} data-web-only="" data-web-wide="" data-web-vault="">
    <div className={styles.main}>
      <header className={styles.title}>
        <button type="button" className={styles.back} aria-label={copy("Back")} onClick={onBack}>{Ico.back({ size: 20, c: "var(--sl-ink)" })}</button>
        <h1 data-long="">Disaster Vault</h1>
        {running ? <span>· {(running === 1 ? copy("1 disaster running") : copy("{n} disasters running")).replace("{n}", String(running))}</span> : null}
      </header>
      {stories === null ? <div className={`${styles.banner} sl-skel`} aria-hidden="true" />
        : stories.length ? <Story stories={stories} copy={copy} locale={locale} steps={steps} news={news} onGroup={setGroup} />
          : <div className={styles.fallback}>{fallback}</div>}
    </div>
    <aside className={styles.side}>
      {pool}
      <section className={styles.feedCard}>
        <div className={styles.tabs} role="tablist" aria-label={copy("Disaster Vault sections")}>
          {(["activity", "progress"] as const).map(tab => <button key={tab} id={`web-vault-tab-${tab}`} type="button" role="tab"
            aria-selected={shown === tab} aria-controls="web-vault-feed" onClick={() => setShown(tab)}>
            {copy(tab === "activity" ? "Activity" : "Progress")}
          </button>)}
        </div>
        <div id="web-vault-feed" className={styles.feed} role="tabpanel" aria-labelledby={`web-vault-tab-${shown}`}>
          {shown === "activity" ? activity : progress}
        </div>
      </section>
    </aside>
    {/* The aid group's page as a side sheet: a modal <dialog>, so Esc and the backdrop close it and the page is inert. */}
    <dialog ref={sheet} className={styles.sheet} aria-labelledby="web-vault-sheet-title" onClose={() => setGroup(null)}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className={styles.sheetBody}>
        <header>
          <h2 id="web-vault-sheet-title">{copy("Aid group")}</h2>
          <button type="button" aria-label={copy("Close")} onClick={() => sheet.current?.close()}><RiCloseLine size={20} aria-hidden="true" /></button>
        </header>
        {group ? <AidGroupDetails slug={group} /> : null}
      </div>
    </dialog>
  </div>;
}

/** The banner: one disaster at a time, as a story (its bar fills, then the next plays; reduced motion stays put). A drag,
 *  the arrows by the pills, a pill or the arrow keys pick another (tester #27, 19 Dec 2026: "Cuma satu slide?"). */
function Story({ stories, copy, locale, steps, news, onGroup }: {
  stories: readonly WebVaultStory[]; copy: Copy; locale: string; steps: ReactNode; news: ReactNode; onGroup: (slug: AidGroupSlug) => void;
}) {
  const [active, setActive] = useState(0);
  // Each move restarts the shown bar's fill (its key).
  const [turn, setTurn] = useState(0);
  const [paused, setPaused] = useState(false);
  const banner = useRef<HTMLElement>(null);
  const count = stories.length;
  const at = Math.min(active, count - 1);
  const { disaster, showcase, href, raised, open, status } = stories[at];
  const language = showcaseLocale(locale);
  const go = (index: number) => { setActive((index % count + count) % count); setTurn(value => value + 1); };
  // A press on the photo, not on Donate or a button, drags.
  const { swipe } = useSwipe(by => go(at + by), target => !target.closest("a, button"));
  const donors = disaster.donors === null ? null
    : disaster.donors === 1 ? copy("1 donor") : copy("{n} donors").replace("{n}", String(disaster.donors));
  const [beforeAmount, afterAmount = ""] = copy("{amount} raised").split("{amount}");
  return <>
    <section ref={banner} className={styles.banner} data-paused={paused ? "" : undefined} tabIndex={0} aria-roledescription="carousel"
      aria-label={copy("Disasters")} {...(count > 1 ? swipe : {})} onKeyDown={event => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        go(at + (event.key === "ArrowRight" ? 1 : -1));
      }}>
      <ShowcaseVideo key={disaster.routeId} showcase={showcase} copy={copy} className={styles.video} />
      <span className={styles.shade} aria-hidden="true" />
      {count > 1 ? <span className={styles.bars} aria-hidden="true">{stories.map((story, index) => <span key={story.disaster.routeId}>
        <i key={index === at ? turn : undefined} data-state={index < at ? "done" : index === at ? "now" : undefined}
          onAnimationEnd={index === at ? () => go(at + 1) : undefined} />
      </span>)}</span> : null}
      <div className={styles.top}>
        {disaster.organizer ? <span className={styles.by}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the organizer's 256 px public photo (lib/public-account-photo.ts) */}
          {disaster.organizerPhoto ? <img src={disaster.organizerPhoto} alt="" /> : <i aria-hidden="true">{disaster.organizer[0].toUpperCase()}</i>}
          <span><b>{copy("By {name}").replace("{name}", `@${disaster.organizer}`)}</b>
            {status ? <small><RiTimeLine size={13} aria-hidden="true" />{status}</small> : null}</span>
        </span> : <span />}
        <IllustrationChip copy={copy} />
        {count > 1 ? <button type="button" className={styles.pause} aria-label={copy(paused ? "Play" : "Pause")} onClick={() => {
          const video = banner.current?.querySelector("video");
          if (paused) void video?.play().catch(() => undefined); else video?.pause();
          setPaused(!paused);
        }}>{paused ? <RiPlayFill size={16} aria-hidden="true" /> : <RiPauseFill size={16} aria-hidden="true" />}</button> : null}
      </div>
      <div className={styles.foot}>
        <MediaCount showcase={showcase} copy={copy} />
        <h2>{disaster.title}</h2>
        <p><RiMapPin2Line size={16} aria-hidden="true" />{disaster.location} · <span>{beforeAmount}<strong>{raised}</strong>{afterAmount}</span>
          {donors ? <> · {donors}</> : null}</p>
        {/* On the photo (owner, 16 Dec 2026: under the banner it was unclear what to click). It always opens the
            disaster on show, and offers a donation only while its cause takes one: the story holds while the pointer is on it or keyboard focus is in the banner (WebVault.module.css). */}
        <Link className={styles.donate} href={href}>{copy(open ? "Donate straight to this disaster" : "See this disaster")}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>
      </div>
      {count > 1 ? <div className={styles.pills} role="group" aria-label={copy("Disasters")}>
        <button type="button" className={styles.arrow} aria-label={copy("Previous disaster")} onClick={() => go(at - 1)}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
        {stories.map((story, index) => <button key={story.disaster.routeId} type="button" aria-current={index === at} onClick={() => go(index)}>
          <i aria-hidden="true">{index + 1}</i>{story.showcase.text[language].short}
        </button>)}
        <button type="button" className={styles.arrow} aria-label={copy("Next disaster")} onClick={() => go(at + 1)}><RiArrowRightSLine size={20} aria-hidden="true" /></button>
      </div> : null}
    </section>
    <div className={styles.lead}>
      <section className={styles.groups} aria-labelledby="web-vault-groups">
        <div className={styles.groupsHead}>
          <strong id="web-vault-groups">{copy("Aid groups")}</strong>
          <span>{copy("20% of the Vault, half each")}</span>
          <small><RiInformationLine size={14} aria-hidden="true" />{copy("Shown as an example. Salapi has not invited or paid these groups.")}</small>
        </div>
        {showcase.groups.map(slug => {
          const aid = AID_GROUPS[slug];
          return <button key={slug} type="button" className={styles.group} aria-haspopup="dialog" onClick={() => onGroup(slug)}>
            <AidGroupLogo slug={slug} size={42} />
            <span><strong>{aid.name}</strong><small>{aid.line[language]}</small><small>{aid.city} · {host(aid.website)}</small></span>
            <RiArrowRightSLine size={20} aria-hidden="true" />
          </button>;
        })}
      </section>
      <div className={styles.row}>
        <div className={styles.steps}>{steps}</div>
        {/* In the news, one compact card per running disaster: it took the single news line's place, which repeated the
            shown disaster's card, so the page fits one screen (owner, 16 Dec 2026). */}
        {news ? <div className={styles.news}>{news}</div> : null}
      </div>
    </div>
  </>;
}
