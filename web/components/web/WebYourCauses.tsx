"use client";

import { longTitle } from "@/lib/ui/web-title";
import Link from "next/link";
import type { ReactNode } from "react";
import { RiAddLine, RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { CategoryArt } from "@/components/HomeCausePicks";
import { useT } from "@/components/I18nProvider";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { homeCount } from "@/lib/i18n/revamp-home";
import type { CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";
import styles from "./WebYourCauses.module.css";

/** One of the organizer's causes as Your causes' list already reads it (CauseV1ManageScreen), worded for the card. */
export type WebOwnedCause = {
  key: string; href: string; title: string; category: string; status: string; tone: "live" | "proof" | "refund" | "quiet";
  raised: string; goal: string; percent: number; donors: number;
};
/** What the list screen is showing, in its own order of precedence (loading, error, signed out, causes, none). */
export type WebYourCausesState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "signed-out" }
  | { kind: "list"; causes: WebOwnedCause[] };

/**
 * Your causes across a computer's window (owner, 20 Dec 2026: "jangan seperti tampilan hp"): the web pages' title row with
 * Create cause on its right, and the causes as cards, three a row from 1280 px (two below), each opening the same Manage
 * page the phone row opens. The list has no cover photo (its read carries none), so a card leads with its category's
 * drawing. The phone screen stays underneath for its state; CSS shows this one on a computer only.
 */
export default function WebYourCauses({ c, state, warning, older, olderLoading, onOlder, onRetry, onBack }: {
  c: CauseOrganizerCopy; state: WebYourCausesState; warning: string; older: boolean; olderLoading: boolean;
  onOlder: () => void; onRetry: () => void; onBack: () => void;
}) {
  const { locale } = useT();
  const olderButton = older ? <button type="button" className={styles.older} disabled={olderLoading} onClick={onOlder}>
    {olderLoading ? c("Loading…") : c("Load older causes")}</button> : null;
  const note = warning ? <p className={styles.warning} role="status">{warning}</p> : null;
  const empty = (title: string, line: string, action: ReactNode, alert = false) => <section className={styles.empty} role={alert ? "alert" : undefined}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/illustrations/empty-causes.png" alt="" width={160} height={160} />
    <h2>{title}</h2><p>{line}</p>{action}
  </section>;

  return <div className={styles.page} data-web-only data-web-wide data-web-manage>
    <header className={styles.head}>
      <button type="button" className={styles.back} aria-label={c("Back")} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1 data-long={longTitle(c("Your causes"))}>{c("Your causes")}</h1>
      {state.kind === "list" || state.kind === "loading" ? <Link href="/create" className={styles.create} prefetch={false}>
        <RiAddLine size={18} aria-hidden="true" />{c("Create cause")}</Link> : null}
    </header>
    {state.kind === "loading" ? <div className={styles.grid} role="status" aria-busy="true">
      <span className="sr-only">{c("Loading your causes…")}</span>
      {[0, 1, 2].map(key => <i key={key} className={`${styles.skel} sl-skel`} aria-hidden="true" />)}
    </div>
      : state.kind === "error" ? empty(c("Couldn't load your causes"), state.message,
        <button type="button" className={styles.action} onClick={onRetry}>{c("Try again")}</button>, true)
      : state.kind === "signed-out" ? empty(c("Sign in to see your causes"), c("Causes you start show here."),
        <Link href="/signin?next=%2Fmanage" className={styles.action}>{c("Sign in")}</Link>)
      : state.causes.length ? <>
        {note}
        <section className={styles.grid} aria-label={c("Your causes")}>
          {state.causes.map(cause => <Link key={cause.key} href={cause.href} className={styles.card} prefetch={false}>
            <span className={styles.top}>
              <span className={styles.art} aria-hidden="true"><CategoryArt name={cause.category} size={44} full /></span>
              <span className={styles.category}>{causesCopy(locale, cause.category)}</span>
              <span className={styles.chip} data-tone={cause.tone}>{cause.status}</span>
            </span>
            <strong className={`${styles.title} sl-cause-title`}>{cause.title}</strong>
            <span className={styles.money}>
              <span className={styles.figures}><b>{cause.raised}</b><small>{c("Goal")} {cause.goal}</small></span>
              <span className={styles.bar} role="img" aria-label={c("{percent} of goal", { percent: `${Math.floor(cause.percent)}%` })}>
                <i style={{ width: `${cause.percent}%` }} /></span>
              <span className={styles.reach}>
                <span>{c("{percent} of goal", { percent: `${Math.floor(cause.percent)}%` })}</span>
                <span>{cause.donors > 0 ? homeCount(locale, cause.donors, "{count} donor", "{count} donors") : causesCopy(locale, "No donors yet")}</span>
              </span>
            </span>
            <span className={styles.manage}>{c("Manage cause")}<RiArrowRightSLine size={20} aria-hidden="true" /></span>
          </Link>)}
        </section>
        {olderButton}
      </> : empty(c("No causes yet"), c("Start one and manage it here."),
        <><Link href="/create" className={styles.action} prefetch={false}>{c("Create cause")}</Link>{note}{olderButton}</>)}
  </div>;
}
