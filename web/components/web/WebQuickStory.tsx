"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { RiArrowRightLine, RiBuilding2Line, RiCalendarLine, RiGroupLine, RiHandHeartLine, RiHeart3Fill, RiMapPinLine,
  RiStarFill, RiStarLine, RiUserHeartLine } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import CauseDonorComments from "@/components/cause/CauseDonorComments";
import { CauseFeeRow, causeFactsStyles } from "@/components/cause/CauseFacts";
import { useT } from "@/components/I18nProvider";
import MoneyFlow from "@/components/ui/MoneyFlow";
import type { ReadRating } from "@/components/ui/OrganizerRating";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { homeCauseProgress, readHomeRecentDonations, type HomeCause, type HomePublicDonation } from "@/lib/home-campaigns";
import { causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { tipRelativeDate } from "@/lib/i18n/organizer-tip";
import { homeCopy, homeCount } from "@/lib/i18n/revamp-home";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import { causeTickerAmount } from "@/lib/ui/cause-amounts";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { readWebCauseV5Gifts } from "@/lib/web-cause-v5";
import { localizeQuickStory, readQuickStory, storyParagraphs, type QuickStoryRead } from "@/lib/web-quick-story";
import styles from "./WebHome.module.css";

const DAY = 86_400;
/** How long the story waits for Recent donations, so both show in one step. */
const RECENT_WAIT_MS = 2_000;
const RECEIVER = { Community: RiGroupLine, Person: RiUserHeartLine, Organization: RiBuilding2Line } as const;

/** Cents of a USDC amount in stroops (7 decimals), toward zero, as dollars: "$312.62". */
const usdc = (stroops: string) => `$${(Number(BigInt(stroops) / 100_000n) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The organizer as every web card shows them: photo, @handle, then "Organizer · ★ rating" (or No ratings yet; its place
 *  stays empty while the rating is read, as OrganizerRatingSlot). */
export function QuickOrganizer({ name, photoUrl, rating }: { name: string; photoUrl: string | null; rating: ReadRating }) {
  const { locale } = useT();
  const unread = rating ? undefined : "";
  return <div className={styles.storyWho}>
    <AccountAvatar name={name.replace(/^@/, "").replaceAll("_", " ")} photoUrl={photoUrl} size={36} alt="" />
    <span><b>{name}</b><small>{webCopy(locale, "Organizer")}<span className={styles.storyDot} data-rating-unread={unread}> · </span><span className={styles.storyRate} data-rating-unread={unread}>{rating?.figure
      ? <><RiStarFill size={14} aria-hidden="true" />{rating.figure}{rating.count ? ` (${rating.count.toLocaleString("en-US")})` : ""}</>
      : <><RiStarLine size={14} aria-hidden="true" />{webCopy(locale, "No ratings yet")}</>}</span></small></span>
  </div>;
}

/**
 * Quick donate's story mode (owner's Galeri v2.6, 16 Dec 2026): the full story beside the donation flow, so reading
 * never leaves it. Its photos (the popup's own story, held still while read), the title, place and start, Raised by →
 * Goes to, the figures, then the story as its cause page shows it. The story and the recipient are read when the popup
 * opens (lib/web-quick-story.ts); until they and the gifts (`ready`) are here, everything under the title shimmers and
 * then comes at once, so no part ever pushes another down (Ariq, 22 Dec 2026).
 */
export function QuickStoryArticle({ cause, shot, organizer, recent = null, ready = true }: { cause: HomeCause; shot: ReactNode; organizer: ReactNode;
  /** Recent donations, live, right under the figures (Welcome A v2: the feed shows in story mode too). */
  recent?: ReactNode; /** `recent` has its answer. */ ready?: boolean }) {
  const { locale } = useT();
  const [read, setRead] = useState<{ id: string; story: QuickStoryRead | null } | null>(null);
  useEffect(() => {
    let live = true;
    readQuickStory(cause.id).then(story => { if (live) setRead({ id: cause.id, story }); }).catch(() => { if (live) setRead({ id: cause.id, story: null }); });
    return () => { live = false; };
  }, [cause.id]);
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  // The cause page's own story in this language (a seeded or illustrated cause's overlay), never the chain text under it.
  const story = read?.id === cause.id && read.story ? localizeQuickStory(cause.id, read.story, locale) : null;
  const receiver = story?.beneficiary ?? null;
  // K3 (Ariq, 20 Dec 2026): the organizer fee in Raised by / Goes to, read with the story (lib/web-quick-story.ts).
  const feeBps = read?.id === cause.id ? read.story?.organizerFeeBps ?? null : null;
  const Mark = receiver ? RECEIVER[receiver.kind as keyof typeof RECEIVER] ?? RiHandHeartLine : RiHandHeartLine;
  const started = Math.floor((now - Number(cause.createdAt)) / DAY);
  const share = homeCauseProgress(cause);
  const days = causeDaysLeft(cause.fundingDeadline, String(now));
  const dollars = /^v[345]-/.test(cause.id);
  const goal = `${(Number(BigInt(cause.goal) / 100_000n) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`;
  // Gifts that are slow to read hold the story back only a moment; the story then shows without them, and stays so,
  // because a box that came later would push its text down.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setWaited(true), RECENT_WAIT_MS); return () => window.clearTimeout(timer); }, []);
  const reading = !(ready || waited) || read?.id !== cause.id;
  const [withRecent, setWithRecent] = useState<boolean | null>(null);
  if (!reading && withRecent === null) setWithRecent(ready);
  const parts = [
    shot,
    <h2 key="title">{cause.title}</h2>,
    <p key="place" className={styles.storyPlace}>
      {cause.organizer?.place ? <span><RiMapPinLine size={16} aria-hidden="true" />{cause.organizer.place}</span> : null}
      <span><RiCalendarLine size={16} aria-hidden="true" />{started < 1 ? webCausesCopy(locale, "Started today")
        : webCausesCopy(locale, started === 1 ? "Started {n} day ago" : "Started {n} days ago", { n: started.toLocaleString("en-US") })}</span>
    </p>,
    ...(reading ? [<div key="reading" className={styles.storyText} aria-busy="true">
      {[0, 1, 2, 3].map(line => <span key={line} className="sl-skel" aria-hidden="true" />)}</div>] : [
    receiver ? <div key="pair" className={styles.storyPair}>
      <span className={styles.storyLabel} data-at="by">{webCausesCopy(locale, "Raised by")}</span>
      <span className={styles.storyLabel} data-at="to">{webCausesCopy(locale, "Goes to")}</span>
      {organizer}
      <RiArrowRightLine size={18} className={styles.storyTo} aria-hidden="true" />
      <div className={`${styles.storyWho} ${styles.storyReceiver}`}>
        <span className={styles.storyMark}><Mark size={18} aria-hidden="true" /></span>
        <span><b>{receiver.name}</b><small>{receiver.kind ? causeOrganizerText(locale, receiver.kind) : webCausesCopy(locale, "Recipient")}</small></span>
      </div>
      {receiver.about ? <p className={styles.storyAbout}>{receiver.about}</p> : null}
      {feeBps !== null ? <CauseFeeRow bps={feeBps} info={false} className={causeFactsStyles.feeInBox} /> : null}
    </div> : <div key="pair" className={styles.storyPairless}>{organizer}</div>,
    !receiver && feeBps !== null ? <CauseFeeRow key="fee" bps={feeBps} info={false} className={causeFactsStyles.feeAlone} /> : null,
    <div key="money" className={styles.storyMoney}>
      <div className={styles.storyFig}>
        {dollars ? <span><b><MoneyFlow value={usdc(cause.netTotal)} /></b>
          <small>{causesCopy(locale, "raised of {goal}").replace("{goal}", goal)}</small></span> : <span />}
        <em>{share}%</em>
      </div>
      <span className={styles.bar} role="img" aria-label={webCopy(locale, "{n}% of goal", { n: share })}>
        <i style={{ width: `${Math.min(100, share)}%` }} /></span>
      <div className={styles.storyReach}>
        <span><RiGroupLine size={16} aria-hidden="true" />{cause.donorCount ? homeCount(locale, cause.donorCount, "{count} donor", "{count} donors")
          : causesCopy(locale, "No donors yet")}</span>
        <span>{days > 0 ? homeCount(locale, days, "{count} day left", "{count} days left") : causesCopy(locale, "Last day")}</span>
      </div>
    </div>,
    recent && withRecent !== false ? <div key="recent" className={styles.storyRecent}>{recent}</div> : null,
    // A story that could not be read leaves its heading out too; the cause page still has it (Full page).
    story ? <h3 key="head">{webCausesCopy(locale, "Story")}</h3> : null,
    story ? <div key="text" className={styles.storyText}>
      {storyParagraphs(story.story).map((part, index) => <p key={index}>
        {part.label ? <><strong>{part.label}:</strong> </> : null}{part.text}</p>)}
    </div> : null,
    ]),
  ];
  // Each part rises in after the one before it (WebHome.module.css .storyIn).
  return <div className={styles.storyIn}>{parts.filter(Boolean).map((part, index) => <div key={reading && index > 2 ? "reading" : index} style={{ "--i": index } as CSSProperties}>{part}</div>)}
    {/* Donor comments (Ariq, 17 Dec 2026): the newest three under the story, read only. Outside the parts so no comments
        (or still loading) leaves no empty row in the grid; read at once, shown after the story they sit under. */}
    {/^v[2-5]-\d+$/.test(cause.id) && <div className={styles.storyComments} hidden={reading}><CauseDonorComments key={cause.id} routeId={cause.id} preview={3} /></div>}</div>;
}

type RecentFeed = { rows: HomePublicDonation[]; fresh: ReadonlySet<string> } | "failed" | null;

/** Recent donations to this cause (owner's Galeri v2.6): the confirmed gifts the LIVE strip reads, newest first, read
 *  again when a gift is confirmed anywhere (`at`, the landing snapshot's push). Null until the first answer. */
export function useQuickRecent(causeId: string, at: string): RecentFeed {
  const [feed, setFeed] = useState<RecentFeed>(null);
  useEffect(() => {
    const request = new AbortController();
    const read = causeV5RouteId(causeId) ? readWebCauseV5Gifts(causeId, at) : readHomeRecentDonations([{ id: causeId }], request.signal, at).then(found => found.get(causeId) ?? []);
    read.then(rows => {
      if (request.signal.aborted) return;
      // A gift that arrives while the box is open rises in; the first read just shows.
      setFeed(current => ({ rows, fresh: new Set(current && current !== "failed" ? rows.filter(row => !current.rows.some(old => old.id === row.id)).map(row => row.id) : []) }));
    }).catch(() => { if (!request.signal.aborted) setFeed(current => current ?? "failed"); });
    return () => request.abort();
  }, [causeId, at]);
  return feed;
}

/** The box with those gifts, over the photos and in the story. A read that fails shows no box. */
export function QuickRecent({ causeId, feed }: { causeId: string; feed: RecentFeed }) {
  const { locale } = useT();
  // It comes into focus in place when its answer arrives; one already there (the story opened later) is simply shown.
  const [arrive] = useState(() => feed ? "" : " sl-arrive");
  if (!feed || feed === "failed") return null;
  return <section className={`${styles.feed}${arrive}`} aria-label={webCausesCopy(locale, "Recent donations")} data-testid="web-quick-recent">
    <header>{webCausesCopy(locale, "Recent donations")}<span>{homeCopy(locale, "Live")}</span></header>
    {feed.rows.length ? <ol>{feed.rows.map(row => {
      const handle = row.display.kind === "public_handle" ? row.display.handle : null;
      const photo = row.display.kind === "public_handle" ? row.display.photoUrl ?? null : null;
      const amount = /^v[345]-/.test(causeId) ? causeTickerAmount(row.amountStroops, null, "USDC").text : null;
      return <li key={row.id} data-new={feed.fresh.has(row.id) || undefined}>
        {handle ? <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={photo} size={28} alt="" />
          : <span className={styles.feedFace} aria-hidden="true"><RiHeart3Fill size={14} /></span>}
        <span>{amount ? webCausesCopy(locale, "{name} gave {amount}").split(/(\{name\}|\{amount\})/).map((bit, index) =>
          bit === "{name}" ? <b key={index}>{handle ? `@${handle}` : webCausesCopy(locale, "A donor")}</b>
            : bit === "{amount}" ? <em key={index}>{amount}</em> : bit)
          : <b>{handle ? `@${handle}` : webCausesCopy(locale, "A donor")}</b>}</span>
        <time dateTime={new Date(Number(row.createdAt) * 1000).toISOString()}>{tipRelativeDate(new Date(Number(row.createdAt) * 1000).toISOString(), locale)}</time>
      </li>;
    })}</ol> : <p>{webCausesCopy(locale, "No gifts in the last few days. Yours can be the first.")}</p>}
  </section>;
}
