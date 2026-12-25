"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { SalapiMark } from "@/components/ui/brand";
import { useT } from "@/components/I18nProvider";
import { hasAuthCookie } from "@/lib/supabase/client";

const DISMISS_KEY = "salapi_install_dismissed";
function dismissalSnapshot() {
  try { return localStorage.getItem(DISMISS_KEY) === "1"; }
  catch { return false; }
}
function subscribeDismissal(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === DISMISS_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
function serverDismissalSnapshot() { return true; }

// The banner is an overlay (source DESIGN.md, "Overlays sit in front and never move the page"), so it may only lie where
// nothing is. At the top of a screen it covered Back, Report, Share, the search or Settings. A guest's Notifications is
// the one screen that never scrolls and keeps an empty strip, between Sign in and the tab bar, on a phone taller than
// 700 px. Everywhere else the way in is Profile > Install Salapi (lib/ui/install.ts).
const ROOMY_ROUTE = "/notifications";

export default function InstallBanner() {
  const pathname = usePathname();
  const { canInstall, promptInstall } = useInstallPrompt();
  const { t } = useT();
  const persistedDismissal = useSyncExternalStore(subscribeDismissal, dismissalSnapshot, serverDismissalSnapshot);
  const [dismissedInMemory, setDismissed] = useState(false);
  const dismissed = persistedDismissal || dismissedInMemory;

  if (!canInstall || dismissed || pathname !== ROOMY_ROUTE || hasAuthCookie()) return null;

  return (
    <div role="region" aria-label={t("install.title")} data-testid="install-banner"
      className="s-anim-up absolute inset-x-4 bottom-[calc(94px+env(safe-area-inset-bottom,0px))] sm:bottom-[108px] z-40 mx-auto flex max-w-[440px] items-center [@media(max-height:700px)]:hidden gap-3 rounded-xl border border-[var(--sl-line)] bg-[var(--sl-surface)] p-3 shadow-[var(--sl-glass-shadow)]">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-action)]">
        <SalapiMark size={22} c="#fff" />
      </span>
      <div className="flex-1 text-xs">
        <div className="font-semibold text-[var(--color-ink)]">
          {t("install.title")}
        </div>
        <div className="text-[var(--color-slate)]">
          {t("install.body")}
        </div>
      </div>
      <button
        onClick={() => promptInstall()}
        className="rounded-lg bg-[var(--color-action-deep)] px-3 py-1.5 text-xs font-semibold text-white"
      >
        {t("install.cta")}
      </button>
      <button
        aria-label={t("install.dismiss")}
        onClick={() => {
          setDismissed(true);
          try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* Still dismiss for this visit. */ }
        }}
        className="px-1 text-[var(--color-slate)]"
      >
        ✕
      </button>
    </div>
  );
}
