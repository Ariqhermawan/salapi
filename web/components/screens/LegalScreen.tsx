"use client";

// Terms and Privacy, after the prototype's LegalPage (src/screens/You57.tsx): the pushed-screen
// top bar with the round back button and title, "Last updated", then one card of prose.

import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import WebReader, { webReaderStyles as web } from "@/components/web/WebReader";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { legalPage, legalUpdatedLine, type LegalDoc } from "@/lib/i18n/legal";
import { useGoBack } from "@/lib/ui/useGoBack";
import { ScreenHeader, accountKitStyles as styles } from "./AccountKit";

export default function LegalScreen({ doc, causeV5 }: { doc: LegalDoc; causeV5?: boolean }) {
  const { locale } = useT();
  const back = useGoBack("/you");
  const page = legalPage(locale, doc, causeV5);
  const webView = useWebView();
  const phone = <div className={styles.screen} data-legal-page={doc}>
    <ScreenHeader title={page.title} onBack={back} backLabel={accountCopy(locale).back} />
    <p className={styles.updated}>{legalUpdatedLine(locale, doc)}</p>
    <article className={`${styles.card} ${styles.prose}`} style={{ marginTop: 12 }}>
      <p className={styles.notice} style={{ marginTop: 0 }} data-legal-draft>{page.draft}</p>
      {page.sections.map(section => <section key={section.heading}>
        <h2>{section.heading}</h2>
        {section.paragraphs.map(paragraph => <p key={paragraph.slice(0, 48)}>{paragraph}</p>)}
        {section.notice ? <p className={styles.notice}>{section.notice}</p> : null}
      </section>)}
    </article>
  </div>;
  // The web version on a computer: the text at a reading measure with a rail of its headings; the phone screen stays
  // mounted out of sight.
  if (!webView) return phone;
  return <><WebReader name="legal" title={page.title} backLabel={accountCopy(locale).back} onBack={back} railLabel={page.title}
    intro={<div className={web.intro}><p>{legalUpdatedLine(locale, doc)}</p><p className={web.notice}>{page.draft}</p></div>}
    sections={page.sections.map(section => ({ title: section.heading, body: <>
      {section.paragraphs.map(paragraph => <p key={paragraph.slice(0, 48)}>{paragraph}</p>)}
      {section.notice ? <p className={web.notice}>{section.notice}</p> : null}
    </> }))} />{phone}</>;
}
