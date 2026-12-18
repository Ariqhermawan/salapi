"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isWelcomeEntry, welcomeSeenCookie } from "@/lib/welcome";

type WelcomeState = { open: boolean; dismiss: () => void; remember: () => void };
const WelcomeContext = createContext<WelcomeState>({ open: false, dismiss: () => {}, remember: () => {} });

const still = () => () => {};
/** A top-level window: the landing's "Try the App" frame, and any other frame, never shows the welcome. */
const topWindow = () => window.self === window.top;

/**
 * Whether the guest welcome is open (lib/welcome.ts). `due` is the root layout's answer from the request's cookies and
 * frame header, so the first paint already shows it or not. Only a document that opened at Home's door shows it: a guest
 * who came in by a direct link and then taps Home goes straight to Home. A dismissal marks it seen for a year.
 * `remember` marks it seen and keeps it on screen: Continue with Google leaves for Sign in from the welcome itself, so the
 * guest never sees Home while Sign in loads (Farrel, 18 Dec 2026: "kalo belum login, harusnya login dulu, jangan kebuka
 * tampilan home"). Off Home's door (/signin) it is closed anyway.
 */
export function WelcomeProvider({ due, children }: { due: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [entry] = useState(() => isWelcomeEntry(pathname));
  const top = useSyncExternalStore(still, topWindow, () => true);
  const [dismissed, setDismissed] = useState(false);
  const remember = useCallback(() => {
    document.cookie = welcomeSeenCookie(window.location.protocol === "https:");
  }, []);
  const dismiss = useCallback(() => {
    remember();
    setDismissed(true);
  }, [remember]);
  const open = due && entry && top && !dismissed && isWelcomeEntry(pathname);
  const value = useMemo(() => ({ open, dismiss, remember }), [open, dismiss, remember]);
  return <WelcomeContext.Provider value={value}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): WelcomeState {
  return useContext(WelcomeContext);
}
