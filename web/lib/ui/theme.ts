import { useSyncExternalStore } from "react";
import type { AccountCopyKey } from "@/lib/i18n/revamp-account";

// The app's look, set in You › Preferences › Appearance, ported from the v4.2 source (src/state/theme.ts; DESIGN.md,
// "The look is the person's choice: Device, Light or Dark"). Device follows the phone's own setting and changes when
// the phone's does; Light and Dark hold whatever the phone says. A tap applies at once.
//
// The choice is kept in this browser under `salapi-theme` (the key the source uses) and mirrored into a cookie of the
// same name, so the server can render the right `data-theme` on <html> (app/layout.tsx). The inline script
// (`THEME_BOOT_SCRIPT`) settles the theme before the first paint, so a page never flashes the other theme. Unlike the
// source, which opens in Dark, a person who never chose keeps Light: nothing changes for them until they pick.

export type ThemeChoice = "device" | "light" | "dark";
export type Theme = "light" | "dark";

/** localStorage key and cookie name. */
export const THEME_KEY = "salapi-theme";
export const DEFAULT_THEME_CHOICE: ThemeChoice = "light";
/** The browser bar on Android and the installed app's title bar take the page colour (source `App.tsx`). */
export const THEME_COLOR: Readonly<Record<Theme, string>> = { light: "#f7f7f7", dark: "#171717" };
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const DEVICE_QUERY = "(prefers-color-scheme: dark)";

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
 *  `readThemeChoice` reads, in the same order, and sets what `applyTheme` sets. A kept choice that the cookie does not
 *  carry yet is copied into it, so the next server render agrees. Every step is guarded: a private window still gets
 *  the server's theme. */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,k=${JSON.stringify(THEME_KEY)},c=null,s=null;` +
  `try{s=localStorage.getItem(k)}catch(e){}` +
  `var m=/(?:^|;\\s*)salapi-theme=([^;]*)/.exec(document.cookie),v=m?m[1].trim():null,ok=function(x){return x==="device"||x==="light"||x==="dark"};` +
  `c=ok(s)?s:ok(v)?v:${JSON.stringify(DEFAULT_THEME_CHOICE)};` +
  `if(ok(s)&&s!==v){try{document.cookie=k+"="+s+"; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}catch(e){}}` +
  `var t=c==="device"?(window.matchMedia&&matchMedia(${JSON.stringify(DEVICE_QUERY)}).matches?"dark":"light"):c;` +
  `d.setAttribute("data-theme",t);d.setAttribute("data-theme-choice",c);` +
  `var q=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<q.length;i++)q[i].setAttribute("content",t==="dark"?${JSON.stringify(THEME_COLOR.dark)}:${JSON.stringify(THEME_COLOR.light)})` +
  `}catch(e){}})()`;

function storage(): Storage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

/** The choice in effect: this browser's kept choice, else the cookie (an older build kept it there only), else Light. */
export function readThemeChoice(): ThemeChoice {
  try {
    const kept = storage()?.getItem(THEME_KEY);
    if (isThemeChoice(kept)) return kept;
  } catch {
    /* Optional preference. */
  }
  try {
    if (typeof document !== "undefined") return themeChoiceFromCookies(document.cookie) ?? DEFAULT_THEME_CHOICE;
  } catch {
    /* Optional preference. */
  }
  return DEFAULT_THEME_CHOICE;
}

/** Keeps the choice in localStorage and the cookie. A private window still holds it for this visit. */
export function saveThemeChoice(choice: ThemeChoice) {
  try { storage()?.setItem(THEME_KEY, choice); } catch { /* Optional preference. */ }
  try {
    if (typeof document !== "undefined") document.cookie = themeCookie(choice, typeof location !== "undefined" && location.protocol === "https:");
  } catch {
    /* Optional preference. */
  }
}

function deviceQuery(): MediaQueryList | null {
  try { return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(DEVICE_QUERY) : null; } catch { return null; }
}

/** Sets the theme on <html>: `data-theme` (the tokens in app/globals.css follow it, `color-scheme` with them) and the
 *  theme-color meta. A swap repaints every colour at once, so transitions are held for two frames, as the source does
 *  (`[data-switching]`). */
export function applyTheme(theme: Theme, choice: ThemeChoice) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const changed = root.getAttribute("data-theme") !== theme;
  if (changed) root.setAttribute("data-switching", "");
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-theme-choice", choice);
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", THEME_COLOR[theme]));
  if (changed && typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-switching")));
  else root.removeAttribute("data-switching");
}

type Snapshot = { choice: ThemeChoice; theme: Theme };
const SERVER_SNAPSHOT: Snapshot = { choice: DEFAULT_THEME_CHOICE, theme: "light" };
const listeners = new Set<() => void>();
let snapshot: Snapshot | null = null;
let watching: MediaQueryList | null = null;

function current(): Snapshot {
  if (!snapshot) {
    const choice = readThemeChoice();
    snapshot = { choice, theme: resolveTheme(choice, deviceQuery()?.matches ?? false) };
  }
  return snapshot;
}

function publish(next: Snapshot) {
  snapshot = next;
  applyTheme(next.theme, next.choice);
  listeners.forEach((listener) => listener());
}

/** Device follows the phone live: a change of the phone's setting re-resolves while Device is chosen. */
function onDeviceChange(event: MediaQueryListEvent) {
  const now = current();
  if (now.choice === "device") publish({ choice: "device", theme: event.matches ? "dark" : "light" });
}

/** Picks a look: kept, applied at once, and every subscriber (the You row, the picker) re-renders. */
export function setThemeChoice(choice: ThemeChoice) {
  saveThemeChoice(choice);
  publish({ choice, theme: resolveTheme(choice, deviceQuery()?.matches ?? false) });
}

/** Another tab picked a look: this one follows. */
function onStorage(event: StorageEvent) {
  if (event.key !== THEME_KEY || !isThemeChoice(event.newValue)) return;
  publish({ choice: event.newValue, theme: resolveTheme(event.newValue, deviceQuery()?.matches ?? false) });
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  if (!watching) {
    watching = deviceQuery();
    watching?.addEventListener?.("change", onDeviceChange);
    if (typeof window !== "undefined") window.addEventListener?.("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && watching) {
      watching.removeEventListener?.("change", onDeviceChange);
      if (typeof window !== "undefined") window.removeEventListener?.("storage", onStorage);
      watching = null;
    }
  };
}

export const themeSnapshot = (): Snapshot => current();
export const serverThemeSnapshot = (): Snapshot => SERVER_SNAPSHOT;

/** The choice in You › Appearance and the theme it comes to now. Server render and hydration see Light (the default);
 *  the kept choice follows right after hydration, without a mismatch. */
export function useThemeChoice(): Snapshot {
  return useSyncExternalStore(subscribeTheme, themeSnapshot, serverThemeSnapshot);
}

/** Keeps <html> on the theme in effect for the life of the app (ThemeController in app/layout.tsx): it holds the
 *  device listener even on screens with no Appearance row, and puts `data-theme` back if a server re-render of the
 *  root layout writes the cookie's theme over it (Device on a dark phone renders Light on the server). */
export function watchThemeRoot(): () => void {
  if (typeof document === "undefined") return () => {};
  const root = document.documentElement;
  const settle = () => {
    const now = current();
    if (root.getAttribute("data-theme") !== now.theme || root.getAttribute("data-theme-choice") !== now.choice) applyTheme(now.theme, now.choice);
  };
  settle();
  const unsubscribe = subscribeTheme(() => {});
  const observer = typeof MutationObserver === "function" ? new MutationObserver(settle) : null;
  observer?.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-theme-choice"] });
  return () => { observer?.disconnect(); unsubscribe(); };
}

/** Test seam: forget the cached snapshot and the device listener. */
export function resetThemeStateForTests() {
  snapshot = null;
  if (watching) watching.removeEventListener?.("change", onDeviceChange);
  if (typeof window !== "undefined") window.removeEventListener?.("storage", onStorage);
  watching = null;
  listeners.clear();
}
