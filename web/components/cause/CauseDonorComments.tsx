"use client";

import { RiCheckLine, RiHeart3Fill, RiSendPlane2Fill } from "@remixicon/react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import AccountAvatar from "@/components/AccountAvatar";
import { causeDonorCommentRemove, causeDonorCommentSave, causeDonorCommentState, causeDonorComments } from "@/app/cause-donor-comment-actions";
import {
  CAUSE_DONOR_COMMENT_ERRORS, CAUSE_DONOR_COMMENT_MAX, causeDonorCommentCheck, parseCauseDonorCommentsRead, type CauseDonorComment,
  type CauseDonorCommentStatus,
} from "@/lib/cause-donor-comments";
import { tipRelativeDate } from "@/lib/i18n/organizer-tip";
import { useCauseCopy, useCauseLocale } from "./useCauseCopy";
import styles from "./CauseDonorComments.module.css";

type List = { comments: CauseDonorComment[]; more: boolean };
/** Save outcomes after which this donor's standing has changed: the cause page reads it again (Add a comment may go). */
const RESTATE = new Set(["guest", "not_donor", "organizer", "small", "used"]);

/**
 * The one comment composer (owner, 17 Dec 2026): on a donation's Done step, optional, for the donation just confirmed
 * (`transactionHash`); on the cause page behind Add a comment, for the donor's newest donation without one. One plain
 * line of text and send. Done shows it only while that donation can take a comment; a save that fails says so and the
 * donor tries again from here; the donation itself is never touched. Posted, Done's composer turns into its own line.
 */
export function CauseDonorCommentForm({ routeId, transactionHash = null, autoFocus = false, onPosted, onRefused, className }: {
  routeId: string; transactionHash?: string | null; autoFocus?: boolean; onPosted?: () => void; onRefused?: () => void; className?: string;
}) {
  const t = useCauseCopy();
  const hint = useId();
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const [shown, setShown] = useState(!transactionHash);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [posted, setPosted] = useState(false);
  // Done asks first whether this donation can still take a comment (not the organizer's own gift, not one already
  // commented on, from a reload). A read that fails shows the composer anyway: saving decides.
  useEffect(() => {
    if (!transactionHash) return;
    void causeDonorCommentState(routeId, transactionHash).catch(() => null).then(read => {
      if (live.current) setShown(!read?.ok || read.status === "open");
    });
  }, [routeId, transactionHash]);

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
      setText(""); setPosted(true);
      onPosted?.();
    } finally { if (live.current) setBusy(false); }
  }

  if (posted && transactionHash) return <p className={`${styles.posted} ${className ?? ""}`} role="status" data-testid="cause-donor-comment-posted">
    <RiCheckLine size={16} aria-hidden="true" />{t("Comment posted.")}</p>;
  if (!shown) return null;
  return <form className={className} onSubmit={event => void post(event)} data-testid="cause-donor-comment-form">
    <div className={styles.write}>
      <input className={styles.input} aria-label={t("Write a comment")} aria-describedby={hint}
        placeholder={transactionHash ? t("Add a comment (optional)") : t("Write a comment")}
        value={text} maxLength={CAUSE_DONOR_COMMENT_MAX} readOnly={busy} aria-busy={busy || undefined} autoFocus={autoFocus}
        onChange={event => { setText(event.target.value); setError(""); }} data-testid="cause-donor-comment-input" />
      <button type="submit" className={styles.send} aria-label={t("Post comment")} disabled={busy || !text.trim()} aria-busy={busy || undefined}
        data-testid="cause-donor-comment-post"><RiSendPlane2Fill size={18} aria-hidden="true" /></button>
    </div>
    {error ? <p className={styles.error} role="alert">{error}</p>
      // Done keeps to one screen: its hint shows once the donor starts writing (screen readers always have it).
      : <p id={hint} className={transactionHash && !text ? styles.srOnly : styles.hint}>{t("Your comment is public with your @username and photo, unless you gave to this cause anonymously. Comments can't be edited.")}</p>}
  </form>;
}

/**
 * Donor comments on a cause (owner request, 17 Dec 2026), the prototype's Comments tab: each comment with its donor
 * (@username and photo, or Anonymous) and when. Everyone reads. A donor with a donation still without a comment sees
 * Add a comment, which opens the composer (the server decides, lib/server/causeDonorComments.ts); nobody else sees a
 * line about who can comment. `preview` (the web story popup) shows the newest few, read only, and nothing while there are none.
 */
export default function CauseDonorComments({ routeId, preview = 0, className }: {
  routeId: string; preview?: number; className?: string;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const [list, setList] = useState<List | "failed" | null>(null);
  const [standing, setStanding] = useState<{ status: CauseDonorCommentStatus; own: string[] } | null>(null);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [posted, setPosted] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    const read = parseCauseDonorCommentsRead(await causeDonorComments(routeId).catch(() => null));
    // A refresh that fails (after a post) keeps the comments already on screen.
    if (live.current) setList(current => read.ok ? { comments: read.comments, more: read.more } : current && current !== "failed" ? current : "failed");
  }, [routeId]);
  const restate = useCallback(async () => {
    const read = await causeDonorCommentState(routeId).catch(() => null);
    if (live.current) setStanding(read?.ok ? { status: read.status, own: read.own } : null);
  }, [routeId]);
  useEffect(() => { void load(); if (!preview) void restate(); }, [load, restate, preview]);

  async function more() {
    if (!list || list === "failed" || busy) return;
    setBusy(true); setError("");
    try {
      const read = parseCauseDonorCommentsRead(await causeDonorComments(routeId, list.comments.at(-1)?.createdAt ?? null).catch(() => null));
      if (!live.current) return;
      if (read.ok) setList({ comments: [...list.comments, ...read.comments.filter(row => !list.comments.some(old => old.id === row.id))], more: read.more });
      else setError(t("Comments couldn't be loaded right now."));
    } finally { if (live.current) setBusy(false); }
  }

  const posting = () => { setWriting(false); setPosted(true); void Promise.all([load(), restate()]); };
  const refused = () => { setWriting(false); void restate(); };

  async function remove(id: string) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await causeDonorCommentRemove(id).catch(() => null);
      if (!live.current) return;
      setConfirming(null);
      if (!result?.ok) { setError(t("Your comment could not be removed right now. Try again.")); return; }
      setList(current => current && current !== "failed" ? { ...current, comments: current.comments.filter(row => row.id !== id) } : current);
      await restate();
    } finally { if (live.current) setBusy(false); }
  }

  const rows = list && list !== "failed" ? (preview ? list.comments.slice(0, preview) : list.comments) : [];
  const items = rows.map(comment => {
    const mine = !preview && standing?.own.includes(comment.id);
    return <article key={comment.id} className={styles.item} data-testid="cause-donor-comment">
      {comment.by ? <AccountAvatar name={comment.by.slice(1).replaceAll("_", " ")} photoUrl={comment.photoUrl} size={40} alt="" />
        : <span className={styles.face} aria-hidden="true"><RiHeart3Fill size={16} /></span>}
      <div className={styles.body}>
        <p className={styles.who}>{comment.by ?? t("Anonymous")}<span>{" · "}<time dateTime={comment.createdAt}>{tipRelativeDate(comment.createdAt, locale)}</time></span></p>
        <p className={styles.bubble}>{comment.text}</p>
        {mine && <div className={styles.actions}>{confirming === comment.id ? <>
          <span>{t("Remove this comment?")}</span>
          <button type="button" data-danger="" disabled={busy} onClick={() => void remove(comment.id)}>{t("Remove")}</button>
          <button type="button" disabled={busy} onClick={() => setConfirming(null)}>{t("Cancel")}</button>
        </> : <button type="button" onClick={() => setConfirming(comment.id)}>{t("Remove")}</button>}</div>}
      </div>
    </article>;
  });

  if (preview) {
    if (!rows.length) return null;
    return <section className={`${styles.preview} ${className ?? ""}`} aria-label={t("Comments")} data-testid="cause-donor-comments-preview">
      <h3>{t("Comments")}</h3>
      {items}
      <Link className={styles.link} href={`/cause/${routeId}?tab=comments`}>{t("See all comments")}</Link>
    </section>;
  }

  const open = standing?.status === "open";
  return <section className={`${styles.feed} ${className ?? ""}`} aria-label={t("Comments")} data-testid="cause-donor-comments">
    {open && (writing ? <CauseDonorCommentForm routeId={routeId} autoFocus onPosted={posting} onRefused={refused} />
      : <button type="button" className={styles.add} onClick={() => { setWriting(true); setPosted(false); setError(""); }}
        data-testid="cause-donor-comment-add">{t("Add a comment")}</button>)}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <p className={styles.srOnly} role="status">{posted ? t("Comment posted.") : ""}</p>
    {list === null ? <span className={`sl-skel ${styles.skel}`} role="status" aria-label={t("Loading comments…")} />
      : list === "failed" ? <p className={styles.empty}>{t("Comments couldn't be loaded right now.")}</p>
      : rows.length === 0 ? <p className={styles.empty}>{open ? t("No comments yet. Be the first.") : t("No comments yet.")}</p>
      : items}
    {list && list !== "failed" && list.more && <button type="button" className={styles.link} disabled={busy} onClick={() => void more()}>{t("Show more comments")}</button>}
  </section>;
}
