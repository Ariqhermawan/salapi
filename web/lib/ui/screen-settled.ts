import { canWarmTabs, screenSettled, type ConnectionHint } from "./app-tabs.ts";

type IdleWindow = Pick<Window, "setTimeout" | "clearTimeout"> & {
  requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};
export type SettleEnv = {
  window: IdleWindow;
  document: Pick<Document, "readyState" | "getElementById">;
  performance: Pick<Performance, "now" | "getEntriesByType">;
};

/**
 * Runs `run` once the screen's own data has settled (the page loaded, no section marked `aria-busy`, no response for
 * a second), when the browser is next idle. Anything optional (the tab warm-up, the Google sign-in script) waits for
 * this so it never competes with the screen's own reads. A screen still loading after `maxWaitMs` is left alone.
 * Returns a cancel function. The environment is passed in so the tab bar's isolated tests can drive it.
 */
export function whenScreenSettled(run: () => void, env: SettleEnv = { window, document, performance },
  { firstCheckMs = 1_000, everyMs = 500, maxWaitMs = 30_000 } = {}): () => void {
  let timer: number | undefined;
  let idle: number | undefined;
  let waited = 0;
  const check = () => {
    const lastResponse = env.performance.getEntriesByType("resource")
      .reduce((latest, entry) => Math.max(latest, (entry as PerformanceResourceTiming).responseEnd), 0);
    if (screenSettled({ loaded: env.document.readyState === "complete",
      busySections: env.document.getElementById("app-content")?.querySelectorAll('[aria-busy="true"]').length ?? 0,
      msSinceLastResponse: env.performance.now() - lastResponse })) {
      if (env.window.requestIdleCallback) idle = env.window.requestIdleCallback(run, { timeout: 5_000 });
      else timer = env.window.setTimeout(run, 500);
      return;
    }
    waited += everyMs;
    if (waited < maxWaitMs) timer = env.window.setTimeout(check, everyMs);
  };
  timer = env.window.setTimeout(check, firstCheckMs);
  return () => {
    if (timer !== undefined) env.window.clearTimeout(timer);
    if (idle !== undefined) env.window.cancelIdleCallback?.(idle);
  };
}

/** Whether this connection takes optional downloads at all: not with Data Saver, not on a 2G/3G-class link. */
export function connectionAllowsExtras(nav: { connection?: ConnectionHint } = navigator as Navigator & { connection?: ConnectionHint }): boolean {
  return canWarmTabs(nav.connection);
}
