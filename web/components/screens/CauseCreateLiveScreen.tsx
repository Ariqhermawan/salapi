"use client";

// v4.2 source `CreateLive26e` (Create25.tsx): the cause just launched, as a small card that opens it,
// then its link to copy, its target and its end, with "Share cause" (a poster) over "Done". A finished
// flow is not behind the back button, so Done and the card replace this screen with the cause page.

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RiCheckLine, RiFileCopyLine, RiImageLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import MediaImg from "@/components/ui/MediaImg";
import { useWebLayoutShown, useWebView } from "@/components/WebView";
import { causeCategoryLabel, causeOrganizerCopy } from "@/lib/i18n/cause-organizer";
import { copyCauseText } from "@/lib/cause-poster";
import { formatUsdCents } from "@/lib/ui/cause-amounts";
import { CauseChip, CausePosterSheet, CauseSuccessMark, useCauseToast } from "./CauseOrganizerParts";
import styles from "./CauseCreateLiveScreen.module.css";

export type CauseCreateLiveProps = {
  /** The cause page that Done and the card open. */
  causeHref: string;
  /** The absolute link that is copied and shared. */
  link: string;
  title: string;
  category: string;
  coverSrc: string | null;
  summary: string;
  organizer: string | null;
  goalCents: number | null;
  /** Shown when the cause has no verified USD goal, e.g. "1,250.00 XLM". */
  goalFallback?: string;
  /** When funding ends, as an ISO date. */
  endsAt: string | null;
  /** Local preview only: nothing was published. */
  preview?: boolean;
  onEdit?: () => void;
};

const slug = (category: string) => category.toLowerCase().replace(/[^a-z]+/g, "-");

export default function CauseCreateLiveScreen(props: CauseCreateLiveProps) {
  const { causeHref, link, title, category, coverSrc, summary, organizer, goalCents, goalFallback, endsAt, preview, onEdit } = props;
  const router = useRouter();
  const { locale } = useT();
  const c = useMemo(() => causeOrganizerCopy(locale), [locale]);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastNode, toast] = useCauseToast();
  const [now] = useState(() => Date.now());
  // The web version on a computer: one card in the middle of the window, Share and Done at its foot (the phone keeps its
  // pinned bar).
  const web = useWebView();
  const actionsInCard = useWebLayoutShown();
  useEffect(() => setFrame(document.querySelector<HTMLElement>(".sl-app-frame")), []);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const goal = goalCents !== null ? formatUsdCents(goalCents) : goalFallback ?? c("Not set");
  const endsMs = endsAt ? Date.parse(endsAt) : NaN;
  // Whole days, rounded down as the cause page counts (lib/cause-v2-view.ts causeDaysLeft), never "0 days" on the last one.
  const days = Number.isFinite(endsMs) ? Math.max(1, Math.floor((endsMs - now) / 86_400_000)) : null;
  const open = () => router.replace(causeHref);
  const copyLink = async () => {
    if ((await copyCauseText(link)) === "failed") { toast(c("Couldn't copy the link")); return; }
    setCopied(true);
  };
  const poster = {
    eyebrow: organizer ? c("Organized by {name}", { name: organizer }) : c("Give on Salapi"),
    cover: coverSrc ?? undefined,
    title,
    lines: [summary].filter(Boolean),
    progress: goalCents !== null ? { part: 0, text: c("$0.00 raised of {goal}", { goal }), note: c("No donors yet") } : undefined,
    footer: c("Give on Salapi · Powered by Stellar"),
  };

  const actions = <>
    <button type="button" className={styles.secondary} onClick={() => setSharing(true)}>{c("Share cause")}</button>
    <button type="button" className={styles.primary} onClick={open}>{c("Done")}</button>
  </>;

  return <div className={styles.screen} data-web-wide={web ? "" : undefined} data-web-live={web ? "" : undefined}>
    <div className={styles.success}>
      <div className={styles.head}>
        <CauseSuccessMark />
        <h1>{preview ? c("Your cause is ready to launch") : c("Your cause is live")}</h1>
        {preview && <p>{c("Saved in this browser's local preview. It has not been published and no transaction was sent.")}</p>}
      </div>
      <div className={styles.liveCard}>
        <button type="button" className={styles.card} onClick={open} aria-label={c("Open {title}", { title })}>
          <span className={styles.cover}>
            {coverSrc ? <MediaImg src={coverSrc} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} /> : <span className={styles.coverEmpty}><RiImageLine size={28} aria-hidden="true" /></span>}
            <span className={styles.tagTop}><span className={styles.categoryChip} data-cat={slug(category)}>{causeCategoryLabel(locale, category)}</span></span>
            <span className={styles.tagBottom}><CauseChip tone="solid-info">{c("Funding")}</CauseChip></span>
          </span>
          <span className={styles.body}>
            <span className={`${styles.title} sl-cause-title`}>{title}</span>
            {goalCents !== null && <span className={styles.progress} aria-hidden="true"><span /></span>}
            <span className={styles.raised}>{c("0 USDC")}</span>
            <span className={styles.raisedOf}>{goalCents !== null ? c("raised of {goal}", { goal: goal.slice(1) }) : c("raised")}</span>
          </span>
        </button>
      </div>
      <section className={styles.rows}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{c("Link")}</span>
          <button type="button" className={styles.copyValue} aria-label={c("Copy link")} onClick={() => void copyLink()}>
            <span>{link.replace(/^https?:\/\//, "")}</span>
            {copied ? <RiCheckLine size={16} aria-hidden="true" /> : <RiFileCopyLine size={16} aria-hidden="true" />}
            <span className={styles.srOnly} aria-live="polite">{copied ? c("Copied") : ""}</span>
          </button>
        </div>
        <div className={styles.row}><span className={styles.rowLabel}>{c("Target")}</span><strong>{goal}</strong></div>
        <div className={styles.row}><span className={styles.rowLabel}>{c("Ends")}</span><strong>{days === null ? c("Not set") : c(days === 1 ? "In {days} day" : "In {days} days", { days })}</strong></div>
      </section>
      {preview && onEdit && <button type="button" className={styles.editLink} onClick={onEdit}>{c("Edit cause")}</button>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <div className={styles.doodle} aria-hidden="true"><img src="/prototype-ui/doodle-coins.png" alt="" /></div>
      {actionsInCard && <div className={styles.webActions}>{actions}</div>}
    </div>
    {frame && !actionsInCard && createPortal(<div className={styles.cta}>{actions}</div>, frame)}
    <CausePosterSheet open={sharing} onClose={() => setSharing(false)} poster={poster}
      fileName={`salapi-${slug(title).slice(0, 40) || "cause"}.png`} text={link} toast={toast}
      copy={{ title: c("Share"), close: c("Close"), making: c("Making the poster…"), alt: c("The poster to share"),
        download: c("Download"), share: c("Share"), copyLink: c("Copy link"), saved: c("Poster saved"),
        savedShare: c("Poster saved. Share it from your photos."), copied: c("Copied"), copyFailed: c("Couldn't copy") }} />
    {toastNode}
  </div>;
}
