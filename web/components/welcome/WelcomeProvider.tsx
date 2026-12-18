"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isWelcomeEntry, welcomeSeenCookie } from "@/lib/welcome";

type WelcomeState = { open: boolean; dismiss: () => void };
const WelcomeContext = createContext<WelcomeState>({ open: false, dismiss: () => {} });

const still = () => () => {};
/** A top-level window: the landing's "Try the App" frame, and any other frame, never shows the welcome. */
const topWindow = () => window.self === window.top;

/**
 * Whether the guest welcome is open (lib/welcome.ts). `due` is the root layout's answer from the request's cookies and
 * frame header, so the first paint already shows it or not. A guest sees it whenever they are at Home's door, also after
 * tapping Home from a cause or another screen (Farrel, 18 Dec 2026: "kalo di web version belom login, kadang bisa
 * kebuka halaman /app nya"). Only Continue as guest marks it seen, for a year: Continue with Google leaves for Sign in
 * with the welcome still on screen and marks nothing, so a guest who does not finish signing in gets the welcome again
 * instead of Home. Off Home's door (/signin) it is closed anyway.
 */
export function WelcomeProvider({ due, children }: { due: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const top = useSyncExternalStore(still, topWindow, () => true);
  const [dismissed, setDismissed] = useState(false);
  const dismiss = useCallback(() => {
    document.cookie = welcomeSeenCookie(window.location.protocol === "https:");
    setDismissed(true);
  }, []);
  const open = due && top && !dismissed && isWelcomeEntry(pathname);
  const value = useMemo(() => ({ open, dismiss }), [open, dismiss]);
  return <WelcomeContext.Provider value={value}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): WelcomeState {
  return useContext(WelcomeContext);
}
