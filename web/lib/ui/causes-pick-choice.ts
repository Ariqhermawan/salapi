"use client";

import { useSyncExternalStore } from "react";

// A donor who taps a general picks tab on Causes keeps the general picks on their next visit; For you again brings it
// back ("Urutan umum", owner decision 14 Dec 2026). This device only; only the choice is kept, never a cause.
const KEY = "salapi-causes-pick";
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const none = () => null;

/** Whether the viewer last chose the general picks over For you (false on the server and until they do). */
export function usePrefersGeneralPicks(): boolean {
  return useSyncExternalStore(subscribe, read, none) === "general";
}

/** Keeps the choice and redraws every reader at once, so the tab switches even when the URL does not change. */
export function rememberPickChoice(choice: "foryou" | "general") {
  try { localStorage.setItem(KEY, choice); } catch { /* private mode: For you stays first */ }
  for (const listener of listeners) listener();
}
