"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { RiArrowRightLine, RiArrowRightSLine, RiBuilding2Line, RiCalendarLine, RiChat3Line, RiGroupLine, RiHandHeartLine, RiHeart3Fill, RiMapPinLine,
  RiStarFill, RiStarLine, RiUserHeartLine } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import CauseDonorComments, { CauseCommentsPreview, useCauseComments, type CauseCommentsRead } from "@/components/cause/CauseDonorComments";
import { CauseFeeRow, causeFactsStyles } from "@/components/cause/CauseFacts";
import { useT } from "@/components/I18nProvider";
import MoneyFlow from "@/components/ui/MoneyFlow";
import PersonLink from "@/components/ui/PersonLink";
import type { ReadRating } from "@/components/ui/OrganizerRating";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { CAUSE_POPUP_ROWS, homeCauseHref, homeCauseProgress, readHomeRecentDonations, type HomeCause, type HomePublicDonation } from "@/lib/home-campaigns";
import { causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { tipRelativeDate } from "@/lib/i18n/organizer-tip";
import { homeCopy, homeCount } from "@/lib/i18n/revamp-home";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import { causeTickerAmount } from "@/lib/ui/cause-amounts";
import { causeGoalMetStillOpen, causeRaisedUnits, causeV5RouteId } from "@/lib/cause-deployment";
import { readWebCauseV5Gifts } from "@/lib/web-cause-v5";
import { localizeQuickStory, readQuickStory, storyParagraphs, type QuickStoryRead } from "@/lib/web-quick-story";
import { formatUsdcList } from "@/lib/usdc-money";
import styles from "./WebHome.module.css";

const DAY = 86_400;
/** How long the story waits for Recent donations, and they (less long) for their comments, so all show in one step. */
const RECENT_WAIT_MS = 2_000, COMMENTS_WAIT_MS = 1_200;
const RECEIVER = { Community: RiGroupLine, Person: RiUserHeartLine, Organization: RiBuilding2Line } as const;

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
export function QuickStoryArticle({ cause, shot, organizer, recent = null, ready = true, comments, onOpenPage, jump = null }: { cause: HomeCause; shot: ReactNode; organizer: ReactNode;
  /** Recent donations, live, right under the figures (Welcome A v2: the feed shows in story mode too). */
  recent?: ReactNode; /** `recent` has its answer. */ ready?: boolean;
  /** The web popup has read them; the phone's sheet leaves the story to read its own. */ comments?: CauseCommentsRead;
  /** Opens a link to the cause's page; the title is one then. */ onOpenPage?: (event: MouseEvent<HTMLAnchorElement>) => void; jump?: QuickJump }) {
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
  // Comments, or one gift's own, was asked for: the story opens there, once it is read. `scrollIntoView` would also move
  // the clipped photo side this scrolls in. Once per ask: a place that is not drawn yet (the first comment, a moment after it was
  // posted) is waited for, and a later read never moves the reader.
  const root = useRef<HTMLDivElement>(null);
  const served = useRef<QuickJump>(null);
  useEffect(() => {
    const side = root.current?.parentElement;
    if (!jump || served.current === jump || reading || !side) return;
    const at = (jump.gift && side.querySelector<HTMLElement>(`li[data-gift="${jump.gift}"]`)) || side.querySelector<HTMLElement>("[data-comments] > section");
    if (!at) return;
    served.current = jump;
    side.scrollBy(0, at.getBoundingClientRect().top - side.getBoundingClientRect().top - 20);
    at.setAttribute("tabindex", "-1");
    at.focus({ preventScroll: true });
  }, [jump, reading, recent, comments]);
  const parts = [
    shot,
    <h2 key="title">{onOpenPage ? <Link href={homeCauseHref(cause.id)} onClick={onOpenPage}>{cause.title}</Link> : cause.title}</h2>,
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
        {dollars ? <span><b><MoneyFlow value={formatUsdcList(causeRaisedUnits(cause))} /></b>
          <small>{causesCopy(locale, "raised of {goal}").replace("{goal}", goal)}{causeGoalMetStillOpen(cause) ? ` · ${causesCopy(locale, "Goal met, still open")}` : ""}</small></span> : <span />}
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
  return <div ref={root} className={styles.storyIn}>{parts.filter(Boolean).map((part, index) => <div key={reading && index > 2 ? "reading" : index} style={{ "--i": index } as CSSProperties}>{part}</div>)}
    {/* Donor comments (Ariq, 17 Dec 2026): the newest three under the story, read only. Outside the parts so no comments
        (or still loading) leaves no empty row in the grid; read at once, shown after the story they sit under. */}
    {/^v[2-5]-\d+$/.test(cause.id) && <div className={styles.storyComments} hidden={reading} data-comments="">{comments
      ? <CauseCommentsPreview routeId={cause.id} rows={comments.rows.slice(0, 3)} onOpen={onOpenPage} />
      : <CauseDonorComments key={cause.id} routeId={cause.id} preview={3} />}</div>}</div>;
}

/** A comment just posted from this very popup: its gift and its words. */
export type QuickSaid = { transactionHash: string; text: string };
type RecentFeed = { rows: HomePublicDonation[]; fresh: ReadonlySet<string>; /** The web popup's: a gift's `id` is the donation its comment names. */
  comments?: { rows: readonly QuickSaid[]; more: boolean } } | "failed" | null;
/** Where the story opens: at this gift's comment, or at the comments. A new one each time it is asked for. */
export type QuickJump = { gift?: string } | null;

/** Recent donations to this cause (owner's Galeri v2.6): the confirmed gifts the LIVE strip reads, newest first, read
 *  again when a gift is confirmed anywhere (`at`, the landing snapshot's push). Null until the first answer. */
export function useQuickRecent(causeId: string, at: string, count?: number): RecentFeed {
  const [feed, setFeed] = useState<RecentFeed>(null);
  useEffect(() => {
    const request = new AbortController();
    const read = causeV5RouteId(causeId) ? readWebCauseV5Gifts(causeId, at, count) : readHomeRecentDonations([{ id: causeId }], request.signal, at, count).then(found => found.get(causeId) ?? []);
    read.then(rows => {
      if (request.signal.aborted) return;
      // A gift that arrives while the box is open rises in; the first read just shows.
      setFeed(current => ({ rows, fresh: new Set(current && current !== "failed" ? rows.filter(row => !current.rows.some(old => old.id === row.id)).map(row => row.id) : []) }));
    }).catch(() => { if (!request.signal.aborted) setFeed(current => current ?? "failed"); });
    return () => request.abort();
  }, [causeId, at, count]);
  return feed;
}

/** The web popup's Recent donations (Ariq, 25 Dec 2026): the four newest gifts, each with the comment its donor wrote. The
 *  gifts wait a moment for the comments, then show with what is there, and stay so: no row grows once it is on screen. */
export function useQuickGifts(causeId: string, at: string, said: QuickSaid | null = null): { recent: RecentFeed; comments: CauseCommentsRead } {
  const feed = useQuickRecent(causeId, at, CAUSE_POPUP_ROWS);
  const comments = useCauseComments(causeId, said?.transactionHash);
  const [waited, setWaited] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setWaited(true), COMMENTS_WAIT_MS); return () => window.clearTimeout(timer); }, []);
  const [shown, setShown] = useState<CauseCommentsRead | null>(null);
  if (!shown && (comments.read || waited)) setShown(comments);
  const recent = useMemo(() => feed && feed !== "failed" ? shown && { ...feed, comments: said ? { ...shown, rows: [said, ...shown.rows] } : shown } : feed, [feed, shown, said]);
  return { recent, comments };
}

/** The box with those gifts, over the photos and in the story. A read that fails shows no box. */
export function QuickRecent({ causeId, feed, fit = false, onComments, onOpenPage }: { causeId: string; feed: RecentFeed;
  /** Over the web popup's photos: as many rows as leave the title whole, and each comment on one line. */ fit?: boolean;
  /** Opens the story at a gift's comment, or at the comments. */ onComments?: (gift?: string) => void;
  /** Opens a donor's profile from the web popup, which closes first. */ onOpenPage?: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const { locale } = useT();
  const box = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = box.current, copy = node?.parentElement, side = copy?.parentElement, title = copy?.querySelector("h2");
    if (!fit || !node || !copy || !side || !title) return;
    const rows = [...node.querySelectorAll<HTMLElement>("li")];
    const place = () => {
      for (const part of [node, ...rows]) part.hidden = false;
      // The oldest row goes first; the box goes only when not even one row has room. `offset`: the popup may still scale in.
      for (const part of [...rows.slice(1).reverse(), node]) {
        if (copy.offsetTop + copy.offsetHeight <= side.clientHeight + 1) return;
        part.hidden = true;
      }
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(side);
    watch.observe(title);
    return () => watch.disconnect();
  }, [fit, feed, locale]);
  // It comes into focus in place when its answer arrives; one already there (the story opened later) is simply shown.
  const [arrive] = useState(() => feed ? "" : " sl-arrive");
  if (!feed || feed === "failed") return null;
  const said = new Map(onComments ? feed.comments?.rows.map(comment => [comment.transactionHash, comment.text]) : []);
  return <section ref={box} className={`${styles.feed}${arrive}`} data-story-still="" aria-label={webCausesCopy(locale, "Recent donations")} data-testid="web-quick-recent">
    <header>{webCausesCopy(locale, "Recent donations")}<span>{homeCopy(locale, "Live")}</span></header>
    {feed.rows.length ? <ol>{feed.rows.map(row => {
      const handle = row.display.kind === "public_handle" ? row.display.handle : null;
      const photo = row.display.kind === "public_handle" ? row.display.photoUrl ?? null : null;
      const amount = /^v[345]-/.test(causeId) ? causeTickerAmount(row.amountStroops, null, "USDC").text : null;
      const comment = said.get(row.id);
      const line = comment && <><RiChat3Line size={14} aria-hidden="true" /><span>{comment}</span></>;
      return <li key={row.id} data-new={feed.fresh.has(row.id) || undefined} data-gift={row.id}>
        {handle ? <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={photo} size={28} alt="" />
          : <span className={styles.feedFace} aria-hidden="true"><RiHeart3Fill size={14} /></span>}
        <span className={styles.feedLine}>{amount ? webCausesCopy(locale, "{name} gave {amount}").split(/(\{name\}|\{amount\})/).map((bit, index) =>
          bit === "{name}" ? <b key={index}>{handle ? `@${handle}` : webCausesCopy(locale, "A donor")}</b>
            : bit === "{amount}" ? <em key={index}>{amount}</em> : bit)
          : <b>{handle ? `@${handle}` : webCausesCopy(locale, "A donor")}</b>}</span>
        <time dateTime={new Date(Number(row.createdAt) * 1000).toISOString()}>{tipRelativeDate(new Date(Number(row.createdAt) * 1000).toISOString(), locale)}</time>
        {!line ? null : fit ? <button type="button" className={styles.feedSaid} title={comment} onClick={() => onComments?.(row.id)}>{line}</button>
          : <p className={styles.feedSaid}>{line}</p>}
        <PersonLink handle={handle} photo={38} top={line ? -2 : undefined} onClick={onOpenPage} />
      </li>;
    })}</ol> : <p>{webCausesCopy(locale, "No gifts in the last few days. Yours can be the first.")}</p>}
    {said.size ? <button type="button" className={styles.feedMore} onClick={() => onComments?.()} data-testid="web-quick-comments">
      {causeCopy(locale)("Comments")} ({said.size}{feed.comments?.more ? "+" : ""})<RiArrowRightSLine size={16} aria-hidden="true" /></button> : null}
  </section>;
}
