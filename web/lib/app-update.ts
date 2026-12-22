import { useSyncExternalStore } from "react";
import { RELEASE_NOTES, type ReleaseNote } from "./release-notes.ts";
import { servedNotes } from "./whats-new.ts";

/** Whether a newer build of the app is out (source `state/update.ts`, review of 2026-11-16, comments 16 and 17).
 *  Every deployment answers `/version.json` with its own stamp; the page carries the stamp of the build it was
 *  loaded from. The running app asks when it opens, when it comes back to the front, every 15 minutes, and when the
 *  person taps "Check for updates". A different build means a newer one is out; "Update" reloads into it. The newer
 *  deployment also sends its release notes past this build's newest one, so the strip can show them before Update. */
export type BuildStamp = { version: string; build: string };
export type CheckResult = "ready" | "none" | "offline";

const EVERY_MS = 15 * 60_000;
const UPDATED_KEY = "salapi.updated.v1";
/** The build an automatic update last went for in this tab. If the page still runs another build after that load
 *  (a stale cache, a deployment mismatch), the app stops applying that build by itself; the strip still offers it. */
const AUTO_KEY = "salapi.auto-update.v1";

let running: BuildStamp | null = null;
let latest: BuildStamp | null = null;
/** What the newer build brings, as it said with its stamp: only notes above this build's newest (never this build's own). */
let notes: ReleaseNote[] = [];
const RUNNING_NOTE = RELEASE_NOTES[0]?.id ?? 0;
let hidden = false;
/** Set while the app decides whether to reload into a newer build by itself, so the strip never flashes before it. */
let held = false;
let watching = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(run => run());
const snapshot = (): "ready" | "hidden" | "none" => (latest ? (hidden || held ? "hidden" : "ready") : "none");
const serverSnapshot = () => "none" as const;

const STAMP_PART = /^[\w.·\- ]{1,64}$/;

/** Pure, so it can be tested: what a served stamp means for the build that is running. */
export function compareStamp(current: BuildStamp, served: unknown): CheckResult {
  const s = served as Partial<BuildStamp> | null;
  if (!s || typeof s !== "object" || typeof s.build !== "string" || typeof s.version !== "string"
    || !STAMP_PART.test(s.build) || !STAMP_PART.test(s.version)) return "offline";
  return s.build === current.build ? "none" : "ready";
}

let inFlight: Promise<CheckResult> | null = null;

/** One request at a time: the foreground check and the watcher's own check share it. */
function check(): Promise<CheckResult> {
  if (!inFlight) inFlight = ask().finally(() => { inFlight = null; });
  return inFlight;
}

async function ask(): Promise<CheckResult> {
  if (!running || typeof window === "undefined") return "offline";
  let served: unknown;
  try {
    const response = await fetch(`/version.json?since=${RUNNING_NOTE}&t=${Date.now()}`, { cache: "no-store", credentials: "omit", redirect: "error" });
    if (!response.ok) return "offline";
    served = await response.json();
  } catch {
    return "offline";
  }
  const result = compareStamp(running, served);
  if (result === "ready") {
    const seen = served as BuildStamp;
    // A build newer than the one already offered brings the strip back.
    if (latest?.build !== seen.build) {
      // A deployment from before 23 Dec 2026 (after a rollback) still puts its commit after the version: not for people.
      latest = { version: seen.version.split(" ")[0], build: seen.build };
      notes = servedNotes((served as { notes?: unknown }).notes, RUNNING_NOTE);
      hidden = false;
      emit();
    }
  } else if (result === "none" && latest) {
    latest = null;
    notes = [];
    emit();
  }
  return result;
}

export const appUpdate = {
  /** The stamp of the build this page was loaded from, handed down by the root layout. */
  init(stamp: BuildStamp) { if (!running) running = stamp; },
  check,
  /** What the strip shows now, as useAppUpdate reads it. */
  state: snapshot,
  /** The release notes the update brings, newest first; empty when it brings none or they could not be read. */
  notes: (): readonly ReleaseNote[] => notes,
  /** The version the update brings. */
  next: (): string => latest?.version ?? running?.version ?? "",
  /** The strip is put away; the row on You still offers the update. */
  dismiss() { hidden = true; emit(); },
  /** Keeps the strip away while the app decides to reload by itself (back after a long while): shown for the moment
   *  before that reload it only flashed (owner report 11 Dec 2026). Released when the app stays on this build. */
  hold(on: boolean) { if (held !== on) { held = on; emit(); } },
  /** Loads the new build. The next start says which version it is. */
  apply() {
    try { window.sessionStorage.setItem(UPDATED_KEY, appUpdate.next()); } catch { /* The reload still happens. */ }
    window.location.reload();
  },
  /** Whether the app may load the newer build by itself, at a safe moment (`lib/ui/auto-update.ts`): a newer build is
   *  out and this tab has not already gone for it once without landing on it. */
  autoReady(): boolean {
    if (!latest || typeof window === "undefined") return false;
    try { return window.sessionStorage.getItem(AUTO_KEY) !== latest.build; } catch { return false; }
  },
  /** Loads the newer build by itself: a full page load of `href` (the destination of a route change), or of this page
   *  when `href` is left out. Remembers the build it went for, so it never tries the same one twice. */
  autoApply(href?: string) {
    try {
      if (latest) window.sessionStorage.setItem(AUTO_KEY, latest.build);
      window.sessionStorage.setItem(UPDATED_KEY, appUpdate.next());
    } catch { /* The load still happens. */ }
    if (href) window.location.assign(href); else window.location.reload();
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
