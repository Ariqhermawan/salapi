import type { AccountCopyKey } from "@/lib/i18n/revamp-account";

// The app's look, set in You › Preferences › Appearance, ported from the v4.2 source (src/state/theme.ts; DESIGN.md,
// "The look is the person's choice: Device, Light or Dark"). The app is Light only (CLAUDE.md §2, plan-v42.md
// "Mode visual": "Target tetap Light saja; token Light source menjadi golden"), so Light is the one look on offer:
// Device and Dark stay on the Appearance list, marked not available, and a Device or Dark choice kept by an earlier
// build reads as Light. Nothing follows the phone's dark setting.
//
// The choice is kept in this browser under `salapi-theme` (the key the source uses) and mirrored into a cookie of the
// same name, so the server can render the right `data-theme` on <html> (app/layout.tsx). The inline script
// (`THEME_BOOT_SCRIPT`) settles the theme before the first paint, so a page never flashes another theme.
//
// This file holds only what the server may import (the root layout is a Server Component); the live choice, the
// device listener and the React hook are in ./theme-store.ts.

export type ThemeChoice = "device" | "light" | "dark";
export type Theme = "light" | "dark";

/** localStorage key and cookie name. */
export const THEME_KEY = "salapi-theme";
export const DEFAULT_THEME_CHOICE: ThemeChoice = "light";
/** The browser bar on Android and the installed app's title bar take the page colour (source `App.tsx`). */
export const THEME_COLOR: Readonly<Record<Theme, string>> = { light: "#f7f7f7", dark: "#171717" };
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const DEVICE_QUERY = "(prefers-color-scheme: dark)";

/** The source's three rows, in its order. Only Light can be picked (CLAUDE.md §2: Light only). */
export const THEME_CHOICES: readonly { id: ThemeChoice; name: AccountCopyKey; line?: AccountCopyKey; available: boolean }[] = [
  { id: "device", name: "themeDevice", line: "themeDeviceSub", available: false },
  { id: "light", name: "themeLight", available: true },
  { id: "dark", name: "themeDark", available: false },
];

/** A name the source uses for a look (kept values are checked against it). */
export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "device" || value === "light" || value === "dark";
}

/** A look this app offers. Device and Dark are not offered: a kept Device or Dark is no choice, so it reads as Light. */
export function isOfferedThemeChoice(value: unknown): value is ThemeChoice {
  return isThemeChoice(value) && THEME_CHOICES.some(option => option.id === value && option.available);
}

/** Copy key naming a choice, so the You row and the picker always agree. */
export function themeChoiceName(choice: ThemeChoice): AccountCopyKey {
  return THEME_CHOICES.find((option) => option.id === choice)?.name ?? "themeLight";
}

/** The theme a choice comes to now: always Light. Neither a kept Dark nor a dark phone changes it (CLAUDE.md §2). */
export function resolveTheme(choice: ThemeChoice, deviceDark: boolean): Theme {
  void choice; void deviceDark;
  return "light";
}

/** The offered choice kept in a `Cookie` header value (or document.cookie). Anything else, Dark and Device included,
 *  is no choice. */
export function themeChoiceFromCookies(cookies: string | null | undefined): ThemeChoice | null {
  const match = /(?:^|;\s*)salapi-theme=([^;]*)/.exec(cookies ?? "");
  const value = match ? match[1].trim() : null;
  return isOfferedThemeChoice(value) ? value : null;
}

/** What the server renders on <html>: Light, whatever the cookie holds. */
export function serverTheme(cookieValue: string | null | undefined): { choice: ThemeChoice; theme: Theme } {
  const choice = isOfferedThemeChoice(cookieValue) ? cookieValue : DEFAULT_THEME_CHOICE;
  return { choice, theme: resolveTheme(choice, false) };
}

/** The Set-Cookie text for a choice. Readable by the boot script, so not HttpOnly; it is a preference, not a secret. */
export function themeCookie(choice: ThemeChoice, secure: boolean): string {
  return `${THEME_KEY}=${choice}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Runs in <head> before the first paint (app/layout.tsx, with the request's CSP nonce). The app is Light only, so it
 *  puts <html> on Light whatever an earlier build kept (a Dark or Device choice, a dark phone), and turns a kept Dark or
 *  Device back into Light in localStorage and the cookie, so the next server render and the You row agree. It leaves
 *  the theme-color metas alone: the server rendered them Light, and ThemeController settles them after hydration.
 *  Every step is guarded: a private window still gets the server's Light. */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,k=${JSON.stringify(THEME_KEY)},l=${JSON.stringify(DEFAULT_THEME_CHOICE)},s=null;` +
  `d.setAttribute("data-theme",l);d.setAttribute("data-theme-choice",l);` +
  `try{s=localStorage.getItem(k);if(s!==null&&s!==l)localStorage.setItem(k,l)}catch(e){}` +
  `var m=/(?:^|;\\s*)salapi-theme=([^;]*)/.exec(document.cookie),v=m?m[1].trim():null;` +
  `if((s!==null&&s!==l)||(v!==null&&v!==l)){try{document.cookie=k+"="+l+"; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}catch(e){}}` +
  `}catch(e){}})()`;
