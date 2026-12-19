"use client";

// How Salapi works, ported from the prototype's Learn13 (src/screens/Learn13.tsx): the pushed-screen
// top bar, one card of accordions (the first open; five from Learn13, then four tester questions of 19 Dec 2026), Privacy and Terms, then Powered by Stellar.
// Every help entry opens it: You, a receipt, Public proof.

import Link from "next/link";
import { RiArrowDownSLine, RiArrowRightSLine } from "@remixicon/react";
import { PoweredByStellar } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { learnGuidesCopy } from "@/lib/i18n/learn-guides";
import { useGoBack } from "@/lib/ui/useGoBack";
import { ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./PrototypeLearnScreen.module.css";
import { closedArisanRoute } from "@/lib/arisan-availability";

export default function PrototypeLearnScreen() {
  const back = useGoBack("/");
  const { locale } = useT();
  const copy = learnGuidesCopy(locale);

  return <div className={kit.screen}>
    <ScreenHeader title={copy.title} onBack={back} backLabel={accountCopy(locale).back} />
    <div className={`${kit.card} ${styles.card}`}>
      {copy.guides.map((guide, index) => <details className={styles.guide} key={guide.title} open={index === 0}>
        <summary>{guide.title}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
        {guide.body.map((paragraph, paragraphIndex) => <p key={`${index}-${paragraphIndex}`}>{paragraph}</p>)}
        {guide.href && guide.link && !closedArisanRoute(guide.href) ? <Link className={`${kit.link} ${styles.link}`} href={guide.href}>{guide.link}<RiArrowRightSLine size={18} aria-hidden="true" /></Link> : null}
      </details>)}
    </div>
    <div className={styles.legal}>
      <Link href="/privacy">{copy.privacy}</Link>
      <Link href="/terms">{copy.terms}</Link>
    </div>
    <div className={styles.powered}><PoweredByStellar /></div>
  </div>;
}
