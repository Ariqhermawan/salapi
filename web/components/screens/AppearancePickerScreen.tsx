"use client";

// Appearance, after the prototype's Appearance62b (src/screens/You57.tsx): the pushed-screen top bar, then one card
// of plain radio rows (Device, Light, Dark) with a check on the chosen one. A tap applies at once (DESIGN.md, "The
// look is the person's choice"): lib/ui/theme-store.ts keeps the pick in localStorage and a cookie and sets it on <html>.
// Device follows the phone's own light or dark setting, live.

import { RiCheckLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useT } from "@/components/I18nProvider";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { THEME_CHOICES } from "@/lib/ui/theme";
import { setThemeChoice, useThemeChoice } from "@/lib/ui/theme-store";
import { ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./PickerScreens.module.css";

export default function AppearancePickerScreen() {
  const { locale } = useT();
  const c = accountCopy(locale);
  const goBack = useGoBack("/settings");
  const { choice } = useThemeChoice();

  return <div className={kit.screen}>
    <ScreenHeader title={c.appearance} onBack={goBack} backLabel={c.back} />
    <section className={kit.rows} role="radiogroup" aria-label={c.appearance}>
      {THEME_CHOICES.map(option => {
        const active = option.id === choice;
        return <button key={option.id} type="button" role="radio" aria-checked={active} className={styles.option}
          data-theme-option={option.id} onClick={() => setThemeChoice(option.id)}>
          <span className={styles.copy}>
            <span className={styles.title}>{c[option.name]}</span>
            {option.line ? <span className={styles.sub}>{c[option.line]}</span> : null}
          </span>
          {active ? <RiCheckLine size={20} className={styles.check} aria-hidden="true" /> : null}
        </button>;
      })}
    </section>
  </div>;
}
