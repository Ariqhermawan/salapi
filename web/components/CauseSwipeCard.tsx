"use client";

import type { ReactNode } from "react";
import AccountAvatar from "@/components/AccountAvatar";
import { useT } from "@/components/I18nProvider";
import { CardMoneyLine } from "@/components/ui/CardMoney";
import { MONEY_SLOT } from "@/components/ui/MoneyFlow";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import styles from "./CauseSwipeCard.module.css";

/** The card's own element (a button on Home, a link on Donate) takes this class. */
export const causeSwipeCardClass = styles.card;
/** The same cards one under the other: a category's page, a search. */
export const causeListClass = styles.list;

/**
 * What a cause card shows, the same on Home and on Donate: the photo with nothing written on it, the organizer's face
 * on its lower edge, the whole title, then the money read from both ends: what came in, and what is still to go.
 */
export default function CauseSwipeCard({ photo, organizer, photoUrl, place, tag, note, title, percent, raised, toGo, goal, goalMet = false, children }: {
  /** The photo, filling its frame. */
  photo: ReactNode;
  /** "@name", or a short wallet when they have none. Left out when the catalog does not carry who runs the cause. */
  organizer: string | null; photoUrl: string | null; place?: string;
  /** Left of the line over the title: the pick's tag, the category or the organizer's rating. */
  tag?: ReactNode;
  /** Its right end: the days left, or the cause's status once it is not taking gifts. */
  note: string;
  title: string;
  /** Share of the goal, 0 to 100; null when there is no goal to measure. */
  percent: number | null;
  /** The raised figure, or null when it cannot be known now. */
  raised: ReactNode | null;
  /** What it still needs in dollars, exactly; null when it is an estimate or nothing is missing: the goal is shown. */
  toGo: string | null;
  goal: string | null;
  /** The whole goal was given and it still takes gifts: said where the goal stands, so a full bar never reads as closed. */
  goalMet?: boolean;
  children?: ReactNode;
}) {
  const { locale } = useT();
  // A figure never breaks from its unit ("10.00 XLM", "≈ $5.00").
  const goalText = goal?.replaceAll(" ", "\u00a0") ?? null;
  return <>
    <span className={styles.photo}>{photo}</span>
    {organizer !== null && <span className={styles.who} data-testid="cause-card-organizer">
      {/* The initials repeat the name beside them: only the name is spoken. */}
      <span className={styles.face} aria-hidden="true"><AccountAvatar name={organizer.replace(/^@/, "").replaceAll("_", " ")} photoUrl={photoUrl} size={44} alt="" /></span>
      <span className={styles.name}><b>{organizer}</b>{place && <span className={styles.place}>{place}</span>}</span>
    </span>}
    <span className={styles.line}><span className={styles.tag}>{tag}</span><span className={styles.note}>{note}</span></span>
    {/* A title that may need a fourth line: a low card on Home then leaves the tag out. */}
    <strong className={styles.title} data-long={title.length > 60 || undefined}>{title}</strong>
    {percent !== null && <span className={styles.bar} role="img" aria-label={causesCopy(locale, "{percent} of goal").replace("{percent}", `${percent}%`)}>
      {/* The full fill slid left by what is still to raise, so a new total slides it (transform) with the figure's roll. */}
      <span style={{ translate: `${(Math.min(100, percent) - 100).toFixed(2)}% 0` }} />
    </span>}
    <span className={styles.money}>
      <span>{raised === null ? VALUE_UNAVAILABLE[locale] : <><b>{raised}</b> {causesCopy(locale, "raised")}</>}</span>
      {toGo !== null ? <span className={styles.toGo}><CardMoneyLine line={webCausesCopy(locale, "{amount} to go", { amount: MONEY_SLOT })} value={toGo} /></span>
        : goalMet ? <span>{causesCopy(locale, "Goal met, still open")}</span> : goalText && <span>{causesCopy(locale, raised === null ? "Goal {goal}" : "of {goal}").replace("{goal}", () => goalText)}</span>}
    </span>
    {children}
  </>;
}

/** The card's own shape while the causes are read. */
export function CauseSwipeSkeleton() {
  return <span className={styles.card} data-skeleton="" aria-hidden="true">
    <span className={`${styles.photo} sl-skel`} />
    <span className={styles.who}><span className={`${styles.face} sl-skel`} /><span className={`${styles.name} ${styles.bone} sl-skel`} /></span>
    <span className={styles.line}><span className={`${styles.bone} sl-skel`} /></span>
    <span className={styles.title}><span className={`${styles.bone} sl-skel`} /><span className={`${styles.bone} sl-skel`} /></span>
    <span className={`${styles.bar} sl-skel`} />
    <span className={styles.money}><span className={`${styles.bone} sl-skel`} /></span>
  </span>;
}
