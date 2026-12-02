"use client";

// Language, after the prototype's Language61 (src/screens/You57.tsx): the pushed-screen top bar
// "Language", then one card of plain radio rows, the choice applied on tap with a check on it.
// Each row keeps the language's name in the reader's language under its own name.

import { RiCheckLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { LOCALES, LOCALE_META } from "@/lib/i18n/config";
import { useT } from "@/components/I18nProvider";
import { accountCopy, accountLanguageName } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./PickerScreens.module.css";

export default function LanguagePickerScreen() {
  const { locale, setLocale } = useT();
  const c = accountCopy(locale);
  const p = accountParityCopy(locale);
  const goBack = useGoBack("/settings");

  return <div className={kit.screen}>
    <ScreenHeader title={p.language} onBack={goBack} backLabel={c.back} />
    <section className={kit.rows} role="radiogroup" aria-label={p.language}>
      {LOCALES.map(code => {
        const active = code === locale;
        const translated = accountLanguageName(locale, code);
        return <button key={code} type="button" role="radio" aria-checked={active} className={styles.option} onClick={() => setLocale(code)}>
          <span className={styles.copy}>
            <span className={styles.title}>{LOCALE_META[code].native}</span>
            <span className={styles.sub}>{translated}</span>
          </span>
          {active ? <RiCheckLine size={20} className={styles.check} aria-hidden="true" /> : null}
        </button>;
      })}
    </section>
  </div>;
}
