"use client";

import Link from "next/link";
import { RiArrowLeftSLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import styles from "@/components/cause/CauseSource.module.css";

/**
 * A cause link that points at nothing (prototype `CauseMissing`): it says so and offers the live list, in place of the
 * framework's default 404.
 */
function MissingPage({ title, heading, line, primary }: { title: string; heading: string; line: string; primary: boolean }) {
  const t = useCauseCopy();
  const back = useGoBack("/causes");
  return <div className={styles.missingScreen} data-testid="cause-missing" data-web-wide="" data-web-missing="" data-missing-drawing="">
    <header className={styles.screenHeader}>
      <button type="button" className={styles.iconBtn} aria-label={t("Back")} onClick={back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1>{title}</h1>
    </header>
    <section className={styles.middle}>
      <span className={styles.emptyArt} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's line drawing, shown at its own size */}
        <img src="/prototype-ui/empty-missing.png" alt="" />
      </span>
      <h2>{heading}</h2>
      <p>{line}</p>
      <div className={styles.middleAction}>
        <Link href="/causes" replace className={`${styles.btn} ${primary ? styles.btnPrimary : styles.btnSecondary}`}>{t("Browse causes")}</Link>
      </div>
    </section>
  </div>;
}

export default function CauseMissing() {
  const t = useCauseCopy();
  return <MissingPage title={t("Cause")} heading={t("This cause doesn't exist")}
    line={t("Check the link, or look through the causes that are live.")} primary />;
}
