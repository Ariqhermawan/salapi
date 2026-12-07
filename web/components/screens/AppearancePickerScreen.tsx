"use client";

// Appearance, after the prototype's Appearance62b (src/screens/You57.tsx): the pushed-screen top bar, then one card
// of plain radio rows (Device, Light, Dark) with a check on the chosen one. The app is Light only (CLAUDE.md §2), so
// Light is the one row that can be picked; Device and Dark stay listed in the source's order, disabled and marked
// "Not available", the way Security lists a control it cannot offer yet. lib/ui/theme-store.ts keeps the pick.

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
        const active = option.available && option.id === choice;
        return <button key={option.id} type="button" role="radio" aria-checked={active} className={styles.option}
          data-theme-option={option.id} disabled={!option.available} aria-disabled={!option.available || undefined}
          onClick={option.available ? () => setThemeChoice(option.id) : undefined}>
          <span className={styles.copy}>
            <span className={styles.title}>{c[option.name]}</span>
            {option.line ? <span className={styles.sub}>{c[option.line]}</span> : null}
          </span>
          {active ? <RiCheckLine size={20} className={styles.check} aria-hidden="true" />
            : option.available ? null : <span className={styles.sub}>{c.notAvailable}</span>}
        </button>;
      })}
    </section>
  </div>;
}
