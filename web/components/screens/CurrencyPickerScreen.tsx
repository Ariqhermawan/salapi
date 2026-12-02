"use client";

// Currency, after the prototype's Currency62 (src/screens/You57.tsx): the pushed-screen top bar
// "Currency", then one card of radio rows with the currency's mark, applied on tap. The default
// (USD, independent of language) and the note on where prices come from are kept from the live app.

import { RiCheckLine, RiGlobalLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { CURRENCY } from "@/lib/ui/currency";
import { useT } from "@/components/I18nProvider";
import { accountCopy, accountCurrencyName } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./PickerScreens.module.css";

export default function CurrencyPickerScreen() {
  const { t, locale, currencyPref, setCurrency } = useT();
  const c = accountCopy(locale);
  const p = accountParityCopy(locale);
  const goBack = useGoBack("/settings");
  const options: { key: Locale | null; title: string; sub?: string; mark: React.ReactNode }[] = [
    { key: null, title: t("settings.currencyAuto"), sub: t("settings.currencySub"), mark: <RiGlobalLine size={20} aria-hidden="true" /> },
    ...LOCALES.map(code => ({ key: code, title: accountCurrencyName(locale, code), mark: <span aria-hidden="true">{CURRENCY[code].symbol.trim()}</span> })),
  ];

  return <div className={kit.screen}>
    <ScreenHeader title={p.currency} onBack={goBack} backLabel={c.back} />
    <section className={kit.rows} role="radiogroup" aria-label={p.currency}>
      {options.map(option => {
        const active = currencyPref === option.key;
        return <button key={String(option.key)} type="button" role="radio" aria-checked={active} className={styles.option} onClick={() => setCurrency(option.key)}>
          <span className={styles.mark}>{option.mark}</span>
          <span className={styles.copy}>
            <span className={styles.title}>{option.title}</span>
            {option.sub ? <span className={styles.sub}>{option.sub}</span> : null}
          </span>
          {active ? <RiCheckLine size={20} className={styles.check} aria-hidden="true" /> : null}
        </button>;
      })}
    </section>
    <p className={styles.note}>{c.currencyWarning}</p>
  </div>;
}
