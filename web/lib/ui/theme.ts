import type { AccountCopyKey } from "@/lib/i18n/revamp-account";

// The appearance choice shown in You › Preferences › Appearance, ported from
// the v4.2 source (src/state/theme.ts). Only Light can be picked here: the app
// pins data-theme="light" in app/layout.tsx until the dark theme passes its
// contrast audit, so Device and Dark are listed as not available instead of
// offering a theme the app would not honour. The choice is kept in this
// browser under `salapi-theme` — the key the source uses and the key the old
// dark-mode toggle wrote — the same way the display-currency preference is
// kept in localStorage. Nothing here applies a theme.

export type ThemeChoice = "device" | "light" | "dark";

const THEME_KEY = "salapi-theme";

export const DEFAULT_THEME_CHOICE: ThemeChoice = "light";

export const THEME_CHOICES: readonly {
  id: ThemeChoice;
  name: AccountCopyKey;
  line?: AccountCopyKey;
  available: boolean;
}[] = [
  { id: "device", name: "themeDevice", line: "themeDeviceSub", available: false },
  { id: "light", name: "themeLight", available: true },
  { id: "dark", name: "themeDark", available: false },
];

/** Copy key naming a choice, so the You row and the picker always agree. */
export function themeChoiceName(choice: ThemeChoice): AccountCopyKey {
  return THEME_CHOICES.find((option) => option.id === choice)?.name ?? "themeLight";
}

function selectable(value: string | null): value is ThemeChoice {
  return THEME_CHOICES.some((choice) => choice.id === value && choice.available);
}

/** The appearance in effect. A choice that is not selectable yet never applies. */
export function readThemeChoice(): ThemeChoice {
  try {
    const kept = localStorage.getItem(THEME_KEY);
    if (selectable(kept)) return kept;
  } catch {
    /* Optional preference. */
  }
  return DEFAULT_THEME_CHOICE;
}

export function saveThemeChoice(choice: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* Optional preference. */
  }
}
