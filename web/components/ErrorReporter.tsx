"use client";

import { useEffect } from "react";
import { AUTH_HOLD_EVENT, AUTH_HOLD_MESSAGE, CLIENT_ERROR_PATH, MAX_PER_PAGE, SAME_MESSAGE_MS, isNoise, safeUrl } from "@/lib/client-errors";

/** Sends uncaught errors and unhandled promise rejections on salapi.app to app_error_logs, for the daily digest
 *  (Catatu's digest guide §3a). Only on the production host: local and Preview never dirty the figures. The same
 *  message at most once per 10 s, at most 20 per page; the reporter never throws and never retries. */
export default function ErrorReporter({ build }: { build: string }) {
  useEffect(() => {
    if (window.location.hostname !== "salapi.app") return;
    const lastSent = new Map<string, number>();
    let sent = 0;
    const report = (message: string, stack: unknown, source = "", context: Record<string, string | number> = {}) => {
      try {
        if (!message || isNoise(message, source) || sent >= MAX_PER_PAGE) return;
        const now = Date.now();
        if (now - (lastSent.get(message) ?? 0) < SAME_MESSAGE_MS) return;
        lastSent.set(message, now);
        sent++;
        void fetch(CLIENT_ERROR_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            message: message.slice(0, 1000),
            stack: typeof stack === "string" ? stack.slice(0, 4000) : null,
            source,
            url: safeUrl(window.location.href),
            userAgent: navigator.userAgent.slice(0, 300),
            build,
            context: { ...context, viewport: `${window.innerWidth}x${window.innerHeight}`, online: navigator.onLine ? 1 : 0 },
          }),
        }).catch(() => {});
      } catch { /* never an error of its own */ }
    };
    const onError = (event: ErrorEvent) => report(event.message, event.error instanceof Error ? event.error.stack : null,
      event.filename ?? "", { line: event.lineno ?? 0, column: event.colno ?? 0 });
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason: unknown = event.reason;
      const text = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
      // An abort (a read cancelled on purpose when the screen changes) is not a failure.
      if (!text || (reason instanceof Error && reason.name === "AbortError")) return;
      report(`Unhandled rejection: ${text}`, reason instanceof Error ? reason.stack : null);
    };
    // A held signed-in start (lib/supabase/client.ts) is not an error, but the digest should show how often it happens.
    const onAuthHold = () => report(AUTH_HOLD_MESSAGE, null);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener(AUTH_HOLD_EVENT, onAuthHold);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener(AUTH_HOLD_EVENT, onAuthHold);
    };
  }, [build]);
  return null;
}
