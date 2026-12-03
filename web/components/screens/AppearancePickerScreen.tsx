"use client";

// Appearance, after the prototype's Appearance62b (src/screens/You57.tsx): the pushed-screen top bar, then one card
// of plain radio rows (Device, Light, Dark) with a check on the chosen one. Owner decision (2 Dec 2026): only Light
// can be picked, because the app pins data-theme="light" until the dark theme passes its contrast audit. Device and
// Dark stay on the list, marked "Not available", so the screen never promises a theme the app would not honour. The
// pick is kept in localStorage, as the display-currency preference is; nothing here applies a theme.

import { useEffect, useState } from "react";
import { RiCheckLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useT } from "@/components/I18nProvider";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { DEFAULT_THEME_CHOICE, THEME_CHOICES, readThemeChoice, saveThemeChoice, type ThemeChoice } from "@/lib/ui/theme";
import { ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./PickerScreens.module.css";

export default function AppearancePickerScreen() {
  const { locale } = useT();
  const c = accountCopy(locale);
  const goBack = useGoBack("/settings");
  // The stored pick decides the selected row. A value this build cannot offer resolves back to Light, which is
  // what the app actually renders.
  const [choice, setChoice] = useState<ThemeChoice>(DEFAULT_THEME_CHOICE);
  useEffect(() => setChoice(readThemeChoice()), []);

  return <div className={kit.screen}>
    <ScreenHeader title={c.appearance} onBack={goBack} backLabel={c.back} />
    <section className={kit.rows} role="radiogroup" aria-label={c.appearance}>
      {THEME_CHOICES.map(option => {
        const active = option.available && option.id === choice;
        const body = <>
          <span className={styles.copy}>
            <span className={styles.title}>{c[option.name]}</span>
            {option.line ? <span className={styles.sub}>{c[option.line]}</span> : null}
          </span>
          {option.available
            ? active ? <RiCheckLine size={20} className={styles.check} aria-hidden="true" /> : null
            : <span className={styles.unavailable}>{c.notAvailable}</span>}
        </>;
        return option.available
          ? <button key={option.id} type="button" role="radio" aria-checked={active} aria-pressed={active} className={styles.option}
            onClick={() => { saveThemeChoice(option.id); setChoice(option.id); }}>{body}</button>
          : <div key={option.id} role="radio" aria-checked={false} aria-disabled="true" className={`${styles.option} ${styles.disabled}`}>{body}</div>;
      })}
    </section>
    <p className={styles.note}>{c.themeUnavailableNote}</p>
  </div>;
}
