import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_THEME_CHOICE, DEVICE_QUERY, THEME_COLOR, THEME_KEY, isOfferedThemeChoice, resolveTheme, themeChoiceFromCookies, themeCookie, type Theme, type ThemeChoice } from "./theme.ts";

// The live look in this browser (client only): the kept choice, the phone's setting while Device is chosen, and the
// hook You › Appearance and the You row read. The names and rules it follows are in ./theme.ts, which the server
// layout also reads; this file imports React's store hook, so a Server Component must not import it.

function storage(): Storage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

/** The choice in effect: this browser's kept choice, else the cookie (an older build kept it there only), else Light.
 *  Only an offered look counts (lib/ui/theme.ts): a Dark or Device kept by an earlier build reads as Light. */
export function readThemeChoice(): ThemeChoice {
  try {
    const kept = storage()?.getItem(THEME_KEY);
    if (isOfferedThemeChoice(kept)) return kept;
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
  syncThemeColor(theme);
  if (changed && typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-switching")));
  else root.removeAttribute("data-switching");
}

/** The browser bar takes the page colour of the theme in effect. Called only once React has hydrated the metas
 *  (ThemeController's effect, a pick, the phone's change), never before: see THEME_BOOT_SCRIPT. */
export function syncThemeColor(theme: Theme) {
  if (typeof document === "undefined") return;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    if (meta.getAttribute("content") !== THEME_COLOR[theme]) meta.setAttribute("content", THEME_COLOR[theme]);
  });
}

type Snapshot = { choice: ThemeChoice; theme: Theme };
// What the server renders for each kept choice. It cannot see the phone, so Device renders as Light there; the
// boot script and the store settle the real theme in the browser. One object per choice, so React sees a stable value.
const SERVER_SNAPSHOTS: Readonly<Record<ThemeChoice, Snapshot>> = {
  device: { choice: "light", theme: "light" },
  light: { choice: "light", theme: "light" },
  // Dark is not offered (CLAUDE.md §2: Light only); a Dark cookie never reaches here (serverTheme reads it as Light).
  dark: { choice: "light", theme: "light" },
};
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
  if (now.choice === "device") publish({ choice: "device", theme: resolveTheme("device", event.matches) });
}

/** Picks a look: kept, applied at once, and every subscriber (the You row, the picker) re-renders. A look the app does
 *  not offer (Device, Dark) is refused. */
export function setThemeChoice(choice: ThemeChoice) {
  if (!isOfferedThemeChoice(choice)) return;
  saveThemeChoice(choice);
  publish({ choice, theme: resolveTheme(choice, deviceQuery()?.matches ?? false) });
}

/** Another tab picked a look: this one follows. */
function onStorage(event: StorageEvent) {
  if (event.key !== THEME_KEY || !isOfferedThemeChoice(event.newValue)) return;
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
export const serverThemeSnapshot = (choice: ThemeChoice = DEFAULT_THEME_CHOICE): Snapshot => SERVER_SNAPSHOTS[choice];

/** The choice the request's cookie carried (app/layout.tsx reads it), so the server's HTML and hydration already show
 *  the person's pick in You › Appearance and on the You row, not Light then a jump. */
const ServerThemeChoice = createContext<ThemeChoice>(DEFAULT_THEME_CHOICE);
export function ThemeChoiceProvider({ choice, children }: { choice: ThemeChoice; children?: ReactNode }) {
  return createElement(ServerThemeChoice.Provider, { value: choice }, children);
}

/** The choice in You › Appearance and the theme it comes to now. The server and hydration see the cookie's choice;
 *  a choice kept only in this browser follows right after hydration, without a mismatch. */
export function useThemeChoice(): Snapshot {
  const serverChoice = useContext(ServerThemeChoice);
  return useSyncExternalStore(subscribeTheme, themeSnapshot, () => SERVER_SNAPSHOTS[serverChoice]);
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
  // The metas were rendered from the cookie; a choice kept only in localStorage, or Device, may want the other colour.
  syncThemeColor(current().theme);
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
