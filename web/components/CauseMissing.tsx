"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition, type ReactNode } from "react";
import { RiArrowLeftSLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { isNew } from "@/lib/ui/useNewReads";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import styles from "@/components/cause/CauseSource.module.css";

/**
 * A cause link that points at nothing (prototype `CauseMissing`): it says so and offers the live list, in place of the
 * framework's default 404.
 */
function MissingPage({ testId, heading, line, children }: { testId: string; heading: string; line: string; /** What to do next. */ children: ReactNode }) {
  const t = useCauseCopy();
  const back = useGoBack("/causes");
  return <div className={styles.missingScreen} data-testid={testId} data-web-wide="" data-web-missing="" data-missing-drawing="">
    <header className={styles.screenHeader}>
      <button type="button" className={styles.iconBtn} aria-label={t("Back")} onClick={back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1>{t("Cause")}</h1>
    </header>
    <section className={styles.middle}>
      <span className={styles.emptyArt} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's line drawing, shown at its own size */}
        <img src="/prototype-ui/empty-missing.png" alt="" />
      </span>
      <h2>{heading}</h2>
      <p>{line}</p>
      <div className={styles.middleAction}>{children}</div>
    </section>
  </div>;
}

export default function CauseMissing() {
  const t = useCauseCopy();
  return <MissingPage testId="cause-missing" heading={t("This cause doesn't exist")}
    line={t("Check the link, or look through the causes that are live.")}>
    <Link href="/causes" replace className={`${styles.btn} ${styles.btnPrimary}`}>{t("Browse causes")}</Link>
  </MissingPage>;
}

/** The cause could not be read just now (Stellar or the database did not answer): never "it doesn't exist", and it can be asked again.
 *  `readAt`: a page fetched before it was tapped (Next keeps it five minutes) asks again by itself, once. */
export function CauseUnread({ readAt }: { readAt?: number }) {
  const t = useCauseCopy();
  const router = useRouter();
  const [reading, startReading] = useTransition();
  const asked = useRef(false);
  useEffect(() => { if (readAt && !asked.current && !isNew(readAt)) { asked.current = true; startReading(() => router.refresh()); } }, [readAt, router]);
  return <MissingPage testId="cause-unread" heading={t("This cause can't be loaded right now")} line={t("Try again in a moment.")}>
    <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={reading} onClick={() => startReading(() => router.refresh())}>{t("Try again")}</button>
  </MissingPage>;
}
