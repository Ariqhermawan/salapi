import { useSyncExternalStore } from "react";

/** "Install Salapi" in You (Catatu's PWA guide §3; owner request, 10 Dec 2026; not in source v4.2, see plan-v42.md).
 *  Chrome and Edge (Android, desktop) send `beforeinstallprompt` once, possibly before React runs, so the boot script in
 *  the root layout keeps it on `window`. The row opens the browser's own install dialog when it has one, and otherwise
 *  the steps for this browser. It is hidden when Salapi already runs as the installed app.
 *  ponytail: no "already installed" memory in the browser tab (Catatu's localStorage flag goes stale when the app is
 *  removed); an installed app's browser tab still shows the row, and the steps then say to open it from the home screen. */

import { INSTALL_EVENT } from "../install-boot.ts";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type InstallSlot = { prompt: PromptEvent | null; installed: boolean };
declare global { interface Window { __salapiInstall?: InstallSlot } }

/** Which steps to show when the browser has no install dialog to open. */
export type InstallHelp = "inapp" | "ios" | "ios-other" | "menu";

export function installHelp(userAgent: string, maxTouchPoints: number): InstallHelp {
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|MicroMessenger|TikTok|musical_ly|Snapchat|Twitter/i.test(userAgent)
    || (/Android/.test(userAgent) && /\bwv\b/.test(userAgent))) return "inapp";
  // iPadOS 13+ says "Macintosh"; its touch screen tells it apart from a Mac.
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(userAgent) ? "ios-other" : "ios";
  return "menu";
}

/** "hidden": running as the installed app, or just installed. "prompt": the browser's dialog can open. "help": steps. */
export type InstallState = "hidden" | "prompt" | "help";

const STANDALONE = "(display-mode: standalone)";
function read(): InstallState {
  const slot = window.__salapiInstall;
  if (window.matchMedia?.(STANDALONE).matches || (navigator as Navigator & { standalone?: boolean }).standalone === true || slot?.installed) return "hidden";
  return slot?.prompt ? "prompt" : "help";
}

function subscribe(changed: () => void): () => void {
  const media = window.matchMedia?.(STANDALONE);
  window.addEventListener(INSTALL_EVENT, changed);
  media?.addEventListener?.("change", changed);
  return () => { window.removeEventListener(INSTALL_EVENT, changed); media?.removeEventListener?.("change", changed); };
}

/** The server's HTML (and a page load's hydration) draws the row: a stylesheet hides it in the installed app
 *  (`display-mode: standalone`) before the first paint, so neither a browser tab nor the app moves once React knows. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, read, () => "help");
}

/** Opens the browser's dialog. "unavailable" means: show the steps instead. The event can be used once. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const slot = window.__salapiInstall, event = slot?.prompt;
  if (!slot || !event) return "unavailable";
  slot.prompt = null;
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  } catch {
    return "unavailable";
  } finally {
    window.dispatchEvent(new Event(INSTALL_EVENT));
  }
}
