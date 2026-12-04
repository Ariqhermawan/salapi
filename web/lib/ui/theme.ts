import type { AccountCopyKey } from "@/lib/i18n/revamp-account";

// The app's look, set in You › Preferences › Appearance, ported from the v4.2 source (src/state/theme.ts; DESIGN.md,
// "The look is the person's choice: Device, Light or Dark"). Device follows the phone's own setting and changes when
// the phone's does; Light and Dark hold whatever the phone says. A tap applies at once.
//
// The choice is kept in this browser under `salapi-theme` (the key the source uses) and mirrored into a cookie of the
// same name, so the server can render the right `data-theme` on <html> (app/layout.tsx). The inline script
// (`THEME_BOOT_SCRIPT`) settles the theme before the first paint, so a page never flashes the other theme. Unlike the
// source, which opens in Dark, a person who never chose keeps Light: nothing changes for them until they pick.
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

export const THEME_CHOICES: readonly { id: ThemeChoice; name: AccountCopyKey; line?: AccountCopyKey }[] = [
  { id: "device", name: "themeDevice", line: "themeDeviceSub" },
  { id: "light", name: "themeLight" },
  { id: "dark", name: "themeDark" },
];

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "device" || value === "light" || value === "dark";
}

/** Copy key naming a choice, so the You row and the picker always agree. */
export function themeChoiceName(choice: ThemeChoice): AccountCopyKey {
  return THEME_CHOICES.find((option) => option.id === choice)?.name ?? "themeLight";
}

/** The theme a choice comes to now. */
export function resolveTheme(choice: ThemeChoice, deviceDark: boolean): Theme {
  return choice === "device" ? (deviceDark ? "dark" : "light") : choice;
}

/** The choice kept in a `Cookie` header value (or document.cookie). Anything else is no choice. */
export function themeChoiceFromCookies(cookies: string | null | undefined): ThemeChoice | null {
  const match = /(?:^|;\s*)salapi-theme=([^;]*)/.exec(cookies ?? "");
  const value = match ? match[1].trim() : null;
  return isThemeChoice(value) ? value : null;
}

/** What the server renders on <html>. It cannot see the phone's setting, so Device renders Light and the boot script
 *  turns it Dark before paint when the phone is dark; the theme-color meta then carries both colours (layout.tsx). */
export function serverTheme(cookieValue: string | null | undefined): { choice: ThemeChoice; theme: Theme } {
  const choice = isThemeChoice(cookieValue) ? cookieValue : DEFAULT_THEME_CHOICE;
  return { choice, theme: choice === "dark" ? "dark" : "light" };
}

/** The Set-Cookie text for a choice. Readable by the boot script, so not HttpOnly; it is a preference, not a secret. */
export function themeCookie(choice: ThemeChoice, secure: boolean): string {
  return `${THEME_KEY}=${choice}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Runs in <head> before the first paint (app/layout.tsx, with the request's CSP nonce). It reads the same places
 *  `readThemeChoice` reads, in the same order, and sets the attributes `applyTheme` sets. A kept choice that the cookie
 *  does not carry yet is copied into it, so the next server render agrees. It leaves the theme-color metas alone: the
 *  server already rendered them from the cookie (Device as a light and a dark one by media query), and React matches
 *  those tags by their content while it hydrates, so a tag changed this early would be put back twice. ThemeController
 *  settles them after hydration. Every step is guarded: a private window still gets the server's theme. */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,k=${JSON.stringify(THEME_KEY)},c=null,s=null;` +
  `try{s=localStorage.getItem(k)}catch(e){}` +
  `var m=/(?:^|;\\s*)salapi-theme=([^;]*)/.exec(document.cookie),v=m?m[1].trim():null,ok=function(x){return x==="device"||x==="light"||x==="dark"};` +
  `c=ok(s)?s:ok(v)?v:${JSON.stringify(DEFAULT_THEME_CHOICE)};` +
  `if(ok(s)&&s!==v){try{document.cookie=k+"="+s+"; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}catch(e){}}` +
  `var t=c==="device"?(window.matchMedia&&matchMedia(${JSON.stringify(DEVICE_QUERY)}).matches?"dark":"light"):c;` +
  `d.setAttribute("data-theme",t);d.setAttribute("data-theme-choice",c)` +
  `}catch(e){}})()`;
