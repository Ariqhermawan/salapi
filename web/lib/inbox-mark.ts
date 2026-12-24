/** "A notice that arrived since the last visit carries a dot" (DESIGN.md "History and inbox rows"). The inbox
 *  remembers, per signed-in account and on this device, when it was last opened and the newest notice it has seen
 *  anywhere in the app, so the Home bell can keep its dot until Notifications is opened. Timestamps only: no
 *  notice text, amount or address is stored. */
export const INBOX_KEY = "salapi.inbox.v1";
/** On a first visit only the last week's notices count as new, not the whole history. */
export const FIRST_VISIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type InboxMark = { owner: string; seenAt: number | null; latestAt: number | null };
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}
const time = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

export function readInboxMark(owner: string, from: Storage | null = storage()): InboxMark {
  const empty = { owner, seenAt: null, latestAt: null };
  if (!OWNER.test(owner)) return empty;
  try {
    const value = JSON.parse(from?.getItem(INBOX_KEY) ?? "null") as Partial<InboxMark> | null;
    return value && value.owner === owner ? { owner, seenAt: time(value.seenAt), latestAt: time(value.latestAt) } : empty;
  } catch { return empty; }
}

function writeInboxMark(mark: InboxMark, to: Storage | null) {
  if (!OWNER.test(mark.owner)) return;
  try { to?.setItem(INBOX_KEY, JSON.stringify(mark)); } catch { /* The dot then shows again next time. */ }
}

/** Whether a notice is new for an inbox last opened at `seenAt` (null: never opened on this device). */
export function isNewNotice(createdAt: string, seenAt: number | null, now = Date.now()): boolean {
  const at = Date.parse(createdAt);
  if (!Number.isFinite(at)) return false;
  return seenAt === null ? now - at <= FIRST_VISIT_WINDOW_MS : at > seenAt;
}

/** The newest notice time from a list of ISO timestamps, or null. */
export function newestNotice(createdAt: readonly string[]): number | null {
  let newest: number | null = null;
  for (const value of createdAt) { const at = Date.parse(value); if (Number.isFinite(at) && (newest === null || at > newest)) newest = at; }
  return newest;
}

/** Notifications was opened and showed everything up to `latestAt`. */
export function markInboxSeen(owner: string, latestAt: number | null, now = Date.now(), to: Storage | null = storage()) {
  const current = readInboxMark(owner, to);
  writeInboxMark({ owner, seenAt: Math.max(now, latestAt ?? 0), latestAt: Math.max(current.latestAt ?? 0, latestAt ?? 0) || null }, to);
}

/** Another screen (Activity) read confirmed movements; the newest one may be a notice the inbox has not shown. */
export function noteInboxLatest(owner: string, latestAt: number | null, to: Storage | null = storage()) {
  if (latestAt === null) return;
  const current = readInboxMark(owner, to);
  if ((current.latestAt ?? 0) >= latestAt) return;
  writeInboxMark({ ...current, latestAt }, to);
}

/** The Home bell's dot: a notice newer than the last time Notifications was opened. */
export function inboxHasNew(mark: InboxMark, now = Date.now()): boolean {
  if (mark.latestAt === null) return false;
  return mark.seenAt === null ? now - mark.latestAt <= FIRST_VISIT_WINDOW_MS : mark.latestAt > mark.seenAt;
}
