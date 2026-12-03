import { useSyncExternalStore } from "react";

/** Whether a newer build of the app is out (source `state/update.ts`, review of 2026-11-16, comments 16 and 17).
 *  Every deployment answers `/version.json` with its own stamp; the page carries the stamp of the build it was
 *  loaded from. The running app asks when it opens, when it comes back to the front, every 15 minutes, and when the
 *  person taps "Check for updates". A different build means a newer one is out; "Update" reloads into it. */
export type BuildStamp = { version: string; build: string };
export type CheckResult = "ready" | "none" | "offline";

const EVERY_MS = 15 * 60_000;
const UPDATED_KEY = "salapi.updated.v1";

let running: BuildStamp | null = null;
let latest: BuildStamp | null = null;
let hidden = false;
let watching = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(run => run());
const snapshot = (): "ready" | "hidden" | "none" => (latest ? (hidden ? "hidden" : "ready") : "none");
const serverSnapshot = () => "none" as const;

const STAMP_PART = /^[\w.·\- ]{1,64}$/;

/** Pure, so it can be tested: what a served stamp means for the build that is running. */
export function compareStamp(current: BuildStamp, served: unknown): CheckResult {
  const s = served as Partial<BuildStamp> | null;
  if (!s || typeof s !== "object" || typeof s.build !== "string" || typeof s.version !== "string"
    || !STAMP_PART.test(s.build) || !STAMP_PART.test(s.version)) return "offline";
  return s.build === current.build ? "none" : "ready";
}

async function check(): Promise<CheckResult> {
  if (!running || typeof window === "undefined") return "offline";
  let served: unknown;
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store", credentials: "omit", redirect: "error" });
    if (!response.ok) return "offline";
    served = await response.json();
  } catch {
    return "offline";
  }
  const result = compareStamp(running, served);
  if (result === "ready") {
    const seen = served as BuildStamp;
    // A build newer than the one already offered brings the strip back.
    if (latest?.build !== seen.build) { latest = { version: seen.version, build: seen.build }; hidden = false; emit(); }
  } else if (result === "none" && latest) {
    latest = null;
    emit();
  }
  return result;
}

export const appUpdate = {
  /** The stamp of the build this page was loaded from, handed down by the root layout. */
  init(stamp: BuildStamp) { if (!running) running = stamp; },
  check,
  /** The version the update brings. */
  next: (): string => latest?.version ?? running?.version ?? "",
  /** The strip is put away; the row on You still offers the update. */
  dismiss() { hidden = true; emit(); },
  /** Loads the new build. The next start says which version it is. */
  apply() {
    try { window.sessionStorage.setItem(UPDATED_KEY, appUpdate.next()); } catch { /* The reload still happens. */ }
    window.location.reload();
  },
  /** Read once after a start: the version an update just brought, or null. */
  justUpdated(): string | null {
    try {
      const version = window.sessionStorage.getItem(UPDATED_KEY);
      if (version) window.sessionStorage.removeItem(UPDATED_KEY);
      return version && STAMP_PART.test(version) ? version : null;
    } catch {
      return null;
    }
  },
  /** Starts the checks. Safe to call more than once. */
  watch() {
    if (watching || typeof window === "undefined" || !running) return;
    watching = true;
    void check();
    window.setInterval(() => void check(), EVERY_MS);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
  },
  subscribe(run: () => void) {
    listeners.add(run);
    return () => { listeners.delete(run); };
  },
};

/** 'ready' shows the strip, 'hidden' is ready with the strip put away, 'none' is up to date. */
export const useAppUpdate = () => useSyncExternalStore(appUpdate.subscribe, snapshot, serverSnapshot);
