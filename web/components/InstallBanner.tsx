"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { SalapiMark } from "@/components/ui/brand";
import { useT } from "@/components/I18nProvider";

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

// The banner is an overlay (source DESIGN.md, "Overlays sit in front and never move the page"): it lies over the
// top of the screen and never pushes it. Home, Arisan and Activity keep their single-screen layouts clear of it.
const HIDDEN_ROUTES = ["/", "/app", "/vaults", "/activity"];

export default function InstallBanner() {
  const pathname = usePathname();
  const { canInstall, promptInstall } = useInstallPrompt();
  const { t } = useT();
  const persistedDismissal = useSyncExternalStore(subscribeDismissal, dismissalSnapshot, serverDismissalSnapshot);
  const [dismissedInMemory, setDismissed] = useState(false);
  const dismissed = persistedDismissal || dismissedInMemory;

  if (HIDDEN_ROUTES.includes(pathname) || !canInstall || dismissed) return null;

  return (
    <div role="region" aria-label={t("install.title")} data-testid="install-banner"
      className="s-anim-up absolute inset-x-4 top-[calc(8px+env(safe-area-inset-top,0px))] sm:top-[62px] z-40 flex items-center gap-3 rounded-xl border border-[var(--color-hairline)] bg-white p-3 shadow-[0_10px_28px_-10px_rgb(23_23_23/0.22),0_2px_6px_rgb(23_23_23/0.06)]">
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
