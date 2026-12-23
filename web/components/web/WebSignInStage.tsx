"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/I18nProvider";
import MediaImg from "@/components/ui/MediaImg";
import SilkDrift from "@/components/ui/SilkDrift";
import { readPublicHomeCauses, type HomeCause } from "@/lib/home-campaigns";
import { localizeHomeCause } from "@/lib/i18n/cause-seed-content";
import { welcomeCauses } from "@/lib/welcome";
import styles from "./WebSignInStage.module.css";

/**
 * Sign in's web layout on a computer (Farrel, 18 Dec 2026: "masa web version gini tampilanya", option "Seperti welcome
 * web"): the guest welcome's stage behind the sign-in card. The welcome's drifting silk, and on the left the first of
 * the welcome's own causes (Home's Trending, lib/welcome.ts) with its cover photo, title and organizer. Only what the live
 * catalog answers is shown: with no open cause, or before the catalog answers, the left side is the silk alone.
 * Drawn only in the web version on a computer, behind the username and referral cards (WebEntryCard) and Sign in's email
 * form (SignInScreen, whose own page is the welcome since 23 Dec 2026: WebSignIn); the phone never loads it.
 */
export default function WebSignInStage() {
  const { locale } = useT();
  const [cause, setCause] = useState<HomeCause | null>(null);
  useEffect(() => {
    const request = new AbortController();
    readPublicHomeCauses(request.signal)
      .then(catalog => { const first = welcomeCauses(catalog)[0]; if (first?.coverSrc) setCause(first); })
      .catch(() => {});
    return () => request.abort();
  }, []);
  const shown = cause ? localizeHomeCause(cause, locale) : null;
  return <div className={styles.stage} aria-hidden="true" data-testid="signin-web-stage">
    <div className={styles.silk}><SilkDrift className={styles.silkCanvas} palette="landing" /><i /></div>
    {/* The photo's place is kept from the first paint, so the card never moves when the catalog answers. */}
    <figure className={styles.cause} data-shown={shown?.coverSrc ? "" : undefined}>
      {shown?.coverSrc ? <>
        <MediaImg className={styles.glow} src={shown.coverSrc} alt="" sizes="480px" minWidth={384} />
        <MediaImg className={styles.photo} src={shown.coverSrc} alt="" sizes="(min-width: 1024px) 44vw, 100vw" minWidth={828} fetchPriority="high"
          data-testid="signin-web-cause" />
        <figcaption>
          {shown.organizer?.handle ? <span className={styles.org}>@{shown.organizer.handle}</span> : null}
          <b className={styles.title}>{shown.title}</b>
        </figcaption>
      </> : null}
    </figure>
  </div>;
}
