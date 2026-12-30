"use client";

import { RiChat3Line, RiHeart3Fill } from "@remixicon/react";
import NumberFlow from "@number-flow/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent } from "react";
import AccountAvatar from "@/components/AccountAvatar";
import PersonLink from "@/components/ui/PersonLink";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { causeDonorCommentRemove, causeDonorCommentSave, causeDonorCommentState, causeDonorComments } from "@/app/cause-donor-comment-actions";
import {
  CAUSE_DONOR_COMMENT_ERRORS, CAUSE_DONOR_COMMENT_MAX, causeDonorCommentCheck, parseCauseDonorCommentsRead, type CauseDonorComment,
} from "@/lib/cause-donor-comments";
import { askGift } from "@/lib/cause-v2-just-donated";
import { tipRelativeDate } from "@/lib/i18n/organizer-tip";
import { DONATE_COMMENT_OPEN } from "@/lib/web-view";
import { CauseSheet } from "./CauseParts";
import { useCauseCopy, useCauseLocale } from "./useCauseCopy";
import source from "./CauseSource.module.css";
import styles from "./CauseDonorComments.module.css";

/** Save outcomes after which this donor's standing has changed: the caller reads it again (Add a comment may go). */
// The comments last read for each cause, for the next visit: after Back they are in from the first paint, so the page has
// its height and the reader lands where they left. Every visit still reads them again. Written in the browser only.
const kept = new Map<string, readonly CauseDonorComment[]>();
const byDonation = (comments: readonly CauseDonorComment[]) => new Map(comments.map(comment => [comment.transactionHash, comment]));

const RESTATE = new Set(["guest", "not_donor", "organizer", "small", "used"]);

/** Who writes: their @username (without the @) and photo, or Anonymous when that donation was given anonymously.
 *  `anonymous` undefined: not known here (Done after a reload), so the sheet names no one and says the general rule. */
export type CauseCommentWho = { handle: string | null; photoUrl?: string | null; anonymous?: boolean };

function Face({ who, size }: { who: CauseCommentWho; size: number }) {
  return who.handle && who.anonymous !== true ? <AccountAvatar name={who.handle.replaceAll("_", " ")} photoUrl={who.photoUrl ?? null} size={size} alt="" />
    : <span className={styles.face} style={{ width: size, height: size }} aria-hidden="true"><RiHeart3Fill size={Math.round(size / 2.5)} /></span>;
}

/**
 * Add a comment (Ariq, 17 Dec 2026, mockup option C): one button that opens a bottom sheet with who writes, the field,
 * its count, one privacy line and Post. On Done (`card`) it is for the donation just confirmed: there at once when this page
 * confirmed it (30 Dec 2026: it came up to 4 s late, waiting for an answer the page already knew); after a reload `check`
 * asks the server first and shows nothing for one that cannot take a comment. On the cause page it is for the viewer's own
 * donation row. A save that fails says so in the sheet and the donor tries again there; the donation itself is never
 * touched. Posted: the donor's own words settle from the sheet to under the gift, with a spark, and `onView` leads to them
 * on the cause's page (in the web version's popup, to its story).
 */
export function CauseDonorCommentButton({ routeId, transactionHash, who, check = false, card = false, onPosted, onRefused, onView, className }: {
  routeId: string; transactionHash: string; who: CauseCommentWho; check?: boolean; card?: boolean;
  onPosted?: () => void; onRefused?: () => void; onView?: () => void; className?: string;
}) {
  const t = useCauseCopy();
  const live = useRef(true);
  const spot = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const face = useRef<HTMLSpanElement>(null);
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const [shown, setShown] = useState(!check);
  const [asking, setAsking] = useState(check);
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** `from`: how far under its place the comment was typed, in px. */
  const [posted, setPosted] = useState<{ id: string; text: string; from: number } | null>(null);
  // The button that opened the sheet is gone: the reading goes on at the comment.
  useEffect(() => { if (posted) said.current?.focus({ preventScroll: true }); }, [posted]);
  // Done asks first whether this donation can still take a comment (not the organizer's own gift, not one already
  // commented on, not one under 1 USDC). A read that fails shows the button anyway: saving decides.
  useEffect(() => {
    if (!check) return;
    void causeDonorCommentState(routeId, transactionHash).catch(() => null).then(read => {
      if (live.current) { setShown(!read?.ok || read.status === "open"); setUsed(!!read?.ok && read.status === "used"); setAsking(false); }
    });
  }, [check, routeId, transactionHash]);

  async function post(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const checked = causeDonorCommentCheck(text);
    if ("problem" in checked) { setError(t.text(CAUSE_DONOR_COMMENT_ERRORS[checked.problem])); return; }
    setBusy(true); setError("");
    try {
      const saved = await causeDonorCommentSave(routeId, checked.text, transactionHash).catch(() => null);
      if (!live.current) return;
      if (!saved?.ok) {
        setError(t.text(saved?.error ?? CAUSE_DONOR_COMMENT_ERRORS.unavailable));
        if (saved && RESTATE.has(saved.code)) onRefused?.();
        return;
      }
      const top = (node: HTMLElement | null) => node?.getBoundingClientRect().top ?? 0;
      setPosted({ id: saved.id, text: checked.text, from: Math.round(top(field.current) - top(spot.current)) });
      setOpen(false); setText("");
      onPosted?.();
    } finally { if (live.current) setBusy(false); }
  }

  const unknown = !!who.handle && who.anonymous === undefined;
  const named = !!who.handle && who.anonymous === false;
  const privacy = unknown ? t("Your comment is public with your @username and photo, unless you gave to this cause anonymously. Comments can't be edited.")
    : named ? t("Public with your @username · Can't be edited") : t("Shown as Anonymous · Can't be edited");
  const view = () => {
    let popup = false;
    try { popup = window.frameElement?.getAttribute("data-web-popup") === "donate"; } catch { /* Another site's frame. */ }
    if (popup) { window.parent.postMessage({ type: DONATE_COMMENT_OPEN, gift: transactionHash, text: posted?.text ?? "" }, window.location.origin); return; }
    // The page that opens has it from its first paint; its own read replaces this copy.
    if (posted) kept.set(routeId, [{ id: posted.id, transactionHash, by: named ? `@${who.handle}` : null, photoUrl: named ? who.photoUrl ?? null : null,
      text: posted.text, createdAt: new Date().toISOString() }, ...(kept.get(routeId) ?? []).filter(row => row.transactionHash !== transactionHash)]);
    askGift(transactionHash);
    onView?.();
  };
  const settle = posted ? { "--from": `${posted.from}px` } as CSSProperties : undefined;
  const land = posted ? () => sparkAt(face.current ?? spot.current) : undefined;
  const heard = posted && <span className={source.srOnly}>{t("Comment posted.")}</span>;
  const note = card && (posted || used) ? <div ref={said} tabIndex={-1} role="status" className={styles.note} data-testid={posted ? "cause-donor-comment-posted" : "cause-donor-comment-used"}>
    {heard}<span ref={face} className={posted ? styles.landed : undefined}><Face who={who} size={32} /></span>
    <div className={`${styles.said} ${posted ? styles.settle : ""}`} style={settle} onAnimationEnd={land}>
      <small><b>{unknown ? t("Your comment") : named ? `@${who.handle}` : t("Anonymous")}</b>
        {onView && <button type="button" onClick={view} data-testid="cause-donor-comment-view">{t("View your comment")}</button>}</small>
      <p>{posted?.text ?? t("Comment posted.")}</p>
    </div></div>
    : posted ? <div ref={said} tabIndex={-1} role="status" className={`${styles.bubble} ${styles.settle}`} style={settle} onAnimationEnd={land}>{heard}{posted.text}</div> : null;
  const start = () => { setOpen(true); setError(""); };
  // Done's card (K4 option B, Ariq 19 Dec 2026: the small button went unnoticed): the donor's photo, the line and a round button.
  const inCard = <><Face who={who} size={40} /><span className={styles.cardText}><b>{t("Add a comment")}</b><small>{t("Say something to the organizer")}</small></span>
    <i aria-hidden="true"><RiChat3Line size={20} /></i></>;
  // The card's place is kept while the server is asked and under the posted comment: nothing below it moves either time.
  const place = card && (asking || note) ? <button type="button" className={styles.card} data-place="" disabled aria-hidden="true">{inCard}</button> : null;
  const add = !posted && shown ? card ? <button type="button" className={`${styles.card}${check ? " sl-arrive" : ""}`} onClick={start} data-testid="cause-donor-comment-add">{inCard}</button>
    : <button type="button" className={styles.add} onClick={start}
    data-testid="cause-donor-comment-add"><RiChat3Line size={18} aria-hidden="true" />{t("Add a comment")}</button> : null;
  return <div ref={spot} className={className}>
    {place}{note}{add}
    <CauseSheet open={open} onClose={() => { if (!busy) setOpen(false); }} title={t("Add a comment")} closeLabel={t("Close")}>
      <form className={styles.sheet} onSubmit={event => void post(event)} data-testid="cause-donor-comment-form">
        {!unknown && <p className={styles.writer}><Face who={who} size={32} /><b>{named ? `@${who.handle}` : t("Anonymous")}</b></p>}
        <textarea ref={field} className={styles.field} aria-label={t("Write a comment")} placeholder={t("Say something to the organizer and donors")}
          value={text} maxLength={CAUSE_DONOR_COMMENT_MAX} rows={4} readOnly={busy} aria-busy={busy || undefined}
          onChange={event => { setText(event.target.value); setError(""); }} data-autofocus="" data-testid="cause-donor-comment-input" />
        {error && <p className={styles.error} role="alert">{error}</p>}
        <p className={styles.meta}><span>{privacy}</span>
          <span className={styles.count} aria-hidden="true"><NumberFlow value={text.length} />/{CAUSE_DONOR_COMMENT_MAX}</span></p>
        <button type="submit" className={`${source.btn} ${source.btnPrimary}`} disabled={busy || !text.trim()} aria-busy={busy || undefined}
          data-testid="cause-donor-comment-post">{busy ? t("Posting…") : t("Post")}</button>
      </form>
    </CauseSheet>
  </div>;
}

/**
 * Comments in Donor activity (Ariq, 17 Dec 2026: the Comments tab is gone): every shown comment keyed by the donation it
 * was written on, the viewer's own comments (to remove) and their donations that can still take one (to comment on).
 */
export function useCauseRowComments(routeId?: string) {
  const [byHash, setByHash] = useState<ReadonlyMap<string, CauseDonorComment>>(() => byDonation(kept.get(routeId ?? "") ?? []));
  const [standing, setStanding] = useState<{ own: string[]; free: string[] }>({ own: [], free: [] });
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const load = useCallback(async () => {
    if (!routeId) return;
    const all: CauseDonorComment[] = [];
    let before: string | null = null;
    // ponytail: five pages (100 comments) beside the feed's 50 newest donations; read by hash if a cause outgrows it.
    for (let page = 0; page < 5; page++) {
      const read = parseCauseDonorCommentsRead(await causeDonorComments(routeId, before).catch(() => null));
      if (!read.ok) break;
      all.push(...read.comments);
      kept.set(routeId, all);
      if (!read.more || !read.comments.length) break;
      before = read.comments[read.comments.length - 1].createdAt;
    }
    // A read that failed keeps the comments already shown.
    if (live.current) setByHash(byDonation(kept.get(routeId) ?? []));
    const read = await causeDonorCommentState(routeId).catch(() => null);
    if (live.current) setStanding(read?.ok ? { own: read.own, free: read.free ?? [] } : { own: [], free: [] });
  }, [routeId]);
  useEffect(() => { void load(); }, [load]);
  return { byHash, standing, reload: load };
}

/** Under one donation row: its comment (Remove for its author), or Add a comment on the viewer's own uncommented one. */
export function CauseRowComment({ routeId, transactionHash, comment, mine, free, who, onChange }: {
  routeId: string; transactionHash: string; comment?: CauseDonorComment; mine: boolean; free: boolean; who: CauseCommentWho; onChange: () => void;
}) {
  const t = useCauseCopy();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Just posted here: the list is read again once the words have landed (.settle, 520 ms), and the reading stays at them.
  const row = useRef<HTMLDivElement>(null), mineNow = useRef(false);
  useEffect(() => { if (comment && mineNow.current) { mineNow.current = false; row.current?.focus({ preventScroll: true }); } }, [comment]);
  const onPosted = () => { mineNow.current = true; setTimeout(onChange, 600); };
  async function remove(id: string) {
    setBusy(true); setError("");
    const result = await causeDonorCommentRemove(id).catch(() => null);
    setBusy(false); setConfirming(false);
    // Forgotten here too, so a failed read after this cannot bring the removed comment back.
    if (result?.ok) { kept.delete(routeId); onChange(); } else setError(t("Your comment could not be removed right now. Try again."));
  }
  if (comment) return <div ref={row} tabIndex={-1} className={styles.row} data-testid="cause-donor-comment">
    <p className={styles.bubble}>{comment.text}</p>
    {mine && <div className={styles.actions}>{confirming ? <>
      <span>{t("Remove this comment?")}</span>
      <button type="button" data-danger="" disabled={busy} onClick={() => void remove(comment.id)}>{t("Remove")}</button>
      <button type="button" disabled={busy} onClick={() => setConfirming(false)}>{t("Cancel")}</button>
    </> : <button type="button" onClick={() => setConfirming(true)}>{t("Remove")}</button>}</div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
  return free ? <CauseDonorCommentButton className={styles.row} routeId={routeId} transactionHash={transactionHash} who={who}
    onPosted={onPosted} onRefused={onChange} /> : null;
}

/** A cause's newest page of comments: those kept from the last visit until `read`, when this visit's answer is in (a read
 *  that failed keeps them). `more`: the cause has more than these. */
export type CauseCommentsRead = { rows: readonly CauseDonorComment[]; more: boolean; read: boolean };
/** Read again when `again` changes (a comment just posted). */
export function useCauseComments(routeId: string, again = ""): CauseCommentsRead {
  const [comments, setComments] = useState<CauseCommentsRead>(() => ({ rows: kept.get(routeId) ?? [], more: false, read: false }));
  useEffect(() => {
    let live = true;
    void causeDonorComments(routeId).catch(() => null).then(value => {
      const read = parseCauseDonorCommentsRead(value);
      // One page: it never replaces the longer list Donor activity read.
      if (read.ok && (!read.more || !kept.has(routeId))) kept.set(routeId, read.comments);
      if (live) setComments(current => read.ok ? { rows: read.comments, more: read.more, read: true } : { ...current, read: true });
    });
    return () => { live = false; };
  }, [routeId, again]);
  return comments;
}

/** The newest few comments, read only, and nothing while there are none. On the cause page itself (C14, phone) `onSeeAll`
 *  opens its own Activity tab in place instead of loading the page again. */
export default function CauseDonorComments({ routeId, preview = 3, ...rest }: {
  routeId: string; preview?: number; className?: string; onSeeAll?: () => void;
}) {
  return <CauseCommentsPreview routeId={routeId} rows={useCauseComments(routeId).rows.slice(0, preview)} {...rest} />;
}

/** The same, from comments already read (the web version's cause popup). `onOpen`: how its link opens the page. */
export function CauseCommentsPreview({ routeId, rows, className, onSeeAll, onOpen }: {
  routeId: string; rows: readonly CauseDonorComment[]; className?: string; onSeeAll?: () => void; onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  if (!rows.length) return null;
  return <section className={`${styles.preview} ${className ?? ""}`} aria-label={t("Comments")} data-testid="cause-donor-comments-preview">
    <h3>{t("Comments")}</h3>
    {rows.map(comment => <article key={comment.id} className={styles.item}>
      <Face who={{ handle: comment.by?.slice(1) ?? null, photoUrl: comment.photoUrl }} size={40} />
      <div className={styles.body}>
        <p className={styles.who}>{comment.by ?? t("Anonymous")}<span>{" · "}<time dateTime={comment.createdAt}>{tipRelativeDate(comment.createdAt, locale)}</time></span></p>
        <p className={styles.bubble}>{comment.text}</p>
      </div>
      <PersonLink handle={comment.by} photo={52} top={-2} onClick={onOpen} />
    </article>)}
    {onSeeAll ? <button type="button" className={styles.link} onClick={onSeeAll}>{t("See all comments")}</button>
      : <Link className={styles.link} href={`/cause/${routeId}?tab=activity`} onClick={onOpen}>{t("See all comments")}</Link>}
  </section>;
}
