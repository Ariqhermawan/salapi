// Runs before the app (Next's client instrumentation). AbortSignal.any is missing before Chrome 116, Safari 17.4 and
// Firefox 124, and the client reads pair their own signal with AbortSignal.timeout through it, so on those browsers
// Home, Causes, Activity and Send threw "AbortSignal.any is not a function" and drew nothing (app_error_logs, 11 Dec
// 2026). AbortSignal.timeout is older and is there on them.
// ponytail: only `any` is filled in; add another when the error log shows one missing.
if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any !== "function") {
  AbortSignal.any = (signals: Iterable<AbortSignal>) => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort(signal.reason);
        break;
      }
      // The `signal` option drops every listener once the combined signal has aborted.
      signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true, signal: controller.signal });
    }
    return controller.signal;
  };
}

// The phone's time zone for the server's next draw (lib/time-zone.ts, TIME_ZONE_COOKIE: no import here, the polyfill
// test runs this file on its own).
if (typeof document !== "undefined") {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone && !document.cookie.split("; ").includes(`salapi.tz=${zone}`))
    document.cookie = `salapi.tz=${zone}; path=/; max-age=31536000; samesite=lax`;
}
