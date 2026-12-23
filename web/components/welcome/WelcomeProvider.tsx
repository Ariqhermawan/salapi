"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";
import { isWelcomeEntry, welcomeSeenCookie } from "@/lib/welcome";

type WelcomeState = { open: boolean; dismiss: () => void; reopen: () => void };
const WelcomeContext = createContext<WelcomeState>({ open: false, dismiss: () => {}, reopen: () => {} });

const still = () => () => {};
/** A top-level window: the landing's "Try the App" frame, and any other frame, never shows the welcome. */
const topWindow = () => window.self === window.top;

/**
 * Whether the guest welcome is open (lib/welcome.ts). `due` is the root layout's answer from the request's cookies and
 * frame header, so the first paint already shows it or not. A guest sees it whenever they are at Home's door, also after
 * tapping Home from a cause or another screen (Farrel, 18 Dec 2026: "kalo di web version belom login, kadang bisa
 * kebuka halaman /app nya"). Only Continue as guest marks it seen, for a year: Continue with Google leaves for Sign in
 * with the welcome still on screen and marks nothing, so a guest who does not finish signing in gets the welcome again
 * instead of Home. Off Home's door it is closed anyway; on a computer /signin draws it itself (components/web/WebSignIn),
 * and Continue as guest there marks it seen too. `reopen` shows it again to a guest who chose Continue as guest: the web
 * version's Sign in on the profile (Ariq, 20 Dec 2026: Sign in from Home goes to the welcome, not the Sign in page), until
 * Continue as guest again.
 */
export function WelcomeProvider({ due, children }: { due: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const top = useSyncExternalStore(still, topWindow, () => true);
  const [dismissed, setDismissed] = useState(false);
  const [asked, setAsked] = useState(false);
  const dismiss = useCallback(() => {
    document.cookie = welcomeSeenCookie(window.location.protocol === "https:");
    setDismissed(true);
    setAsked(false);
  }, []);
  const reopen = useCallback(() => { setDismissed(false); setAsked(true); }, []);
  // A guest who came in by a cause meets the welcome at Home: its file (app/page.tsx) is fetched once this screen has
  // settled, so the tap on Home does not wait for it.
  useEffect(() => due ? whenScreenSettled(() => { if (connectionAllowsExtras()) void import("./Welcome").catch(() => {}); }) : undefined, [due]);
  const open = (due || asked) && top && !dismissed && isWelcomeEntry(pathname);
  const value = useMemo(() => ({ open, dismiss, reopen }), [open, dismiss, reopen]);
  return <WelcomeContext.Provider value={value}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): WelcomeState {
  return useContext(WelcomeContext);
}
