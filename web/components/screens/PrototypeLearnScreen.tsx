"use client";

// How Salapi works, ported from the prototype's Learn13 (src/screens/Learn13.tsx): the pushed-screen
// top bar, one card of accordions (the first open; five from Learn13, then four tester questions of 19 Dec 2026), Privacy and Terms, then Powered by Stellar.
// Every help entry opens it: You, a receipt, Public proof. With faq="usdc" it draws the USDC FAQ (/learn/usdc) the same way,
// with Back to Learn.

import Link from "next/link";
import { RiArrowDownSLine, RiArrowRightSLine } from "@remixicon/react";
import { PoweredByStellar } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import WebReader from "@/components/web/WebReader";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { learnGuidesCopy, type LearnGuide } from "@/lib/i18n/learn-guides";
import { usdcFaqCopy } from "@/lib/i18n/usdc-faq";
import { useGoBack } from "@/lib/ui/useGoBack";
import { ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./PrototypeLearnScreen.module.css";
import { closedArisanRoute } from "@/lib/arisan-availability";

export default function PrototypeLearnScreen({ faq, causeV5 }: { faq?: "usdc"; causeV5?: boolean } = {}) {
  const back = useGoBack(faq ? "/learn" : "/");
  const { locale } = useT();
  const copy = faq === "usdc" ? usdcFaqCopy(locale, causeV5) : learnGuidesCopy(locale, causeV5);
  const webView = useWebView();
  const link = (guide: LearnGuide) => guide.href && guide.link && !closedArisanRoute(guide.href)
    ? <Link className={`${kit.link} ${styles.link}`} href={guide.href}>{guide.link}<RiArrowRightSLine size={18} aria-hidden="true" /></Link> : null;
  const bullets = (guide: LearnGuide) => guide.bullets?.length
    ? <ul className={styles.bullets}>{guide.bullets.map(item => <li key={item}>{item}</li>)}</ul> : null;
  const legal = <>
    <Link href="/privacy">{copy.privacy}</Link>
    <Link href="/terms">{copy.terms}</Link>
  </>;

  const phone = <div className={kit.screen}>
    <ScreenHeader title={copy.title} onBack={back} backLabel={accountCopy(locale).back} />
    <div className={`${kit.card} ${styles.card}`}>
      {copy.guides.map((guide, index) => <details className={styles.guide} key={guide.title} open={index === 0}>
        <summary>{guide.title}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
        {guide.body.map((paragraph, paragraphIndex) => <p key={`${index}-${paragraphIndex}`}>{paragraph}</p>)}
        {bullets(guide)}
        {link(guide)}
      </details>)}
    </div>
    <div className={styles.legal}>{legal}</div>
    <div className={styles.powered}><PoweredByStellar /></div>
  </div>;
  // The web version on a computer: every guide open in a reading page with a rail of their titles; the phone screen
  // stays mounted out of sight.
  if (!webView) return phone;
  return <><WebReader name="learn" title={copy.title} backLabel={accountCopy(locale).back} onBack={back} railLabel={copy.title}
    sections={copy.guides.map(guide => ({ title: guide.title, body: <>
      {guide.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      {bullets(guide)}
      {link(guide)}
    </> }))}
    footer={<><div className={styles.legal}>{legal}</div><PoweredByStellar /></>} />{phone}</>;
}
