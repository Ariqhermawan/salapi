"use client";

// Terms and Privacy, after the prototype's LegalPage (src/screens/You57.tsx): the pushed-screen
// top bar with the round back button and title, "Last updated", then one card of prose.

import { useT } from "@/components/I18nProvider";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { legalPage, legalUpdatedLine, type LegalDoc } from "@/lib/i18n/legal";
import { useGoBack } from "@/lib/ui/useGoBack";
import { ScreenHeader, accountKitStyles as styles } from "./AccountKit";

export default function LegalScreen({ doc }: { doc: LegalDoc }) {
  const { locale } = useT();
  const back = useGoBack("/you");
  const page = legalPage(locale, doc);
  return <div className={styles.screen} data-legal-page={doc}>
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
}
