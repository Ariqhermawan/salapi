"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { planFlowExit, type FlowExit } from "../flow-exit";
import { appHistoryAncestors, appHistorySteps, claimAppBack, safeAppFallback } from "./app-navigation";

/**
 * Ends a flow so none of its steps stay behind the back button (see `planFlowExit`). Pops the browser history (the
 * same as the person pressing Back that many times) and then, when the entry it lands on is not already the
 * destination, replaces it. `refresh` re-reads the destination's server data after a pop, so a cause shows the
 * donation that just landed and a Manage hub shows the edit that was just saved. After a replace it waits until the
 * destination is on screen: asked in the same breath, Next lets the refresh take the replace's place, and a page that was
 * already fetched gave way to its loading frame until the server had answered again (0.7 s, 27 Dec 2026).
 */
export function useExitFlow() {
  const router = useRouter();
  return useCallback((exit: FlowExit, options: { refresh?: boolean } = {}) => {
    const dest = safeAppFallback(exit.dest);
    const plan = planFlowExit(appHistoryAncestors(), exit);
    const replace = () => {
      router.replace(dest);
      if (!options.refresh) return;
      const { pathname } = new URL(dest, window.location.href), until = Date.now() + 10_000;
      const look = () => { if (window.location.pathname === pathname) router.refresh(); else if (Date.now() < until) window.requestAnimationFrame(look); };
      window.requestAnimationFrame(look);
    };
    if (plan.back === 0) { replace(); return; }
    const claim = claimAppBack();
    // A traversal already in flight finishes first; one with nothing behind it (unknown history) replaces.
    if (claim === "pending") return;
    if (claim === "fallback") { replace(); return; }
    const arrive = () => {
      if (plan.then === "replace") { replace(); return; }
      const wanted = new URL(dest, window.location.href);
      // Owner (13 Dec 2026, "ga smooth"): a vault gift's Done showed the Vault tab until the server answered for Activity.
      // A query that only picks a view switches in place (Next keeps useSearchParams in step with replaceState); that
      // screen reads its own data again when it opens, so it needs no server refresh.
      if (wanted.search && wanted.search !== window.location.search) {
        if (exit.viewQuery) window.history.replaceState(null, "", dest); else router.replace(dest);
      } else if (options.refresh) router.refresh();
    };
    // Next restores the popped entry from its own popstate listener; this one runs after it.
    window.addEventListener("popstate", () => window.setTimeout(arrive, 0), { once: true });
    window.history.go(-appHistorySteps(plan.back));
  }, [router]);
}
