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
 * frame header, so the first paint already shows it or not. Only a document that opened at Home's door shows it: a guest
 * who came in by a direct link and then taps Home goes straight to Home. A dismissal marks it seen for a year.
 */
export function WelcomeProvider({ due, children }: { due: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [entry] = useState(() => isWelcomeEntry(pathname));
  const top = useSyncExternalStore(still, topWindow, () => true);
  const [dismissed, setDismissed] = useState(false);
  const dismiss = useCallback(() => {
    document.cookie = welcomeSeenCookie(window.location.protocol === "https:");
    setDismissed(true);
  }, []);
  const open = due && entry && top && !dismissed && isWelcomeEntry(pathname);
  const value = useMemo(() => ({ open, dismiss }), [open, dismiss]);
  return <WelcomeContext.Provider value={value}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): WelcomeState {
  return useContext(WelcomeContext);
}
